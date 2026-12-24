// The access tables: headers offer exactly the keys each registry sorts by, and sizes compare across units.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { seatsUsed, shareSizeKb } from '../../resources/js/modules/access/lib/registry-sort.ts';
import { sortRows } from '../../resources/js/shared/lib/table-sort.ts';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules/access', path), 'utf8');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const page = read('pages/index.tsx');

test('each registry sorts by every key its headers offer', () => {
    const tables = [
        { keys: 'EMAIL_SORT_KEYS', columns: 'const egColumns', rows: 'sortedGroups', widths: 'email-groups' },
        { keys: 'SHARE_SORT_KEYS', columns: 'const fsColumns', rows: 'sortedShares', widths: 'file-shares' },
        { keys: 'SOCIAL_SORT_KEYS', columns: 'const spColumns', rows: 'sortedPlatforms', widths: 'social' },
        { keys: 'SOFTWARE_SORT_KEYS', columns: 'const swColumns', rows: 'sortedSoftware', widths: 'software' },
    ];
    for (const { keys, columns, rows, widths } of tables) {
        const listed = names(new RegExp(`const ${keys} = \\[([^\\]]+)\\]`).exec(page)?.[1] ?? '', /'(\w+)'/g);
        const values = between(page, `const ${rows} = sortRows(`, '    );\n');
        assert.ok(listed.length >= 3, keys);
        assert.deepEqual(names(between(page, columns, 'actionsCol'), /key: '(\w+)',\s*sortable: '/g), listed);
        for (const key of listed) assert.match(values, new RegExp(`\\b${key}: `), `${keys} ${key}`);
        assert.match(page, new RegExp(`rows=\\{${rows}\\}\\s*sort=\\{\\w+\\.table\\}\\s*resizeKey="access-${widths}"`));
    }
});

test('a tab change drops the sort; clearing the filters keeps it', () => {
    assert.match(page, /for \(const key of \[[^\]]*'sort'\]\) p\.delete\(key\)/);
    assert.doesNotMatch(between(page, 'const clearDept', 'const emailGroups'), /sort/);
});

test('the members dialog sorts its loaded rows and opens in its own order', () => {
    const drawer = read('components/members-drawer.tsx');
    const offered = names(drawer, /key: '(\w+)',\s*sortable: '/g);
    assert.deepEqual(offered, ['dept', 'level', 'member']);
    for (const key of offered) assert.match(between(drawer, 'useRowSort(sortedMembers', '});'), new RegExp(`\\b${key}: `), key);
    assert.match(drawer, /setMemberQuery\(''\);\s*sorted\.table\.onChange\(null\);/);
});

test('sizes compare across units, unlimited is the largest and an unset size stays last', () => {
    const shares = [
        { name: 'unset', size: null, size_unit: null },
        { name: '1 TB', size: 1, size_unit: 'TB' },
        { name: 'unlimited', size: 0, size_unit: null },
        { name: '500 GB', size: 500, size_unit: 'GB' },
        { name: '900 MB', size: 900, size_unit: 'MB' },
        { name: '1 PB', size: 1, size_unit: 'PB' },
    ];
    const order = (dir: 'asc' | 'desc') => sortRows(shares, { key: 'size', dir }, { size: shareSizeKb }, 'en').map((s) => s.name);
    assert.deepEqual(order('desc'), ['unlimited', '1 PB', '1 TB', '500 GB', '900 MB', 'unset']);
    assert.deepEqual(order('asc'), ['900 MB', '500 GB', '1 TB', '1 PB', 'unlimited', 'unset']);
});

test('seats count the ones in use', () => {
    assert.equal(seatsUsed({ seats_used: 4, members: [] }), 4);
    assert.equal(seatsUsed({}), 0);
});
