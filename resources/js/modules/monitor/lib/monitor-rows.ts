// Monitor TV list helpers: pages that fit the list height, cases new since the last board, popup order. Pure for node tests.
import type { MonitorBoard, MonitorGroup, MonitorRow } from '../types.ts';

export type PageEntry = { kind: 'head'; group: MonitorGroup; count: number } | { kind: 'row'; row: MonitorRow };

/** Height the case list has for rows on the 1080-tall stage; a taller 16:10 stage adds its extra height. */
export const LIST_BUDGET_PX = 634;

/** Splits the ordered rows into pages; a group continued on a new page gets its head again. */
export function paginateRows(rows: MonitorRow[], budgetPx = LIST_BUDGET_PX, groupPx = 40, rowPx = 84): PageEntry[][] {
    const counts = new Map<MonitorGroup, number>();
    rows.forEach((r) => counts.set(r.group, (counts.get(r.group) ?? 0) + 1));

    const pages: PageEntry[][] = [];
    let page: PageEntry[] = [];
    let used = 0;
    let headOnPage: MonitorGroup | null = null;

    for (const row of rows) {
        const needsHead = headOnPage !== row.group;
        const need = rowPx + (needsHead ? groupPx : 0);
        if (used + need > budgetPx && page.length > 0) {
            pages.push(page);
            page = [];
            used = 0;
            headOnPage = null;
        }
        if (headOnPage !== row.group) {
            page.push({ kind: 'head', group: row.group, count: counts.get(row.group) ?? 0 });
            used += groupPx;
            headOnPage = row.group;
        }
        page.push({ kind: 'row', row });
        used += rowPx;
    }
    if (page.length > 0) pages.push(page);

    return pages;
}

/** Height of the footer under the list that holds the page counter and dots. */
export const LIST_FOOTER_PX = 56;

/** The list's pages: one page when every case fits the card, otherwise pages that leave room for the page footer. */
export function listPages(rows: MonitorRow[], budgetPx = LIST_BUDGET_PX): PageEntry[][] {
    const pages = paginateRows(rows, budgetPx);
    return pages.length > 1 ? paginateRows(rows, budgetPx - LIST_FOOTER_PX) : pages;
}

/**
 * Whether a page's rows stretch to share the card's height down to the footer: every page but the last, since the next
 * case did not fit, and the last only when no further case would fit on it either. A short last page keeps 84 px rows.
 */
export function pageFills(pages: PageEntry[][], pageIndex: number, budgetPx = LIST_BUDGET_PX, groupPx = 40, rowPx = 84): boolean {
    const page = pages[pageIndex];
    if (!page || page.length === 0) return false;
    if (pageIndex < pages.length - 1) return true;
    const room = pages.length > 1 ? budgetPx - LIST_FOOTER_PX : budgetPx;
    const used = page.reduce((sum, entry) => sum + (entry.kind === 'head' ? groupPx : rowPx), 0);
    return room - used < rowPx;
}

/**
 * The page dots to draw: at most three, the window following the current page, and whether pages hide before or after
 * it (the footer shows a faded dot there). Fewer pages than the window show them all.
 */
export function pageDots(pageIndex: number, pageCount: number, max = 3): { pages: number[]; moreBefore: boolean; moreAfter: boolean } {
    if (pageCount <= max) return { pages: Array.from({ length: pageCount }, (_, i) => i), moreBefore: false, moreAfter: false };
    const start = Math.min(Math.max(pageIndex - 1, 0), pageCount - max);
    return { pages: Array.from({ length: max }, (_, i) => start + i), moreBefore: start > 0, moreAfter: start + max < pageCount };
}

export type DotLook = 'current' | 'other' | 'edge' | 'hidden';

/**
 * Where each page dot sits in the footer row of max + 2 slots: the window's dots, a faded dot in slot 0 and the last slot where
 * pages hide, and two hidden dots beyond each edge. The hidden ones stay mounted so a dot joining or leaving the row on a page
 * turn or a tapped dot slides in or out instead of popping. A row of max pages or fewer keeps to the right.
 * `start` is the window's first page, `current` the shown page's slot, where the solid dot goes.
 */
export function dotSlots(
    pageIndex: number,
    pageCount: number,
    max = 3,
): { start: number; current: number; dots: { page: number; slot: number; look: DotLook }[] } {
    const { pages } = pageDots(pageIndex, pageCount, max);
    const slots = max + 2;
    const edges = pageCount > max;
    const first = edges ? 1 : slots - pages.length;
    const start = pages[0];
    const dots: { page: number; slot: number; look: DotLook }[] = [];
    for (let page = Math.max(0, start - first - 2); page <= Math.min(pageCount - 1, start - first + slots + 1); page++) {
        const slot = page - start + first;
        const look: DotLook =
            slot < 0 || slot >= slots ? 'hidden' : edges && (slot === 0 || slot === slots - 1) ? 'edge' : page === pageIndex ? 'current' : 'other';
        dots.push({ page, slot, look });
    }
    return { start, current: pageIndex - start + first, dots };
}

/**
 * Room for the team rows on the 1080-tall stage plus one 20 px gap, since each row is counted with the gap above it;
 * a taller 16:10 stage adds its extra height.
 */
export const TEAM_BUDGET_PX = 629;
/** One person's row and the gap above it */
const TEAM_ROW_PX = 70;
/** The "more" line with its 28 px circles, and the gap above it */
const TEAM_MORE_PX = 48;

/** How many people the team card shows: everyone who fits, or one row fewer to make room for the "more" line. */
export function teamRowsShown(teamSize: number, budgetPx = TEAM_BUDGET_PX): number {
    if (teamSize * TEAM_ROW_PX <= budgetPx) return teamSize;
    return Math.floor((budgetPx - TEAM_MORE_PX) / TEAM_ROW_PX);
}

/** Untaken cases absent from the previous board; the first board (no previous) has none. */
export function newArrivals(previousIds: Set<number> | null, board: MonitorBoard): MonitorRow[] {
    if (previousIds === null) return [];
    return board.rows.filter((r) => r.clock === 'response' && !previousIds.has(r.id));
}

/** Least time left first. */
export function popupOrder(rows: MonitorRow[]): MonitorRow[] {
    return [...rows].sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at));
}

/** What moved since the previous board: rows that are new to it, and rows that have just crossed into overdue. */
export function boardChanges(previous: MonitorBoard | null, next: MonitorBoard): { freshIds: number[]; justOverdueIds: number[] } {
    if (previous === null) return { freshIds: [], justOverdueIds: [] };
    const before = new Map(previous.rows.map((r) => [r.id, r.group]));
    return {
        freshIds: next.rows.filter((r) => !before.has(r.id)).map((r) => r.id),
        justOverdueIds: next.rows.filter((r) => r.group === 'overdue' && before.has(r.id) && before.get(r.id) !== 'overdue').map((r) => r.id),
    };
}
