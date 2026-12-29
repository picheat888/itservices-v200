// Crop dialog zoom: − / + buttons, slider and wheel ease to the asked zoom in fine steps, within the limits.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { clampZoom, cropAroundPoint, easeZoom, wheelZoom } from '../../resources/js/modules/employee/lib/crop-math.ts';

const dialog = readFileSync(join(import.meta.dirname, '../../resources/js/modules/employee/components/photo-crop-dialog.tsx'), 'utf8');

test('the zoom stays between the smallest and three times it', () => {
    assert.equal(clampZoom(0.2, 0.5), 0.5);
    assert.equal(clampZoom(9, 0.5), 1.5);
    assert.equal(clampZoom(0.8, 0.5), 0.8);
});

test('pressing + then − the same number of times lands exactly on the smallest zoom', () => {
    for (const min of [1, 0.7, 224 / 288, 224 / 300, 224 / 384]) {
        for (let presses = 1; presses <= 20; presses++) {
            let zoom = min;
            for (let i = 0; i < presses; i++) zoom = clampZoom(zoom + 0.1 * min, min);
            if (presses === 20) assert.equal(zoom, min * 3);
            for (let i = 0; i < presses; i++) zoom = clampZoom(zoom - 0.1 * min, min);
            assert.equal(zoom, min);
        }
    }
});

test('easing moves steadily to the target, never past it, and lands on it', () => {
    let zoom = 1;
    let frames = 0;
    while (zoom !== 2 && frames < 100) {
        const next = easeZoom(zoom, 2, 16);
        assert.ok(next > zoom && next <= 2);
        zoom = next;
        frames++;
    }
    assert.equal(zoom, 2);
    assert.ok(frames > 10 && frames < 40);
});

test('one wheel notch zooms about 10%, up is in and down is out', () => {
    const notch = { deltaMode: 0, ctrlKey: false };
    assert.equal(wheelZoom(1, { ...notch, deltaY: -100 }).toFixed(2), '1.11');
    assert.equal(wheelZoom(1, { ...notch, deltaY: 100 }).toFixed(2), '0.90');
    assert.equal(wheelZoom(1, { deltaY: -3, deltaMode: 1, ctrlKey: false }).toFixed(1), '1.1');
    assert.equal(wheelZoom(1, { deltaY: -5, deltaMode: 0, ctrlKey: true }).toFixed(2), '1.05');
});

test('the spot under the pointer stays put while zooming', () => {
    const crop = { x: 12, y: -8 };
    const anchor = { x: 40, y: 25 };
    const next = cropAroundPoint(crop, 1, 1.5, anchor);
    // Picture point under the anchor, before and after
    assert.equal((anchor.x - next.x) / 1.5, (anchor.x - crop.x) / 1);
    assert.equal((anchor.y - next.y) / 1.5, (anchor.y - crop.y) / 1);
    assert.deepEqual(cropAroundPoint({ x: 10, y: 0 }, 1, 2, { x: 0, y: 0 }), { x: 20, y: 0 });
});

test('the − and + are named buttons that stop at the limits', () => {
    assert.match(dialog, /onClick=\{\(\) => zoomBy\(-ZOOM_STEP\)\}[\s\S]*?attachment_zoom_out/);
    assert.match(dialog, /onClick=\{\(\) => zoomBy\(ZOOM_STEP\)\}[\s\S]*?attachment_zoom_in/);
    assert.match(dialog, /disabled=\{target <= minZoom\}/);
    assert.match(dialog, /disabled=\{target >= maxZoom\}/);
});
