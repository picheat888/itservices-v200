// Monitor TV on 16:9 and 16:10 screens: the stage grows to 16:10 and the list and team card gain rows, the pairing gear keeps off
// the screen edge, the "ใหม่" tag survives a long subject, at most three page dots, a gear that always shows, and the pairing hint and retry words.
// The page counter sits in a footer under the list, and people show as soft brand circles like the app's member lists.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { monitor as en } from '../../resources/js/lang/en/monitor.ts';
import { monitor as th } from '../../resources/js/lang/th/monitor.ts';
import {
    dotSlots,
    LIST_BUDGET_PX,
    LIST_FOOTER_PX,
    listPages,
    pageDots,
    pageFills,
    paginateRows,
    TEAM_BUDGET_PX,
    teamRowsShown,
} from '../../resources/js/modules/monitor/lib/monitor-rows.ts';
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
    const board = read('components/monitor-board.tsx');
    assert.match(board, /const listBudget = LIST_BUDGET_PX \+ stageHeight - STAGE_MIN_H;/);
    assert.match(board, /listPages\(board\.rows, listBudget\)/);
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
    assert.match(list, /const \{ start, current, dots \} = dotSlots\(pageIndex, pageCount\);/);
    assert.match(list, /<span className="relative h-8 w-40 shrink-0">/);
});

test('every page dot has a slot: the window, a faded dot at each edge, two hidden dots beyond each edge, and a short row keeps to the right', () => {
    const at = (i: number, n: number) => dotSlots(i, n).dots.map((d) => `${d.page}@${d.slot} ${d.look}`);
    assert.deepEqual(at(1, 2), ['0@3 other', '1@4 current']);
    assert.deepEqual(at(1, 3), ['0@2 other', '1@3 current', '2@4 other']);
    assert.deepEqual(at(0, 9), ['0@1 current', '1@2 other', '2@3 other', '3@4 edge', '4@5 hidden', '5@6 hidden']);
    assert.deepEqual(at(2, 9), ['0@0 edge', '1@1 other', '2@2 current', '3@3 other', '4@4 edge', '5@5 hidden', '6@6 hidden']);
    assert.deepEqual(at(4, 72), [
        '0@-2 hidden',
        '1@-1 hidden',
        '2@0 edge',
        '3@1 other',
        '4@2 current',
        '5@3 other',
        '6@4 edge',
        '7@5 hidden',
        '8@6 hidden',
    ]);
    assert.deepEqual(at(8, 9), ['3@-2 hidden', '4@-1 hidden', '5@0 edge', '6@1 other', '7@2 other', '8@3 current']);
    assert.equal(dotSlots(1, 2).current, 4);
    assert.equal(dotSlots(4, 72).current, 2);
    assert.equal(dotSlots(8, 9).current, 3);
});

test('a dot on screen before or after a page turn or a tapped dot stays mounted through it, so it slides instead of popping', () => {
    const mounted = (i: number, n: number) => new Set(dotSlots(i, n).dots.map((d) => d.page));
    const shown = (i: number, n: number) =>
        dotSlots(i, n)
            .dots.filter((d) => d.look !== 'hidden')
            .map((d) => d.page);
    for (const n of [2, 3, 4, 5, 9, 72]) {
        for (let i = 0; i < n; i++) {
            const targets = [...shown(i, n), ...(i + 1 < n ? [i + 1] : [])];
            for (const j of targets) {
                assert.ok(Math.abs(dotSlots(j, n).start - dotSlots(i, n).start) <= 2, `${n} pages, page ${i + 1} to ${j + 1} is not a far jump`);
                for (const page of [...shown(i, n), ...shown(j, n)]) {
                    assert.ok(mounted(i, n).has(page) && mounted(j, n).has(page), `${n} pages, page ${i + 1} to ${j + 1}: dot ${page + 1}`);
                }
            }
        }
    }
});

test('a far jump, such as the last page back to the first, swaps the dots in place instead of sweeping them across the row', () => {
    assert.equal(dotSlots(8, 9).start, 6);
    assert.equal(dotSlots(0, 9).start, 0);
    assert.equal(dotSlots(1, 3).start, 0);
    const list = read('components/must-see-list.tsx');
    assert.match(list, /const \[shownStart, setShownStart\] = useState\(start\);/);
    assert.match(list, /if \(Math\.abs\(start - shownStart\) > 2\) setDotSet\(\(n\) => n \+ 1\);/);
    assert.match(list, /<Fragment key=\{dotSet\}>/);
    const row = list.slice(list.indexOf('<span className="relative h-8 w-40 shrink-0">'));
    assert.ok(
        row.indexOf('</Fragment>') < row.indexOf('bg-foreground pointer-events-none'),
        'the solid dot sits outside the swapped set, so it still slides',
    );
});

test('the solid dot slides to the new page in 0.3 s and the dot row slides with it; reduced motion jumps', () => {
    const list = read('components/must-see-list.tsx');
    const slotX = list.slice(list.indexOf('const SLOT_X = ['), list.indexOf('];', list.indexOf('const SLOT_X = [')));
    assert.deepEqual(slotX.match(/'[^']+'/g), [
        "'-translate-x-16'",
        "'-translate-x-8'",
        "'translate-x-0'",
        "'translate-x-8'",
        "'translate-x-16'",
        "'translate-x-24'",
        "'translate-x-32'",
        "'translate-x-40'",
        "'translate-x-48'",
    ]);
    assert.match(
        list,
        /'bg-foreground pointer-events-none absolute top-2 left-2 size-4 rounded-full transition-transform duration-300 ease-\(--ease-enter\) motion-reduce:transition-none',\s*SLOT_X\[current \+ 2\]/,
    );
    assert.match(list, /slot=\{SLOT_X\[dot\.slot \+ 2\]\}/);
    const moving = list.match(/'[^']*duration-300 ease-\(--ease-enter\)[^']*'/g) ?? [];
    assert.equal(moving.length, 3, 'the solid dot, the dot buttons and the dot inside each');
    assert.ok(moving.some((cls) => cls.includes('transition-[translate,opacity]')));
    assert.ok(moving.some((cls) => cls.includes('transition-[width,height,border-width,border-color,background-color]')));
    for (const cls of moving) assert.match(cls, /motion-reduce:transition-none/);
    assert.match(list, /aria-hidden=\{look === 'hidden' \|\| undefined\}/);
    assert.match(list, /tabIndex=\{look === 'hidden' \? -1 : undefined\}/);
    assert.match(list, /look === 'hidden' && 'pointer-events-none opacity-0'/);
    assert.doesNotMatch(list, /style=\{/);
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
    assert.match(panel, /<div className="flex min-h-0 flex-1 flex-col gap-5 px-6\.5 pt-4 pb-2\.5">/);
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
    const header = 'flex h-\\[76px\\] shrink-0 items-center border-b-2';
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

test('a list that fits one page uses the whole card; a longer one keeps room for the page footer', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1));
    const casesOn = (page: ReturnType<typeof listPages>[number]) => page.filter((entry) => entry.kind === 'row').length;
    const on1200 = LIST_BUDGET_PX + 1200 - STAGE_MIN_H;
    assert.equal(LIST_FOOTER_PX, 56);
    assert.deepEqual(listPages(rows(7)).map(casesOn), [7]);
    assert.deepEqual(listPages(rows(8)).map(casesOn), [6, 2]);
    assert.deepEqual(listPages(rows(12)).map(casesOn), [6, 6]);
    assert.deepEqual(listPages(rows(8), on1200).map(casesOn), [8]);
    assert.deepEqual(listPages(rows(12), on1200).map(casesOn), [7, 5]);
    assert.deepEqual(listPages([]), []);
});

test('the page counter and dots sit in a footer under the list; the header keeps the title alone', () => {
    const list = read('components/must-see-list.tsx');
    const header = list.slice(list.indexOf('h-[76px]'), list.indexOf("{t('mon_list_title')}"));
    assert.doesNotMatch(header, /mon_page/);
    const footer = list.slice(list.indexOf('mt-auto flex h-14'));
    assert.match(
        list,
        /\{pageCount > 1 && \(\s*<div className="text-muted-foreground mt-auto flex h-14 shrink-0 items-center justify-between border-t px-7 text-\[24px\] font-semibold">/,
    );
    assert.match(footer, /<span className="whitespace-nowrap">\s*\{t\('mon_page'\)/);
    assert.ok(footer.indexOf("t('mon_page')") < footer.indexOf('<PageDot'), 'counter on the left, dots on the right');
    assert.ok(list.indexOf('mt-auto flex h-14') > list.indexOf('<CaseRow'), 'footer comes after the rows');
});

test('the team header keeps the title alone and the "more" line shows the next two people stacked', () => {
    const panel = read('components/team-panel.tsx');
    assert.doesNotMatch(panel, /mon_team_hint/);
    assert.equal('mon_team_hint' in th, false);
    assert.equal('mon_team_hint' in en, false);
    assert.match(panel, /<div className="mt-auto grid grid-cols-\[50px_minmax\(0,1fr\)\] items-center gap-4">/);
    assert.match(panel, /team\.slice\(shown\.length, shown\.length \+ 2\)/);
    assert.match(panel, /className=\{cn\('ring-card size-7 text-\[11px\] ring-2', i > 0 && '-ml-2'\)\}/);
    assert.match(panel, /<p className="text-muted-foreground m-0 text-\[22px\] leading-\[1\.2\] whitespace-nowrap">/);
});

test('people show as soft brand circles with their initials, like the member lists elsewhere in the app', () => {
    const avatar = read('components/monitor-avatar.tsx');
    assert.match(avatar, /bg-\[color-mix\(in_oklch,var\(--brand\)_10%,var\(--card\)\)\]/);
    assert.match(avatar, /text-brand-ink/);
    assert.match(avatar, /person\.initials/);
    assert.match(read('components/team-panel.tsx'), /<MonitorAvatar person=\{member\} className="size-\[50px\] text-\[19px\]" \/>/);
    assert.match(read('components/must-see-list.tsx'), /<MonitorAvatar person=\{row\.assignee\} className="size-\[46px\] text-\[19px\]" \/>/);
    assert.doesNotMatch(read('components/team-panel.tsx'), /bg-muted grid size-\[50px\]/);
    assert.doesNotMatch(read('components/must-see-list.tsx'), /bg-muted grid size-\[46px\]/);
});

test('a full page stretches its rows to the footer; a last page with room for another case keeps them at 84 px', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1));
    const mixed = [...rows(3), ...Array.from({ length: 9 }, (_, i) => ({ ...row(100 + i), group: 'overdue' as const }))];
    const on1200 = LIST_BUDGET_PX + 1200 - STAGE_MIN_H;
    const twelve = listPages(rows(12));
    assert.equal(pageFills(twelve, 0), true);
    assert.equal(pageFills(twelve, 1), true, 'a last page of 6 has no room for a 7th');
    const eight = listPages(rows(8));
    assert.equal(pageFills(eight, 0), true);
    assert.equal(pageFills(eight, 1), false, 'a last page of 2 keeps its rows at 84 px');
    assert.equal(pageFills(listPages(rows(3)), 0), false);
    assert.equal(pageFills(listPages(rows(7)), 0), true, 'one page of 7 fills the card without a footer');
    assert.equal(pageFills(listPages(rows(8), on1200), 0, on1200), true);
    const twoGroups = listPages(mixed);
    assert.equal(twoGroups[0].filter((entry) => entry.kind === 'head').length, 2);
    assert.equal(pageFills(twoGroups, 0), true);
    assert.equal(pageFills([], 0), false);
});

test('the list grows to the footer and its rows share the room on a full page; the last row leaves the divider to the footer', () => {
    const list = read('components/must-see-list.tsx');
    assert.match(list, /cn\('motion-content-in flex min-h-0 flex-col motion-reduce:animate-none', fill && 'flex-1'\)/);
    assert.match(list, /fill \? 'min-h-\[84px\] flex-1 last:border-b-0' : 'h-\[84px\]'/);
    assert.doesNotMatch(list, /grid h-\[84px\] grid-cols/);
    assert.match(read('components/monitor-board.tsx'), /fill=\{pageFills\(pages, shownPage, listBudget\)\}/);
});
