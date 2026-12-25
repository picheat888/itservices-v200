// The contract tables: headers offer exactly the sort keys the server list takes, and the filter panel carries no sort choice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const page = read('resources/js/modules/contract/pages/index.tsx');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();

test('the contract list and its server list sort by the same columns', () => {
    const headers = names(page, /key: '(\w+)',\s*sortable: '/g);
    const accepted = names(/const SORT_KEYS = \[([^\]]+)\]/.exec(page)?.[1] ?? '', /'(\w+)'/g);
    const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(read('app/Services/Contract/ContractListService.php'))?.[1] ?? '';

    assert.equal(headers.length, 11);
    assert.deepEqual(accepted, headers);
    assert.deepEqual(names(body, /^ {12}'(\w+)' =>/gm), headers);
});

test('sorting is only in the headers, and clearing the filters keeps it', () => {
    for (const lang of ['th', 'en']) assert.doesNotMatch(read(`resources/js/lang/${lang}/contract.ts`), /contract_sort_|contract_filter_sort/);
    assert.doesNotMatch(page, /contract_sort_|sort: null/);
});

test('the list keeps its order through a language switch, without loading again', () => {
    assert.match(read('resources/js/modules/contract/hooks/use-contracts.ts'), /queryKey: \['contracts-list', params\]/);
    assert.match(page, /\.\.\.sort\.query/);
});

test('the linked assets sort their loaded rows and remember their widths', () => {
    const tab = read('resources/js/modules/contract/components/contract-assets-tab.tsx');
    const values = tab.slice(tab.indexOf('useRowSort('));
    const sortable = names(tab, /key: '(\w+)',\s*sortable: '/g);
    assert.equal(sortable.length, 6);
    for (const column of sortable) assert.match(values, new RegExp(`\\b${column}: `), column);
    assert.match(tab, /resizeKey="contract-assets"/);
});
