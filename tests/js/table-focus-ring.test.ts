// Keyboard focus rings in tables: whole at the rounded corners and above pinned cells.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../../resources', file), 'utf8');

test('the first and last header buttons follow the rounded corners of the table', () => {
    assert.match(
        read('js/shared/components/table-head-cell.tsx'),
        /\[th:first-child>&\]:rounded-tl-\[11px\] \[th:last-child>&\]:rounded-tr-\[11px\]/,
    );
});

test('a row and its pinned cells both draw the focus ring', () => {
    assert.match(read('js/shared/components/data-table.tsx'), /clickable && 'row-hover row-focus cursor-pointer'/);
    const css = read('css/app.css');
    assert.match(css, /\.row-focus:focus-visible \{\s*outline: 2px solid var\(--ring\);/);
    assert.match(css, /\.row-focus:focus-visible > \.pin-cell::after \{[^}]*border: solid var\(--ring\);/);
});

test('the row itself gets no pseudo-element, which would become an extra column', () => {
    assert.doesNotMatch(read('css/app.css'), /\.row-focus[^{>]*::(before|after)/);
});
