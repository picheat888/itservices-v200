// Detail dialogs keep the title on a line of its own: the code chip and badges sit on the line under it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

for (const rel of [
    'modules/stock/components/stock-item-detail-modal.tsx',
    'modules/contract/components/contract-detail-drawer.tsx',
    'modules/asset/components/asset-detail-drawer.tsx',
    'modules/asset/components/contract-peek-dialog.tsx',
    'modules/request/components/request-detail-dialog.tsx',
]) {
    test(`${rel} puts its code and badges under the title`, () => {
        const src = read(rel);
        const header = src.slice(src.indexOf('<FocusDialogHeader'), src.indexOf('headerRight={'));
        assert.match(header, /\n\s+badgesBelow\n/);
        assert.match(header, /\n\s+code=\{/);
    });
}

test('the shared header draws the code and badges once, in the title row or under it, and still names the record to a screen reader', () => {
    const src = read('shared/components/dialog-header.tsx');
    const title = src.slice(src.indexOf('<DialogTitle'), src.indexOf('</DialogTitle>'));
    assert.match(title, /badgesBelow \? code && <span className="sr-only">/);
    assert.match(src.slice(src.indexOf('</DialogTitle>')), /badgesBelow && badges/);
});
