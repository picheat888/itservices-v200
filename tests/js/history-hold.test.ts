// A refused Back puts the reader on the very entry they were on: the entries under it (the list tab) stay in history.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { createHistoryHold, historyIndex } from '../../resources/js/shared/lib/history-hold.ts';

/** A tab's history: go() moves at once and tells the hold, as the page's popstate listener does. */
function tab(at: number, length: number) {
    const history = {
        at,
        get state() {
            return { idx: this.at };
        },
        go(delta: number) {
            const next = this.at + delta;
            if (next < 0 || next >= length) return;
            this.at = next;
            hold.moved();
        },
    };
    const hold = createHistoryHold(history);
    return { history, hold };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

test('a Back over two entries returns to the form, not one entry above where it landed', () => {
    const { history, hold } = tab(0, 3);
    hold.hold(2);
    mock.timers.tick(50);
    assert.equal(history.at, 2);
    assert.equal(hold.holding(), false);
});

test('a second Back while returning still ends on the form', () => {
    const { history, hold } = tab(1, 4);
    hold.hold(2);
    history.at = 0;
    hold.moved();
    mock.timers.tick(50);
    assert.equal(history.at, 2);
});

test('a refused Forward returns too', () => {
    const { history, hold } = tab(3, 4);
    hold.hold(2);
    mock.timers.tick(50);
    assert.equal(history.at, 2);
});

test('the agreed move waits until the form entry is back', () => {
    const { history, hold } = tab(0, 3);
    const ran: number[] = [];
    hold.hold(2);
    hold.whenHome(() => ran.push(history.at));
    assert.deepEqual(ran, []);
    mock.timers.tick(50);
    assert.deepEqual(ran, [2]);
    hold.whenHome(() => ran.push(-1));
    assert.deepEqual(ran, [2, -1]);
});

test('a browser that never moves stops being held', () => {
    const { hold } = tab(0, 1);
    hold.hold(2);
    for (let i = 0; i < 10; i++) mock.timers.tick(1000);
    assert.equal(hold.holding(), false);
});

test('only a router entry has an index', () => {
    assert.equal(historyIndex({ idx: 0 }), 0);
    assert.equal(historyIndex(null), null);
    assert.equal(historyIndex({ key: 'a' }), null);
});

test('a sideways swipe never moves through history', () => {
    const css = readFileSync(new URL('../../resources/css/app.css', import.meta.url), 'utf8');
    assert.match(css, /html,\s*body\s*\{\s*overscroll-behavior-x: none;/);
});
