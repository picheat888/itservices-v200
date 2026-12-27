// The transfer, receive, recall, write-off and return forms of one asset: held in ?action=, over the detail.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assetActionParam, canOpenAssetAction, parseAssetAction } from '../../resources/js/modules/asset/lib/asset-action.ts';
import { PAGE_DIALOG_PARAMS } from '../../resources/js/shared/lib/dialog-search.ts';
import { formWatchParams } from '../../resources/js/shared/lib/navigation-guard.ts';

const read = (path: string) => readFileSync(new URL(`../../resources/js/modules/${path}`, import.meta.url), 'utf8');
const ALL = { transfer: true, receive: true, forceRecall: true, retire: true };
const NONE = { transfer: false, receive: false, forceRecall: false, retire: false };
const asset = (status: string, extra = {}) => ({ status, source: 'purchased', owner_employee_id: null, ...extra }) as never;

test('the URL names the form and the asset, and anything else is dropped', () => {
    assert.deepEqual(parseAssetAction(assetActionParam('writeoff', 12)), { kind: 'writeoff', id: 12 });
    for (const bad of [null, '', 'transfer', 'transfer-', 'transfer-0', 'transfer-1x', 'delete-4', '4-transfer'])
        assert.equal(parseAssetAction(bad), null, String(bad));
});

test('a link opens only what the buttons would offer', () => {
    assert.equal(canOpenAssetAction('transfer', asset('ready'), ALL), true);
    assert.equal(canOpenAssetAction('transfer', asset('deployed'), ALL), false);
    assert.equal(canOpenAssetAction('receive', asset('pending_return'), ALL), true);
    assert.equal(canOpenAssetAction('recall', asset('pending_acceptance'), { ...NONE, transfer: true }), true);
    assert.equal(canOpenAssetAction('recall', asset('common'), { ...NONE, transfer: true }), true);
    assert.equal(canOpenAssetAction('recall', asset('deployed', { owner_employee_id: 3 }), { ...NONE, transfer: true }), false);
    assert.equal(canOpenAssetAction('recall', asset('deployed', { owner_employee_id: 3 }), { ...NONE, forceRecall: true }), true);
    assert.equal(canOpenAssetAction('recall', asset('ready'), ALL), false);
    assert.equal(canOpenAssetAction('writeoff', asset('ready'), ALL), true);
    assert.equal(canOpenAssetAction('writeoff', asset('writeoff'), ALL), false);
    assert.equal(canOpenAssetAction('lessor', asset('ready'), ALL), false);
    assert.equal(canOpenAssetAction('lessor', asset('ready', { source: 'rented' }), ALL), true);
    for (const kind of ['transfer', 'writeoff', 'lessor'] as const)
        assert.equal(canOpenAssetAction(kind, asset('ready', { source: 'rented' }), NONE), false);
});

test('the form is a page dialog param that an unsaved form watches', () => {
    assert.ok(PAGE_DIALOG_PARAMS.includes('action'));
    assert.ok(formWatchParams().includes('action'));
});

test('the detail stays open under the five forms', () => {
    const page = read('asset/pages/index.tsx');
    const detail = page.slice(page.indexOf('<AssetDetailDrawer'), page.indexOf('<AssetFormDrawer'));
    for (const kind of ['transfer', 'receive', 'recall', 'writeoff', 'lessor']) assert.ok(detail.includes(`assetAction.open('${kind}', a)`), kind);
    assert.equal(detail.match(/closeAsset\(\)/g)?.length, 1);
});

test('a write-off and a return to the lessor ask before they are sent', () => {
    const sends = { writeoff: 'bulk.mutateAsync', 'return-to-vendor': 'returnToVendor.mutateAsync' };
    for (const [name, send] of Object.entries(sends)) {
        const dialog = read(`asset/components/asset-${name}-dialog.tsx`);
        const submit = dialog.slice(dialog.indexOf('const submit'), dialog.indexOf('return ('));
        const stop = submit.indexOf('if (!confirmed) return;');
        assert.ok(submit.indexOf('await confirm(') > 0 && stop > 0 && stop < submit.indexOf(send), name);
    }
});

test('a written-off asset shows no warehouse in the register', () => {
    const page = read('asset/pages/index.tsx');
    const place = page.slice(page.indexOf('function AssetPlace'), page.indexOf('export default'));
    assert.match(place, /if \(asset\.status === 'writeoff'\) return <span className="text-muted-foreground">—<\/span>;/);
});

test('allowing a special position says nothing is done until the form is saved', () => {
    const modal = read('employee/components/position-modal.tsx');
    const toggle = modal.slice(modal.indexOf('const toggleSpecial'), modal.indexOf('const submit'));
    assert.doesNotMatch(toggle, /action:/);
    assert.match(toggle, /if \(agreed\) setForm/);
});
