// Asks before in-app links, Back/Forward and guardNavigation() calls drop unsaved changes (BrowserRouter has no useBlocker).
// A page or form registers with useNavigationGuard(isDirty, watchParams); the newest one asks. AppShell mounts useNavigationGuardHost() once.
import { useT } from '@/lang';
import { discardConfirmOptions } from '@/shared/lib/discard-confirm';
import { createHistoryHold, historyIndex } from '@/shared/lib/history-hold';
import { isGuardedMove, isPlainLinkClick } from '@/shared/lib/navigation-guard';
import { stepBackOnce } from '@/shared/lib/step-back';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { create } from 'zustand';

type NavigationGuard = { watch: readonly string[]; ask: () => Promise<boolean> };

// A stack: a dirty dialog form over a dirty page asks for itself, and the page's guard is back once the form goes
const useNavigationGuardStore = create<{ guards: NavigationGuard[] }>(() => ({ guards: [] }));
const activeGuard = (): NavigationGuard | null => useNavigationGuardStore.getState().guards.at(-1) ?? null;

// The app's own step back (closing a dialog the reader already agreed to drop, or after a save) passes once
let passOwnPop = false;
function passNextBack(): void {
    passOwnPop = true;
    window.setTimeout(() => (passOwnPop = false), 1000);
}

/** Closes a dialog by stepping Back over the entry that opened it; a second close before that lands does nothing. */
export function stepBack(navigate: NavigateFunction): void {
    stepBackOnce(() => {
        passNextBack();
        navigate(-1);
    });
}

let asking = false;

/** Runs `ask` once at a time; a second move while the prompt is open is dropped. */
async function askOnce(guard: NavigationGuard, onDiscard: () => void) {
    if (asking) return;
    asking = true;
    let discard = false;
    try {
        discard = await guard.ask();
    } catch {
        discard = false;
    } finally {
        asking = false;
    }
    if (discard) onDiscard();
}

/**
 * While `active`, leaving the page (or changing one of `watchParams`) asks with the discard words first; `title` replaces their title.
 * `ask` replaces the whole prompt: it resolves true to let the move go on.
 */
export function useNavigationGuard(active: boolean, watchParams: readonly string[] = [], title?: string, ask?: () => Promise<boolean>) {
    const confirm = useConfirm();
    const t = useT();
    const askRef = useRef(() => confirm(discardConfirmOptions(t, title)));
    askRef.current = ask ?? (() => confirm(discardConfirmOptions(t, title)));
    const watchKey = watchParams.join('&');

    useEffect(() => {
        if (!active) return;
        const guard: NavigationGuard = { watch: watchKey === '' ? [] : watchKey.split('&'), ask: () => askRef.current() };
        useNavigationGuardStore.setState((s) => ({ guards: [...s.guards, guard] }));
        return () => useNavigationGuardStore.setState((s) => ({ guards: s.guards.filter((g) => g !== guard) }));
    }, [active, watchKey]);
}

/** For code that navigates itself (a bell item): `go` runs now, or after the reader agrees to discard. */
export function guardNavigation(to: string, go: () => void) {
    const guard = activeGuard();
    if (!guard || !isGuardedMove(new URL(window.location.href), new URL(to, window.location.href), guard.watch)) {
        go();
        return;
    }
    void askOnce(guard, go);
}

// Where the router last settled, so a refused Back can put it back
let settled: { href: string; state: unknown } | null = null;
let passGuardedPop = false;
const historyHold = typeof window === 'undefined' ? null : createHistoryHold(window.history);

// Back/Forward while a guard is registered; added at module load so it runs before the router's own listener
function onPopState(event: PopStateEvent) {
    // On the way back to the form's entry: the router sees none of these moves
    if (historyHold?.holding()) {
        event.stopImmediatePropagation();
        historyHold.moved();
        return;
    }
    if (passGuardedPop || passOwnPop) {
        passGuardedPop = false;
        passOwnPop = false;
        return;
    }
    const guard = activeGuard();
    const from = settled;
    if (!guard || !from || !isGuardedMove(new URL(from.href), new URL(window.location.href), guard.watch)) return;

    // The browser has already moved: keep the router out of it and return to the page's entry
    event.stopImmediatePropagation();
    const home = historyIndex(from.state);
    const landed = historyIndex(window.history.state);
    if (historyHold && home !== null && landed !== null && home !== landed) {
        historyHold.hold(home);
        void askOnce(guard, () =>
            historyHold.whenHome(() => {
                passGuardedPop = true;
                window.history.go(landed - home);
            }),
        );
        return;
    }
    // An entry the router did not write has no position to return to
    window.history.pushState(from.state, '', from.href);
    void askOnce(guard, () => {
        passGuardedPop = true;
        window.history.back();
    });
}
if (typeof window !== 'undefined') window.addEventListener('popstate', onPopState, true);

/** Tracks where the router settled and intercepts link clicks while a guard is registered. Mount once, inside the router. */
export function useNavigationGuardHost() {
    const location = useLocation();
    const navigate = useNavigate();
    const navigateRef = useRef(navigate);
    navigateRef.current = navigate;

    useEffect(() => {
        settled = { href: window.location.href, state: window.history.state };
    }, [location]);

    useEffect(() => {
        let replaying = false;

        const onClick = (event: MouseEvent) => {
            const guard = activeGuard();
            if (!guard || replaying) return;
            const anchor = (event.target as Element | null)?.closest?.('a[href]');
            if (!(anchor instanceof HTMLAnchorElement) || !isPlainLinkClick(event, anchor)) return;
            const to = new URL(anchor.href);
            if (!isGuardedMove(new URL(window.location.href), to, guard.watch)) return;

            // Stopped at window capture, so the router link never sees this click
            event.preventDefault();
            event.stopPropagation();
            void askOnce(guard, () => {
                if (anchor.isConnected) {
                    replaying = true;
                    anchor.click();
                    replaying = false;
                } else {
                    navigateRef.current(to.pathname + to.search + to.hash);
                }
            });
        };

        window.addEventListener('click', onClick, true);
        return () => window.removeEventListener('click', onClick, true);
    }, []);
}
