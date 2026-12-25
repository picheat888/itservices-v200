// The Permissions tables: headers offer exactly the sort keys the list or its server takes, and filters leave the sort alone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const tab = (name: string) => read(`resources/js/modules/permission/components/${name}-tab.tsx`);
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();
const headers = (source: string) => names(source, /key: '(\w+)',\s*sortable: '/g);

test('both logs offer the columns their server sorts by, plus the time', () => {
    for (const [name, service, count] of [
        ['audit-log', 'AuditLogListService', 3],
        ['login-log', 'LoginEventLogService', 6],
    ] as const) {
        const source = tab(name);
        const php = read(`app/Services/Permission/${service}.php`);
        const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(php)?.[1] ?? '';
        assert.equal(headers(source).length, count, name);
        assert.deepEqual(names(/const SORT_KEYS = \[([^\]]+)\]/.exec(source)?.[1] ?? '', /'(\w+)'/g), headers(source));
        assert.deepEqual([...names(body, /^ {12}'(\w+)' =>/gm), 'time'].sort(), headers(source));
        assert.match(php, /\$sort === 'time_asc'/);
        assert.match(source, name === 'login-log' ? /\.\.\.sort\.query/ : /sort: sort\.param/);
        assert.match(source, new RegExp(`resizeKey="${name}"`));
    }
});

test('the groups sort by every key their headers offer', () => {
    const source = tab('group-roles');
    const values = /const SORT_VALUES[^{]*\{([\s\S]*?)\n\};/.exec(source)?.[1] ?? '';
    assert.deepEqual(headers(source), ['members', 'name', 'role']);
    assert.deepEqual(names(values, /^ {4}(\w+):/gm), headers(source));
    assert.match(source, /resizeKey="role-groups"/);
});

test('clearing the filters keeps the sort; a tab change drops it', () => {
    for (const name of ['audit-log', 'login-log', 'group-roles']) {
        assert.doesNotMatch(/const clearFilters = [\s\S]*?setParams\(([^)]+)\)/.exec(tab(name))?.[1] ?? 'sort', /sort/, name);
    }
    assert.match(read('resources/js/modules/permission/pages/index.tsx'), /const TAB_LIST_KEYS = \[[^\]]*'sort'/);
});

test('a new sort folds the open audit entry, and the login log keeps its order through a language switch', () => {
    assert.match(tab('audit-log'), /sort\.table\.onChange\(next\);\s*setExpandedId\(null\);/);
    assert.match(read('resources/js/modules/permission/hooks/use-permissions.ts'), /queryKey: \['login-events', params\]/);
});
