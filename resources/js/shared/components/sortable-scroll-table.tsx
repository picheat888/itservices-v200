// A ScrollTable (rows scroll under a fixed header strip) whose headers sort and whose columns resize.
import { ResetWidthsButton, ResizeGrip, SortButton } from '@/shared/components/table-head-cell';
import { SPARE_COLUMN, useColumnWidths } from '@/shared/hooks/use-column-widths';
import { TABLE_HEAD } from '@/shared/lib/surface';
import { ARIA_SORT, nextSort, type SortDir, type TableSort } from '@/shared/lib/table-sort';
import { cn } from '@/shared/lib/utils';
import { useRef, type ReactNode, type RefObject, type UIEvent } from 'react';

export interface ScrollTableColumn {
    key: string;
    label: string;
    align?: 'left' | 'right' | 'center';
    /** The first direction a click on the header gives. */
    sortable: SortDir;
    /** The reader can drag the width, down to this many px; not on the last column, which takes the spare room. */
    resizeMin?: number;
    /** Every column but one has a width; that one stretches and keeps `minWidth`. */
    width?: string;
    minWidth?: string;
}

interface SortableScrollTableProps {
    columns: ScrollTableColumn[];
    sort: { value: TableSort | null; onChange: (next: TableSort | null) => void };
    /** The name the dragged widths are remembered under in this browser. */
    resizeKey: string;
    /** The frame: border, radius, sizing within its parent. */
    className?: string;
    /** The scrolling box, for scrolling a row into view. */
    bodyRef?: RefObject<HTMLDivElement | null>;
    /** Shown in the scrolling box under the table, e.g. an empty state. */
    after?: ReactNode;
    /** The <tbody> of the table. */
    children: ReactNode;
}

const TABLE = 'w-full min-w-(--table-min) table-fixed border-separate border-spacing-0 text-sm';

/** With every width set, the last column stretches in place of the spare one, so each row still has a cell per column. */
function stretchLast(columns: ScrollTableColumn[]): ScrollTableColumn[] {
    if (!columns.some((c) => c.key === SPARE_COLUMN.key)) return columns;
    const own = columns.filter((c) => c.key !== SPARE_COLUMN.key);
    const last = own[own.length - 1];
    return [...own.slice(0, -1), { ...last, width: undefined, minWidth: last.width }];
}

export function SortableScrollTable({ columns: givenColumns, sort, resizeKey, className, bodyRef, after, children }: SortableScrollTableProps) {
    const { columns: sized, widths, resize, save, resetAll } = useColumnWidths(resizeKey, givenColumns);
    const columns = stretchLast(sized);
    const headRef = useRef<HTMLDivElement>(null);
    const ownBodyRef = useRef<HTMLDivElement>(null);
    const rowsRef = bodyRef ?? ownBodyRef;

    // The strip and the rows move sideways together
    const follow = (other: RefObject<HTMLDivElement | null>) => (e: UIEvent<HTMLDivElement>) => {
        if (other.current) other.current.scrollLeft = e.currentTarget.scrollLeft;
    };
    const dirOf = (c: ScrollTableColumn) => (sort.value?.key === c.key ? sort.value.dir : undefined);
    const tableMin = `calc(${columns.map((c) => c.width ?? c.minWidth ?? '0px').join(' + ')})`;
    const colgroup = (
        <colgroup>
            {columns.map((c) => (
                <col key={c.key} style={c.width ? { width: c.width } : undefined} />
            ))}
        </colgroup>
    );

    return (
        <div
            data-resize-area
            className={cn('flex min-h-0 flex-col overflow-hidden', className)}
            style={{ '--table-min': tableMin } as React.CSSProperties}
        >
            {/* The header strip reserves the same scrollbar gutter as the rows, so the columns line up */}
            <div ref={headRef} onScroll={follow(rowsRef)} className={cn('shrink-0 overflow-hidden [scrollbar-gutter:stable]', TABLE_HEAD)}>
                {/* Only its buttons are read out; the rows' own table below has the column headers */}
                <table role="presentation" className={TABLE}>
                    {colgroup}
                    <thead>
                        <tr className="text-muted-foreground text-xs [--row-px:0.75rem] [--row-py:0.5rem]">
                            {columns.map((c, index) => (
                                <th key={c.key} data-column={c.key} title={c.label} className="border-border relative border-b p-0">
                                    {index === 0 && <ResetWidthsButton active={Object.keys(widths).length > 0} onReset={resetAll} />}
                                    <SortButton
                                        label={c.label}
                                        dir={dirOf(c)}
                                        picked={dirOf(c) !== undefined}
                                        align={c.align}
                                        onClick={() => sort.onChange(nextSort(sort.value, c.key, c.sortable, null))}
                                    />
                                    {c.resizeMin && (
                                        <ResizeGrip
                                            label={c.label}
                                            min={c.resizeMin}
                                            width={widths[c.key]}
                                            last={index === columns.length - 1}
                                            onResize={(px) => resize(c.key, px)}
                                            onDone={save}
                                        />
                                    )}
                                </th>
                            ))}
                        </tr>
                    </thead>
                </table>
            </div>
            <div ref={rowsRef} onScroll={follow(headRef)} className="min-h-0 overflow-auto overscroll-contain [scrollbar-gutter:stable]">
                <table className={TABLE}>
                    {colgroup}
                    <thead>
                        <tr>
                            {columns.map((c) => {
                                const dir = dirOf(c);
                                return (
                                    <th key={c.key} scope="col" aria-sort={dir && ARIA_SORT[dir]} className="h-0 border-0 p-0">
                                        <span className="sr-only">{c.label}</span>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    {children}
                </table>
                {after}
            </div>
        </div>
    );
}
