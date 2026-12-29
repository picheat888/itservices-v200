// Position maths for a bar chart that scrolls sideways through its older columns.
// Pure (no imports) so node tests can load it.

/** Columns in view at once; the half shows the edge of an older bar, so the chart reads as scrollable. */
export const VISIBLE_COLUMNS = 12.5;

/** Most columns a chart shows without scrolling. */
const MAX_STATIC_COLUMNS = 12;

export interface ScrollPosition {
    scrollLeft: number;
    clientWidth: number;
    scrollWidth: number;
}

/** A yearly chart scrolls once it has more columns than fit at a readable width. */
export function chartScrolls(unit: string, columns: number): boolean {
    return unit === 'year' && columns > MAX_STATIC_COLUMNS;
}

/** `hasOlder`: columns are hidden on the left. `isAway`: at least half of the last column is hidden on the right. */
export function scrollEdges({ scrollLeft, clientWidth, scrollWidth }: ScrollPosition, columns: number): { hasOlder: boolean; isAway: boolean } {
    const hiddenRight = scrollWidth - clientWidth - scrollLeft;

    return { hasOlder: scrollLeft > 1, isAway: hiddenRight > scrollWidth / columns / 2 };
}
