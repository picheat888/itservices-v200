// A report bell is headed "รายงาน <name>" / "<name> report", so the "Others" tab says what the bare report name is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { notification as en } from '../../resources/js/lang/en/notification.ts';
import { report as enReport } from '../../resources/js/lang/en/report.ts';
import { notification as th } from '../../resources/js/lang/th/notification.ts';
import { report as thReport } from '../../resources/js/lang/th/report.ts';
import { isBellKey } from '../../resources/js/sw/bell-keys.ts';

const text = readFileSync(new URL('../../resources/js/modules/notification/lib/notification-text.ts', import.meta.url), 'utf8');

test('the export and schedule bells wrap the report name in the report heading', () => {
    assert.match(
        text,
        /if \(n\.data\.type === 'report_export' \|\| n\.data\.type === 'report_schedule'\) \{\s*const report = t\(`rep_\$\{\(n\.data\.report_key \?\? ''\)\.replace\('\.', '_'\)\}_title`\);\s*return t\('notif_report_title'\)\.replaceAll\('\{report\}', \(\) => report\);/,
    );
});

test('the heading reads รายงาน <name> in Thai and <name> report in English', () => {
    assert.equal(th.notif_report_title, 'รายงาน {report}');
    assert.equal(en.notif_report_title, '{report} report');
    assert.equal(th.notif_report_title.replace('{report}', thReport.rep_requests_overview_title), 'รายงาน ภาพรวมคำขอ');
    assert.equal(th.notif_report_title.replace('{report}', thReport.rep_tickets_backlog_title), 'รายงาน Ticket ค้าง และเกิน SLA');
    assert.equal(en.notif_report_title.replace('{report}', enReport.rep_assets_warranty_expiring_title), 'Warranty expiring report');
});

test('the service worker keeps the heading, so a push reads the same', () => {
    assert.equal(isBellKey('notif_report_title'), true);
});
