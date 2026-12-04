// Settings → Sound: ▶ turns to moving bars while its sound plays and back when the player says it ended.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playNotificationSound, recipeLengthMs } from '../../resources/js/modules/notification/lib/sound-player.ts';

const section = readFileSync(new URL('../../resources/js/modules/settings/components/sound-section.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../resources/css/app.css', import.meta.url), 'utf8');

test('a synthesised sound lasts until its last note ends plus the echo tail', () => {
    assert.equal(recipeLengthMs('bell'), 1520);
    assert.equal(recipeLengthMs('click'), 500);
    assert.equal(recipeLengthMs('harp'), 1300);
});

test('an unknown recipe key is timed as the chime it falls back to', () => {
    assert.equal(recipeLengthMs('nope'), recipeLengthMs('chime'));
});

test('a sound that cannot play yet reports its end straight away, once', () => {
    let ended = 0;
    playNotificationSound('pluck', () => ended++);
    assert.equal(ended, 1);
});

test('the row shows the bars for the playing key and only the latest ▶ clears them', () => {
    assert.match(section, /playing=\{playing === key\}/);
    assert.match(section, /\{playing \? <SoundBars \/> : <Play /);
    assert.match(section, /playNotificationSound\(key, \(\) => \{\s*if \(playToken\.current === token\) setPlaying\(null\);/);
});

test('the bars hold still under reduced motion', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.sound-bar \{\s*animation: none;/);
});
