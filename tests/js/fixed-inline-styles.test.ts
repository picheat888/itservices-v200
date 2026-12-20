// UI-13: fixed sizes live in Tailwind classes; inline style keeps only data-driven values.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '../../resources/js');
const read = (file: string) => readFileSync(join(root, file), 'utf8');

test('the portaled menu of SearchableSelect uses classes for its fixed box', () => {
    const src = read('shared/components/searchable-select.tsx');
    assert.doesNotMatch(src, /position: 'absolute'|position: 'fixed'|maxWidth: 320|width: 'max-content'|zIndex:/);
    assert.equal(src.match(/w-max max-w-\[320px\]/g)?.length, 1);
    assert.match(src, /dialogEl \? 'absolute z-50' : 'fixed z-\[9999\]'/);
    assert.match(src, /left: coords\.left/);
});

test('month bar keeps its 3px floor as a class and its height inline', () => {
    const src = read('shared/components/month-bar-chart.tsx');
    assert.doesNotMatch(src, /minHeight/);
    assert.match(src, /min-h-\[3px\]/);
    assert.match(src, /style=\{\{ height: `\$\{\(d\.count \/ max\) \* 100\}%` \}\}/);
});

test('the org pane sets only the department colour inline, as a CSS variable the classes read', () => {
    const src = read('modules/employee/components/org-pane.tsx');
    assert.doesNotMatch(src, /borderColor:|boxShadow:|background: deptFill/);
    assert.match(src, /style=\{\{ '--dept': dc \} as React\.CSSProperties\}/);
    assert.match(src, /style=\{\{ '--dept-fill': deptFill\(node\.department_code\) \} as React\.CSSProperties\}/);
    assert.match(src, /border-\[var\(--dept\)\]/);
    assert.match(src, /bg-\[var\(--dept-fill\)\]/);
});

test('org NodeAvatar takes a size variant with the same px box and initials size', () => {
    const src = read('modules/employee/components/org-pane.tsx');
    assert.doesNotMatch(src, /style=\{\{ width: size, height: size \}\}|fontSize: size/);
    assert.match(src, /sm: \{ box: 'size-\[20px\]', text: 'text-\[7\.2px\]' \}/);
    assert.match(src, /md: \{ box: 'size-\[32px\]', text: 'text-\[11\.52px\]' \}/);
    assert.match(src, /lg: \{ box: 'size-\[42px\]', text: 'text-\[15\.12px\]' \}/);
    assert.doesNotMatch(src, /<NodeAvatar [^>]*size=\{\d+\}/);
});
