// Two-month range picker: nothing reaches the caller until "นำไปใช้"; the trigger reads the range in the
// system date format, or a caller's own button opens it. Values in and out are "YYYY-MM-DD" ('' when unset).
import { useT } from '@/lang';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { focusCalendarDay, ZoomDayPicker } from '@/shared/ui/zoom-day-picker';
import { useUiStore } from '@/stores/ui';
import { differenceInCalendarDays, format, isAfter, isSameDay, subMonths } from 'date-fns';
import { enUS, th } from 'date-fns/locale';
import { Calendar as CalendarIcon } from 'lucide-react';
import * as React from 'react';
import { getDefaultClassNames, type DateRange } from 'react-day-picker';

/** Parse "YYYY-MM-DD" as a LOCAL date (no timezone shift). */
function toDate(value: string): Date | undefined {
    const [y, m, d] = value.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : undefined;
}

const iso = (date: Date) => format(date, 'yyyy-MM-dd');

export function DateRangeInput({
    id,
    from,
    to,
    onChange,
    maxDate,
    maxDays,
    tooLongText,
    align = 'start',
    className,
    children,
}: {
    id?: string;
    /** ISO date-only strings, e.g. "2026-08-01" ('' when no range is set yet). */
    from: string;
    to: string;
    onChange: (from: string, to: string) => void;
    /** Last pickable day; later days are greyed out (e.g. today, for ranges the API caps at today). */
    maxDate?: Date;
    /** Longest range, both ends counted; a longer pick shows `tooLongText` and can't be applied. */
    maxDays?: number;
    tooLongText?: string;
    align?: 'start' | 'end';
    /** The field's classes; ignored when `children` supplies the trigger. */
    className?: string;
    /** A custom trigger button in place of the field. */
    children?: React.ReactElement;
}) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const locale = lang === 'th' ? th : enUS;
    const fmt = useDateFormat();
    const base = getDefaultClassNames();
    const [open, setOpen] = React.useState(false);
    const [draft, setDraft] = React.useState<DateRange | undefined>();

    const handleOpenChange = (next: boolean) => {
        if (next) {
            setDraft({ from: toDate(from), to: toDate(to) });
        }
        setOpen(next);
    };

    // A label names the button in place of its text, so the chosen range is its description
    const textId = React.useId();

    const pick = (day: Date) => {
        // A finished range (or none) → this click starts a new one; an earlier day restarts it too.
        if (!draft?.from || draft.to || day < draft.from) {
            setDraft({ from: day, to: undefined });
            return;
        }
        setDraft({ from: draft.from, to: day });
    };

    const apply = () => {
        if (draft?.from && draft.to) {
            onChange(iso(draft.from), iso(draft.to));
        }
        setOpen(false);
    };

    // The second month shown is the range's end (or today / maxDate when there is no range yet).
    const lastShown = toDate(to) ?? maxDate ?? new Date();
    const pickingEnd = !!draft?.from && !draft.to;
    // Mid-pick, show the start as a one-day range so it gets the edge look.
    const shown: DateRange | undefined = pickingEnd ? { from: draft?.from, to: draft?.from } : draft;
    // Saturdays and Sundays except the range's two ends (white-on-brand) and blocked days (greyed).
    const isWeekendText = (date: Date) =>
        !(shown?.from && isSameDay(date, shown.from)) && !(shown?.to && isSameDay(date, shown.to)) && !(maxDate && isAfter(date, maxDate));
    const edge = 'bg-brand/10 [&>button]:bg-brand [&>button]:hover:bg-brand [&>button]:font-medium [&>button]:text-white';
    const hint = !draft?.from ? t('date_range_pick_start') : t('date_range_pick_end');
    const tooLong = maxDays != null && !!draft?.from && !!draft.to && differenceInCalendarDays(draft.to, draft.from) + 1 > maxDays;

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                {children ?? (
                    <button
                        type="button"
                        id={id}
                        aria-describedby={textId}
                        className={cn(
                            'border-input bg-background flex h-10 items-center justify-between gap-2 rounded-md border px-3 text-sm transition-colors',
                            'hover:border-brand/50 focus:border-brand focus:ring-brand/15 focus:ring-[3px] focus:outline-hidden',
                            'data-[state=open]:border-brand data-[state=open]:ring-brand/15 data-[state=open]:ring-[3px]',
                            className,
                        )}
                    >
                        <span id={textId} className="truncate">
                            {from && to ? fmt.range(from, to) : t('pick_date')}
                        </span>
                        <CalendarIcon className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
                    </button>
                )}
            </PopoverTrigger>
            {/* Same layer as the filter panel, so a range opened inside one shows over it */}
            <PopoverContent align={align} className="z-[9999] w-auto select-none" aria-label={t('pick_date')} onOpenAutoFocus={focusCalendarDay}>
                <ZoomDayPicker
                    picker={{
                        mode: 'range',
                        numberOfMonths: 2,
                        selected: shown,
                        onSelect: (_, day) => pick(day),
                        classNames: {
                            range_start: cn(base.range_start, 'rounded-l-md', edge),
                            range_end: cn(base.range_end, 'rounded-r-md', edge),
                            range_middle: cn(
                                base.range_middle,
                                'bg-brand/10 [&>button]:text-brand [&>button]:hover:bg-brand/15 [&>button]:rounded-none',
                            ),
                        },
                    }}
                    startAt={subMonths(lastShown, 1)}
                    isWeekendText={isWeekendText}
                    max={maxDate}
                    locale={locale}
                />
                <div className="mt-2 flex items-center justify-between gap-4 border-t pt-3">
                    {draft?.from && draft.to ? (
                        <div className="flex flex-col">
                            <span className={cn('text-sm font-medium', tooLong && 'text-red-700 dark:text-red-400')}>
                                {fmt.range(iso(draft.from), iso(draft.to))}
                            </span>
                            {tooLong && (
                                <span role="alert" className="text-xs text-red-700 dark:text-red-400">
                                    {tooLongText}
                                </span>
                            )}
                        </div>
                    ) : (
                        <span className="text-muted-foreground text-xs">{hint}</span>
                    )}
                    <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                            {t('cancel')}
                        </Button>
                        <Button type="button" size="sm" disabled={!draft?.from || !draft.to || tooLong} onClick={apply}>
                            {t('apply')}
                        </Button>
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}
