// Closes a date or time picker open inside a dialog once the user scrolls the dialog, so it never floats away from its field.
import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** Whether a scroll gesture at `target` closes the picker: anywhere in the dialog except the picker's own lists. */
export function scrollClosesPicker(target: EventTarget | null, content: Node | null): boolean {
    return target !== null && !content?.contains(target as Node);
}

/**
 * Calls `onScroll` when the user scrolls inside `container` (wheel, trackpad or touch) outside the
 * picker, and returns the cleanup. It listens to the gestures, not to `scroll`, which also fires when
 * the browser moves content on its own (a focus, a list growing shorter).
 */
export function listenForUserScroll(container: EventTarget, content: () => Node | null, onScroll: () => void): () => void {
    const handle = (event: Event) => {
        if (scrollClosesPicker(event.target, content())) onScroll();
    };
    const options = { capture: true, passive: true };
    container.addEventListener('wheel', handle, options);
    container.addEventListener('touchmove', handle, options);

    return () => {
        container.removeEventListener('wheel', handle, options);
        container.removeEventListener('touchmove', handle, options);
    };
}

/**
 * While `open` inside a dialog (`container`; null outside one), a scroll gesture outside the picker
 * calls `onClose`. Returns the picker's onCloseAutoFocus: after such a close, focus goes back to the
 * field without scrolling the dialog back to it, so the user's scroll is not undone.
 */
export function useCloseOnScroll(
    open: boolean,
    container: HTMLElement | null,
    content: RefObject<HTMLElement | null>,
    trigger: RefObject<HTMLElement | null>,
    onClose: () => void,
): (event: Event) => void {
    const closedByScroll = useRef(false);

    useEffect(() => {
        if (!open || !container) return;
        closedByScroll.current = false;

        return listenForUserScroll(
            container,
            () => content.current,
            () => {
                closedByScroll.current = true;
                onClose();
            },
        );
    }, [open, container, content, onClose]);

    return useCallback(
        (event: Event) => {
            if (!closedByScroll.current) return;
            closedByScroll.current = false;
            event.preventDefault();
            trigger.current?.focus({ preventScroll: true });
        },
        [trigger],
    );
}
