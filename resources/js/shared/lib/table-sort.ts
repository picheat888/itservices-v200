// The order picked in a table header: its ?sort=<key>_asc|desc form and what the next click on a header gives.

import type { Lang } from '@/shared/types';

export type SortDir = 'asc' | 'desc';
export type TableSort = { key: string; dir: SortDir };

export const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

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

/** What a row is ordered by, for each sortable column, in words of the given language. */
export type SortValues<T> = Record<string, (row: T, lang: Lang) => string | number | null | undefined>;

/** The rows in the picked order; equal rows keep theirs, and blanks go last in both directions. */
export function sortRows<T>(rows: T[], sort: TableSort | null, values: SortValues<T>, lang: Lang): T[] {
    const valueOf = sort && values[sort.key];
    if (!valueOf) return rows;
    const words = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
    const sign = sort.dir === 'asc' ? 1 : -1;
    const isBlank = (value: string | number | null | undefined) => value === null || value === undefined || value === '';
    return [...rows].sort((rowA, rowB) => {
        const a = valueOf(rowA, lang);
        const b = valueOf(rowB, lang);
        if (isBlank(a) || isBlank(b)) return Number(isBlank(a)) - Number(isBlank(b));
        if (typeof a === 'number' && typeof b === 'number') return sign * (a - b);
        return sign * words.compare(String(a), String(b));
    });
}

/** Dropdown entries in the order of the names on screen. */
export const sortByName = <T>(items: T[], nameOf: (item: T) => string, lang: Lang): T[] =>
    sortRows(items, { key: 'name', dir: 'asc' }, { name: nameOf }, lang);
