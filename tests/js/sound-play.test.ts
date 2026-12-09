// Settings → Sound: ▶ turns to moving bars while its sound plays and back when the player says it ended.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playNotificationSound, recipeLengthMs } from '../../resources/js/modules/notification/lib/sound-player.ts';

const section = readFileSync(new URL('../../resources/js/modules/settings/components/sound-section.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../resources/css/app.css', import.meta.url), 'utf8');
const player = readFileSync(new URL('../../resources/js/modules/notification/lib/sound-player.ts', import.meta.url), 'utf8');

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

test('the first ▶ after a reload is not paused by the gesture unlock sharing its audio element', () => {
    assert.match(player, /if \(audioPrimed \|\| endFile\) return;/);
    assert.match(player, /if \(!endFile\) audio\?\.pause\(\);/);
});

test('a synthesised sound stops a file still loading or playing, so the file never sounds over it', () => {
    assert.match(
        player,
        /function playRecipe\(key: string, onEnd: \(\) => void\): void \{\s*\/\/[^\n]*\n\s*if \(endFile\) \{\s*endFile\(\);\s*audio\?\.pause\(\);\s*\}/,
    );
});

test('a recorded file is stopped when either guard ends its wait, still loading or still playing, and a throw while starting ends the wait once', () => {
    assert.match(player, /timer = window\.setTimeout\(giveUp, FILE_LOAD_MAX_MS\);/);
    assert.match(player, /const giveUp = \(\) => \{\s*if \(finished\) return;\s*el\.pause\(\);\s*done\(\);/);
    assert.match(player, /void el\.play\(\)\.then\(started, done\);\s*\} catch \{\s*done\(\);\s*\}/);
    // The length cap stops the file too, so it never plays on after the bars or under a synthesised sound
    assert.match(
        player,
        /const started = \(\) => \{\s*if \(finished\) return;\s*window\.clearTimeout\(timer\);\s*timer = window\.setTimeout\(giveUp, FILE_MAX_MS\);/,
    );
});
