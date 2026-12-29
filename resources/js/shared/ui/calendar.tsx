// Single-date calendar: pick a day, or jump through the month title (ZoomDayPicker).
import { cn } from '@/shared/lib/utils';
import { ZoomDayPicker } from '@/shared/ui/zoom-day-picker';
import { isSameDay, isSameMonth, type Locale } from 'date-fns';
import { getDefaultClassNames } from 'react-day-picker';

interface CalendarProps {
    /** Currently selected day (single-date). */
    selected?: Date;
    /** Fired when a day is picked, also the one already selected. */
    onSelect: (date: Date) => void;
    /** date-fns locale for month/weekday names. */
    locale?: Locale;
    /** Month shown on first open (defaults to the selected day or today). */
    defaultMonth?: Date;
    /** First and last day that can be picked; paging stops at their months. */
    min?: Date;
    max?: Date;
    className?: string;
}

export function Calendar({ selected, onSelect, locale, defaultMonth, min, max, className }: CalendarProps) {
    const base = getDefaultClassNames();
    return (
        <div className={cn('w-[252px] select-none', className)}>
            <ZoomDayPicker
                picker={{
                    mode: 'single',
                    required: true,
                    showOutsideDays: true,
                    selected,
                    onSelect,
                    classNames: {
                        selected: cn(base.selected, '[&>button]:bg-brand [&>button]:hover:bg-brand [&>button]:font-medium [&>button]:text-white'),
                        outside: cn(base.outside, 'text-muted-foreground/50'),
                    },
                }}
                startAt={defaultMonth ?? selected ?? new Date()}
                // The picked day is white on brand; other months' days stay faded
                isWeekendText={(date, month) => isSameMonth(date, month) && !(selected && isSameDay(date, selected))}
                marked={selected ?? null}
                min={min}
                max={max}
                locale={locale}
            />
        </div>
    );
}
