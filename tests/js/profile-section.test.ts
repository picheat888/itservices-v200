// The profile drawer's `?section=` resolves to a section the user may see, else the profile itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profileSectionFrom } from '../../resources/js/modules/profile/lib/profile-section.ts';
import { PROFILE_SECTIONS } from '../../resources/js/modules/profile/types.ts';

const all = ['profile', 'org', 'assets', 'tickets', 'requests', 'access', 'devices', 'notifications'] as const;

test('a known, allowed section is returned', () => assert.equal(profileSectionFrom('assets', all), 'assets'));
test('unknown falls back to profile', () => assert.equal(profileSectionFrom('foo', all), 'profile'));
test('a section the user may not see falls back to profile', () => assert.equal(profileSectionFrom('assets', ['profile', 'tickets']), 'profile'));
test('absent falls back to profile', () => assert.equal(profileSectionFrom(null, all), 'profile'));
test('the devices section resolves from the full list', () => assert.equal(profileSectionFrom('devices', PROFILE_SECTIONS), 'devices'));
test('devices follows access in the tab order', () => assert.deepEqual(PROFILE_SECTIONS.slice(-3, -1), ['access', 'devices']));
test('the notifications section resolves from the full list', () =>
    assert.equal(profileSectionFrom('notifications', PROFILE_SECTIONS), 'notifications'));
test('notifications is the last tab, after sign-ins', () => assert.deepEqual(PROFILE_SECTIONS.slice(-2), ['devices', 'notifications']));
test('the organization tab follows personal info', () => assert.deepEqual(PROFILE_SECTIONS.slice(0, 2), ['profile', 'org']));
