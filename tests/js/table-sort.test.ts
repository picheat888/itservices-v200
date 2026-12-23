// The header sort: what each click gives, and which ?sort= values are taken.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSort, parseSort, sortParam, sortRows, type TableSort } from '../../resources/js/shared/lib/table-sort.ts';

const byName: TableSort = { key: 'name', dir: 'asc' };

test('a column sorts, flips, then returns to the list order', () => {
    const first = nextSort(null, 'value', 'desc', byName);
    assert.deepEqual(first, { key: 'value', dir: 'desc' });
    const second = nextSort(first, 'value', 'desc', byName);
    assert.deepEqual(second, { key: 'value', dir: 'asc' });
    assert.equal(nextSort(second, 'value', 'desc', byName), null);
});

test('the column the list already sorts by flips, then returns', () => {
    const flipped = nextSort(null, 'name', 'asc', byName);
    assert.deepEqual(flipped, { key: 'name', dir: 'desc' });
    assert.equal(nextSort(flipped, 'name', 'asc', byName), null);
    assert.equal(nextSort({ key: 'value', dir: 'desc' }, 'name', 'asc', byName), null);
});

test('a newest-first list flips its date column to oldest first', () => {
    assert.deepEqual(nextSort(null, 'moved_at', 'desc', { key: 'moved_at', dir: 'desc' }), { key: 'moved_at', dir: 'asc' });
});

test('without a single-column list order every column starts fresh', () => {
    assert.deepEqual(nextSort(null, 'qty', 'desc', null), { key: 'qty', dir: 'desc' });
});

test('?sort= takes only the table columns', () => {
    const keys = ['name', 'last_move'];
    assert.deepEqual(parseSort('last_move_desc', keys), { key: 'last_move', dir: 'desc' });
    assert.equal(sortParam({ key: 'last_move', dir: 'desc' }), 'last_move_desc');
    for (const raw of ['', 'name', 'name_up', 'qty_asc', '_asc']) assert.equal(parseSort(raw, keys), null, raw);
});

test('rows sort by number or by text, equal rows keep their order, and blanks stay last either way', () => {
    const rows = [
        { id: 1, qty: 9, name: 'item 10' },
        { id: 2, qty: null, name: 'item 2' },
        { id: 3, qty: 30, name: '' },
        { id: 4, qty: 9, name: 'Item 1' },
    ];
    const values = { qty: (r: (typeof rows)[0]) => r.qty, name: (r: (typeof rows)[0]) => r.name };
    const ids = (key: string, dir: 'asc' | 'desc') => sortRows(rows, { key, dir }, values, 'en').map((r) => r.id);
    assert.deepEqual(ids('qty', 'asc'), [1, 4, 3, 2]);
    assert.deepEqual(ids('qty', 'desc'), [3, 1, 4, 2]);
    assert.deepEqual(ids('name', 'asc'), [4, 2, 1, 3]);
    assert.deepEqual(ids('name', 'desc'), [1, 2, 4, 3]);
    assert.equal(sortRows(rows, null, values, 'en'), rows);
});
