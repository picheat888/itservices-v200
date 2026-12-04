// Pure helpers of the org pane (loaded by node tests).

/** How many of a person's direct reports the pane lists, when it lists fewer than they have; null when it lists all. */
export function partialReports(listed: number, direct: number): { listed: number; direct: number } | null {
    return listed < direct ? { listed, direct } : null;
}

/**
 * The browse history without the people a refetch dropped (e.g. someone resigned with nobody left under them), so Back / Next never land on them;
 * the first entry (Home) always stays, and the view moves to the nearest kept entry at or before where it was.
 */
export function keepKnown(history: number[], ptr: number, known: (id: number) => boolean): { history: number[]; ptr: number } {
    const kept: number[] = [];
    let at = 0;
    history.forEach((id, i) => {
        if (i > 0 && !known(id)) return;
        kept.push(id);
        if (i <= ptr) at = kept.length - 1;
    });
    return { history: kept, ptr: at };
}
