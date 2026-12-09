// Counts that show as 1 read "1 day" / "1 working hour" / "1 holiday" in the Ticket drawer, the reports and the SLA settings, not "1 days".
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { report as enReport } from '../../resources/js/lang/en/report.ts';
import { settings as enSettings } from '../../resources/js/lang/en/settings.ts';
import { ticket as enTicket } from '../../resources/js/lang/en/ticket.ts';
import { report as thReport } from '../../resources/js/lang/th/report.ts';
import { settings as thSettings } from '../../resources/js/lang/th/settings.ts';
import { ticket as thTicket } from '../../resources/js/lang/th/ticket.ts';
import { countKey, countText } from '../../resources/js/shared/lib/count-key.ts';

const en: Record<string, string> = { ...enReport, ...enTicket, ...enSettings };
const th: Record<string, string> = { ...thReport, ...thTicket, ...thSettings };

/** Keys the page fills itself. */
const PAGE_KEYS = [
    'ticket_sla_target_hours',
    'ticket_sla_target_hours_calendar',
    'ticket_sla_target_days',
    'set_sla_approx_days',
    'set_sla_approx_calendar_days',
    'set_sla_approx_hours',
    'set_sla_per_day',
    'set_hol_count',
    'set_hol_sum',
    'set_hol_days',
    'set_hol_copy',
    'set_hol_changes',
    'set_hol_copied',
    'set_hol_pasted',
    'set_hol_read_ok',
    'set_hol_read_dup',
    'set_hol_read_bad',
    'set_hol_paste_add_n',
    'rep_days_over',
    'rep_days_in',
    'rep_wo_ct_overdue',
    'rep_wo_ct_ending_soon',
    'rep_wo_ct_running',
    'rep_rs_hours_business',
    'rep_rs_hours_calendar',
    'rep_rs_minutes_business',
    'rep_rs_rule_hours_business',
    'rep_rs_rule_hours_calendar',
    'rep_rs_rule_minutes_business',
    'rep_rs_total_row',
    'rep_ms_total_row',
    'rep_wty_next',
    'rep_wty_todo_due',
    'rep_ac_left_days',
    'rep_sl_waiting_days',
    'rep_rqa_wait',
    'rep_rqo_open_n',
    'rep_rqi_wait_days',
    'rep_rqi_avg',
    'rep_rqi_done_avg',
    'rep_rqi_oldest',
    'rep_rqi_jn_late_n',
    'rep_rqi_jn_in',
    'rep_rqi_jn_ago',
    'rep_rqi_rq_done_late',
    'rep_ef_asset_foot',
    'rep_ef_access_foot',
    'rep_ef_info_acct_on_1',
    'rep_ef_last_ago',
    'rep_ef_last_in',
    'rep_ef_pw_ago',
    'rep_eo_starts_in',
    'rep_eo_started_ago',
    'rep_cren_k_soon_foot',
    'rep_cren_k_overdue_foot',
    'rep_cren_alert_days',
    'rep_cren_alert_starts',
    'rep_cren_todo_overdue',
    'rep_cren_vs_before',
    'rep_cren_vs_after',
    'rep_smv_wait_pending_days',
    'rep_smv_wait_approved_days',
    'rep_sva_days_ago',
];

/** Keys whose singular is a different sentence rather than a singular unit. */
const SENTENCE_KEYS = ['set_sla_errors_title'];

/** Tile notes the server sends as label_key + values; summary-strip picks their words. */
const NOTE_KEYS = [
    'rep_n_wty_nearest',
    'rep_n_ac_leavers',
    'rep_n_sl_leavers_days',
    'rep_n_rqi_oldest',
    'rep_n_eo_prep_started_next',
    'rep_n_eo_prep_next',
];

function filesUnder(dir: string, ext: RegExp): string[] {
    return readdirSync(dir).flatMap((name: string) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? filesUnder(path, ext) : ext.test(name) ? [path] : [];
    });
}

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sources = filesUnder(join(root, 'resources/js/modules'), /\.tsx?$/).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

test('countKey takes the _one key only when the count shows as exactly 1', () => {
    assert.equal(countKey('k', '1'), 'k_one');
    assert.equal(countKey('k', '0'), 'k');
    assert.equal(countKey('k', '2'), 'k');
    assert.equal(countKey('k', '1.5'), 'k');
    assert.equal(countKey('k', '1.0'), 'k');
    assert.equal(countKey('k', '11'), 'k');
});

test('countText fills the placeholder with the shown count in singular or plural words', () => {
    const t = (key: string) => ({ w: 'Waiting {n} days', w_one: 'Waiting {n} day', e: 'Ends in {d} days', e_one: 'Ends in {d} day' })[key] ?? key;
    assert.equal(countText(t, 'w', '1'), 'Waiting 1 day');
    assert.equal(countText(t, 'w', '3'), 'Waiting 3 days');
    assert.equal(countText(t, 'e', '1', '{d}'), 'Ends in 1 day');
});

test('every key has EN singular words and TH the same text', () => {
    for (const key of [...PAGE_KEYS, ...NOTE_KEYS]) {
        const one = en[`${key}_one`];
        assert.ok(one, `${key}_one missing in EN`);
        assert.doesNotMatch(one, /\} (working )?(days|hours|hrs|minutes|holidays|changes|lines|types|groups)\b/, `${key}_one still plural`);
        assert.match(one, /\} (working )?(day|hour|hr|minute|min|holiday|change|line|type|group)\b/, `${key}_one has no singular unit`);
        assert.equal(th[`${key}_one`], th[key], `${key}_one TH differs`);
    }
});

test('the SLA error banner asks to fix this one when one thing is wrong', () => {
    assert.equal(en.set_sla_errors_title_one, 'Not saved. Fix this one first');
    assert.equal(th.set_sla_errors_title_one, th.set_sla_errors_title);
});

test('every page use of these keys goes through countKey or countText', () => {
    for (const key of [...PAGE_KEYS, ...SENTENCE_KEYS]) {
        const uses = sources.flatMap(({ path, text }) =>
            [...text.matchAll(new RegExp(`'${key}'`, 'g'))].map((m) => ({ path, before: text.slice(0, m.index).split('\n').slice(-3).join('\n') })),
        );
        assert.ok(uses.length > 0, `${key} is not used`);
        for (const use of uses) assert.match(use.before, /count(Key|Text)\(/, `${key} in ${use.path} skips the singular`);
    }
});

test('server notes with a day count pick their words in one place', () => {
    const strip = readFileSync(join(root, 'resources/js/modules/report/components/summary-strip.tsx'), 'utf8');
    assert.match(strip, /const days = note\.values\?\.days \?\? note\.values\?\.d;/);
    assert.match(strip, /countKey\(note\.label_key,/);
    const php = filesUnder(join(root, 'app/Services/Report'), /\.php$/)
        .map((path) => readFileSync(path, 'utf8'))
        .join('\n');
    for (const key of NOTE_KEYS) {
        const line = php.split('\n').find((l) => l.includes(`'label_key' => '${key}'`) || l.includes(`: '${key}'`));
        assert.ok(line, `${key} not sent by the server`);
        assert.match(line, /'(days|d)' =>/, `${key} sends its day count under another name`);
    }
});

test('an SLA target in hours reads "hrs" in English wherever it shows: reports, the Ticket drawer and the SLA settings', () => {
    const short = {
        rep_rs_hours_business: '{n} working hrs',
        rep_rs_hours_business_one: '{n} working hr',
        rep_rs_hours_calendar: '{n} hrs',
        rep_rs_hours_calendar_one: '{n} hr',
        ticket_sla_target_hours: '{n} working hrs',
        ticket_sla_target_hours_one: '{n} working hr',
        ticket_sla_target_hours_calendar: '{n} hrs, non-stop',
        ticket_sla_target_hours_calendar_one: '{n} hr, non-stop',
        set_sla_approx_hours: '≈ {n} working hrs',
        set_sla_approx_hours_one: '≈ {n} working hr',
    };
    for (const [key, words] of Object.entries(short)) assert.equal(en[key], words, key);
});

test('the SLA rules card spells its targets out, as they sit in sentences; tables and the Ticket drawer keep the short words', () => {
    const full = {
        rep_rs_rule_hours_business: '{n} working hours',
        rep_rs_rule_hours_business_one: '{n} working hour',
        rep_rs_rule_hours_calendar: '{n} hours',
        rep_rs_rule_hours_calendar_one: '{n} hour',
        rep_rs_rule_minutes_business: '{n} working minutes',
        rep_rs_rule_minutes_business_one: '{n} working minute',
    };
    for (const [key, words] of Object.entries(full)) assert.equal(en[key], words, key);
    // Thai is short in both places, as "ชม." reads naturally in a sentence too
    assert.equal(th.rep_rs_rule_hours_business, th.rep_rs_hours_business);
    assert.equal(th.rep_rs_rule_hours_calendar, th.rep_rs_hours_calendar);
    assert.equal(th.rep_rs_rule_minutes_business, th.rep_rs_minutes_business);
    assert.equal(th.ticket_sla_target_hours, '{n} ชม. ทำการ');
    assert.equal(th.ticket_sla_target_hours_calendar, '{n} ชม. (นับต่อเนื่อง)');

    for (const card of ['request-sla-cards.tsx', 'manual-sla-cards.tsx']) {
        const src = readFileSync(join(root, 'resources/js/modules/report/components', card), 'utf8');
        assert.doesNotMatch(src, /'rep_rs_(hours|minutes)_(business|calendar)'/, `${card} rules card uses the short words`);
    }
});

test("the SLA reports' total rows and rules card read short and alike", () => {
    assert.equal(en.rep_rs_total_row, 'Total {n} types');
    assert.equal(en.rep_rs_total_row_one, 'Total {n} type');
    assert.equal(en.rep_ms_total_row, 'Total {n} groups');
    assert.equal(en.rep_ms_total_row_one, 'Total {n} group');
    assert.equal(en.rep_rs_rule_take_desc, 'Within {t} after opening, for every case');
    assert.equal(en.rep_ms_rule_take_desc, 'Within {t} after opening, for every case, as priority is set on taking');
    // A minute target reads as one word in Thai, as วันทำการ does; only the abbreviation ชม. takes a space
    assert.equal(th.rep_rs_minutes_business, '{n} นาทีทำการ');
    assert.equal(th.rep_rs_rule_minutes_business, '{n} นาทีทำการ');
});
