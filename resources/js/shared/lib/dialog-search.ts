// Pure query-string helpers for a URL-held dialog (`?dialog=`) and the companion params that travel with it.
// Kept free of React so node tests can load it.

/** The query params a page holds its own modal in (useListParams `view` / `add` / `edit`, the Stock page's request, movement, count, fulfil and return, the Assets page's action form, and the Access overview's issues list). */
export const PAGE_DIALOG_PARAMS = ['view', 'add', 'edit', 'request', 'movement', 'count', 'fulfil', 'return', 'action', 'issues'] as const;

/** The My Profile drawer opened on its Assets section. */
export const PROFILE_ASSETS_SEARCH = '?dialog=profile&section=assets';

/** The current query with `params` set over it (other keys kept, in order), as a `?…` string or `''`. */
export function mergeDialogSearch(currentSearch: string, params: Record<string, string>): string {
    const next = new URLSearchParams(currentSearch);
    Object.entries(params).forEach(([key, value]) => next.set(key, value));
    const query = next.toString();
    return query === '' ? '' : `?${query}`;
}

/** A copy of `params` without `dialog` and the dialog's companion params. */
export function dialogCloseParams(params: URLSearchParams, companions: readonly string[]): URLSearchParams {
    const next = new URLSearchParams(params);
    next.delete('dialog');
    companions.forEach((key) => next.delete(key));
    return next;
}

/**
 * A notification target to navigate to. A `?…` target opens over the current page minus its own modal. A path to the
 * page already open that opens a record (view / add / edit) does the same, so the reader keeps their tab, search and
 * page; unless it names another tab, which then opens fresh. Any other path passes through.
 */
export function resolveNotificationTarget(target: string, currentSearch: string, currentPath = ''): string | { search: string } {
    if (target.startsWith('?')) {
        return overCurrentPage(target, currentSearch);
    }
    const [path, query = ''] = target.split('?', 2);
    const wanted = new URLSearchParams(query);
    const opensRecord = PAGE_DIALOG_PARAMS.some((key) => wanted.has(key));
    const tab = wanted.get('tab');
    const keepsTab = tab === null || tab === new URLSearchParams(currentSearch).get('tab');
    return path === currentPath && opensRecord && keepsTab ? overCurrentPage(query, currentSearch) : target;
}

/** The current page's query minus its own modal, with the target's params set over it. */
function overCurrentPage(targetQuery: string, currentSearch: string): { search: string } {
    const pageSearch = new URLSearchParams(currentSearch);
    PAGE_DIALOG_PARAMS.forEach((key) => pageSearch.delete(key));
    return { search: mergeDialogSearch(pageSearch.toString(), Object.fromEntries(new URLSearchParams(targetQuery))) };
}

/** What an entry holds open after its modal is swapped in place: an entry a link or reload opened was never pushed, so it stays empty. */
export function swappedPageDialog(pushed: readonly string[], next: readonly string[]): string[] {
    return pushed.length > 0 ? [...next] : [];
}

/** A history entry (its position) and the query it showed. */
export interface ModalPlace {
    entry: number | null;
    params: URLSearchParams;
}

/**
 * Whether the modal a page drew at `seen` is still the one open at `live`. A close that comes late (the timer after
 * a save) must do nothing once the reader has closed the form: it would step Back again or reopen the record.
 */
export function isSameModal(seen: ModalPlace, live: ModalPlace, keys: readonly string[] = []): boolean {
    return seen.entry === live.entry && [...PAGE_DIALOG_PARAMS, ...keys].every((key) => seen.params.get(key) === live.params.get(key));
}

/** Closing a page modal: step Back when this history entry was pushed to open only `keys`, else drop them in place. */
export function pageDialogClose(pushed: readonly string[], keys: readonly string[]): 'back' | 'replace' {
    return pushed.length > 0 && pushed.every((key) => keys.includes(key)) ? 'back' : 'replace';
}
