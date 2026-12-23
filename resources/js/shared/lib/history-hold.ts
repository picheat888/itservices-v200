// Returns the browser to the history entry a refused Back or Forward left, so no entry under it is lost.

/** Quiet time after a move before stepping back to the entry: a fast second Back is still on its way. */
const SETTLE_MS = 50;
/** How long a step may take to land before it is tried again. */
const RETRY_MS = 500;
const MAX_STEPS = 5;

/** The position React Router gave a history entry, or null for an entry it did not write. */
export function historyIndex(state: unknown): number | null {
    const idx = (state as { idx?: unknown } | null)?.idx;
    return typeof idx === 'number' ? idx : null;
}

/**
 * Keeps the reader on one history entry. `hold(home)` starts the way back to entry `home`; the popstate listener
 * calls `moved()` for every move while `holding()`; `whenHome` runs a move once the entry is current again.
 */
export function createHistoryHold(history: { readonly state: unknown; go: (delta: number) => void }) {
    let home: number | null = null;
    let steps = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waiting: (() => void)[] = [];

    const finish = () => {
        clearTimeout(timer);
        home = null;
        const run = waiting;
        waiting = [];
        run.forEach((go) => go());
    };
    const wait = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(step, ms);
    };
    const step = () => {
        const at = historyIndex(history.state);
        if (home === null) return;
        if (at === null || at === home || steps >= MAX_STEPS) {
            finish();
            return;
        }
        steps++;
        wait(RETRY_MS);
        history.go(home - at);
    };

    return {
        hold: (entry: number) => {
            home = entry;
            steps = 0;
            wait(SETTLE_MS);
        },
        holding: () => home !== null,
        moved: () => {
            if (historyIndex(history.state) === home) finish();
            else wait(SETTLE_MS);
        },
        whenHome: (go: () => void) => {
            if (home === null) go();
            else waiting.push(go);
        },
    };
}
