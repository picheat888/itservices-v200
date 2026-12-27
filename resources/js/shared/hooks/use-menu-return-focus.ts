// Dialog/sheet focus handlers: a layer opened from a dropdown item returns focus to the menu button on close.
// A layer opened from a table row gives focus back to that row, or to the row now in its place if the action removed it.
import { claimMenuTrigger, followRowOnRemoval, lastInputWasKeyboard, rowOpenerOf, rowSpotOf, type RowSpot } from '@/shared/lib/menu-return-focus';
import { useEffect, useInsertionEffect, useRef } from 'react';

type AutoFocusHandler = (event: Event) => void;

// focusVisible is not in TypeScript's DOM types yet
const focusBack = (target: HTMLElement) => target.focus({ focusVisible: lastInputWasKeyboard() } as FocusOptions);

// Focus is on the page body, or still inside the layer that is closing
const focusIsNowhere = (event: Event) => {
    const active = document.activeElement;
    const closingContent = event.target instanceof Node ? event.target : null;
    return active === null || active === document.body || !!closingContent?.contains(active);
};

/**
 * Placed inside a dialog's content. A field with `autoFocus` takes focus before Radix reports the dialog open, and Radix
 * then skips onOpenAutoFocus, so the element focused before that is noted here and passed on when focus has moved.
 */
export function OpenerNote({ onAutoFocused }: { onAutoFocused: (opener: Element | null) => void }) {
    const opener = useRef<Element | null>(null);
    useInsertionEffect(() => {
        opener.current = document.activeElement;
    }, []);
    useEffect(() => {
        if (document.activeElement !== opener.current) onAutoFocused(opener.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
}

export function useMenuReturnFocus(onOpenAutoFocus?: AutoFocusHandler, onCloseAutoFocus?: AutoFocusHandler) {
    const returnTo = useRef<HTMLElement | null>(null);
    // The table row (or the control in one of its cells) that opened this layer
    const rowOpener = useRef<HTMLElement | null>(null);
    // The button's or row's position, read while the row exists, in case the action removes it
    const spot = useRef<RowSpot | null>(null);

    // What had focus when an autoFocus field took it; Radix would hand focus to that field, already gone
    const autoFocusOpener = useRef<HTMLElement | null>(null);
    // The button pressed in a dialog this one opened over
    const pressedUnder = useRef<HTMLElement | null>(null);
    const noted = useRef(false);

    const noteOpener = (active: Element | null) => {
        noted.current = true;
        pressedUnder.current = active instanceof HTMLElement && active.closest('[role="dialog"]') ? active : null;
        returnTo.current = claimMenuTrigger();
        const opener = returnTo.current ? null : rowOpenerOf(active);
        rowOpener.current = opener?.el ?? null;
        if (returnTo.current) spot.current = rowSpotOf(returnTo.current);
        else spot.current = opener ? rowSpotOf(opener.el, opener.target) : null;
    };

    const handleAutoFocused = (opener: Element | null) => {
        if (noted.current) return;
        noteOpener(opener);
        autoFocusOpener.current = opener instanceof HTMLElement && opener !== document.body ? opener : null;
    };

    const handleOpen: AutoFocusHandler = (event) => {
        if (!noted.current) noteOpener(document.activeElement);
        onOpenAutoFocus?.(event);
    };

    const handleClose: AutoFocusHandler = (event) => {
        onCloseAutoFocus?.(event);
        const target = returnTo.current;
        const opener = rowOpener.current;
        const rowSpot = spot.current;
        returnTo.current = null;
        rowOpener.current = null;
        spot.current = null;
        const fieldOpener = autoFocusOpener.current;
        autoFocusOpener.current = null;
        noted.current = false;
        const pressed = pressedUnder.current;
        pressedUnder.current = null;
        if (target && rowSpot) followRowOnRemoval(target, rowSpot);
        // A caller that places focus itself (an alert, the stock request chain) is left alone
        if (opener && rowSpot && !event.defaultPrevented) {
            followRowOnRemoval(opener, rowSpot);
            // Radix hands focus back to a Dialog.Trigger only, and a layer opened from a row has none
            if (opener.isConnected && focusIsNowhere(event)) {
                event.preventDefault();
                focusBack(opener);
            }
        }
        if (!target?.isConnected) {
            if (fieldOpener?.isConnected && !event.defaultPrevented && focusIsNowhere(event)) {
                event.preventDefault();
                focusBack(fieldOpener);
            }
            // Over another dialog: back to the button pressed there, or to that dialog once the button is gone
            const under = [...document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"]')].at(-1);
            if (under && !event.defaultPrevented && focusIsNowhere(event)) {
                event.preventDefault();
                focusBack(pressed && under.contains(pressed) ? pressed : under);
            }
            return;
        }
        if (!event.defaultPrevented) {
            event.preventDefault();
            focusBack(target);
            return;
        }
        // The caller handled focus itself; step in only when it left focus nowhere
        if (focusIsNowhere(event)) {
            focusBack(target);
        }
    };

    return { handleOpen, handleClose, handleAutoFocused };
}
