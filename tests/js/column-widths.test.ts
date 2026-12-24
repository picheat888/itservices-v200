// Dragged column widths: their limits, and what comes back from a damaged or blocked browser storage.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { clampWidth, glideWidths, readWidths, saveWidths } from '../../resources/js/shared/lib/column-widths.ts';

const useStorage = (storage: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
const holding = (text: string | null) => useStorage({ getItem: () => text, setItem: () => {} });
afterEach(() => useStorage(undefined));

test('a width stays between its limits', () => {
    assert.deepEqual([clampWidth(10), clampWidth(9999), clampWidth(NaN), clampWidth(200.4), clampWidth(80, 110)], [72, 2400, 72, 200, 110]);
});

test('saved widths come back under the table name', () => {
    const saved = new Map<string, string>();
    useStorage({ getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
    saveWidths('stock-items', { name: 300 });
    assert.deepEqual([...saved.keys()], ['table.stock-items.widths']);
    assert.deepEqual(readWidths('stock-items'), { name: 300 });
    assert.deepEqual(readWidths('other'), {});
});

test('damaged values are left out', () => {
    for (const text of [null, '', '{bad', 'null', '[1]', '"x"']) {
        holding(text);
        assert.deepEqual(readWidths('t'), {}, String(text));
    }
    holding('{"a":"200","b":null,"c":150}');
    assert.deepEqual(readWidths('t'), { c: 150 });
});

test('blocked storage gives no widths and does not throw', () => {
    const blocked = () => {
        throw new Error('blocked');
    };
    useStorage({ getItem: blocked, setItem: blocked });
    assert.deepEqual(readWidths('t'), {});
    assert.doesNotThrow(() => saveWidths('t', { a: 100 }));
});

test('a glide starts at the dragged widths, eases, and ends at the columns own widths', () => {
    const from = { sku: 200, name: 300 };
    const own = { sku: 100, name: 700 };
    assert.deepEqual(glideWidths(from, own, 0), from);
    assert.deepEqual(glideWidths(from, own, 0.5), { sku: 112.5, name: 650 });
    assert.deepEqual(glideWidths(from, own, 1), own);
});
