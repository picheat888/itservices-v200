// "เคสที่ต้องจัดการ": one page of overdue, near-due and waiting cases, with the page counter in the footer.
import { cn } from '@/shared/lib/utils';
import { Fragment, useState } from 'react';
import { useMonitorDepartment, useMonitorT } from '../hooks/use-monitor-prefs';
import { dotSlots, type DotLook, type PageEntry } from '../lib/monitor-rows';
import { rowTimeWords, timeSizeClass, waitedWords } from '../lib/monitor-time';
import type { MonitorRow } from '../types';
import { MonitorAvatar } from './monitor-avatar';
import { GROUP_DOT, GROUP_INK, priorityDot, priorityKey } from './monitor-parts';

/** Left edge of each dot slot from -2 to 6 (index = slot + 2); a dot is 32 px wide, so slot n sits n × 32 px in. */
const SLOT_X = [
    '-translate-x-16',
    '-translate-x-8',
    'translate-x-0',
    'translate-x-8',
    'translate-x-16',
    'translate-x-24',
    'translate-x-32',
    'translate-x-40',
    'translate-x-48',
];

export function MustSeeList({
    page,
    pageIndex,
    pageCount,
    fill,
    now,
    isNew,
    motionFor,
    onPick,
}: {
    page: PageEntry[];
    pageIndex: number;
    pageCount: number;
    /** Rows stretch to share the height down to the footer, on a page with no room for another case */
    fill: boolean;
    now: number;
    isNew: (id: number) => boolean;
    /** row-in for a row new since the last board, monitor-flash for one that just went overdue */
    motionFor: (id: number) => string | undefined;
    /** Show this page, from a tapped dot */
    onPick: (page: number) => void;
}) {
    const t = useMonitorT();
    const { start, current, dots } = dotSlots(pageIndex, pageCount);
    // A far jump (the last page back to the first) swaps the dots in place instead of sweeping them across the row
    const [shownStart, setShownStart] = useState(start);
    const [dotSet, setDotSet] = useState(0);
    if (start !== shownStart) {
        setShownStart(start);
        if (Math.abs(start - shownStart) > 2) setDotSet((n) => n + 1);
    }

    return (
        <section className="bg-card flex min-h-0 flex-col overflow-hidden rounded-2xl border shadow-sm dark:shadow-none">
            <div className="flex h-[76px] shrink-0 items-center border-b-2 px-7">
                <h2 className="text-[32px] font-bold">{t('mon_list_title')}</h2>
            </div>

            {page.length === 0 ? (
                <div className="text-muted-foreground grid flex-1 place-content-center justify-items-center gap-3">
                    <b className="text-[40px] text-emerald-700 dark:text-emerald-400">{t('mon_calm_title')}</b>
                    <span className="text-[24px]">{t('mon_calm_hint')}</span>
                </div>
            ) : (
                // Keyed by page, so a new page fades in instead of cutting
                <div key={pageIndex} className={cn('motion-content-in flex min-h-0 flex-col motion-reduce:animate-none', fill && 'flex-1')}>
                    {page.map((entry) =>
                        entry.kind === 'head' ? (
                            <div
                                key={`head-${entry.group}`}
                                className={cn(
                                    'bg-muted dark:bg-muted/40 flex h-10 items-center gap-3 px-7 text-[21px] font-semibold',
                                    GROUP_INK[entry.group],
                                )}
                            >
                                <span className={cn('size-3 rounded-full', GROUP_DOT[entry.group])} aria-hidden />
                                <span>{t(`mon_group_${entry.group}`)}</span>
                                <span className="text-muted-foreground ml-auto font-normal">
                                    {t(entry.count === 1 ? 'mon_group_count_one' : 'mon_group_count').replace('{n}', String(entry.count))}
                                </span>
                            </div>
                        ) : (
                            <CaseRow
                                key={entry.row.id}
                                row={entry.row}
                                now={now}
                                isNew={isNew(entry.row.id)}
                                motion={motionFor(entry.row.id)}
                                fill={fill}
                            />
                        ),
                    )}
                </div>
            )}
            {pageCount > 1 && (
                <div className="text-muted-foreground mt-auto flex h-14 shrink-0 items-center justify-between border-t px-7 text-[24px] font-semibold">
                    <span className="whitespace-nowrap">
                        {t('mon_page')
                            .replace('{a}', String(pageIndex + 1))
                            .replace('{b}', String(pageCount))}
                    </span>
                    {/* Three dots at most, each opening its page; a faded dot opens the hidden page beside the window. The solid dot slides to the shown page */}
                    <span className="relative h-8 w-40 shrink-0">
                        <Fragment key={dotSet}>
                            {dots.map((dot) => (
                                <PageDot key={dot.page} page={dot.page} look={dot.look} slot={SLOT_X[dot.slot + 2]} onPick={onPick} />
                            ))}
                        </Fragment>
                        <span
                            className={cn(
                                'bg-foreground pointer-events-none absolute top-2 left-2 size-4 rounded-full transition-transform duration-300 ease-(--ease-enter) motion-reduce:transition-none',
                                SLOT_X[current + 2],
                            )}
                            aria-hidden
                        />
                    </span>
                </div>
            )}
        </section>
    );
}

/**
 * A page dot as a button in its slot: a ring for a page in the window (the solid dot lies over the shown one), faded beside the
 * window, and hidden beyond it, ready to slide in. A slot with no page stays empty.
 */
function PageDot({ page, look, slot, onPick }: { page: number; look: DotLook; slot: string; onPick: (page: number) => void }) {
    const t = useMonitorT();

    return (
        <button
            type="button"
            onClick={() => onPick(page)}
            aria-label={t('mon_page_go').replace('{n}', String(page + 1))}
            aria-current={look === 'current' ? 'page' : undefined}
            aria-hidden={look === 'hidden' || undefined}
            tabIndex={look === 'hidden' ? -1 : undefined}
            className={cn(
                'hover:bg-muted absolute top-0 left-0 grid size-8 place-items-center rounded-full transition-[translate,opacity] duration-300 ease-(--ease-enter) focus-visible:outline-3 focus-visible:outline-blue-600 motion-reduce:transition-none dark:focus-visible:outline-blue-400',
                slot,
                look === 'hidden' && 'pointer-events-none opacity-0',
            )}
        >
            <i
                className={cn(
                    'rounded-full transition-[width,height,border-width,border-color,background-color] duration-300 ease-(--ease-enter) motion-reduce:transition-none',
                    look === 'edge' || look === 'hidden' ? 'bg-muted-foreground/40 size-2.5' : 'size-4 border-2',
                    look === 'current' && 'border-foreground',
                    look === 'other' && 'border-muted-foreground',
                )}
            />
        </button>
    );
}

function CaseRow({ row, now, isNew, motion, fill }: { row: MonitorRow; now: number; isNew: boolean; motion?: string; fill: boolean }) {
    const t = useMonitorT();
    const departmentOf = useMonitorDepartment();
    const time = rowTimeWords(Date.parse(row.due_at), now, row.group === 'overdue', t);
    const timeInk =
        row.group === 'overdue' ? 'text-red-700 dark:text-red-400' : row.group === 'near' ? 'text-amber-800 dark:text-amber-400' : 'text-foreground';
    const prio = priorityKey(row.priority);

    return (
        <div
            className={cn(
                'border-border/60 grid grid-cols-[250px_140px_minmax(0,1fr)_250px] items-center gap-5 border-b px-7',
                fill ? 'min-h-[84px] flex-1 last:border-b-0' : 'h-[84px]',
                motion,
            )}
        >
            <div>
                <b className={cn('block leading-[1.1] whitespace-nowrap', timeSizeClass(time), timeInk)}>{time}</b>
                <span className="text-muted-foreground text-[19px]">{t(row.clock === 'response' ? 'mon_clock_response' : 'mon_clock_resolve')}</span>
            </div>
            <div className="flex items-center gap-2.5 text-[25px] font-semibold">
                {prio ? (
                    <>
                        <span className={cn('size-3.5 shrink-0 rounded-full', priorityDot(row.priority))} aria-hidden />
                        {t(prio)}
                    </>
                ) : (
                    <span className="text-muted-foreground font-normal">{t('mon_no_priority')}</span>
                )}
            </div>
            <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-3">
                    <b className="truncate text-[31px] leading-[1.25] font-semibold">{row.subject}</b>
                    {isNew && (
                        <span className="shrink-0 rounded-lg bg-blue-50 px-2.5 text-[19px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            {t('mon_new_tag')}
                        </span>
                    )}
                </div>
                <span className="text-muted-foreground block truncate text-[20px]">
                    {row.ticket_no}
                    {departmentOf(row) && <span className="ml-3">{departmentOf(row)}</span>}
                </span>
            </div>
            <Who row={row} now={now} />
        </div>
    );
}

function Who({ row, now }: { row: MonitorRow; now: number }) {
    const t = useMonitorT();

    if (row.assignee) {
        return (
            <div className="flex min-w-0 items-center gap-3 text-[24px] leading-[1.2]">
                <MonitorAvatar person={row.assignee} className="size-[46px] text-[19px]" />
                <span className="truncate">{row.assignee.name}</span>
            </div>
        );
    }

    return (
        <div className="flex min-w-0 items-center gap-3 text-[24px] leading-[1.2]">
            <span
                className="grid size-[46px] shrink-0 place-items-center rounded-full border-2 border-amber-600 text-[19px] font-bold text-amber-800 dark:border-amber-400 dark:text-amber-400"
                aria-hidden
            >
                ?
            </span>
            <span className={cn(row.group === 'overdue' ? 'text-foreground' : 'text-muted-foreground')}>
                {row.group === 'overdue' ? t('mon_unassigned') : waitedWords(now - Date.parse(row.created_at), t)}
            </span>
        </div>
    );
}
