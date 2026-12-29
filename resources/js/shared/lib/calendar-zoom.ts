// Month and year maths for a calendar whose title jumps to a grid of months or years.
// Pure (no imports) so node tests can load it.

export const YEARS_PER_PAGE = 12;
export const YEAR_STEP = 10;

/** Months counted from year 0, so two months compare and add as numbers. */
export const monthIndex = (date: Date) => date.getFullYear() * 12 + date.getMonth();

/** The page of years that holds `year`; it starts on a decade. */
export const yearPageOf = (year: number) => year - (year % YEAR_STEP);

/** First month to show so that `picked` lands on `side` (0 = left), kept where every month shown is inside min and max. */
export function firstMonthFor(picked: number, side: number, monthsShown: number, min?: Date, max?: Date): Date {
    const latest = max ? monthIndex(max) - (monthsShown - 1) : Infinity;
    const earliest = min ? monthIndex(min) : -Infinity;
    const first = Math.max(Math.min(picked - side, latest), earliest);
    return new Date(Math.floor(first / 12), first % 12, 1);
}
