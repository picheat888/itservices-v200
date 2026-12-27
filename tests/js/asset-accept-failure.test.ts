// Accepts that fail: the toast says how many and why, and names the assets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asset as en } from '../../resources/js/lang/en/asset.ts';
import { asset as th } from '../../resources/js/lang/th/asset.ts';
import { acceptFailureToasts } from '../../resources/js/modules/asset/lib/accept-failure.ts';

const read = (path: string) => readFileSync(new URL(`../../resources/js/${path}`, import.meta.url), 'utf8');
const words = (dict: Record<string, string>) => (key: string) => dict[key] ?? key;
const failure = (n: number, status?: number) => ({
    asset: { model: `Model ${n}`, serial: `S${n}`, asset_code: `A${n}` },
    error: status === undefined ? { config: {} } : { response: { status } },
});

test('a recalled asset is named by model and serial', () => {
    assert.deepEqual(acceptFailureToasts([failure(1, 403)], words(th), String), [
        { title: 'รับมอบไม่ได้ 1 รายการ', message: 'IT ยกเลิกหรือเรียกคืนไปแล้ว\nModel 1 (S1)' },
    ]);
    assert.deepEqual(acceptFailureToasts([failure(1, 403)], words(en), String), [
        { title: "Couldn't accept 1 asset", message: 'IT cancelled or recalled it.\nModel 1 (S1)' },
    ]);
});

test('several share one toast, three names and the count of the rest', () => {
    const [toast, ...others] = acceptFailureToasts(
        [1, 2, 3, 4, 5].map((n) => failure(n, 403)),
        words(en),
        String,
    );
    assert.equal(others.length, 0);
    assert.equal(toast.title, "Couldn't accept 5 assets");
    assert.equal(toast.message, 'IT cancelled or recalled them.\nModel 1 (S1)\nModel 2 (S2)\nModel 3 (S3)\nand 2 more');
});

test('exactly three names leave no "more" line', () => {
    const [toast] = acceptFailureToasts(
        [1, 2, 3].map((n) => failure(n, 403)),
        words(th),
        String,
    );
    assert.doesNotMatch(toast.message, /และอีก/);
});

test('each reason has its own toast: recalled, already settled, worth another try', () => {
    const toasts = acceptFailureToasts([failure(1), failure(2, 422), failure(3, 403), failure(4, 500)], words(th), String);
    assert.deepEqual(
        toasts.map(({ title, message }) => [title, message]),
        [
            ['รับมอบไม่ได้ 1 รายการ', 'IT ยกเลิกหรือเรียกคืนไปแล้ว\nModel 3 (S3)'],
            ['รับมอบไม่ได้ 1 รายการ', `${th.asset_refusal_accept_not_pending}\nModel 2 (S2)`],
            ['รับมอบไม่สำเร็จ 2 รายการ', 'ลองใหม่อีกครั้ง\nModel 1 (S1)\nModel 4 (S4)'],
        ],
    );
});

test('no model shows the asset code alone, no serial shows the code in brackets', () => {
    const named = (asset: { model: string | null; serial: string | null; asset_code: string }) =>
        acceptFailureToasts([{ asset, error: { response: { status: 403 } } }], words(en), String)[0].message.split('\n')[1];
    assert.equal(named({ model: null, serial: 'S1', asset_code: 'A1' }), 'A1');
    assert.equal(named({ model: 'Dell', serial: null, asset_code: 'A1' }), 'Dell (A1)');
});

test('nothing failed, nothing said', () => {
    assert.deepEqual(acceptFailureToasts([], words(th), String), []);
});

test('accept all closes its window at once and reports the failures together', () => {
    const tab = read('modules/profile/components/my-assets-tab.tsx');
    const acceptAll = tab.slice(tab.indexOf('const acceptAssets'), tab.indexOf('const typeLabel'));
    assert.doesNotMatch(acceptAll, /action:/);
    assert.match(acceptAll, /if \(confirmed\) await acceptAssets\(/);
    assert.match(acceptAll, /reportAcceptFailures\(/);
    assert.match(read('app/layout/toaster.tsx'), /whitespace-pre-line/);
});

test('one row retried while a batch runs leaves the count of the batch alone', () => {
    const tab = readFileSync(new URL('../../resources/js/modules/profile/components/my-assets-tab.tsx', import.meta.url), 'utf8');
    assert.match(tab, /const countOne = \(\) => isBatch && setProgress/);
    assert.match(tab, /if \(isBatch\) setProgress\(null\);/);
});
