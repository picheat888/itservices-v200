// Pure helpers for the Ticket & SLA tab: working minutes per day and the "≈ n working days" hint under each close target.
import type { TicketSlaClock, TicketSlaHours } from '../api/settingsApi';

export const minutesOf = (time: string | null) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null);
export const oneDecimal = (n: number) => String(Math.round(n * 10) / 10);
export const validHours = (h: number) => Number.isInteger(h) && h >= 1 && h <= 8760;

/** Minutes the business clock counts in one working day (window less the break). */
export function workMinutesPerDay(hours: TicketSlaHours): number {
    const breakLength = hours.break_start && hours.break_end ? minutesOf(hours.break_end)! - minutesOf(hours.break_start)! : 0;
    return minutesOf(hours.end)! - minutesOf(hours.start)! - breakLength;
}

/** The plain key, or `<key>_one` when the rounded count shows as 1 (EN singular; TH carries the same text). */
function countText(key: string, days: number, t: (key: string) => string): string {
    const n = oneDecimal(days);
    return t(n === '1' ? `${key}_one` : key).replace('{n}', n);
}

/** "≈ 3 working days" for a business-clock target, "≈ 30 days" for a non-stop one. */
export function daysHint(resolveHours: number, hours: TicketSlaHours, clock: TicketSlaClock, t: (key: string) => string): string {
    if (!validHours(resolveHours)) return '';
    if (clock === 'calendar') {
        const days = resolveHours / 24;
        return days >= 1 ? countText('set_sla_approx_calendar_days', days, t) : '';
    }
    const perDay = workMinutesPerDay(hours);
    if (perDay <= 0) return '';
    const days = (resolveHours * 60) / perDay;
    return days >= 1 ? countText('set_sla_approx_days', days, t) : t('set_sla_under_day');
}
