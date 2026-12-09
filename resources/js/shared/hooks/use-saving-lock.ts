// While a form saves, nothing in it can be typed into or pressed, so no edit made mid-save is silently dropped;
// a save that runs long also fades the fields, as the system's disabled look.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { noteFocusAtLock } from '../lib/utils.ts';

/** How long a save runs before its fields fade; a quicker save locks them without a flicker. */
export const SAVING_FADE_DELAY_MS = 400;

export interface SavingLockProps {
    inert: true | undefined;
    'aria-busy': true | undefined;
    className: string | undefined;
}

/**
 * Props for the element holding a form's fields: `locked` takes away all input inside, `faded` dims it.
 * `keepsFocus` locks without `inert`, which would take focus from the field the save was started from
 * and hide the iPad keyboard; blockInputInside then keeps that field and the rest of the form still.
 */
export function savingLockProps(locked: boolean, faded: boolean, keepsFocus = false): SavingLockProps {
    return {
        inert: (locked && !keepsFocus) || undefined,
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
 * Whether a lock leaves the focused field focused: a save started from a text field (Enter, or Go on
 * an iPad) does, so the keyboard stays up for a fix if the save fails. Decided as the lock starts and
 * kept until it lifts, so `fieldFocused` is read only then.
 */
export function keepsFieldFocus(wasLocked: boolean, locked: boolean, keptBefore: boolean, fieldFocused: () => boolean): boolean {
    if (!locked) return false;
    return wasLocked ? keptBefore : fieldFocused();
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** Whether `el` takes typing and holds a value blockInputInside can put back: a text-like input or a textarea. */
export function isTextEntry(el: Element | null): boolean {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el as HTMLInputElement).type);
}

/** Whether `target` sits inside the element a lock with this id marks. */
function insideLock(target: EventTarget | null, id: string): boolean {
    let node = target as (Partial<Element> & { parentElement?: Element | null }) | null;
    while (node) {
        if (node.getAttribute?.('data-saving-lock') === id) return true;
        node = node.parentElement ?? null;
    }
    return false;
}

/** What could change, focus or press anything in a form. None of them scrolls, so the form still does. */
export const BLOCKED_EVENTS = [
    'keydown',
    'keypress',
    'beforeinput',
    'input',
    'change',
    'paste',
    'cut',
    'dragover',
    'drop',
    'click',
    'pointerdown',
    'mousedown',
] as const;

/** Keys that change nothing in a form: Escape works as it does under inert, and Tab still leaves the field. */
const PASSING_KEYS = new Set(['Escape', 'Tab']);

/**
 * A window capture listener for BLOCKED_EVENTS while a lock keeps a field focused: inside the lock it
 * cancels the event and stops it before React sees it. Text that cannot be cancelled (an IME, autofill)
 * still lands in the field, so an `input` puts the field back to its value in `before`.
 */
export function blockInputInside(id: string, before: Map<Element, string> = new Map()): (event: Event) => void {
    return (event) => {
        if (!insideLock(event.target, id)) return;
        if (event.type === 'keydown' && PASSING_KEYS.has((event as KeyboardEvent).key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.type !== 'input') return;
        const field = event.target as HTMLInputElement;
        const value = before.get(field);
        if (value !== undefined && field.value !== value) field.value = value;
    };
}

/** Whether `target` holds the element a lock with this id marks. */
function holdsLock(target: EventTarget | null, id: string): boolean {
    const el = target as Partial<Element> | null;
    if (!el?.querySelectorAll) return false;
    for (const lock of el.querySelectorAll('[data-saving-lock]')) {
        if (lock.getAttribute('data-saving-lock') === id) return true;
    }
    return false;
}

/**
 * A window capture listener for dragover and drop while a lock is on. An inert form is skipped as a
 * drop target, so a file dropped on its drop zone lands on an element around it, which has no handler,
 * and the browser would open the file. Refused here, on the form or around it, the drop does nothing.
 */
export function refuseDropOn(id: string): (event: Event) => void {
    return (event) => {
        if (insideLock(event.target, id) || holdsLock(event.target, id)) event.preventDefault();
    };
}

/** What every field inside the lock with this id holds now, for blockInputInside to put back. */
function valuesInside(id: string): Map<Element, string> {
    const values = new Map<Element, string>();
    for (const lock of document.querySelectorAll('[data-saving-lock]')) {
        if (lock.getAttribute('data-saving-lock') !== id) continue;
        for (const field of lock.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) values.set(field, field.value);
    }
    return values;
}

/**
 * Locks the fields at once while `saving`, and fades them once the save has run SAVING_FADE_DELAY_MS.
 * `held` (the form shows Saved until it closes) keeps them locked without fading, but only after a
 * save this lock saw: a Saved flag left over from the last time the form was open locks nothing.
 * A save started from a text field locks without taking its focus (keepsFieldFocus). Otherwise locking
 * takes focus from the focused field, so when the lock lifts and nothing else has taken focus, it gets it back.
 */
export function useSavingLock(saving: boolean, held = false): SavingLockProps & { 'data-saving-lock': string } {
    const id = useId();
    const [afterSave, setAfterSave] = useState(saving);
    const nextAfterSave = followsSave(afterSave, saving, held);
    if (nextAfterSave !== afterSave) setAfterSave(nextAfterSave);
    const locked = saving || (held && nextAfterSave);

    const [wasLocked, setWasLocked] = useState(false);
    const [keptFocus, setKeptFocus] = useState(false);
    const keepsFocus = keepsFieldFocus(
        wasLocked,
        locked,
        keptFocus,
        () => isTextEntry(document.activeElement) && insideLock(document.activeElement, id),
    );
    if (wasLocked !== locked) setWasLocked(locked);
    if (keptFocus !== keepsFocus) setKeptFocus(keepsFocus);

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
        if (!keepsFocus) return;
        const block = blockInputInside(id, valuesInside(id));
        for (const type of BLOCKED_EVENTS) window.addEventListener(type, block, true);
        return () => {
            for (const type of BLOCKED_EVENTS) window.removeEventListener(type, block, true);
        };
    }, [keepsFocus, id]);

    useLayoutEffect(() => {
        if (!locked) return;
        const refuse = refuseDropOn(id);
        for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, refuse, true);
        return () => {
            for (const type of ['dragover', 'drop'] as const) window.removeEventListener(type, refuse, true);
        };
    }, [locked, id]);

    useEffect(() => () => noteFocusAtLock(id, null), [id]);

    useLayoutEffect(() => {
        if (locked) {
            focusedAtLock.current = document.activeElement;
            noteFocusAtLock(id, document.activeElement);
            return;
        }
        const lost = focusedAtLock.current;
        focusedAtLock.current = null;
        const nothingFocused = !document.activeElement || document.activeElement === document.body;
        if (lost instanceof HTMLElement && lost.isConnected && nothingFocused) lost.focus({ preventScroll: true });
    }, [locked, id]);

    return { ...savingLockProps(locked, saving && faded, keepsFocus), 'data-saving-lock': id };
}
