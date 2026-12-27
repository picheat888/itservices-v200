// Serials the Code 128 sticker can hold, and who sees the Lot sticker on a receive.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fitsBarcode } from '../../resources/js/modules/stock/lib/movement-form.ts';

const components = join(dirname(fileURLToPath(import.meta.url)), '../../resources/js/modules/stock/components');
const read = (file: string) => readFileSync(join(components, file), 'utf8');

test('a serial with Thai letters or a long dash does not fit the barcode', () => {
    for (const serial of ['SN-001', 'a/b.c_1 2', ' SN1 ', '']) assert.equal(fitsBarcode(serial), true, serial);
    for (const serial of ['ฟAB', 'A–1', 'SN“1”']) assert.equal(fitsBarcode(serial), false, serial);
});

test('the receive form marks such a serial and blocks saving', () => {
    const form = read('movement-drawer.tsx');
    assert.match(form, /if \(!fitsBarcode\(raw\)\) \{\s*return 'bad-chars';/);
    assert.match(form, /statuses\.every\(\(s\) => s === 'ok'\)/);
});

test('the Lot QR and sticker need the right to view items', () => {
    assert.match(read('lot-card.tsx'), /const printable = offered && can\('stock\.view'\);/);
});

test('a lot number is plain text without the right to view items', () => {
    assert.match(read('lot-link.tsx'), /if \(!can\('stock\.view'\)\) \{\s*return \(\s*<span/);
});
