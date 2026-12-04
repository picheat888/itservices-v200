// Ticket & SLA tab: priority and request-type targets take fresh server values one item at a time, as the repair cells do.
import type { TicketSlaRequestTarget, TicketSlaTargets } from '../api/settingsApi';

type Target = TicketSlaTargets[string];

const sameTarget = (a: Target | undefined, b: Target | undefined) => (a && b ? a.resolve === b.resolve && a.clock === b.clock : a === b);

const sameRow = (a: TicketSlaRequestTarget | undefined, b: TicketSlaRequestTarget | undefined) =>
    a && b ? a.resolve === b.resolve && a.clock === b.clock && a.enabled === b.enabled : a === b;

/** Priority targets after a refresh: a priority still as it was in `base` takes the fresh target, one changed here keeps its own. */
export function rebaseTargets(base: TicketSlaTargets, draft: TicketSlaTargets, fresh: TicketSlaTargets): TicketSlaTargets {
    const next: TicketSlaTargets = {};
    for (const key of new Set([...Object.keys(fresh), ...Object.keys(draft), ...Object.keys(base)])) {
        const target = sameTarget(draft[key], base[key]) ? fresh[key] : draft[key];
        if (target) next[key] = target;
    }
    return next;
}

/**
 * Request rows after a refresh, by type and in the fresh order: a row still as it was in `base` takes the fresh row,
 * and a row changed here keeps its own.
 */
export function rebaseRequestRows(
    base: TicketSlaRequestTarget[],
    rows: TicketSlaRequestTarget[],
    fresh: TicketSlaRequestTarget[],
): TicketSlaRequestTarget[] {
    const byType = (list: TicketSlaRequestTarget[]) => new Map(list.map((row) => [row.type, row]));
    const baseRows = byType(base);
    const formRows = byType(rows);
    const freshRows = byType(fresh);
    const types = new Set([...fresh.map((row) => row.type), ...rows.map((row) => row.type)]);
    return [...types].flatMap((type) => {
        const row = sameRow(formRows.get(type), baseRows.get(type)) ? freshRows.get(type) : formRows.get(type);
        return row ? [row] : [];
    });
}
