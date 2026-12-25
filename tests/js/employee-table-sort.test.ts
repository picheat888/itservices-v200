// The employee tables: headers offer exactly the keys their list can sort by, and every table remembers its widths.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();
const headers = (source: string) => names(source, /key: '(\w+)',\s*sortable: '/g);
const module = 'resources/js/modules/employee';
const page = read(`${module}/pages/index.tsx`);
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const listed = (source: string, name: string) => names(new RegExp(`const ${name} = \\[([^\\]]+)\\]`).exec(source)?.[1] ?? '', /'(\w+)'/g);

test('the directory and its server list sort by the same columns', () => {
    const offered = headers(page.slice(page.indexOf('const columns: Column<Employee>[]')));
    const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(read('app/Services/Employee/EmployeeListService.php'))?.[1] ?? '';

    assert.equal(offered.length, 7);
    assert.deepEqual(listed(page, 'DIRECTORY_SORT_KEYS'), offered);
    assert.deepEqual(names(body, /^ {12}'(\w+)' =>/gm), offered);
    assert.match(read(`${module}/hooks/use-employees.ts`), /queryKey: \['employees-directory', params\]/);
    assert.match(page, /\.\.\.sort\.query/);
});

test('positions, departments and sections sort in the browser by every key their headers offer', () => {
    const sections = read(`${module}/components/sections-tab.tsx`);
    const tables = [
        {
            keys: listed(page, 'POS_SORT_KEYS'),
            columns: between(page, 'const posColumns', 'const deptName'),
            values: between(page, 'const sortedPositions', ');\n'),
        },
        {
            keys: listed(page, 'DEPT_SORT_KEYS'),
            columns: between(page, 'const deptColumns', 'return (\n        <div className="space-y-6">'),
            values: between(page, 'const sortedDepartments', ');\n'),
        },
        {
            keys: listed(sections, 'SORT_KEYS'),
            columns: between(sections, 'const columns', 'return (\n        <div className="space-y-3">'),
            values: between(sections, 'const view = sortRows(', ');\n'),
        },
    ];
    for (const { keys, columns, values } of tables) {
        assert.ok(keys.length >= 3);
        assert.deepEqual(headers(columns), keys);
        for (const key of keys) assert.match(values, new RegExp(`\\b${key}: \\(`), key);
    }
    assert.doesNotMatch(sections, /order_by|sort: null/);
});

test('the members dialogs and detail tabs sort their loaded rows', () => {
    const shared = read(`${module}/components/members-dialog.tsx`);
    const values = between(shared, 'useRowSort(', '});');
    for (const key of ['name', 'code', 'department', 'section', 'position', 'status']) assert.match(values, new RegExp(`\\b${key}: `), key);
    assert.equal(shared.match(/sortable: 'asc'/g)?.length, 4);
    assert.match(shared, /setQuery\(''\);\s*sortBy\(null\);/);
    for (const unit of ['department', 'position', 'section']) {
        assert.match(read(`${module}/components/${unit}-members-dialog.tsx`), new RegExp(`resizeKey="${unit}-members"`));
    }
    const panes = read(`${module}/components/employee-panes.tsx`);
    for (const pane of ['Assets', 'Tickets', 'Requests']) {
        const source = between(panes, `export function ${pane}Pane`, '\n}\n');
        const values = between(source, 'useRowSort(', 'length === 0');
        assert.equal(headers(source).length, 4, pane);
        for (const key of headers(source)) assert.match(values, new RegExp(`\\b${key}: \\(`), `${pane} ${key}`);
        assert.match(source, new RegExp(`resizeKey="employee-${pane.toLowerCase()}"`));
    }
});
