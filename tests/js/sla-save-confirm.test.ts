// Saving SLA rules or holidays asks first, as leaving unsaved edits does: the change reaches open cases only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { settings as en } from '../../resources/js/lang/en/settings.ts';
import { settings as th } from '../../resources/js/lang/th/settings.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

test('the confirm says which cases the change reaches, in both languages', () => {
    assert.equal(th.set_sla_confirm_title, 'บันทึกเกณฑ์ SLA ใหม่?');
    assert.equal(th.set_sla_confirm_text, 'เกณฑ์ใหม่ใช้กับเคสที่ยังเปิดอยู่ เคสที่ปิดแล้วและการรับเคสที่เกิดขึ้นแล้ว ยังวัดด้วยเกณฑ์เดิม');
    assert.equal(en.set_sla_confirm_title, 'Save the new SLA rules?');
    assert.equal(
        en.set_sla_confirm_text,
        'The new rules apply to cases still open. Closed cases, and takes that already happened, keep the rules they were measured by.',
    );
    assert.equal(th.set_hol_confirm_title, 'บันทึกวันหยุดปี {year}?');
    assert.equal(en.set_hol_confirm_title, 'Save the {year} holidays?');
});

test('the SLA tab asks before a save that moves deadlines, and not for the goal alone', () => {
    const tab = read('modules/settings/components/tickets-sla-tab.tsx');
    assert.match(tab, /const movesDeadlines = changeCount - \(goal !== base\.goal \? 1 : 0\) > 0;/);
    assert.match(
        tab,
        /if \(\s*movesDeadlines &&\s*!\(await confirm\(\{ variant: 'warn', title: t\('set_sla_confirm_title'\), description: t\('set_sla_confirm_text'\), confirmText: t\('save'\) \}\)\)\s*\)\s*return;\s*update\.mutate\(/,
    );
});

test('the holiday editor asks before saving a year', () => {
    const dialog = read('modules/settings/components/sla-holiday-editor-dialog.tsx');
    assert.match(
        dialog,
        /if \(\s*!\(await confirm\(\{\s*variant: 'warn',\s*title: fillText\(t\('set_hol_confirm_title'\), \{ year: yearText \}\),\s*description: t\('set_sla_confirm_text'\),\s*confirmText: t\('save'\),\s*\}\)\)\s*\)\s*return;\s*save\.mutate\(/,
    );
});
