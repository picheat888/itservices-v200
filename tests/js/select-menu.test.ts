// SearchableSelect menu: room for the reload status from the start, and no on-screen keyboard on touch screens until the search box is tapped.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
    firstEnabled,
    keyGoesToSearch,
    menuCoords,
    menuMinWidth,
    RELOAD_MENU_MIN_PX,
    searchGetsFocus,
    stepActive,
} from '../../resources/js/shared/lib/select-menu.ts';

test('a reloading list opens at least 288 px wide so the status never widens it', () => {
    assert.equal(RELOAD_MENU_MIN_PX, 288);
    assert.equal(menuMinWidth(240, true), 288);
    assert.equal(menuMinWidth(360, true), 360);
});

test('a plain dropdown keeps the trigger width as its floor', () => {
    assert.equal(menuMinWidth(240, false), 240);
});

test('on a touch screen a short list opens without the keyboard', () => {
    assert.equal(searchGetsFocus({ coarsePointer: true, isAsync: false, optionCount: 8 }), false);
    assert.equal(searchGetsFocus({ coarsePointer: true, isAsync: false, optionCount: 0 }), false);
});

test('on a touch screen a long list also opens without the keyboard', () => {
    assert.equal(searchGetsFocus({ coarsePointer: true, isAsync: false, optionCount: 9 }), false);
});

test('on a touch screen a people picker that searches the server also waits for a tap', () => {
    assert.equal(searchGetsFocus({ coarsePointer: true, isAsync: true, optionCount: 0 }), false);
});

test('with a mouse the search box always gets focus', () => {
    assert.equal(searchGetsFocus({ coarsePointer: false, isAsync: false, optionCount: 2 }), true);
    assert.equal(searchGetsFocus({ coarsePointer: false, isAsync: true, optionCount: 0 }), true);
});

const off = [false, true, false, true];

test('the arrow keys skip rows that cannot be chosen', () => {
    assert.equal(stepActive(off, 0, 1), 2);
    assert.equal(stepActive(off, 2, 1), 0);
    assert.equal(stepActive(off, 2, -1), 0);
    assert.equal(stepActive(off, 0, -1), 2);
});

test('the highlight moves off a row that cannot be chosen', () => {
    assert.equal(firstEnabled(off, 1), 2);
    assert.equal(firstEnabled(off, 3), 0);
    assert.equal(firstEnabled(off, 0), 0);
});

test('a list where nothing can be chosen has no highlight', () => {
    assert.equal(firstEnabled([true, true], 0), -1);
    assert.equal(stepActive([true, true], 0, 1), -1);
    assert.equal(firstEnabled([], 0), -1);
});

const trigger = { left: 300, top: 180, bottom: 220, width: 176 };

test('on a page the menu sits 4 px under the trigger in window coordinates', () => {
    const page = { left: 0, top: 0, bottom: 744 };
    assert.deepEqual(menuCoords(trigger, page, false), { left: 300, width: 176, top: 224, bottom: undefined });
});

test('on a page a menu that opens upward sits 4 px above the trigger', () => {
    const page = { left: 0, top: 0, bottom: 744 };
    assert.deepEqual(menuCoords(trigger, page, true), { left: 300, width: 176, top: undefined, bottom: 568 });
});

test('in a dialog the menu is placed against the dialog box', () => {
    const dialog = { left: 100, top: 50, bottom: 650 };
    assert.deepEqual(menuCoords(trigger, dialog, false), { left: 200, width: 176, top: 174, bottom: undefined });
    assert.deepEqual(menuCoords(trigger, dialog, true), { left: 200, width: 176, top: undefined, bottom: 474 });
});

test('with no row active yet, down starts at the first and up at the last', () => {
    assert.equal(stepActive([false, false, false], -1, 1), 0);
    assert.equal(stepActive([false, false, false], -1, -1), 2);
    assert.equal(stepActive([true, false, false], -1, 1), 1);
    assert.equal(stepActive([], -1, 1), -1);
});

test('the row Enter picks is the row that is highlighted, from the first typed letter', () => {
    const src = readFileSync(join(import.meta.dirname, '../../resources/js/shared/components/searchable-select.tsx'), 'utf8');
    assert.match(src, /\n\s+index === activeOption && 'bg-accent',/);
    assert.match(src, /const highlighted = activeOption >= 0 && [^?]+\? filtered\[activeOption\]/);
    assert.match(src, /if \(highlighted\) \{\s*choose\(highlighted\);/);
    assert.match(src, /const from = activeOption >= 0 \? activeOption/);
});

test('a key pressed on the open menu goes to the search box, a shortcut or Tab does not', () => {
    const press = (key: string, mods = {}) => keyGoesToSearch({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods });
    for (const key of ['s', 'ส', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter']) assert.equal(press(key), true, key);
    for (const key of ['Tab', 'Escape', 'Shift', 'PageDown']) assert.equal(press(key), false, key);
    assert.equal(press('c', { ctrlKey: true }), false);
    assert.equal(press('v', { metaKey: true }), false);
});

test('Home and End land on rows that can be chosen', () => {
    assert.equal(firstEnabled([true, false, false], 0), 1);
    assert.equal(stepActive([false, false, true], 0, -1), 1);
});

test('the list has a name and a search says how many rows it found', () => {
    const src = readFileSync(join(import.meta.dirname, '../../resources/js/shared/components/searchable-select.tsx'), 'utf8');
    assert.match(src, /role="listbox"\s+aria-label=/);
    assert.match(src, /role="status" className="sr-only">\s*\{resultStatus\}/);
});

test('Tab takes the highlighted row from the search box, Shift+Tab does not', () => {
    const src = readFileSync(join(import.meta.dirname, '../../resources/js/shared/components/searchable-select.tsx'), 'utf8');
    assert.match(src, /if \(!e\.shiftKey && highlighted && e\.target === searchRef\.current\) \{\s*choose\(highlighted\);/);
    assert.match(src, /const highlighted = activeOption >= 0 && !\(isAsync && loading\)/);
});
