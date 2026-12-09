// While a form saves, nothing in it can be typed into or pressed, so no edit made mid-save is silently dropped;
// a save that runs long also fades the fields, as the system's disabled look.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long a save runs before its fields fade; a quicker save locks them without a flicker. */
export const SAVING_FADE_DELAY_MS = 400;

export interface SavingLockProps {
    inert: true | undefined;
    'aria-busy': true | undefined;
    className: string | undefined;
}

/** Props for the element holding a form's fields: `locked` takes away all input inside, `faded` dims it. */
export function savingLockProps(locked: boolean, faded: boolean): SavingLockProps {
    return {
        inert: locked || undefined,
        'aria-busy': locked || undefined,
        className: locked ? (faded ? 'opacity-50 transition-opacity duration-200' : 'transition-opacity duration-200') : undefined,
    };
}

/**
 * Whether a Saved hold still follows a save this lock saw: it starts with the save, lasts while
 * `held`, and ends once both are off, so a Saved flag still on when the fields appear counts for nothing.
 */
export function followsSave(afterSave: boolean, saving: boolean, held: boolean): boolean {
    if (saving) return true;
    return held && afterSave;
}

/**
 * Locks the fields at once while `saving`, and fades them once the save has run SAVING_FADE_DELAY_MS.
 * `held` (the form shows Saved until it closes) keeps them locked without fading, but only after a
 * save this lock saw: a Saved flag left over from the last time the form was open locks nothing.
 * Locking takes focus from the field the save was started from (Enter), so when the lock lifts
 * and nothing else has taken focus, that field gets it back.
 */
export function useSavingLock(saving: boolean, held = false): SavingLockProps {
    const [afterSave, setAfterSave] = useState(saving);
    const nextAfterSave = followsSave(afterSave, saving, held);
    if (nextAfterSave !== afterSave) setAfterSave(nextAfterSave);
    const locked = saving || (held && nextAfterSave);

    const [faded, setFaded] = useState(false);
    const focusedAtLock = useRef<Element | null>(null);

    useEffect(() => {
        if (!saving) return;
        const timer = setTimeout(() => setFaded(true), SAVING_FADE_DELAY_MS);
        return () => {
            clearTimeout(timer);
            setFaded(false);
        };
    }, [saving]);

    useLayoutEffect(() => {
        if (locked) {
            focusedAtLock.current = document.activeElement;
            return;
        }
        const lost = focusedAtLock.current;
        focusedAtLock.current = null;
        const nothingFocused = !document.activeElement || document.activeElement === document.body;
        if (lost instanceof HTMLElement && lost.isConnected && nothingFocused) lost.focus({ preventScroll: true });
    }, [locked]);

    return savingLockProps(locked, saving && faded);
}
