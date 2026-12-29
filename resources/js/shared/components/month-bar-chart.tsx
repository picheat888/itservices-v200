import { useT } from '@/lang';
import { EmptyState, type EmptyStateProps } from '@/shared/components/empty-state';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { VISIBLE_COLUMNS } from '@/shared/lib/chart-scroll';
import { countAxis } from '@/shared/lib/count-axis';
import { cn } from '@/shared/lib/utils';
import type { RefCallback } from 'react';

/** One column of the chart. `month` is the column's start: 'YYYY-MM-DD' (day, week), 'YYYY-MM' or 'YYYY'. */
export interface MonthBar {
    month: string;
    count: number;
}

/**
 * Vertical bar chart over a run of months, oldest left; the current column is solid brand. Draws only the bars.
 * Past columns are the brand tint baked onto the card colour, so guide lines never show through them.
 */
export type BarUnit = 'day' | 'week' | 'month' | 'year';

/** Sideways scrolling, from `useChartScroll`. `label` names the scroll area for screen readers. */
export interface BarChartScroll {
    ref: RefCallback<HTMLDivElement>;
    onScroll: () => void;
    hasOlder: boolean;
    label: string;
}

export function MonthBarChart({
    data,
    empty,
    className,
    unit = 'month',
    highlightLast = true,
    guides = false,
    scroll,
}: {
    data: MonthBar[];
    /** Shared empty state shown when every column is zero. */
    empty: EmptyStateProps;
    className?: string;
    unit?: BarUnit;
    /** Off for a period that ended in the past: no column is the current one. */
    highlightLast?: boolean;
    /** Horizontal guide lines at rounded counts, numbered on the left. */
    guides?: boolean;
    /** Keeps bars at a readable width and scrolls to the older ones; without it every column fits the card. */
    scroll?: BarChartScroll;
}) {
    const fmt = useDateFormat();
    const fmtN = useNumberFormat();
    const peak = Math.max(1, ...data.map((d) => d.count));
    const axis = countAxis(peak);
    const max = guides ? axis.top : peak;
    const lineAt = (value: number) => `${(1 - value / axis.top) * 100}%`;
    const lastIndex = highlightLast ? data.length - 1 : -1;
    // All zeroes shows the caller's empty state instead of empty bars
    const isEmpty = data.length === 0 || data.every((d) => d.count === 0);

    // Top line + the smaller one under it: day/week = day + month, month = month + 2-digit year, year = the year alone.
    const label = (start: string) => {
        const [y, , d] = start.split('-').map(Number);
        if (unit === 'year') return { mon: fmt.year(y), yy: '' };
        if (unit === 'day' || unit === 'week') return { mon: String(d), yy: fmt.month(start) };
        return { mon: fmt.month(start), yy: fmt.year(y).slice(-2) };
    };

    if (isEmpty) return <EmptyState {...empty} />;

    return (
        <div className={cn('flex h-[172px] gap-2.5 pt-[22px]', className)}>
            {/* Axis numbers, as wide as the top one */}
            {guides && (
                <div className="text-muted-foreground relative h-28 shrink-0 text-right text-[10.5px] leading-none tabular-nums" aria-hidden>
                    <span className="invisible block">{fmtN(axis.top)}</span>
                    {axis.ticks.map((tick) => (
                        <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: lineAt(tick) }}>
                            {fmtN(tick)}
                        </span>
                    ))}
                </div>
            )}

            <div className="relative min-w-0 flex-1">
                <div className="absolute inset-x-0 top-0 h-28">
                    {guides &&
                        axis.ticks.map((tick) => (
                            <div
                                key={tick}
                                aria-hidden
                                className={cn('absolute inset-x-0 border-t', tick === 0 ? 'border-input' : 'border-border')}
                                style={{ top: lineAt(tick) }}
                            />
                        ))}
                </div>
                {/* pt/-mt keep the numbers above the bars inside the scroll area */}
                <div
                    key={scroll && `${data[0].month}-${data.length}`}
                    {...(scroll && { ref: scroll.ref, onScroll: scroll.onScroll, role: 'region', 'aria-label': scroll.label, tabIndex: 0 })}
                    className={cn(
                        'relative',
                        scroll &&
                            'focus-visible:ring-ring -mt-[22px] overflow-x-auto overscroll-x-contain rounded-sm pt-[22px] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] [scrollbar-width:thin] focus-visible:ring-2 focus-visible:outline-none',
                        scroll?.hasOlder && '[mask-image:linear-gradient(to_right,transparent,black_44px)]',
                    )}
                >
                    <div style={scroll && { width: `${(data.length / VISIBLE_COLUMNS) * 100}%` }}>
                        <div className="flex h-28 items-end gap-2.5">
                            {data.map((d, i) => {
                                const now = i === lastIndex;
                                return (
                                    <div key={d.month} className="flex h-full flex-1 items-end justify-center">
                                        <div
                                            // min-h keeps an empty month visible as a baseline tick
                                            className={cn(
                                                'relative min-h-[3px] w-full max-w-[32px] rounded-t-md',
                                                now ? 'bg-brand' : 'bg-[color-mix(in_srgb,var(--brand)_35%,var(--card))]',
                                            )}
                                            style={{ height: `${(d.count / max) * 100}%` }}
                                        >
                                            <span
                                                className={cn(
                                                    'absolute -top-[18px] right-0 left-0 text-center text-[11px] font-semibold',
                                                    now ? 'text-brand' : 'text-muted-foreground',
                                                )}
                                            >
                                                {fmtN(d.count)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Column labels */}
                        <div className="mt-1.5 flex gap-2.5">
                            {data.map((d, i) => {
                                const now = i === lastIndex;
                                const { mon, yy } = label(d.month);
                                return (
                                    <div key={d.month} className="flex-1 text-center text-[10.5px] whitespace-nowrap">
                                        <b className={cn('block font-semibold', now ? 'text-brand' : 'text-foreground')}>{mon}</b>
                                        <span className="text-muted-foreground tabular-nums">{yy}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Legend swatch naming what the solid brand bar means, for cards that need to say it. */
export function CurrentMonthLegend() {
    const t = useT();
    return (
        <span className="text-muted-foreground inline-flex shrink-0 items-center gap-1.5 text-[11.5px]">
            <i className="bg-brand h-2.5 w-2.5 rounded-[3px]" />
            {t('current_month')}
        </span>
    );
}
