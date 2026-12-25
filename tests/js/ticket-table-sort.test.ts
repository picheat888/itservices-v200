// The ticket list: headers offer exactly the sort keys the server takes, and the header sort is not a filter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');
const page = read('resources/js/modules/ticket/pages/index.tsx');
const names = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]).sort();

test('the ticket list and its server list sort by the same columns', () => {
    const headers = names(page, /key: '(\w+)',\s*sortable: '/g);
    const everyone = names(/const SORT_KEYS = \[([^\]]+)\]/.exec(page)?.[1] ?? '', /'(\w+)'/g);
    const desk = names(/const DESK_SORT_KEYS = \[\.\.\.SORT_KEYS, ([^\]]+)\]/.exec(page)?.[1] ?? '', /'(\w+)'/g);
    const body = /function sortColumns\(\): array\s*\{([\s\S]*?)\n {4}\}/.exec(read('app/Services/Ticket/TicketListService.php'))?.[1] ?? '';

    assert.equal(headers.length, 8);
    assert.deepEqual(desk, ['priority', 'sla']);
    assert.deepEqual([...everyone, ...desk].sort(), headers);
    assert.deepEqual(names(body, /^ {12}'(\w+)' =>/gm), headers);
    assert.match(page, /canTake \? DESK_SORT_KEYS : SORT_KEYS/);
});

test('a tab change clears the sort, and the filters button keeps it', () => {
    assert.match(page, /const LIST_KEYS = \[[^\]]*'sort'[^\]]*\]/);
    assert.doesNotMatch(/const activeFilterCount = [^\n]+/.exec(page)?.[0] ?? 'sort', /sort/);
    assert.doesNotMatch(/const resetFilters = [^\n]+/.exec(page)?.[0] ?? 'sort', /sort/);
});

test('a language switch keeps the order: the list asks in the language the sort was picked in', () => {
    assert.match(read('resources/js/modules/ticket/hooks/use-tickets.ts'), /queryKey: \['tickets-list', params\]/);
    assert.match(page, /\.\.\.sort\.query/);
    assert.match(read('resources/js/modules/ticket/api/ticketApi.ts'), /'\/tickets', listConfig\(params\)/);
    assert.match(read('resources/js/shared/hooks/use-table-sort.ts'), /sort_lang: lang/);
    assert.match(read('resources/js/shared/lib/http.ts'), /headers: sort_lang && \{ 'X-Locale': sort_lang \}/);
    // `false`: a language the call names is not overwritten
    assert.match(read('resources/js/shared/lib/http.ts'), /headers\.set\('X-Locale', useUiStore\.getState\(\)\.lang, false\)/);
});
