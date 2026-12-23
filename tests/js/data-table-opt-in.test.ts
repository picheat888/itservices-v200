// Header sort and column resize are opt-in: a table that asks for neither keeps its plain header and its own columns.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../resources/js/shared', path), 'utf8');
const table = read('components/data-table.tsx');

test('the sort button needs the sort prop and a sortable column', () => {
    assert.match(table, /\{sort && c\.sortable \? \(\s*<SortButton/);
    assert.equal(table.match(/<SortButton/g)?.length, 1);
});

test('the grip needs the resizeKey prop and a column minimum', () => {
    assert.match(table, /\{resizeKey && c\.resizeMin && \(\s*<ResizeGrip/);
    assert.equal(table.match(/<ResizeGrip/g)?.length, 1);
});

test('without a resizeKey the columns are the ones the caller gave', () => {
    assert.match(read('hooks/use-column-widths.ts'), /columns: tableKey \? applyWidths\(columns, widths\) : columns/);
});

test('only an order the reader picked is highlighted, not the list order', () => {
    assert.match(table, /const isPicked = \(c: Column<T>\) => sort\?\.value\?\.key === c\.key;/);
    assert.match(table, /isPicked\(c\) && 'sorted-cell'/);
    assert.match(read('components/table-head-cell.tsx'), /picked && 'text-brand hover:text-brand /);
});
