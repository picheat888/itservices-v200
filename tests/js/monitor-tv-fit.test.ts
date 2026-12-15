// Monitor TV on 16:9 and 16:10 screens: the stage grows to 16:10 and the list and team card gain rows, the pairing gear keeps off
// the screen edge, the "ใหม่" tag survives a long subject, at most three page dots, a gear that always shows, and the pairing hint and retry words.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { monitor as en } from '../../resources/js/lang/en/monitor.ts';
import { monitor as th } from '../../resources/js/lang/th/monitor.ts';
import { LIST_BUDGET_PX, pageDots, paginateRows, TEAM_BUDGET_PX, teamRowsShown } from '../../resources/js/modules/monitor/lib/monitor-rows.ts';
import { STAGE_MIN_H, stageSize } from '../../resources/js/modules/monitor/lib/monitor-stage.ts';
import { timeSizeClass } from '../../resources/js/modules/monitor/lib/monitor-time.ts';
import type { MonitorRow } from '../../resources/js/modules/monitor/types.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules/monitor', rel), 'utf8');

const row = (id: number): MonitorRow => ({
    id,
    ticket_no: `TK-${id}`,
    subject: 'Printer offline',
    priority: null,
    department: null,
    requester: null,
    group: 'waiting',
    clock: 'response',
    due_at: '2026-01-14T13:00:00+07:00',
    created_at: '2026-01-14T12:00:00+07:00',
    assignee: null,
});

test('a 16:9 screen keeps the 1920×1080 stage at any resolution', () => {
    assert.deepEqual(stageSize(1920, 1080), { height: 1080, scale: 1 });
    assert.deepEqual(stageSize(3840, 2160), { height: 1080, scale: 2 });
});

test('a 16:10 screen gets a 1920×1200 stage that fills it', () => {
    assert.deepEqual(stageSize(1920, 1200), { height: 1200, scale: 1 });
    const small = stageSize(1280, 800);
    assert.equal(small.height, 1200);
    assert.ok(Math.abs(small.scale - 2 / 3) < 1e-9);
});

test('screens outside 16:9 to 16:10 keep the nearest stage and leave bands', () => {
    assert.deepEqual(stageSize(2560, 1080), { height: 1080, scale: 1 });
    const square = stageSize(1024, 768);
    assert.equal(square.height, 1200);
    assert.ok(Math.abs(square.scale - 1024 / 1920) < 1e-9);
});

test('the extra 120 px of a 16:10 stage fits one more case per page', () => {
    const rowsOnFirstPage = (budget: number) =>
        paginateRows(
            Array.from({ length: 12 }, (_, i) => row(i + 1)),
            budget,
        )[0].filter((entry) => entry.kind === 'row').length;
    assert.equal(rowsOnFirstPage(LIST_BUDGET_PX), 7);
    assert.equal(rowsOnFirstPage(LIST_BUDGET_PX + 1200 - STAGE_MIN_H), 8);
});

test('the stage passes its height down and the list pages by it', () => {
    const stage = read('components/monitor-stage.tsx');
    assert.match(stage, /stageSize\(window\.innerWidth, window\.innerHeight\)/);
    assert.match(stage, /<StageHeightContext\.Provider value=\{size\.height\}>/);
    assert.match(read('components/monitor-board.tsx'), /paginateRows\(board\.rows, LIST_BUDGET_PX \+ stageHeight - STAGE_MIN_H\)/);
});

test('the pairing screen keeps its gear off the screen edge, where the board has it', () => {
    const pairing = read('components/pairing-screen.tsx');
    assert.doesNotMatch(pairing, /MonitorMenu className="absolute top-0 right-0"/);
    assert.match(pairing, /MonitorMenu className="absolute top-9 right-10"/);
});

test('the new tag sits beside the cut subject, not inside it', () => {
    const list = read('components/must-see-list.tsx');
    assert.match(list, /<b className="[^"]*\btruncate\b[^"]*">\s*\{row\.subject\}\s*<\/b>/);
    assert.match(list, /<span className="shrink-0 [^"]*">\s*\{t\('mon_new_tag'\)\}/);
});

test('the pairing hint names the Settings page and its Monitor screen section', () => {
    assert.equal(th.mon_pair_hint, 'ให้ผู้ดูแลระบบกรอกรหัสนี้ที่ {place}');
    assert.equal(en.mon_pair_hint, 'Ask an administrator to enter this code in {place}');
    assert.match(
        read('components/pairing-screen.tsx'),
        /t\('mon_pair_hint'\)\.replace\('\{place\}', `\$\{t\('settings'\)\} > \$\{t\('set_monitor'\)\}`\)/,
    );
});

test('words for a retry still under way end with …', () => {
    for (const dict of [th, en]) {
        for (const key of ['mon_connect_retry', 'mon_pair_retry']) assert.ok(dict[key].endsWith('…'), `${key}: ${dict[key]}`);
    }
});

test('page dots show at most three, the window following the current page', () => {
    assert.deepEqual(pageDots(0, 1), { pages: [0], moreBefore: false, moreAfter: false });
    assert.deepEqual(pageDots(1, 3), { pages: [0, 1, 2], moreBefore: false, moreAfter: false });
    assert.deepEqual(pageDots(0, 72), { pages: [0, 1, 2], moreBefore: false, moreAfter: true });
    assert.deepEqual(pageDots(4, 72), { pages: [3, 4, 5], moreBefore: true, moreAfter: true });
    assert.deepEqual(pageDots(71, 72), { pages: [69, 70, 71], moreBefore: true, moreAfter: false });
    assert.deepEqual(pageDots(2, 4), { pages: [1, 2, 3], moreBefore: true, moreAfter: false });
});

test('the list header draws the dot window with a faded dot where more pages hide, and never squeezes', () => {
    const list = read('components/must-see-list.tsx');
    assert.doesNotMatch(list, /Array\.from\(\{ length: pageCount \}/);
    assert.match(list, /pageDots\(pageIndex, pageCount\)/);
    assert.match(list, /page=\{dots\.moreBefore \? dots\.pages\[0\] - 1 : null\}/);
    assert.match(list, /page=\{dots\.moreAfter \? dots\.pages\[dots\.pages\.length - 1\] \+ 1 : null\}/);
    assert.match(list, /if \(page === null\) return <span className="size-8" aria-hidden \/>;/);
});

test('tapping a page dot shows that page and restarts the rotation', async () => {
    const list = read('components/must-see-list.tsx');
    assert.match(list, /<button\s+type="button"\s+onClick=\{\(\) => onPick\(page\)\}/);
    assert.match(list, /aria-label=\{t\('mon_page_go'\)\.replace\('\{n\}', String\(page \+ 1\)\)\}/);
    assert.match(list, /aria-current=\{look === 'current' \? 'page' : undefined\}/);
    const board = read('components/monitor-board.tsx');
    assert.match(board, /onPick=\{pickPage\}/);
    assert.match(board, /\[paused, pages\.length, rotationKey\]/);
    const { monitor: th } = await import('../../resources/js/lang/th/monitor.ts');
    const { monitor: en } = await import('../../resources/js/lang/en/monitor.ts');
    assert.equal(th.mon_page_go, 'ไปหน้า {n}');
    assert.equal(en.mon_page_go, 'Go to page {n}');
});

test('the settings gear always shows, with no idle hiding', () => {
    const menu = read('components/monitor-menu.tsx');
    assert.doesNotMatch(menu, /IDLE_MS|setAwake|opacity-0/);
    assert.match(menu, /aria-label=\{t\('mon_settings'\)\}/);
});

test('the team card fills its space: up to 8 people on 16:9 and 10 on 16:10, the "more" line costing no one', () => {
    const on1200 = TEAM_BUDGET_PX + 1200 - STAGE_MIN_H;
    assert.equal(teamRowsShown(5), 5);
    assert.equal(teamRowsShown(8), 8);
    assert.equal(teamRowsShown(9), 8);
    assert.equal(teamRowsShown(16), 8);
    assert.equal(teamRowsShown(10, on1200), 10);
    assert.equal(teamRowsShown(11, on1200), 10);
    assert.equal(teamRowsShown(16, on1200), 10);
});

test('the team card counts its rows from the stage height', () => {
    const panel = read('components/team-panel.tsx');
    assert.doesNotMatch(panel, /MAX_ROWS/);
    assert.match(panel, /teamRowsShown\(team\.length, TEAM_BUDGET_PX \+ stageHeight - STAGE_MIN_H\)/);
    assert.match(panel, /<div className="flex min-h-0 flex-1 flex-col gap-5 px-6\.5 pt-4 pb-3">/);
    assert.match(panel, /<p className="text-muted-foreground m-0 mt-auto text-\[22px\] leading-\[1\.2\]">/);
});

test('a KPI card keeps its small line on one line, so the cards never grow and push the list or team rows out', () => {
    assert.match(read('components/monitor-kpis.tsx'), /<div className="text-muted-foreground truncate text-\[20px\]">\{tile\.foot\}<\/div>/);
});

test('the case list time column is 250 px; English says "late" and longer times step down in size so each fits', async () => {
    const list = read('components/must-see-list.tsx');
    assert.match(list, /grid-cols-\[250px_140px_minmax\(0,1fr\)_250px\]/);
    assert.match(list, /timeSizeClass\(time\)/);
    assert.match(list, /rowTimeWords\(Date\.parse\(row\.due_at\), now, row\.group === 'overdue', t\)/);
    assert.match(read('components/new-case-popup.tsx'), /dueWords\(Date\.parse\(row\.due_at\), now, t\)/);
    assert.equal(timeSizeClass('เกิน 59 น.'), 'text-[38px]');
    assert.equal(timeSizeClass('59 min late'), 'text-[38px]');
    assert.equal(timeSizeClass('99 d 23 h late'), 'text-[30px]');
    assert.equal(timeSizeClass('เกิน 999 วัน 23 ชม.'), 'text-[30px]');
    assert.equal(timeSizeClass('เหลือ 120 วัน 15 ชม.'), 'text-[26px]');
    const { monitor: en } = await import('../../resources/js/lang/en/monitor.ts');
    assert.equal(en.mon_over, '{t} late');
});

test('a group heading puts its case count on the right', () => {
    assert.match(read('components/must-see-list.tsx'), /<span className="text-muted-foreground ml-auto font-normal">\s*\{t\(entry\.count === 1/);
});

test('both card headers match: 76 px tall with a 2 px divider and no fill; group headings keep their fill', () => {
    const list = read('components/must-see-list.tsx');
    const panel = read('components/team-panel.tsx');
    const header = 'flex h-\\[76px\\] shrink-0 items-center justify-between border-b-2';
    assert.match(list, new RegExp(`<div className="${header} px-7">`));
    assert.match(panel, new RegExp(`<div className="${header} px-6\\.5">`));
    assert.doesNotMatch(list, /dark:bg-muted\/70/);
    assert.match(panel, /<section className="bg-card flex min-h-0 flex-col overflow-hidden rounded-2xl border shadow-sm dark:shadow-none">/);
    assert.match(list, /'bg-muted dark:bg-muted\/40 flex h-10 items-center gap-3 px-7 text-\[21px\] font-semibold'/);
});

test('the cards are named for what they hold: cases to handle and the team workload', () => {
    assert.equal(th.mon_list_title, 'เคสที่ต้องจัดการ');
    assert.equal(en.mon_list_title, 'Cases to handle');
    assert.equal(th.mon_calm_title, 'ไม่มีเคสที่ต้องจัดการ');
    assert.equal(en.mon_calm_title, 'No cases to handle');
    assert.equal(th.mon_team_title, 'ภาระงานของทีม');
    assert.equal(en.mon_team_title, 'Team workload');
});
