// Under each "in time" pill of the two SLA reports: the target that case was measured by, worded per language.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { report as en } from '../../resources/js/lang/en/report.ts';
import { report as th } from '../../resources/js/lang/th/report.ts';
import { slaTargetLine } from '../../resources/js/modules/report/lib/sla-target-line.ts';

const tTh = (key: string) => (th as Record<string, string>)[key] ?? key;
const tEn = (key: string) => (en as Record<string, string>)[key] ?? key;
const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

test('a take target reads in hours when whole, in minutes otherwise', () => {
    assert.equal(slaTargetLine({ minutes: 120 }, tTh, String), 'เป้า 2 ชม. ทำการ');
    assert.equal(slaTargetLine({ minutes: 90 }, tTh, String), 'เป้า 90 นาที ทำการ');
    assert.equal(slaTargetLine({ minutes: 120 }, tEn, String), 'Target 2 working hrs');
    assert.equal(slaTargetLine({ minutes: 60 }, tEn, String), 'Target 1 working hr');
    assert.equal(
        slaTargetLine({ minutes: 1050 }, tEn, (n) => n.toLocaleString('en-US')),
        'Target 1,050 working min',
    );
});

test('a close target says whether it counts working hours or runs non-stop', () => {
    assert.equal(slaTargetLine({ hours: 8, clock: 'business' }, tTh, String), 'เป้า 8 ชม. ทำการ');
    assert.equal(slaTargetLine({ hours: 240, clock: 'calendar' }, tTh, String), 'เป้า 240 ชม.');
    assert.equal(slaTargetLine({ hours: 24, clock: 'business' }, tEn, String), 'Target 24 working hrs');
    assert.equal(slaTargetLine({ hours: 240, clock: 'calendar' }, tEn, String), 'Target 240 hrs');
});

test('no target, no line', () => {
    assert.equal(slaTargetLine(null, tTh, String), null);
    assert.equal(slaTargetLine(undefined, tTh, String), null);
    assert.equal(slaTargetLine({ other: 1 }, tTh, String), null);
});

test('both SLA report pages draw the verdict with its target line from the row', () => {
    for (const page of ['modules/report/pages/tickets-manual-sla.tsx', 'modules/report/pages/tickets-request-sla.tsx']) {
        const src = read(page);
        assert.match(src, /<SlaVerdictCell value=\{row\[key\]\} note=\{row\[`\$\{key\}_note`\]\} \/>/, page);
        assert.doesNotMatch(src, /function SlaPill/, page);
    }
    const cell = read('modules/report/components/sla-verdict-cell.tsx');
    // A second line that never wraps, so a row keeps its height in either language
    assert.match(cell, /text-muted-foreground mt-0\.5 text-\[11px\] whitespace-nowrap/);
});

test('the overview list widens its SLA column per language so the target line never wraps', () => {
    const table = read('modules/report/components/ticket-report-table.tsx');
    assert.match(table, /key: 'sla',\s*header: t\('rep_col_sla'\),\s*(\/\/[^\n]*\n\s*)?width: lang === 'th' \? '140px' : '165px',/);
    assert.match(table, /const target = slaTargetLine\(r\.sla_note, t, \(n\) => formatNumber\(n, lang\)\);/);
    assert.match(table, /\{target && <div className="text-muted-foreground mt-0\.5 text-\[11px\] font-normal whitespace-nowrap">\{target\}<\/div>\}/);
    assert.match(read('modules/report/types.ts'), /sla_note\?: unknown;/);
});

test('the overview list keeps the subject its room however wide the fixed columns grow', () => {
    const table = read('modules/report/components/ticket-report-table.tsx');
    // The table's floor is the fixed widths plus this, worked out per language by DataTable
    assert.match(table, /key: 'subject',\s*header: t\('rep_col_subject'\),\s*minWidth: '17rem',/);
    assert.doesNotMatch(table, /tableClassName="min-w-\[/, 'a fixed table width goes stale when a column widens');
});
