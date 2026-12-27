// The request list: headers offer exactly the sort keys the server takes, and every scope sends the picked one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const page = read('resources/js/modules/request/pages/index.tsx');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();

test('the request list and its server list sort by the same columns', () => {
    const headers = names(page, /key: '(\w+)',\s*sortable: '/g);
    const accepted = names(/const SORT_KEYS = \[([^\]]+)\]/.exec(page)?.[1] ?? '', /'(\w+)'/g);
    const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(read('app/Services/Request/RequestListService.php'))?.[1] ?? '';

    assert.equal(headers.length, 7);
    assert.deepEqual(accepted, headers);
    assert.deepEqual(names(body, /^ {12}'(\w+)' =>/gm), headers);
});

test('every scope sends the sort; the overview clears it and the filters button keeps it', () => {
    assert.match(page, /\.\.\.sort\.query, \.\.\.filed, scope: tab === 'all' \? undefined : tab \}/);
    assert.match(page, /const LIST_KEYS = \[[^\]]*'sort'[^\]]*\]/);
    assert.doesNotMatch(/const clearFilters = [^\n]+/.exec(page)?.[0] ?? '', /sort/);
    assert.match(read('resources/js/modules/request/hooks/use-requests.ts'), /queryKey: \['requests-list', params\]/);
});

test('the list offers All, Mine and the approval chips, Mine right after All', () => {
    assert.match(page, /\['all', t\('all'\), visibleTotal\],\s*\['mine', t\('requests_tab_mine'\), null\],\s*\['approvals'/);
    assert.match(page, /const TABS = \['overview', 'all', 'mine', 'approvals', 'queue'\]/);
});
