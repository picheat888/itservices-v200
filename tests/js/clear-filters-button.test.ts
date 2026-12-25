// Every list page shows the shared "Clear filters" button beside its filters.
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
    clears('modules/employee/components/sections-tab.tsx', ['dept']);
    clears('modules/request/pages/index.tsx', ['status', 'type', 'filed_days', 'filed_from', 'filed_to']);
    clears('modules/access/pages/index.tsx', ['license', 'brand']);
});

test('the other lists use the shared button with their own condition and clear function', () => {
    const uses = (path: string, active: string, onClear: string) =>
        assert.deepEqual(buttons(path), [`<ClearFiltersButton active={${active}} onClear={${onClear}} />`], path);
    uses('modules/ticket/pages/index.tsx', 'activeFilterCount > 0', 'resetFilters');
    uses('modules/asset/pages/index.tsx', 'hasActiveFilters', 'clearFilters');
    uses('modules/contract/pages/index.tsx', 'hasActiveFilters', 'clearFilters');
    uses('modules/stock/pages/index.tsx', 'activeItemFilterCount > 0', 'resetItemFilters');
    uses('modules/permission/components/login-log-tab.tsx', 'hasFilter', 'clearFilters');
    uses('modules/permission/components/audit-log-tab.tsx', 'hasFilter', 'clearFilters');
    uses('modules/permission/components/group-roles-tab.tsx', '!!roleFilter', 'clearFilters');
});

test('the sections tab keeps its department field inside the Filters popover', () => {
    const tab = read('modules/employee/components/sections-tab.tsx');
    const popover = tab.slice(tab.indexOf('<FilterPopover '), tab.indexOf('</FilterPopover>'));
    assert.equal(tab.match(/<SearchableSelect\n/g)?.length, 1);
    assert.equal(popover.match(/<SearchableSelect\n/g)?.length, 1);
});

test('the stock movements and requests tabs keep their filter inside the Filters popover', () => {
    for (const [path, field] of [
        ['modules/stock/pages/tabs/movements-tab.tsx', 'type'],
        ['modules/stock/pages/tabs/requests-tab.tsx', 'status'],
    ]) {
        const tab = read(path);
        const popover = tab.slice(tab.indexOf('<FilterPopover '), tab.indexOf('</FilterPopover>'));
        assert.equal(tab.match(/<SearchableSelect\n/g)?.length, 1, path);
        assert.match(popover, /<SearchableSelect\n/, path);
        assert.deepEqual(buttons(path), [`<ClearFiltersButton active={${field} !== 'all'} onClear={clearFilters} />`], path);
    }
});
