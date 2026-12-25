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
    assert.match(read('hooks/use-column-widths.ts'), /columns: tableKey \? applyWidths\(columns, widths, gliding\) : columns/);
});

test('only an order the reader picked is highlighted, not the list order', () => {
    assert.match(table, /const isPicked = \(c: Column<T>\) => sort\?\.value\?\.key === c\.key;/);
    assert.match(table, /isPicked\(c\) && 'sorted-cell'/);
    assert.match(read('components/table-head-cell.tsx'), /picked &&\s*'bg-brand\/10 text-brand-ink /);
});

test('the grip is a 24px target and tells its column width', () => {
    const cell = read('components/table-head-cell.tsx');
    assert.match(cell, /absolute inset-y-0 z-\[1\] w-6 /);
    assert.match(cell, /setAttribute\('aria-valuenow'/);
});

test('the reset button needs the resizeKey prop and sits in the first header only', () => {
    assert.match(table, /\{resizeKey && index === 0 && <ResetWidthsButton active=\{Object\.keys\(widths\)\.length > 0\}/);
    assert.equal(table.match(/<ResetWidthsButton/g)?.length, 1);
    assert.match(table, /data-column=\{resizeKey \? c\.key : undefined\}/);
});

test('a finger can drag the grip, and a quick release does not swallow the next tap', () => {
    const cell = read('components/table-head-cell.tsx');
    assert.doesNotMatch(cell, /pointer:coarse\)\]:hidden/);
    assert.match(cell, /addEventListener\('touchstart', holdGestures, \{ passive: false \}\)/);
});

test('the line down the table is for touch and pen drags only, and covers the count sheet rows too', () => {
    assert.match(read('components/table-head-cell.tsx'), /pointerType !== 'mouse'\) setTouchDragging\(true\)/);
    assert.match(read('components/sortable-scroll-table.tsx'), /data-resize-area/);
});
