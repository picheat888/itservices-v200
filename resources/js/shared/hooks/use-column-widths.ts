// The dragged column widths of one table: applied to its columns, and saved when a drag ends.
import type { Column } from '@/shared/components/data-table';
import { clampWidth, readWidths, saveWidths, type ColumnWidths } from '@/shared/lib/column-widths';
import { useRef, useState } from 'react';

/** Takes up the space left over once every other column has a width of its own. */
export const SPARE_COLUMN: Column<unknown> = { key: '__spare', header: null, minWidth: '0px', render: () => null };

/** The columns with the reader's widths; a spare column joins them when no column is left to stretch. */
function applyWidths<T>(columns: Column<T>[], widths: ColumnWidths): Column<T>[] {
    const sized = columns.map((c) => (c.resizeMin && widths[c.key] ? { ...c, width: `${clampWidth(widths[c.key], c.resizeMin)}px` } : c));
    if (sized.some((c) => !c.width)) return sized;
    // Before an actions column (the last one, not resizable) so it stays at the right edge
    const end = sized[sized.length - 1]?.resizeMin ? sized.length : sized.length - 1;
    return [...sized.slice(0, end), SPARE_COLUMN as Column<T>, ...sized.slice(end)];
}

export function useColumnWidths<T>(tableKey: string | undefined, columns: Column<T>[]) {
    const [widths, setWidths] = useState<ColumnWidths>(() => (tableKey ? readWidths(tableKey) : {}));
    const latest = useRef(widths);

    /** Shows a width while dragging; undefined goes back to the column's own width. */
    const resize = (key: string, px: number | undefined) => {
        const next = { ...latest.current };
        if (px === undefined) delete next[key];
        else next[key] = px;
        latest.current = next;
        setWidths(next);
    };
    const save = () => {
        if (tableKey) saveWidths(tableKey, latest.current);
    };

    return { columns: tableKey ? applyWidths(columns, widths) : columns, widths, resize, save };
}
