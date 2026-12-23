// Asset list multi-select: which statuses can be ticked per permission (AST-11), and the status lock across pages (AST-10).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
    allFreeRentals,
    bulkActionFor,
    canTickRow,
    selectionStillValid,
    toggleGroup,
    type BulkPermissions,
} from '../../resources/js/modules/asset/lib/selection.ts';

const none: BulkPermissions = { transfer: false, receive: false, forceRecall: false, edit: false, retire: false, linkContract: false };

test('a ready row can be ticked to write off by a role that may retire but not transfer', () => {
    assert.equal(bulkActionFor('ready', { ...none, retire: true }), 'writeoff');
    assert.equal(bulkActionFor('ready', { ...none, transfer: true, retire: true }), 'transfer');
    assert.equal(bulkActionFor('ready', none), null);
});

test('the other statuses keep their bulk actions', () => {
    assert.equal(bulkActionFor('pending_acceptance', { ...none, forceRecall: true }), 'recall');
    assert.equal(bulkActionFor('common', { ...none, edit: true }), 'relocate');
    assert.equal(bulkActionFor('deployed', { ...none, forceRecall: true }), 'force_recall');
    assert.equal(bulkActionFor('pending_return', { ...none, receive: true }), 'receive');
    assert.equal(
        bulkActionFor('writeoff', { transfer: true, receive: true, forceRecall: true, edit: true, retire: true, linkContract: false }),
        null,
    );
});

test('with the awaiting-contract filter on, an edit-only role can tick every status but written off', () => {
    const link = { ...none, edit: true, linkContract: true };
    assert.equal(bulkActionFor('ready', link), 'link_contract');
    assert.equal(bulkActionFor('pending_return', link), 'link_contract');
    assert.equal(bulkActionFor('deployed', link), 'relocate');
    assert.equal(bulkActionFor('writeoff', link), null);
    assert.equal(bulkActionFor('ready', { ...none, edit: true }), null);
});

test('a row with no action has no tick, even when it matches the locked group', () => {
    const editOnly = { ...none, edit: true };
    const link = { ...editOnly, linkContract: true };
    assert.equal(canTickRow('ready', null, link), true);
    assert.equal(canTickRow('ready', 'ready', link), true);
    assert.equal(canTickRow('ready', 'deployed', link), true);
    assert.equal(canTickRow('ready', 'deployed', editOnly), false);
    // The filter was removed with Ready rows ticked: no blank cell may still tick a Ready row
    assert.equal(canTickRow('ready', 'ready', editOnly), false);
});

test('with the link filter on, a deployed row ticks while the selection is locked to ready', () => {
    const editOnly = { ...none, edit: true };
    assert.equal(canTickRow('deployed', 'ready', { ...editOnly, linkContract: true }), true);
    assert.equal(canTickRow('deployed', 'ready', editOnly), false);
    assert.equal(canTickRow('writeoff', 'ready', { ...editOnly, linkContract: true }), false);
});

test('a selection whose status lost its action is dropped', () => {
    const editOnly = { ...none, edit: true };
    assert.equal(selectionStillValid(null, editOnly), true);
    assert.equal(selectionStillValid('ready', { ...editOnly, linkContract: true }), true);
    assert.equal(selectionStillValid('ready', editOnly), false);
    assert.equal(selectionStillValid('deployed', editOnly), true);
});

test('the link button needs every ticked asset to be a free rental', () => {
    assert.equal(allFreeRentals([1, 2], { 1: true, 2: true }), true);
    assert.equal(allFreeRentals([1, 2], { 1: true, 2: false }), false);
    assert.equal(allFreeRentals([1, 3], { 1: true }), false);
    assert.equal(allFreeRentals([], {}), false);
});

test('unticking a page keeps the lock while rows from another page stay ticked', () => {
    // Rows 1 and 2 ticked on page 1, then page 2's rows 7 and 8 ticked and unticked from the header.
    const ticked = toggleGroup([1, 2], [7, 8], true, 'ready', 'ready');
    assert.deepEqual(ticked, { ids: [1, 2, 7, 8], status: 'ready' });
    assert.deepEqual(toggleGroup(ticked.ids, [7, 8], false, 'ready', 'ready'), { ids: [1, 2], status: 'ready' });
});

test('the lock clears once nothing is ticked, and a first tick takes the group status', () => {
    assert.deepEqual(toggleGroup([7, 8], [7, 8], false, 'ready', 'ready'), { ids: [], status: null });
    assert.deepEqual(toggleGroup([], [3, 4], true, null, 'deployed'), { ids: [3, 4], status: 'deployed' });
});

test('the bulk bar offers a transfer for Ready assets only; a Common one is recalled to store first', () => {
    const page = readFileSync(new URL('../../resources/js/modules/asset/pages/index.tsx', import.meta.url), 'utf8');
    assert.match(page, /\{selectionStatus === 'ready' && canTransfer && \(\s+<Button size="sm" onClick=\{\(\) => setBulkDialog\('transfer'\)\}>/);
    assert.equal(page.split("setBulkDialog('transfer')").length, 2);
});
