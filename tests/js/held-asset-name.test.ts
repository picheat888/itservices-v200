// The brand and model shown for an asset an employee holds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { heldAssetName } from '../../resources/js/modules/employee/lib/held-assets.ts';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules', file), 'utf8');
const asset = (brand: string | null, model: string | null) => ({ brand, model, asset_code: 'IT-0001' });

test('the brand comes before the model', () => {
    assert.deepEqual(heldAssetName(asset('Logitech', 'M650')), { brand: 'Logitech', model: 'M650', full: 'Logitech M650' });
});

test('a model that already starts with its brand does not repeat it', () => {
    assert.equal(heldAssetName(asset('HP', 'HP 125 Mouse')).full, 'HP 125 Mouse');
    assert.equal(heldAssetName(asset('HP', 'HPE Aruba')).full, 'HP HPE Aruba');
});

test('a missing brand or model still names the asset', () => {
    assert.equal(heldAssetName(asset(null, 'M650')).full, 'M650');
    assert.equal(heldAssetName(asset('Dell', null)).full, 'Dell IT-0001');
    assert.equal(heldAssetName(asset(null, null)).full, 'IT-0001');
});

test('the assets tab and the resign dialog both show the brand, and the tab sorts by the shown name', () => {
    for (const file of ['employee/components/employee-panes.tsx', 'employee/components/resign-modal.tsx'])
        assert.match(read(file), /\{name\.brand && /, file);
    assert.match(read('employee/components/employee-panes.tsx'), /device: \(a\) => heldAssetName\(a\)\.full/);
});

test('My Profile names both its waiting and held assets with the brand', () => {
    const tab = read('profile/components/my-assets-tab.tsx');
    assert.match(tab, /\{name\.brand && /);
    assert.equal(tab.match(/<DeviceName asset=\{a\}/g)?.length, 2);
});
