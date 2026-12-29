// Sideways scrolling of the yearly hiring trend: when it applies and what is hidden on each side.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chartScrolls, scrollEdges } from '../../resources/js/shared/lib/chart-scroll.ts';

const root = join(import.meta.dirname, '../../resources/js');
const read = (file: string) => readFileSync(join(root, file), 'utf8');

test('only a yearly chart with more than 12 columns scrolls', () => {
    assert.equal(chartScrolls('year', 12), false);
    assert.equal(chartScrolls('year', 13), true);
    assert.equal(chartScrolls('year', 37), true);
    assert.equal(chartScrolls('month', 25), false);
    assert.equal(chartScrolls('week', 18), false);
    assert.equal(chartScrolls('year', 0), false);
});

test('at the latest year only older columns are hidden', () => {
    assert.deepEqual(scrollEdges({ scrollLeft: 1225, clientWidth: 625, scrollWidth: 1850 }, 37), { hasOlder: true, isAway: false });
});

test('the way back is offered once half of the last column is out of view', () => {
    assert.equal(scrollEdges({ scrollLeft: 1201, clientWidth: 625, scrollWidth: 1850 }, 37).isAway, false);
    assert.equal(scrollEdges({ scrollLeft: 1199, clientWidth: 625, scrollWidth: 1850 }, 37).isAway, true);
});

test('at the first year nothing older is hidden', () => {
    assert.deepEqual(scrollEdges({ scrollLeft: 0, clientWidth: 625, scrollWidth: 1850 }, 37), { hasOlder: false, isAway: true });
});

test('the hiring trend scrolls, the asset activity chart does not', () => {
    assert.match(read('modules/employee/components/hires-trend-card.tsx'), /<MonthBarChart[\s\S]*?\bscroll=/);
    assert.doesNotMatch(read('modules/asset/components/asset-activity-card.tsx'), /\bscroll=/);
});

test('a range that ended in the past does not promise the current year', () => {
    assert.match(
        read('modules/employee/components/hires-trend-card.tsx'),
        /highlightLast \? 'emp_hires_trend_to_current' : 'emp_hires_trend_to_latest'/,
    );
});
