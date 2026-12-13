// Dialog/sheet focus handlers: a layer opened from a dropdown item returns focus to the menu button on close.
// A layer opened from a table row gives focus back to that row, or to the row now in its place if the action removed it.
import { claimMenuTrigger, followRowOnRemoval, lastInputWasKeyboard, rowOpenerOf, rowSpotOf, type RowSpot } from '@/shared/lib/menu-return-focus';
import { useRef } from 'react';

type AutoFocusHandler = (event: Event) => void;

// focusVisible is not in TypeScript's DOM types yet
const focusBack = (target: HTMLElement) => target.focus({ focusVisible: lastInputWasKeyboard() } as FocusOptions);

// Focus is on the page body, or still inside the layer that is closing
const focusIsNowhere = (event: Event) => {
    const active = document.activeElement;
    const closingContent = event.target instanceof Node ? event.target : null;
    return active === null || active === document.body || !!closingContent?.contains(active);
};

export function useMenuReturnFocus(onOpenAutoFocus?: AutoFocusHandler, onCloseAutoFocus?: AutoFocusHandler) {
    const returnTo = useRef<HTMLElement | null>(null);
    // The table row (or the control in one of its cells) that opened this layer
    const rowOpener = useRef<HTMLElement | null>(null);
    // The button's or row's position, read while the row exists, in case the action removes it
    const spot = useRef<RowSpot | null>(null);

    const handleOpen: AutoFocusHandler = (event) => {
        returnTo.current = claimMenuTrigger();
        const opener = returnTo.current ? null : rowOpenerOf(document.activeElement);
        rowOpener.current = opener?.el ?? null;
        if (returnTo.current) spot.current = rowSpotOf(returnTo.current);
        else spot.current = opener ? rowSpotOf(opener.el, opener.target) : null;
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

    return { handleOpen, handleClose };
}
