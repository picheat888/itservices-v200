// Jumping to a month or year from a calendar's title: which month opens, and that both calendars share it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { firstMonthFor, monthIndex, yearPageOf } from '../../resources/js/shared/lib/calendar-zoom.ts';

const at = (year: number, month: number) => year * 12 + month - 1;
const shown = (date: Date) => [date.getFullYear(), date.getMonth() + 1];
const read = (file: string) => readFileSync(join(import.meta.dirname, '../../resources/js/shared/ui', file), 'utf8');

test('the picked month opens on the side whose title was pressed', () => {
    assert.deepEqual(shown(firstMonthFor(at(2020, 1), 0, 2)), [2020, 1]);
    assert.deepEqual(shown(firstMonthFor(at(2020, 1), 1, 2)), [2019, 12]);
    assert.deepEqual(shown(firstMonthFor(at(2020, 1), 0, 1)), [2020, 1]);
});

test('the months shown stay inside the last and first day allowed', () => {
    const max = new Date(2026, 11, 29);
    assert.deepEqual(shown(firstMonthFor(at(2026, 12), 0, 2, undefined, max)), [2026, 11]);
    assert.deepEqual(shown(firstMonthFor(at(2026, 12), 0, 1, undefined, max)), [2026, 12]);
    assert.deepEqual(shown(firstMonthFor(at(2020, 1), 0, 1, new Date(2024, 4, 9))), [2024, 5]);
});

test('a page of years starts on its decade', () => {
    assert.equal(yearPageOf(2026), 2020);
    assert.equal(yearPageOf(2030), 2030);
    assert.equal(monthIndex(new Date(2026, 0, 31)), at(2026, 1));
});

test('both calendars use the shared picker, whose parts keep one identity', () => {
    for (const file of ['calendar.tsx', 'date-range-input.tsx']) {
        assert.match(read(file), /<ZoomDayPicker/, file);
        assert.doesNotMatch(read(file), /<DayPicker/, file);
    }
    assert.match(read('zoom-day-picker.tsx'), /\nconst COMPONENTS = /);
});
