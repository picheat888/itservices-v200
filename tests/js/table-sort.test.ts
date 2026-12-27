// The header sort: what each click gives, and which ?sort= values are taken.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nextSort, parseSort, sortByName, sortParam, sortRows, type TableSort } from '../../resources/js/shared/lib/table-sort.ts';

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

test('rows sort by the words of the language they are asked in', () => {
    const rows = [
        { en: 'Alpha', th: 'ฮ' },
        { en: 'Beta', th: 'ก' },
    ];
    const values = { name: (r: (typeof rows)[0], lang: 'en' | 'th') => r[lang] };
    const names = (lang: 'en' | 'th') => sortRows(rows, { key: 'name', dir: 'asc' }, values, lang).map((r) => r.en);
    assert.deepEqual(names('en'), ['Alpha', 'Beta']);
    assert.deepEqual(names('th'), ['Beta', 'Alpha']);
});

test('no list or loaded table sorts in the language on screen, only in the one its order was picked in', () => {
    const modules = join(import.meta.dirname, '../../resources/js/modules');
    const files = readdirSync(modules, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    for (const file of files) {
        const source = readFileSync(join(modules, file), 'utf8');
        for (const [call] of source.matchAll(/sortRows\([\s\S]*?\);/g)) assert.doesNotMatch(call, /,\s*lang,?\s*\)/, file);
        assert.doesNotMatch(source, /queryKey: \[[^\]]*params, lang\]/, file);
    }
});

test('the account language arriving after the page mounted is the one a list sorts in', () => {
    const js = join(import.meta.dirname, '../../resources/js');
    assert.match(readFileSync(join(js, 'modules/auth/hooks/use-user-preferences.ts'), 'utf8'), /accountPrefsApplied: s\.accountPrefsApplied \+ 1/);
    assert.match(
        readFileSync(join(js, 'shared/hooks/use-sort-lang.ts'), 'utf8'),
        /if \(applied !== seen\) \{\s*setSeen\(applied\);\s*setLang\(useUiStore\.getState\(\)\.lang\);/,
    );
});

test('category and vendor dropdowns in Stock, Assets and Contracts follow the names on screen', () => {
    const categories = [
        { name: 'Accessories', name_th: 'อุปกรณ์เสริม' },
        { name: 'Cables', name_th: 'สายสัญญาณ' },
        { name: 'Monitors', name_th: 'จอภาพ' },
    ];
    const thai = sortByName(categories, (c) => c.name_th, 'th').map((c) => c.name_th);
    assert.deepEqual(thai, ['จอภาพ', 'สายสัญญาณ', 'อุปกรณ์เสริม']);
    const stock = join(import.meta.dirname, '../../resources/js/modules/stock');
    const asset = join(import.meta.dirname, '../../resources/js/modules/asset');
    assert.match(readFileSync(join(stock, 'components/stock-item-modal.tsx'), 'utf8'), /options=\{sortByName\(categories, nameOf, lang\)/);
    assert.match(readFileSync(join(asset, 'pages/index.tsx'), 'utf8'), /\.\.\.sortByName\(categories,/);
    const assetForm = readFileSync(join(asset, 'components/asset-form-drawer.tsx'), 'utf8');
    const contractForm = readFileSync(join(stock, '../contract/components/contract-form-drawer.tsx'), 'utf8');
    assert.match(contractForm, /sortByName\(vendors as Vendor\[\], /);
    const movement = readFileSync(join(stock, 'components/movement-drawer.tsx'), 'utf8');
    assert.match(
        movement,
        /sortByName\(vendors, nameOf, lang\)\.map\(\(v\) => \(\{ value: v\.name, label: nameOf\(v\), search: nameSearch\(v\) \}\)\)/,
    );
    for (const list of ['categories', 'vendors']) assert.match(assetForm, new RegExp(`sortByName\\(${list}, `), list);
    assert.match(readFileSync(join(stock, 'pages/index.tsx'), 'utf8'), /sortByName\(categoriesQuery\.data/);
    assert.match(
        readFileSync(join(stock, 'components/count/count-open-dialog.tsx'), 'utf8'),
        /sortByName\(\[\.\.\.catTh\.keys\(\)\], categoryLabel, lang\)/,
    );
});

test('people and departments with two names show the one in the screen language', () => {
    const modules = join(import.meta.dirname, '../../resources/js/modules');
    const read = (file: string) => readFileSync(join(modules, file), 'utf8');
    for (const file of ['access-overview-cards', 'access-members-cards', 'software-license-cards', 'manage-schedules-dialog']) {
        assert.doesNotMatch(read(`report/components/${file}.tsx`), /\{(p|m)\.name\}|owner\.name[)}]|requester\.name,/, file);
    }
    assert.match(read('report/components/access-members-cards.tsx'), /sortByName\(sheet\.list, /);
    assert.match(read('stock/components/return-request-fields.tsx'), /localPair\(r\.requester_name, r\.requester_name_th, lang\)/);
    for (const file of ['must-see-list', 'new-case-popup']) assert.doesNotMatch(read(`monitor/components/${file}.tsx`), /row\.department\b/, file);
});
