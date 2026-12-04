// "≈ n working days" hint under each close target on the Ticket & SLA tab: singular at 1, plural otherwise, both clocks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settings as en } from '../../resources/js/lang/en/settings.ts';
import { settings as th } from '../../resources/js/lang/th/settings.ts';
import { daysHint, workMinutesPerDay } from '../../resources/js/modules/settings/lib/sla-days-hint.ts';

const tEn = (key: string) => (en as Record<string, string>)[key] ?? key;
const tTh = (key: string) => (th as Record<string, string>)[key] ?? key;

const OFFICE = { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00', break_start: '12:00', break_end: '13:00' };
const LONG_DAY = { days: [1, 2, 3, 4, 5], start: '08:00', end: '19:30', break_start: null, break_end: null };

test('an 08:00–17:00 day with an hour break counts 8 hours', () => {
    assert.equal(workMinutesPerDay(OFFICE), 480);
});

test('one working day reads singular, more reads plural', () => {
    assert.equal(daysHint(8, OFFICE, 'business', tEn), '≈ 1 working day');
    assert.equal(daysHint(9, OFFICE, 'business', tEn), '≈ 1.1 working days');
    assert.equal(daysHint(24, OFFICE, 'business', tEn), '≈ 3 working days');
});

test('a count that rounds to 1 still reads singular', () => {
    // 12 h over an 11.5 h day = 1.04 days, shown as 1
    assert.equal(daysHint(12, LONG_DAY, 'business', tEn), '≈ 1 working day');
});

test('under one working day keeps its own text', () => {
    assert.equal(daysHint(4, OFFICE, 'business', tEn), 'Under 1 working day');
});

test('non-stop targets count 24-hour days, singular at 1', () => {
    assert.equal(daysHint(24, OFFICE, 'calendar', tEn), '≈ 1 day');
    assert.equal(daysHint(36, OFFICE, 'calendar', tEn), '≈ 1.5 days');
    assert.equal(daysHint(48, OFFICE, 'calendar', tEn), '≈ 2 days');
    assert.equal(daysHint(12, OFFICE, 'calendar', tEn), '');
});

test('Thai reads the same at 1 and above', () => {
    assert.equal(daysHint(8, OFFICE, 'business', tTh), '≈ 1 วันทำการ');
    assert.equal(daysHint(24, OFFICE, 'business', tTh), '≈ 3 วันทำการ');
    assert.equal(daysHint(24, OFFICE, 'calendar', tTh), '≈ 1 วัน');
});

test('no hint for an invalid target or an empty working day', () => {
    assert.equal(daysHint(Number.NaN, OFFICE, 'business', tEn), '');
    assert.equal(daysHint(0, OFFICE, 'business', tEn), '');
    assert.equal(daysHint(1.5, OFFICE, 'business', tEn), '');
    assert.equal(daysHint(8, { ...OFFICE, end: '08:00', break_start: null, break_end: null }, 'business', tEn), '');
});
