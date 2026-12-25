// The Stock tables offer exactly the sort keys their server lists take, and sorting is only in the headers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');

const LISTS = [
    ['pages/index.tsx', 'StockItemListService', 'ITEM_SORT_KEYS'],
    ['pages/tabs/movements-tab.tsx', 'StockMovementService', 'SORT_KEYS'],
    ['pages/tabs/requests-tab.tsx', 'StockRequestService', 'SORT_KEYS'],
    ['pages/tabs/counting-tab.tsx', 'StockCountListService', 'SORT_KEYS'],
];

for (const [page, service, constant] of LISTS) {
    test(`${page} and ${service} sort by the same columns`, () => {
        const source = read(`resources/js/modules/stock/${page}`);
        const headers = [...source.matchAll(/key: '(\w+)',\s*sortable: '/g)].map((m) => m[1]);
        const accepted = [...(new RegExp(`const ${constant} = \\[([^\\]]+)\\]`).exec(source)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
        const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(read(`app/Services/Stock/${service}.php`))?.[1] ?? '';
        const server = [...body.matchAll(/^ {12}'(\w+)' =>/gm)].map((m) => m[1]);

        assert.ok(headers.length > 5);
        assert.deepEqual([...accepted].sort(), [...headers].sort());
        assert.deepEqual([...server].sort(), [...headers].sort());
    });
}

test('the filter panel no longer carries a sort choice', () => {
    for (const lang of ['th', 'en']) assert.doesNotMatch(read(`resources/js/lang/${lang}/stock.ts`), /stock_sort_/);
    assert.doesNotMatch(read('resources/js/modules/stock/pages/index.tsx'), /stock_sort_|filterIds\.sort/);
});

test('the four lists keep their order through a language switch, without loading again', () => {
    const hooks = read('resources/js/modules/stock/hooks/use-stock.ts');
    for (const key of ["...ITEMS, 'page'", '...MOVEMENTS', '...REQUESTS', '...COUNTS']) {
        assert.ok(hooks.includes(`queryKey: [${key}, params]`), key);
    }
    for (const tab of ['movements', 'requests', 'counting']) {
        assert.match(read(`resources/js/modules/stock/pages/tabs/${tab}-tab.tsx`), /\.\.\.sort\.query/, tab);
    }
    assert.match(read('resources/js/modules/stock/pages/index.tsx'), /sort: itemSort,\s*sort_lang: itemSortLang/);
});

test('the item detail tables sort their loaded rows and remember their widths', () => {
    const at = (name: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules/stock/components', name), 'utf8');
    for (const [name, key] of [
        ['stock-movements-tab.tsx', 'stock-item-movements'],
        ['item-lots-tab.tsx', 'stock-item-lots'],
        ['item-serials-tab.tsx', 'stock-item-serials'],
    ]) {
        const src = at(name);
        assert.match(src, /useRowSort\(/, name);
        assert.match(src, new RegExp(`resizeKey="${key}"`), name);
        const sortable = [...src.matchAll(/key: '(\w+)',\n\s+sortable:/g)].map((m) => m[1]);
        const values = src.slice(src.indexOf('useRowSort'));
        for (const column of sortable) assert.match(values, new RegExp(`${column}: \\(`), `${name} ${column}`);
    }
});
