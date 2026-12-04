// The SLA reports' rules card shows today's settings and says closed cases keep the result of the deadlines they ran under.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { report as en } from '../../resources/js/lang/en/report.ts';
import { report as th } from '../../resources/js/lang/th/report.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

test('the rules card is titled as the current rules in both languages', () => {
    assert.equal(th.rep_rs_rules_title, 'เกณฑ์ SLA ปัจจุบัน');
    assert.equal(en.rep_rs_rules_title, 'Current SLA rules');
});

test('the card says a later change leaves closed cases as they were', () => {
    assert.equal(th.rep_rs_rules_frozen, 'เคสที่ปิดแล้ววัดตามกำหนดเวลาตอนที่เคสยังเปิดอยู่ ถ้าแก้เกณฑ์ภายหลัง ผลของเคสเก่าไม่เปลี่ยน');
    assert.equal(
        en.rep_rs_rules_frozen,
        'Closed cases are measured by the deadlines they had while open, so changing the rules later leaves their result as it was',
    );
});

test('both SLA reports show the line in the note under their rules', () => {
    for (const [file, hint] of [
        ['modules/report/components/manual-sla-cards.tsx', 'rep_ms_rule_hint'],
        ['modules/report/components/request-sla-cards.tsx', 'rep_rs_rule_hint'],
    ]) {
        assert.match(read(file), new RegExp(`<p>\\{t\\('${hint}'\\)\\}</p>\\s*<p>\\{t\\('rep_rs_rules_frozen'\\)\\}</p>`), file);
    }
});
