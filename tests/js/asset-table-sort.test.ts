// The asset tables: headers offer exactly the sort keys the server lists take, and the register keeps its tick boxes beside the shared header parts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const page = read('resources/js/modules/asset/pages/index.tsx');
const head = read('resources/js/modules/asset/components/asset-inventory-head.tsx');
const service = read('app/Services/Asset/AssetListService.php');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();
const serverKeys = (method: string) =>
    names(new RegExp(`function ${method}\\(\\): array\\s*\\{([\\s\\S]*?)\\n {4}\\}`).exec(service)?.[1] ?? '', /^ {12}'(\w+)' =>/gm);

test('the register and its server list sort by the same columns, and every one tints its cells', () => {
    const headers = names(head, /key: '(\w+)'[^\n]*?sortable: '/g);
    const accepted = names(/INVENTORY_SORT_KEYS = \[([^\]]+)\]/.exec(head)?.[1] ?? '', /'(\w+)'/g);
    assert.equal(headers.length, 12);
    assert.deepEqual(accepted, headers);
    assert.deepEqual(serverKeys('sortColumns'), headers);
    assert.deepEqual(names(page, /sortedCell\('(\w+)'\)/g), headers);
});

test('the transfer log and its server list sort by the same columns; the free-text reason does not sort', () => {
    const columns = page.slice(page.indexOf('const transferLogColumns'), page.indexOf('const rows = '));
    const headers = names(columns, /key: '(\w+)',\s*sortable: '/g);
    assert.deepEqual(headers, ['asset', 'by', 'date', 'event', 'from', 'to']);
    assert.deepEqual(names(/TRANSFER_SORT_KEYS = \[([^\]]+)\]/.exec(page)?.[1] ?? '', /'(\w+)'/g), headers);
    assert.deepEqual(serverKeys('transferSortColumns'), headers);
});

test('a tab switch drops the sort, clearing the filters keeps it', () => {
    assert.match(page, /const LIST_KEYS = \[[^\]]*'sort'[^\]]*\]/);
    const clear = /const clearFilters = [\s\S]*?;\n/.exec(page)?.[0] ?? '';
    assert.ok(clear);
    assert.doesNotMatch(clear, /sort/);
});

test('showing what was just imported also drops a picked order, which would hide the new rows', () => {
    assert.match(page, /if \(tab === 'inventory' && !hasActiveFilters && !inventorySort\.param\) return;/);
});

test('both lists keep their order through a language switch, without loading again', () => {
    const hooks = read('resources/js/modules/asset/hooks/use-assets.ts');
    assert.match(hooks, /queryKey: \['assets-list', params\]/);
    assert.match(hooks, /queryKey: \['asset-transfers', params\]/);
    assert.match(page, /\.\.\.inventorySort\.query/);
    assert.match(page, /\.\.\.transferSort\.query/);
});

test('the reset button stands in for the tick-all box, and pressing it ticks nothing', () => {
    assert.match(page, /selectAll=\{[\s\S]*?<Checkbox[\s\S]*?<\/div>\s*<ResetWidthsButton\s+overTickAll/);
    assert.match(
        read('resources/js/shared/components/table-head-cell.tsx'),
        /const reset = [\s\S]*?e\.stopPropagation\(\);[\s\S]*?onReset\(header\)/,
    );
    assert.match(read('resources/css/app.css'), /th:has\(> \.reset-widths\[data-over-tick-all\]\) > :not\(\.reset-widths\) \{\s*visibility: hidden/);
});

test('the dialog tables sort their loaded rows and remember their widths', () => {
    const tables = { 'asset-history-tab': 5, 'asset-tickets-tab': 6, 'contract-peek-dialog': 6 };
    for (const [file, count] of Object.entries(tables)) {
        const src = read(`resources/js/modules/asset/components/${file}.tsx`);
        const keys = names(src, /key: '(\w+)',\s*sortable: '/g);
        assert.equal(keys.length, count, file);
        const values = src.slice(src.indexOf('useRowSort('), src.search(/const (columns|assetColumns): Column/));
        for (const key of keys) assert.match(values, new RegExp(`\\b${key}: `), `${file} ${key}`);
        assert.match(src, /resizeKey="asset-/, file);
    }
});
