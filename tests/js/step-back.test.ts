// Closing a URL-held dialog steps Back once: a second close before the first lands must not leave the page.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { stepBackOnce } from '../../resources/js/shared/lib/step-back.ts';

let target: EventTarget;

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
    target = new EventTarget();
});
afterEach(() => {
    mock.timers.tick(1000);
    mock.timers.reset();
});

test('a second close before the first Back lands is ignored', () => {
    let steps = 0;
    stepBackOnce(() => steps++, target);
    stepBackOnce(() => steps++, target);
    assert.equal(steps, 1);
});

test('once the Back has landed the next dialog closes as usual', () => {
    let steps = 0;
    stepBackOnce(() => steps++, target);
    target.dispatchEvent(new Event('popstate'));
    stepBackOnce(() => steps++, target);
    assert.equal(steps, 2);
});

test('a Back that never lands does not block closing for good', () => {
    let steps = 0;
    stepBackOnce(() => steps++, target);
    mock.timers.tick(1000);
    stepBackOnce(() => steps++, target);
    assert.equal(steps, 2);
});

test('no screen steps Back on its own: every navigate(-1) goes through stepBack', () => {
    const root = new URL('../../resources/js/', import.meta.url);
    const direct = readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.tsx?$/.test(file) && readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8').includes('navigate(-1)'))
        .map((file) => file.replaceAll('\\', '/'));
    assert.deepEqual(direct, ['shared/hooks/use-navigation-guard.ts']);
});
