// The Requests list date filter says what it filters by: a range of submitted dates, counted back from today.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

test('the filter is named as a range and each preset says it is the latest days', () => {
    assert.match(read('lang/th/requests.ts'), /req_filter_filed: 'ช่วงวันที่ยื่น',\s+req_filter_filed_days: '\{n\} วันล่าสุด',/);
    assert.match(read('lang/en/requests.ts'), /req_filter_filed: 'Submitted date range',\s+req_filter_filed_days: 'Last \{n\} days',/);
    assert.match(read('modules/request/components/filed-date-filter.tsx'), /t\('req_filter_filed_days'\)/);
    assert.match(read('modules/request/pages/index.tsx'), /<CalendarDays[^>]*\/>,\s+t\('req_filter_filed'\)/);
});

test('a custom range is one field: the range shows in the select and the calendar button sits in it', () => {
    const src = read('modules/request/components/filed-date-filter.tsx');
    assert.ok(src.includes('triggerLabel={hasRange ? `${fmt.date(value.from)} - ${fmt.date(value.to)}` : undefined}'));
    const trailing = src.slice(src.indexOf('trailing={'));
    assert.ok(trailing.includes('<DateRangeInput') && trailing.includes('<CalendarDays'));
    assert.equal(src.split('<DateRangeInput').length, 2);
});

test('the calendar opens on the filter panel layer, is never covered by it, and keeps its own Escape', () => {
    assert.match(read('shared/components/filter-popover.tsx'), /'fixed z-\[9999\]'/);
    assert.match(
        read('shared/components/filter-popover.tsx'),
        /onPanelKeyDown = [^\n]+\n[^\n]+\n\s+if \(!panelRef\.current\?\.contains\(e\.target as Node\)\) return;/,
    );
    assert.match(read('shared/ui/date-range-input.tsx'), /<PopoverContent align=\{align\} className="z-\[9999\] /);
});
