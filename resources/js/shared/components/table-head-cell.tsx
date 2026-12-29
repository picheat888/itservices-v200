// What a DataTable header cell holds beyond its label: the sort button, the grip that resizes the column
// and, in the first cell, the button that gives every column its own width back.
import { useT } from '@/lang';
import { clampWidth, MAX_COLUMN_WIDTH } from '@/shared/lib/column-widths';
import type { SortDir } from '@/shared/lib/table-sort';
import { cn } from '@/shared/lib/utils';
import { RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Two triangles; the one matching the current order is solid, the other faint. */
function SortIcon({ dir }: { dir: SortDir | undefined }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={cn('h-3.5 w-3.5 shrink-0', !dir && 'opacity-70')}>
            <path d="M12 3 19 10.5H5z" opacity={dir === 'desc' ? 0.3 : undefined} />
            <path d="M12 21 5 13.5h14z" opacity={dir === 'asc' ? 0.3 : undefined} />
        </svg>
    );
}

interface SortButtonProps {
    label: React.ReactNode;
    /** Set while the table is ordered by this column. */
    dir: SortDir | undefined;
    /** The reader chose this order, so it is highlighted; the list's own order is not. */
    picked: boolean;
    align?: 'left' | 'right' | 'center';
    onClick: () => void;
}

export function SortButton({ label, dir, picked, align, onClick }: SortButtonProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                // Fills the header cell, so all of it can be pressed
                'hover:text-foreground focus-visible:outline-ring flex h-full min-h-[calc(var(--head-h)-1px)] w-full items-center gap-1 px-[var(--row-px)] font-semibold tracking-wide uppercase focus-visible:outline-2 focus-visible:-outline-offset-2',
                // The outer corners follow the table's rounded-xl frame, so the focus ring is not cut there
                '[th:first-child>&]:rounded-tl-[11px] [th:last-child>&]:rounded-tr-[11px]',
                align === 'right' && 'justify-end',
                align === 'center' && 'justify-center',
                picked && 'bg-brand/10 text-brand-ink hover:text-brand-ink',
            )}
        >
            <span className="truncate">{label}</span>
            <SortIcon dir={dir} />
        </button>
    );
}

interface ResetWidthsButtonProps {
    /** Some column has a width the reader set. */
    active: boolean;
    onReset: (header: HTMLElement) => void;
    /** Takes the place of the tick-all box while shown; a direct child of that <th>. */
    overTickAll?: boolean;
}

/** In the table's top-left corner (or over its tick-all box, `overTickAll`) while there is something to reset; its motion is `.reset-widths` in app.css. */
export function ResetWidthsButton({ active, onReset, overTickAll }: ResetWidthsButtonProps) {
    const t = useT();
    const [leaving, setLeaving] = useState(false);
    if (!active && !leaving) return null;

    const reset = (e: React.MouseEvent<HTMLButtonElement>) => {
        // The tick-all header ticks the page on a click
        e.stopPropagation();
        const header = e.currentTarget.closest('tr')!;
        // The button is about to go, so keyboard focus moves on to the first grip
        header.querySelector<HTMLElement>('[role=separator]')?.focus();
        setLeaving(true);
        onReset(header);
    };

    return (
        <button
            type="button"
            onClick={reset}
            onAnimationEnd={(e) => e.target === e.currentTarget && leaving && setLeaving(false)}
            data-leaving={leaving || undefined}
            data-over-tick-all={overTickAll || undefined}
            aria-label={t('table_reset_widths')}
            title={t('table_reset_widths')}
            className={cn(
                'reset-widths text-brand-ink focus-visible:outline-ring grid place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2',
                // Touch screens: a tap area of at least 40px, reaching past the button
                'absolute after:absolute',
                overTickAll
                    ? 'inset-0 m-auto h-7 w-7 cursor-pointer rounded-md [@media(pointer:coarse)]:after:-inset-1.5'
                    : 'top-0 left-0 z-[2] h-6.5 w-6.5 rounded-br-xl after:top-0 after:left-0 [@media(pointer:coarse)]:after:h-11 [@media(pointer:coarse)]:after:w-10',
            )}
        >
            <RotateCcw className={overTickAll ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden />
        </button>
    );
}

interface ResizeGripProps {
    label: string;
    min: number;
    /** The width the reader set, or undefined while the column has its own. */
    width: number | undefined;
    /** Nothing to the right to reach over, so the grip stays inside the column. */
    last: boolean;
    onResize: (px: number | undefined) => void;
    onDone: () => void;
}

/** The part of the grip's table that is on screen, inside every box that clips it. */
function visibleTable(grip: HTMLElement) {
    const table = grip.closest<HTMLElement>('[data-resize-area]') ?? grip.closest('table')!;
    let { left, right, bottom } = table.getBoundingClientRect();
    for (let box = table.parentElement; box && box !== document.body; box = box.parentElement) {
        if (getComputedStyle(box).overflow === 'visible') continue;
        const edge = box.getBoundingClientRect();
        left = Math.max(left, edge.left);
        right = Math.min(right, edge.right);
        bottom = Math.min(bottom, edge.bottom);
    }
    return { left, right, bottom };
}

const KEY_STEP: Record<string, number> = { ArrowLeft: -16, ArrowRight: 16 };

export function ResizeGrip({ label, min, width, last, onResize, onDone }: ResizeGripProps) {
    const t = useT();
    const stopDrag = useRef<(() => void) | null>(null);
    useEffect(() => () => stopDrag.current?.(), []);

    const cellWidth = (grip: HTMLElement) => grip.closest('th')?.offsetWidth ?? min;
    const gripRef = useRef<HTMLSpanElement>(null);
    // The width on screen, which a column without a set width only knows once drawn
    const announceWidth = () => gripRef.current?.setAttribute('aria-valuenow', String(cellWidth(gripRef.current)));
    useEffect(announceWidth);

    // A quick release would count as a fling, and the browser would drop the next tap
    useEffect(() => {
        const grip = gripRef.current!;
        const holdGestures = (e: TouchEvent) => e.preventDefault();
        grip.addEventListener('touchstart', holdGestures, { passive: false });
        return () => grip.removeEventListener('touchstart', holdGestures);
    }, []);

    // A finger covers the grip, so a line down the whole table shows the edge it drags
    const [touchDragging, setTouchDragging] = useState(false);
    const lineRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const line = lineRef.current;
        const grip = gripRef.current;
        if (!touchDragging || !line || !grip) return;
        const { top, right } = grip.closest('th')!.getBoundingClientRect();
        const table = visibleTable(grip);
        line.style.left = `${right - 2}px`;
        line.style.top = `${top}px`;
        line.style.height = `${Math.max(0, table.bottom - top)}px`;
        line.hidden = right < table.left || right > table.right + 1;
    });

    const startDrag = (e: React.PointerEvent<HTMLSpanElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        stopDrag.current?.();
        const grip = e.currentTarget;
        const { clientX: startX, pointerId, pointerType } = e;
        const startWidth = cellWidth(grip);
        let moved = false;
        let frame = 0;
        grip.setPointerCapture(pointerId);

        const move = (ev: PointerEvent) => {
            const distance = ev.clientX - startX;
            if (!moved && Math.abs(distance) < 3) return;
            if (!moved && pointerType !== 'mouse') setTouchDragging(true);
            moved = true;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => onResize(clampWidth(startWidth + distance, min)));
        };
        const end = (ev: PointerEvent) => {
            stop();
            if (!moved) return;
            onResize(clampWidth(startWidth + ev.clientX - startX, min));
            onDone();
        };
        const cancel = () => {
            stop();
            if (moved) onResize(width);
        };
        const cancelOnEscape = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            ev.stopPropagation();
            cancel();
        };
        const stop = () => {
            cancelAnimationFrame(frame);
            grip.removeEventListener('pointermove', move);
            grip.removeEventListener('pointerup', end);
            grip.removeEventListener('pointercancel', cancel);
            window.removeEventListener('keydown', cancelOnEscape, true);
            if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
            stopDrag.current = null;
            setTouchDragging(false);
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', cancel);
        window.addEventListener('keydown', cancelOnEscape, true);
        stopDrag.current = stop;
    };

    const reset = () => {
        onResize(undefined);
        onDone();
    };
    const stepWidth = (e: React.KeyboardEvent<HTMLSpanElement>) => {
        const step = KEY_STEP[e.key];
        if (!step) return;
        e.preventDefault();
        onResize(clampWidth(cellWidth(e.currentTarget) + step, min));
        onDone();
    };

    const grip = (
        <span
            ref={gripRef}
            role="separator"
            aria-orientation="vertical"
            aria-label={t('table_resize_column').replace('{column}', label)}
            aria-valuemin={min}
            aria-valuemax={MAX_COLUMN_WIDTH}
            title={t('table_resize_hint')}
            tabIndex={0}
            onFocus={announceWidth}
            onPointerDown={startDrag}
            onDoubleClick={reset}
            onKeyDown={stepWidth}
            className={cn(
                'after:bg-border hover:after:bg-brand focus-visible:after:bg-brand active:after:bg-brand absolute inset-y-0 z-[1] w-6 cursor-col-resize touch-none outline-none select-none after:absolute after:inset-y-1.5 after:w-0.5 after:rounded-full hover:after:inset-y-0 focus-visible:after:inset-y-0 active:after:inset-y-0',
                last ? 'right-0 after:right-0' : '-right-3 after:right-3',
            )}
        />
    );
    return (
        <>
            {grip}
            {touchDragging &&
                createPortal(
                    <div ref={lineRef} data-resize-line aria-hidden className="bg-brand pointer-events-none fixed z-[60] w-0.5" />,
                    document.body,
                )}
        </>
    );
}
