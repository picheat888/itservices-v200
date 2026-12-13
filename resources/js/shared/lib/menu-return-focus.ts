// Remembers the button that opened a dropdown menu, so a dialog launched from one of its items can hand focus back to it.
// When the action removes that row (or the table row that opened a detail dialog), focus moves to the row now in its place.

// How long after an item is picked a dialog may still claim the button (covers a fetch before opening)
const CLAIM_WINDOW_MS = 1500;

let lastTrigger: HTMLElement | null = null;
let pickedAt = Number.NEGATIVE_INFINITY;
let keyboardLast = false;

// Last input kind, so focus handed back shows a ring for keyboard users only
if (typeof document !== 'undefined') {
    document.addEventListener('keydown', () => (keyboardLast = true), true);
    document.addEventListener('pointerdown', () => (keyboardLast = false), true);
}

export function lastInputWasKeyboard(): boolean {
    return keyboardLast;
}

export function rememberMenuTrigger(trigger: HTMLElement): void {
    lastTrigger = trigger;
}

export function markMenuItemPicked(): void {
    pickedAt = performance.now();
}

/** The button of the menu whose item was just picked, handed to one dialog only. */
export function claimMenuTrigger(): HTMLElement | null {
    if (lastTrigger === null || performance.now() - pickedAt > CLAIM_WINDOW_MS) {
        return null;
    }
    pickedAt = Number.NEGATIVE_INFINITY;
    return lastTrigger;
}

const MENU_BUTTON = '[aria-haspopup="menu"]';
// A DataTable row that opens on click and sits in the Tab order
const CLICKABLE_ROW = 'tr[data-row-click][tabindex]';
// The control that takes focus inside a cell
const CELL_CONTROL = 'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])';
// How long after the dialog closes the row may still disappear (a refetch after a delete)
const FOLLOW_MS = 15000;

export interface RowSpot {
    /** A stable ancestor of the table rows (the table's parent). */
    scope: HTMLElement;
    index: number;
    /** What takes focus in the row now at that place: its menu button, the row itself, or the first control of one cell. */
    target: 'menu' | 'row' | 'cell';
    /** The cell's column, for target 'cell'. */
    cell?: number;
}

/** Where the menu button (or the row, or a control in a cell) sits in its table, taken while its row still exists. */
export function rowSpotOf(trigger: HTMLElement, target: RowSpot['target'] = 'menu'): RowSpot | null {
    const row = trigger.closest('tr');
    const scope = row?.closest('table')?.parentElement;
    if (!row || !scope) return null;
    const rows = Array.from(scope.querySelectorAll('tbody > tr'));
    return { scope, index: rows.indexOf(row), target, cell: trigger.closest('td')?.cellIndex };
}

/**
 * What a dialog opened from a table follows if its row goes away: the focused clickable row (opened by Enter or a click),
 * or the focused control in a cell (an asset code button). Null for anything else, and inside a dialog or menu.
 */
export function rowOpenerOf(active: Element | null): { el: HTMLElement; target: 'row' | 'cell' } | null {
    if (!active || active.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return null;
    if (active.matches(CLICKABLE_ROW)) return { el: active as HTMLElement, target: 'row' };
    if (active.closest('tbody > tr > td')) return { el: active as HTMLElement, target: 'cell' };
    return null;
}

/** What takes focus inside one row: its menu button, the row itself when it opens on click, or the cell's first control. */
export function rowFocusTarget(row: Element, spot: Pick<RowSpot, 'target' | 'cell'>): HTMLElement | null {
    if (spot.target === 'row') return row.matches(CLICKABLE_ROW) ? (row as HTMLElement) : null;
    if (spot.target === 'cell') {
        const cell = spot.cell === undefined ? undefined : (row as HTMLTableRowElement).cells?.[spot.cell];
        return cell?.querySelector<HTMLElement>(CELL_CONTROL) ?? null;
    }
    return row.querySelector<HTMLElement>(MENU_BUTTON);
}

/** Row that takes focus: the same position, else the nearest row after, else before; null while none can. */
export function rowToRefocus(rowCanFocus: boolean[], index: number): number | null {
    if (rowCanFocus.length === 0) return null;
    const start = Math.min(Math.max(index, 0), rowCanFocus.length - 1);
    for (let i = start; i < rowCanFocus.length; i++) if (rowCanFocus[i]) return i;
    for (let i = start - 1; i >= 0; i--) if (rowCanFocus[i]) return i;
    return null;
}

/** Moves focus to the neighbouring row (or its menu button); false while the rows have none (skeleton) or the table is gone. */
function refocusRow(spot: RowSpot): boolean {
    if (!spot.scope.isConnected) return false;
    const rows = Array.from(spot.scope.querySelectorAll('tbody > tr'));
    const targets = rows.map((row) => rowFocusTarget(row, spot));
    const pick = rowToRefocus(
        targets.map((el) => el !== null),
        spot.index,
    );
    if (pick === null) return false;
    targets[pick]!.focus({ focusVisible: keyboardLast } as FocusOptions);
    return true;
}

/**
 * When the menu button or row that holds (or should get back) focus leaves the page, its row having been deleted or
 * re-rendered, focus moves to the same kind of element now at that row's position instead of falling to the page body.
 * Stops once the user moves focus or clicks elsewhere, or after FOLLOW_MS.
 */
export function followRowOnRemoval(trigger: HTMLElement, spot: RowSpot): void {
    let done = false;
    const lost = () => !trigger.isConnected && (document.activeElement === null || document.activeElement === document.body);
    const stop = () => {
        if (done) return;
        done = true;
        observer.disconnect();
        window.clearTimeout(timer);
        document.removeEventListener('pointerdown', stop, true);
        trigger.removeEventListener('blur', onBlur);
    };
    const onBlur = (e: FocusEvent) => {
        if (e.relatedTarget) stop();
    };
    const check = () => {
        if (trigger.isConnected) return;
        if (!lost()) return stop();
        if (refocusRow(spot)) stop();
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(stop, FOLLOW_MS);
    document.addEventListener('pointerdown', stop, true);
    trigger.addEventListener('blur', onBlur);
    // Already gone as the dialog closes: focus is still inside the closing dialog, so place it now
    if (!trigger.isConnected && refocusRow(spot)) stop();
}
