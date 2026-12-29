// The typeable date field: what counts as a date, and that refused text never leaves the old date in the form.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bindDateFormat, DATE_FORMATS } from '../../resources/js/shared/lib/datetime.ts';
import { readTypedDate } from '../../resources/js/shared/lib/typed-date.ts';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../../resources/js', file), 'utf8');

test('common ways of writing one day read as that day', () => {
    const ways = [
        '5/3/2569',
        '05-03-2569',
        '5.3.2026',
        '5 3 2569',
        '05032569',
        '20260305',
        '2026-03-05',
        '2569/3/5',
        '5 มี.ค. 2569',
        '5 มีนาคม 2569',
        '5 Mar 2026',
        '5 march 2026',
        '๕/๓/๒๕๖๙',
        '  5/3/2569 ',
    ];
    for (const typed of ways) assert.deepEqual(readTypedDate(typed), { iso: '2026-03-05' }, typed);
});

test('every system date format reads back as the date it shows', () => {
    for (const format of DATE_FORMATS) {
        for (const era of ['ce', 'be']) {
            for (const lang of ['th', 'en']) {
                for (let month = 1; month <= 12; month++) {
                    const iso = `2026-${String(month).padStart(2, '0')}-07`;
                    const shown = bindDateFormat({ format, era }, lang).date(iso);
                    assert.deepEqual(readTypedDate(shown), { iso }, shown);
                }
            }
        }
    }
});

test('blank text is no date', () => {
    assert.deepEqual(readTypedDate('  '), { iso: '' });
});

test('text that is not a date says why', () => {
    const problems: [string, string][] = [
        ['5/3', 'year'],
        ['5/3/69', 'year'],
        ['5/3/0026', 'year'],
        ['31/02/2569', 'missing'],
        ['29/2/2569', 'missing'],
        ['3/25/2026', 'missing'],
        ['0/3/2569', 'missing'],
        ['abc', 'format'],
        ['5 foo 2569', 'format'],
        ['5032569', 'format'],
    ];
    for (const [typed, problem] of problems) assert.deepEqual(readTypedDate(typed), { problem }, typed);
    assert.deepEqual(readTypedDate('29/2/2567'), { iso: '2024-02-29' });
});

test('a day outside min and max is refused, the edges are not', () => {
    const inYear = (typed: string) => readTypedDate(typed, '2026-01-01', '2026-12-31');
    assert.deepEqual(inYear('31/12/2568'), { problem: 'range' });
    assert.deepEqual(inYear('1/1/2569'), { iso: '2026-01-01' });
    assert.deepEqual(inYear('31/12/2569'), { iso: '2026-12-31' });
    assert.deepEqual(inYear('1/1/2570'), { problem: 'range' });
});

test('refused text empties the form value and its message wins over the form error', () => {
    const input = read('shared/ui/date-input.tsx');
    assert.match(input, /if \(value\) onChange\(''\);\s*report\(problemText\(/);
    assert.match(input, /onBlur=\{commitDraft\}/);
    assert.match(read('shared/components/field.tsx'), /const error = problem \|\| formError;/);
});

test('picking the chosen day again keeps it', () => {
    assert.match(read('shared/ui/calendar.tsx'), /mode: 'single',\s*required: true,/);
});

test('both calendars open on a day and have a name', () => {
    for (const file of ['shared/ui/date-input.tsx', 'shared/ui/date-range-input.tsx']) {
        const popover = /<PopoverContent[\s\S]*?>\s*</.exec(read(file))![0];
        assert.match(popover, /aria-label=\{/, file);
        assert.match(popover, /onOpenAutoFocus=\{focusCalendarDay\}/, file);
    }
});

test('emptying refused text in an import cell empties the row too', () => {
    for (const module of ['asset', 'employee']) {
        assert.match(read(`modules/${module}/components/import/import-check-table.tsx`), /onProblem=\{\(_, text\) => onEdit\(/, module);
    }
});

test('a holiday whose typed date is refused keeps its place in the list', () => {
    const editor = read('modules/settings/components/sla-holiday-editor-dialog.tsx');
    assert.match(editor, /date: r\.date \|\| dateProblems\[r\.key\]\?\.place \|\| ''/);
});

test('clearing the report filters drops refused text', () => {
    assert.match(read('modules/report/components/tabular-filter-bar.tsx'), /<DateInput\s+key=\{resets\}/);
});

test('Enter after typing takes the date and does not reach the form, which would submit the old one', () => {
    assert.match(
        read('shared/ui/date-input.tsx'),
        /event\.preventDefault\(\);[\s\S]{0,120}?event\.stopPropagation\(\);[\s\S]{0,80}?commitDraft\(\);/,
    );
});

test('Escape in the date or time picker does not reach the dialog behind it', () => {
    assert.match(
        read('shared/hooks/use-close-on-escape.ts'),
        /'Escape'\) return;\s*event\.stopPropagation\(\);[\s\S]*?window\.addEventListener\('keydown', onKey, true\)/,
    );
    for (const file of ['shared/ui/date-input.tsx', 'shared/ui/time-input.tsx']) {
        assert.match(read(file), /useCloseOnEscape\(open, close\);/, file);
    }
});
