// The dragged column widths of one table: applied to its columns, and saved when a drag ends.
import type { Column } from '@/shared/components/data-table';
import { clampWidth, glideWidths, readWidths, saveWidths, type ColumnWidths } from '@/shared/lib/column-widths';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/** As long as the reset icon's turn (.reset-widths in app.css). */
const GLIDE_MS = 360;

/** What the widths need to know of a column. */
export type SizedColumn = Pick<Column<never>, 'key' | 'width' | 'resizeMin'>;

/** Takes up the space left over once every other column has a width of its own. */
export const SPARE_COLUMN: Column<unknown> = { key: '__spare', header: null, minWidth: '0px', render: () => null };

/** The columns with the reader's widths; a spare column joins them when no column is left to stretch. */
function applyWidths<C extends SizedColumn>(columns: C[], widths: ColumnWidths, gliding: boolean): C[] {
    // A glide passes through widths outside the drag limits: a stretched column can be wider than any drag
    const px = (c: C) => (gliding ? widths[c.key] : clampWidth(widths[c.key], c.resizeMin));
    const sized = columns.map((c) => (c.resizeMin && widths[c.key] ? { ...c, width: `${px(c)}px` } : c));
    if (sized.some((c) => !c.width)) return sized;
    // Before an actions column (the last one, not resizable) so it stays at the right edge
    const end = sized[sized.length - 1]?.resizeMin ? sized.length : sized.length - 1;
    return [...sized.slice(0, end), SPARE_COLUMN as unknown as C, ...sized.slice(end)];
}

export function useColumnWidths<C extends SizedColumn>(tableKey: string | undefined, columns: C[]) {
    const [widths, setWidths] = useState<ColumnWidths>(() => (tableKey ? readWidths(tableKey) : {}));
    const [gliding, setGliding] = useState(false);
    const latest = useRef(widths);
    const frame = useRef(0);
    useEffect(() => () => cancelAnimationFrame(frame.current), []);

    const show = (next: ColumnWidths, isGlide = false) => {
        cancelAnimationFrame(frame.current);
        setWidths(next);
        setGliding(isGlide);
    };

    /** Shows a width while dragging; undefined goes back to the column's own width. */
    const resize = (key: string, px: number | undefined) => {
        const next = { ...latest.current };
        if (px === undefined) delete next[key];
        else next[key] = px;
        latest.current = next;
        show(next);
    };
    const save = () => {
        if (tableKey) saveWidths(tableKey, latest.current);
    };

    /** Every column glides back to its own width, which only the drawn header can tell. */
    const resetAll = (header: HTMLElement) => {
        const from = widths;
        latest.current = {};
        save();
        flushSync(() => show({}));
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        const own: ColumnWidths = {};
        for (const cell of header.querySelectorAll<HTMLElement>('th[data-column]')) {
            const key = cell.dataset.column!;
            // 0 wide: hidden on this screen
            if (from[key] && cell.offsetWidth) own[key] = cell.offsetWidth;
        }
        const start = performance.now();
        const step = (now: number) => {
            const progress = Math.min(1, Math.max(0, (now - start) / GLIDE_MS));
            if (progress === 1) return show({});
            show(glideWidths(from, own, progress), true);
            frame.current = requestAnimationFrame(step);
        };
        step(start);
    };

    return { columns: tableKey ? applyWidths(columns, widths, gliding) : columns, widths, resize, save, resetAll };
}
