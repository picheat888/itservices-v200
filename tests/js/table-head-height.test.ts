// Every table's header row is one height, whatever its rows' height: set once in app.css, never by the header cells' own padding.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../resources', path), 'utf8');

test('one height for every column header, taller for fingers', () => {
    const css = read('css/app.css');
    assert.match(css, /--head-h: 33px;/);
    assert.match(css, /@media \(pointer: coarse\) \{\s*:root \{\s*--head-h: 45px;/);
    assert.match(css, /thead[^{]*> :is\(th, td\):not\(\.h-0\) \{\s*height: var\(--head-h\);/);
});

test('a sort button takes the header height, not the row padding', () => {
    const button = /export function SortButton[\s\S]*?\n\}/.exec(read('js/shared/components/table-head-cell.tsx'))?.[0] ?? '';
    assert.match(button, /h-full min-h-\[calc\(var\(--head-h\)-1px\)\]/);
    assert.doesNotMatch(button, /--row-py|min-h-11/);
});
