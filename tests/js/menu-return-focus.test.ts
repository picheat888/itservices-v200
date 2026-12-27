// Menu return-focus tracker: a dialog may claim the ⋮ button only right after one of its items was picked, and only once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
    claimMenuTrigger,
    markMenuItemPicked,
    rememberMenuTrigger,
    rowFocusTarget,
    rowOpenerOf,
    rowToRefocus,
} from '../../resources/js/shared/lib/menu-return-focus.ts';

const button = (name: string) => ({ name }) as unknown as HTMLElement;

test('nothing to claim until an item is picked', () => {
    rememberMenuTrigger(button('kebab-1'));
    assert.equal(claimMenuTrigger(), null);
});

test('the dialog opened by a picked item gets the button, a second dialog does not', () => {
    const kebab = button('kebab-2');
    rememberMenuTrigger(kebab);
    markMenuItemPicked();
    assert.equal(claimMenuTrigger(), kebab);
    assert.equal(claimMenuTrigger(), null);
});

test('a dialog opening long after the pick is not tied to the menu', (t) => {
    rememberMenuTrigger(button('kebab-3'));
    const now = performance.now();
    t.mock.method(performance, 'now', () => now);
    markMenuItemPicked();
    t.mock.method(performance, 'now', () => now + 5000);
    assert.equal(claimMenuTrigger(), null);
});

test('a deleted row hands focus to the row that took its place', () => {
    assert.equal(rowToRefocus([true, true, true], 1), 1);
});

test('deleting the last row hands focus to the row above', () => {
    assert.equal(rowToRefocus([true, true], 2), 1);
});

test('rows without a menu button are skipped, forward first', () => {
    assert.equal(rowToRefocus([true, false, false, true], 1), 3);
    assert.equal(rowToRefocus([true, false, false], 2), 0);
});

test('skeleton rows or an empty table give nothing to focus yet', () => {
    assert.equal(rowToRefocus([false, false, false], 0), null);
    assert.equal(rowToRefocus([], 0), null);
});

// A detail dialog opened from a table row, or from a button in one of its cells, follows that row if it is deleted
const element = (opts: { clickableRow?: boolean; inCell?: boolean; inDialog?: boolean; menuButton?: HTMLElement | null; cells?: HTMLElement[] }) =>
    ({
        matches: (selector: string) => !!opts.clickableRow && selector.includes('data-row-click'),
        closest: (selector: string) => {
            if (selector.includes('role="dialog"')) return opts.inDialog ? {} : null;
            if (selector.includes('td')) return opts.inCell ? {} : null;
            return null;
        },
        querySelector: () => opts.menuButton ?? null,
        cells: (opts.cells ?? []).map((control) => ({ querySelector: () => control })),
    }) as unknown as HTMLElement;

test('a focused clickable row or a control in a cell is the opener to follow', () => {
    const row = element({ clickableRow: true });
    assert.deepEqual(rowOpenerOf(row), { el: row, target: 'row' });
    const codeButton = element({ inCell: true });
    assert.deepEqual(rowOpenerOf(codeButton), { el: codeButton, target: 'cell' });
});

test('the page body, a control outside a table, or one inside a dialog is not followed', () => {
    assert.equal(rowOpenerOf(null), null);
    assert.equal(rowOpenerOf(element({})), null);
    assert.equal(rowOpenerOf(element({ clickableRow: true, inDialog: true })), null);
    assert.equal(rowOpenerOf(element({ inCell: true, inDialog: true })), null);
});

test('a row opener hands focus to the clickable row at that place, skipping rows that do not open', () => {
    const next = element({ clickableRow: true });
    assert.equal(rowFocusTarget(next, { target: 'row' }), next);
    assert.equal(rowFocusTarget(element({}), { target: 'row' }), null);
});

test('a cell opener hands focus to the control in the same cell of the row at that place', () => {
    const code = button('code-0504');
    const kebab = button('kebab-0504');
    const next = element({ cells: [button('checkbox'), code, kebab] });
    assert.equal(rowFocusTarget(next, { target: 'cell', cell: 1 }), code);
    assert.equal(rowFocusTarget(next, { target: 'cell', cell: 7 }), null);
    assert.equal(rowFocusTarget(next, { target: 'cell' }), null);
});

test('a menu opener still hands focus to the menu button of the row at that place', () => {
    const kebab = button('kebab-4');
    assert.equal(rowFocusTarget(element({ menuButton: kebab }), { target: 'menu' }), kebab);
    assert.equal(rowFocusTarget(element({}), { target: 'menu' }), null);
});

test('a dialog opened from a row gives focus back to it, or follows it, only when no caller places focus itself', () => {
    const hook = readFileSync(join(import.meta.dirname, '../../resources/js/shared/hooks/use-menu-return-focus.ts'), 'utf8');
    assert.match(hook, /const opener = returnTo\.current \? null : rowOpenerOf\(active\);/);
    assert.match(hook, /noteOpener\(document\.activeElement\)/);
    assert.match(hook, /rowSpotOf\(opener\.el, opener\.target\)/);
    assert.match(hook, /if \(opener && rowSpot && !event\.defaultPrevented\) \{\s+followRowOnRemoval\(opener, rowSpot\);/);
    // Radix returns focus to a Dialog.Trigger only, so the row gets it back here, never taken from where it went since
    assert.match(hook, /if \(opener\.isConnected && focusIsNowhere\(event\)\) \{\s+event\.preventDefault\(\);\s+focusBack\(opener\);/);
    // The stock request chain passes its own origin and keeps the menu-button rule
    const stock = readFileSync(join(import.meta.dirname, '../../resources/js/modules/stock/pages/tabs/requests-tab.tsx'), 'utf8');
    assert.match(stock, /originSpotRef\.current = rowSpotOf\(from\);/);
});

test('a dialog whose first field has autoFocus still knows what opened it', () => {
    const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');
    const hook = read('shared/hooks/use-menu-return-focus.ts');
    // Read before autoFocus runs (a layout-phase step), passed on only when focus has moved
    assert.match(hook, /useInsertionEffect\(\(\) => \{\s+opener\.current = document\.activeElement;/);
    assert.match(hook, /if \(document\.activeElement !== opener\.current\) onAutoFocused\(opener\.current\)/);
    for (const rel of ['shared/ui/dialog.tsx', 'shared/ui/sheet.tsx']) {
        assert.match(read(rel), /<OpenerNote onAutoFocused=\{handleAutoFocused\} \/>/, rel);
    }
});

test('recalling an asset someone holds is not drawn as a delete', () => {
    const src = readFileSync(join(import.meta.dirname, '../../resources/js/modules/asset/components/asset-detail-drawer.tsx'), 'utf8');
    assert.match(src, /icon: force \? RotateCcw : undefined/);
});

test('a dialog opened over another gives focus back to the button pressed there, or to that dialog', () => {
    const hook = readFileSync(new URL('../../resources/js/shared/hooks/use-menu-return-focus.ts', import.meta.url), 'utf8');
    assert.match(hook, /focusBack\(pressed && under\.contains\(pressed\) \? pressed : under\)/);
});

test('clicking an asset row focuses its code button first, so closing the detail has somewhere to return to', () => {
    const page = readFileSync(new URL('../../resources/js/modules/asset/pages/index.tsx', import.meta.url), 'utf8');
    assert.match(page, /onClick=\{\(e\) => openAssetFromRow\(e\.currentTarget, a\)\}\s+data-row-click=""/);
    assert.match(page, /row\.querySelector<HTMLElement>\('\[data-row-opener\]'\)\?\.focus\(\{ preventScroll: true \}\);\s+openAsset\(asset\);/);
    assert.match(page, /<button\s+type="button"\s+data-row-opener=""/);
});
