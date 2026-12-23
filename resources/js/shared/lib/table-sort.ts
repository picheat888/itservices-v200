// The order picked in a table header: its ?sort=<key>_asc|desc form and what the next click on a header gives.

export type SortDir = 'asc' | 'desc';
export type TableSort = { key: string; dir: SortDir };

const opposite = (dir: SortDir): SortDir => (dir === 'asc' ? 'desc' : 'asc');

/** The order a ?sort= value names, or null when it is not one of the table's columns. */
export function parseSort(raw: string, keys: readonly string[]): TableSort | null {
    const match = /^(\w+)_(asc|desc)$/.exec(raw);
    if (!match || !keys.includes(match[1])) return null;
    return { key: match[1], dir: match[2] as SortDir };
}

export const sortParam = (sort: TableSort): string => `${sort.key}_${sort.dir}`;

/**
 * The order after a click on a header: its first direction, then the other one, then back to the list's own order (null).
 * `fallback` is that own order when it is a single column, so clicking the column it already sorts by flips it.
 */
export function nextSort(current: TableSort | null, key: string, first: SortDir, fallback: TableSort | null): TableSort | null {
    const shown = current ?? fallback;
    const start = fallback?.key === key ? fallback.dir : first;
    if (shown?.key === key) {
        return shown.dir === start ? { key, dir: opposite(start) } : null;
    }
    return fallback?.key === key ? null : { key, dir: start };
}
