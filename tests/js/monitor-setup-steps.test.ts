// Settings, Monitor tab: the three setup steps show their titles only, with no hint line under each.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../../resources/js/${path}`, import.meta.url), 'utf8');

test('each setup step is a title with no hint under it', () => {
    const section = read('modules/settings/components/monitor-section.tsx');
    for (const step of [1, 2, 3]) assert.match(section, new RegExp(`set_monitor_step${step}_title`));
    assert.doesNotMatch(section, /set_monitor_step\d_hint/);
    assert.doesNotMatch(section, /step\.hint/);
});

test('the hint words are gone from both languages', () => {
    for (const lang of ['th', 'en']) assert.doesNotMatch(read(`lang/${lang}/settings.ts`), /set_monitor_step\d_hint/, lang);
});
