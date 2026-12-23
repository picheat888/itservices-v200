// Page modals held in the URL (?view=<id>, ?edit=<id>, ?add=1, ?count=<id>): opening pushes a history entry so Back closes it;
// closing steps back over the entry it pushed, else drops the params in place (a link or a reload opened it).
// A close or replace that arrives after the modal has gone (a timer after a save) does nothing.
import { stepBack } from '@/shared/hooks/use-navigation-guard';
import { isSameModal, pageDialogClose, swappedPageDialog } from '@/shared/lib/dialog-search';
import { historyIndex } from '@/shared/lib/history-hold';
import { useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

interface PageDialogState {
    /** The params this history entry was pushed to open. */
    pageDialog?: string[];
}

export function usePageDialogs() {
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const navigate = useNavigate();
    const pushed = (location.state as PageDialogState | null)?.pageDialog ?? [];
    // Read when the location changes, so it names the entry this render shows
    const entry = useMemo(() => historyIndex(window.history.state), [location]); // eslint-disable-line react-hooks/exhaustive-deps
    const stillOpen = (keys?: readonly string[]) =>
        isSameModal({ entry, params }, { entry: historyIndex(window.history.state), params: new URLSearchParams(window.location.search) }, keys);

    /** Opens a modal by setting `values` in a new history entry; `drop` closes another modal in the same step, so Back returns to it. */
    const open = (values: Record<string, string>, drop: readonly string[] = []) =>
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                drop.forEach((key) => next.delete(key));
                Object.entries(values).forEach(([key, value]) => next.set(key, value));
                return next;
            },
            { state: { pageDialog: Object.keys(values) } satisfies PageDialogState },
        );

    /** Closes the modal held in `keys`. */
    const close = (keys: readonly string[]) => {
        if (!stillOpen(keys)) return;
        if (pageDialogClose(pushed, keys) === 'back') {
            // Already confirmed or saved: the dirty-form guard must not ask again
            stepBack(navigate);
            return;
        }
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                keys.forEach((key) => next.delete(key));
                return next;
            },
            { replace: true, state: location.state },
        );
    };

    /** Rewrites this entry in place (a saved edit landing on its detail); `nowPushed` says what the entry now holds open. */
    const replace = (change: (params: URLSearchParams) => void, nowPushed: readonly string[] = pushed) => {
        if (!stillOpen()) return;
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                change(next);
                return next;
            },
            { replace: true, state: { pageDialog: swappedPageDialog(pushed, nowPushed) } satisfies PageDialogState },
        );
    };

    return { open, close, replace };
}
