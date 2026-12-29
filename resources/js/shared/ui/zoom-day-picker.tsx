// The day grid shared by Calendar and DateRangeInput: their common look, and a month title that opens a grid of months, then years.
import { useT } from '@/lang';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useFullDate } from '@/shared/hooks/use-full-date';
import { firstMonthFor, monthIndex, YEAR_STEP, yearPageOf, YEARS_PER_PAGE } from '@/shared/lib/calendar-zoom';
import { cn } from '@/shared/lib/utils';
import { format, type Locale } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { DayPicker, getDefaultClassNames, type ChevronProps, type DayPickerProps, type MonthProps } from 'react-day-picker';

const MIN_YEAR = 1970;
const MAX_YEAR = new Date().getFullYear() + 20;
const NAV_BUTTON =
    'touch-hit relative text-muted-foreground hover:text-foreground hover:bg-accent grid h-7 w-7 place-items-center rounded-md transition-colors';
/** For a popover's onOpenAutoFocus: focus starts on the picked day, else today or the month's first day. */
export function focusCalendarDay(event: Event) {
    const day = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-day] button[tabindex="0"]');
    if (!day) return;
    event.preventDefault();
    day.focus({ preventScroll: true });
}

const TITLE = 'hover:text-brand rounded-md px-2 py-1 text-sm font-semibold capitalize transition-colors';

interface Zoom {
    /** Which month on screen shows the grid instead of its days (0 = left); null when none does. */
    side: number | null;
    open: (side: number) => void;
    pick: (month: number, side: number) => void;
    /** The month whose title takes keyboard focus back after a pick. */
    focusTitle: React.RefObject<number | null>;
    marked: Date | null | undefined;
    min?: Date;
    max?: Date;
    locale?: Locale;
}

const ZoomContext = React.createContext<Zoom | null>(null);
const SideContext = React.createContext(0);

interface GridCellProps {
    label: string;
    /** The label in full for screen readers. */
    fullLabel?: string;
    active: boolean;
    current: boolean;
    disabled: boolean;
    onClick: () => void;
}

/** A cell of the months or years grid. */
function GridCell({ label, fullLabel, active, current, disabled, onClick }: GridCellProps) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            data-active={active || undefined}
            aria-label={fullLabel}
            aria-pressed={active}
            aria-current={current ? 'date' : undefined}
            className={cn(
                'grid h-10 place-items-center rounded-md text-sm capitalize transition-colors',
                'hover:bg-accent disabled:pointer-events-none disabled:opacity-30',
                active && 'bg-brand hover:bg-brand text-brand-foreground font-medium',
                !active && current && 'border-brand/60 border font-medium',
            )}
        >
            {label}
        </button>
    );
}

interface ViewHeaderProps {
    title: string;
    onTitleClick?: () => void;
    onPrev: () => void;
    onNext: () => void;
    prevDisabled: boolean;
    nextDisabled: boolean;
}

/** Title and paging arrows of the months and years grids. */
function ViewHeader({ title, onTitleClick, onPrev, onNext, prevDisabled, nextDisabled }: ViewHeaderProps) {
    const t = useT();
    const arrow = cn(NAV_BUTTON, 'disabled:pointer-events-none disabled:opacity-30');
    return (
        <div className="mb-2 flex h-8 items-center justify-between">
            <button type="button" onClick={onPrev} disabled={prevDisabled} className={arrow} aria-label={t('cal_prev')}>
                <ChevronLeft className="h-4 w-4" />
            </button>
            {onTitleClick ? (
                <button type="button" onClick={onTitleClick} className={TITLE}>
                    {title}
                </button>
            ) : (
                <span className="text-sm font-semibold">{title}</span>
            )}
            <button type="button" onClick={onNext} disabled={nextDisabled} className={arrow} aria-label={t('cal_next')}>
                <ChevronRight className="h-4 w-4" />
            </button>
        </div>
    );
}

/** Months of a year, or a page of years, in place of one month's days. */
function MonthYearGrid({ zoom, shown, side }: { zoom: Zoom; shown: Date; side: number }) {
    const { min, max, locale } = zoom;
    const fmt = useDateFormat();
    const today = new Date();
    const lowYear = min?.getFullYear() ?? MIN_YEAR;
    const highYear = max?.getFullYear() ?? MAX_YEAR;
    const marked = zoom.marked === undefined ? shown : zoom.marked;
    const [year, setYear] = React.useState(shown.getFullYear());
    // First year of the page of years; null while the months show
    const [yearPage, setYearPage] = React.useState<number | null>(null);
    const showsYears = yearPage !== null;

    // Keyboard focus follows into the new grid
    const cells = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        const cell =
            cells.current?.querySelector<HTMLElement>('[data-active]:enabled') ?? cells.current?.querySelector<HTMLElement>('button:enabled');
        cell?.focus({ preventScroll: true });
    }, [showsYears]);

    const isOutside = (month: number) => (min !== undefined && month < monthIndex(min)) || (max !== undefined && month > monthIndex(max));

    return (
        <div className="w-[252px]">
            {showsYears ? (
                <ViewHeader
                    title={`${fmt.year(yearPage)} – ${fmt.year(yearPage + YEARS_PER_PAGE - 1)}`}
                    onPrev={() => setYearPage(yearPage - YEAR_STEP)}
                    onNext={() => setYearPage(yearPage + YEAR_STEP)}
                    prevDisabled={yearPage <= lowYear}
                    nextDisabled={yearPage + YEAR_STEP > highYear}
                />
            ) : (
                <ViewHeader
                    title={fmt.year(year)}
                    onTitleClick={() => setYearPage(yearPageOf(year))}
                    onPrev={() => setYear(year - 1)}
                    onNext={() => setYear(year + 1)}
                    prevDisabled={year <= lowYear}
                    nextDisabled={year >= highYear}
                />
            )}
            <div ref={cells} className="grid grid-cols-3 gap-1.5">
                {showsYears
                    ? Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPage + i).map((y) => (
                          <GridCell
                              key={y}
                              label={fmt.year(y)}
                              active={marked?.getFullYear() === y}
                              current={today.getFullYear() === y}
                              disabled={y < lowYear || y > highYear}
                              onClick={() => {
                                  setYear(y);
                                  setYearPage(null);
                              }}
                          />
                      ))
                    : Array.from({ length: 12 }, (_, i) => new Date(year, i, 1)).map((month) => (
                          <GridCell
                              key={month.getMonth()}
                              label={format(month, 'MMM', { locale })}
                              fullLabel={`${format(month, 'LLLL', { locale })} ${fmt.year(year)}`}
                              active={!!marked && monthIndex(marked) === monthIndex(month)}
                              current={monthIndex(today) === monthIndex(month)}
                              disabled={isOutside(monthIndex(month))}
                              onClick={() => zoom.pick(monthIndex(month), side)}
                          />
                      ))}
            </div>
        </div>
    );
}

/** One month: its days, or the months and years grid while its title is open. */
function ZoomMonth({ calendarMonth, displayIndex, children, ...props }: MonthProps) {
    const zoom = React.useContext(ZoomContext)!;
    if (zoom.side === displayIndex) {
        return <MonthYearGrid zoom={zoom} shown={calendarMonth.date} side={displayIndex} />;
    }
    return (
        <SideContext.Provider value={displayIndex}>
            <div {...props}>{children}</div>
        </SideContext.Provider>
    );
}

/** The month's name, a button that opens the months grid. */
function ZoomTitle({ children }: { children?: React.ReactNode }) {
    const { open, focusTitle } = React.useContext(ZoomContext)!;
    const side = React.useContext(SideContext);
    const button = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        if (focusTitle.current !== side) return;
        focusTitle.current = null;
        button.current?.focus({ preventScroll: true });
    }, [focusTitle, side]);

    return (
        <>
            <span role="status" className="sr-only">
                {children}
            </span>
            <button ref={button} type="button" onClick={() => open(side)} className={TITLE}>
                {children}
            </button>
        </>
    );
}

function ZoomChevron({ orientation, className }: ChevronProps) {
    const Icon = orientation === 'left' ? ChevronLeft : ChevronRight;
    return <Icon className={cn('h-4 w-4', className)} aria-hidden />;
}

// Outside the component: a new identity on each render would remount the days and drop keyboard focus
const COMPONENTS = { Month: ZoomMonth, CaptionLabel: ZoomTitle, Chevron: ZoomChevron };

interface ZoomDayPickerProps {
    /** The caller's own react-day-picker props: mode, selection, extra classes and modifiers. */
    picker: DayPickerProps;
    /** The (first) month on opening. */
    startAt: Date;
    /** Saturdays and Sundays whose number is red; the caller leaves out selected and blocked days. */
    isWeekendText: (date: Date, firstMonth: Date) => boolean;
    /** The month marked in the grids: none when null, the one on screen when left out. */
    marked?: Date | null;
    min?: Date;
    max?: Date;
    locale?: Locale;
}

export function ZoomDayPicker({ picker, startAt, isWeekendText, marked, min, max, locale }: ZoomDayPickerProps) {
    const t = useT();
    const fmt = useDateFormat();
    const fullDate = useFullDate();
    const base = getDefaultClassNames();
    const monthsShown = picker.numberOfMonths ?? 1;
    const [month, setMonth] = React.useState(() => firstMonthFor(monthIndex(startAt), 0, monthsShown, min, max));
    const [side, setSide] = React.useState<number | null>(null);
    const focusTitle = React.useRef<number | null>(null);

    const zoom: Zoom = {
        side,
        open: setSide,
        pick: (picked, pickedSide) => {
            focusTitle.current = pickedSide;
            setMonth(firstMonthFor(picked, pickedSide, monthsShown, min, max));
            setSide(null);
        },
        focusTitle,
        marked,
        min,
        max,
        locale,
    };
    const caption = (date: Date) => `${format(date, 'LLLL', { locale })} ${fmt.year(date.getFullYear())}`;
    const navButton = cn(NAV_BUTTON, 'pointer-events-auto aria-disabled:pointer-events-none aria-disabled:opacity-30');

    return (
        <ZoomContext.Provider value={zoom}>
            <DayPicker
                {...picker}
                month={month}
                onMonthChange={setMonth}
                startMonth={min}
                endMonth={max}
                disabled={[...(min ? [{ before: min }] : []), ...(max ? [{ after: max }] : [])]}
                locale={locale}
                formatters={{ formatCaption: caption }}
                labels={{
                    labelPrevious: () => t('cal_prev_month'),
                    labelNext: () => t('cal_next_month'),
                    labelGrid: caption,
                    labelDayButton: (date, { today, selected }) =>
                        [fullDate(date), today && t('cal_today'), selected && t('cal_picked')].filter(Boolean).join(', '),
                }}
                // Weekends in bold red, like a wall calendar; both locales start the week on Sunday
                modifiers={{ weekend: { dayOfWeek: [0, 6] }, weekendText: (date: Date) => date.getDay() % 6 === 0 && isWeekendText(date, month) }}
                modifiersClassNames={{
                    weekend: '[&>button]:font-semibold',
                    weekendText: '[&>button]:text-destructive!',
                }}
                classNames={{
                    weekdays: cn(
                        base.weekdays,
                        '[&>th:first-child]:text-destructive [&>th:last-child]:text-destructive [&>th:first-child]:font-bold [&>th:last-child]:font-bold',
                    ),
                    months: cn(base.months, 'relative flex gap-6'),
                    month: cn(base.month, 'space-y-3'),
                    month_caption: cn(base.month_caption, 'flex h-8 items-center justify-center'),
                    nav: cn(base.nav, 'pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between'),
                    // An open grid has its own arrows in these places
                    button_previous: cn(base.button_previous, navButton, side === 0 && 'invisible'),
                    button_next: cn(base.button_next, navButton, side === monthsShown - 1 && 'invisible'),
                    month_grid: cn(base.month_grid, 'w-full border-collapse'),
                    weekday: cn(base.weekday, 'text-muted-foreground h-8 w-9 pb-1 text-[11px] font-normal'),
                    day: cn(base.day, 'p-0 text-center'),
                    day_button: cn(
                        base.day_button,
                        'hover:bg-accent grid h-9 w-9 place-items-center rounded-md text-sm font-normal transition-colors',
                    ),
                    today: cn(base.today, '[&>button]:border-brand/60 [&>button]:border'),
                    disabled: cn(base.disabled, 'opacity-40 [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent'),
                    hidden: cn(base.hidden, 'invisible'),
                    ...picker.classNames,
                }}
                components={COMPONENTS}
            />
        </ZoomContext.Provider>
    );
}
