// Employees, access and requests show the shared "Clear filters" button beside their filters.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../../resources/js/${path}`, import.meta.url), 'utf8');
const buttons = (path: string) => read(path).match(/<ClearFiltersButton [^\n]*\/>/g) ?? [];

test('the button is hidden while no filter is set', () => {
    assert.match(read('shared/components/clear-filters-button.tsx'), /if \(!active\) return null;/);
});

test('every filtered list of the three modules has the button', () => {
    assert.equal(buttons('modules/employee/pages/index.tsx').length, 1);
    assert.equal(buttons('modules/employee/components/sections-tab.tsx').length, 1);
    assert.equal(buttons('modules/request/pages/index.tsx').length, 1);
    assert.equal(buttons('modules/access/pages/index.tsx').length, 3);
});

test('clearing resets every filter of the list and returns to page 1', () => {
    const clears = (path: string, keys: string[]) =>
        assert.ok(read(path).includes(`list.setParams({ ${[...keys, 'page'].map((k) => `${k}: null`).join(', ')} })`), path);
    clears('modules/employee/pages/index.tsx', ['dept', 'status']);
    clears('modules/employee/components/sections-tab.tsx', ['dept', 'sort']);
    clears('modules/request/pages/index.tsx', ['status', 'type', 'filed_days', 'filed_from', 'filed_to']);
    clears('modules/access/pages/index.tsx', ['license', 'brand']);
});
