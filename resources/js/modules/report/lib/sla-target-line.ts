// The small line under an SLA verdict in the reports: the target that case was measured by ("เป้า 8 ชม. ทำการ").
import { countText } from '../../../shared/lib/count-key.ts';

type Note = { minutes?: unknown; hours?: unknown; clock?: unknown };

/** The row's `{key}_note` in words; null without a target. A take target is whole hours when it can be. */
export function slaTargetLine(note: unknown, t: (key: string) => string, fmt: (n: number) => string): string | null {
    if (note === null || typeof note !== 'object') return null;
    const { minutes, hours, clock } = note as Note;
    let amount: string;
    if (typeof minutes === 'number') {
        amount =
            minutes % 60 === 0 ? countText(t, 'rep_rs_hours_business', fmt(minutes / 60)) : countText(t, 'rep_rs_minutes_business', fmt(minutes));
    } else if (typeof hours === 'number') {
        amount = countText(t, clock === 'calendar' ? 'rep_rs_hours_calendar' : 'rep_rs_hours_business', fmt(hours));
    } else {
        return null;
    }

    return t('rep_sla_target_line').replace('{t}', amount);
}
