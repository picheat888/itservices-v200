// Settings → Sound: how the saved choice reads from the settings payload, when Save turns on, and where the list scrolls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { centredScrollTop, soundChoiceChanged, soundChoiceOf } from '../../resources/js/modules/settings/lib/sound-choice.ts';

test('the saved choice reads the key and the on/off flag', () => {
    assert.deepEqual(soundChoiceOf({ notification_sound: 'pop', notification_sound_enabled: '1' }), { sound: 'pop', enabled: true });
    assert.deepEqual(soundChoiceOf({ notification_sound: 'pluck', notification_sound_enabled: '0' }), { sound: 'pluck', enabled: false });
});

test('Save stays off until the sound or the switch differs from what was saved', () => {
    const saved = { sound: 'pluck', enabled: true };
    assert.equal(soundChoiceChanged({ sound: 'pluck', enabled: true }, saved), false);
    assert.equal(soundChoiceChanged({ sound: 'pop', enabled: true }, saved), true);
    assert.equal(soundChoiceChanged({ sound: 'pluck', enabled: false }, saved), true);
});

test('picking a sound and picking the saved one back leaves nothing to save', () => {
    const saved = { sound: 'chime', enabled: false };
    const draft = { ...saved, sound: 'harp' };
    assert.equal(soundChoiceChanged({ ...draft, sound: 'chime' }, saved), false);
});

test('the list scrolls so the saved sound sits mid-box, never above the top', () => {
    assert.equal(centredScrollTop(0, 38, 195), 0);
    assert.equal(centredScrollTop(76, 38, 195), 0);
    assert.equal(centredScrollTop(380, 38, 195), 302);
    assert.equal(centredScrollTop(684, 44, 225), 594);
});

test('the section scrolls the list once on arrival, before paint, and never moves the page', () => {
    const section = readFileSync(new URL('../../resources/js/modules/settings/components/sound-section.tsx', import.meta.url), 'utf8');
    assert.match(
        section,
        /useLayoutEffect\(\(\) => \{\s*const list = listRef\.current;\s*if \(storedSound === undefined \|\| shownPick\.current \|\| !list\) return;\s*shownPick\.current = true;/,
    );
    // The rows show the saved choice from the first render with data, and an odd stored key can't break the selector
    assert.match(section, /const shown = seeded \? draft : \(stored \?\? draft\);/);
    assert.match(section, /selected=\{shown\.sound === key\}/);
    assert.match(section, /\[data-sound="\$\{CSS\.escape\(storedSound\)\}"\]/);
    assert.match(section, /list\.scrollTop = centredScrollTop\(/);
    assert.match(section, /data-sound=\{soundKey\}/);
    assert.doesNotMatch(section, /scrollIntoView/);
});
