// Repair targets as a fixed set of case type × technician pairs: load, tick, compare and save helpers for the Ticket & SLA tab.
import type { TicketCategory } from '@/shared/types';
import type { TicketSlaClock, TicketSlaWorkClassTarget } from '../api/settingsApi';

/** The two kinds of repair; 'standard' is never offered here (the backend refuses it). */
export const REPAIR_WORK_CLASSES = ['repair_internal', 'repair_vendor'] as const;
export type RepairWorkClass = (typeof REPAIR_WORK_CLASSES)[number];

export const REPAIR_WORK_CLASS_LABEL_KEY: Record<RepairWorkClass, string> = {
    repair_internal: 'set_sla_work_repair_internal',
    repair_vendor: 'set_sla_work_repair_vendor',
};

export type RepairPair = { category: TicketCategory; work_class: RepairWorkClass };
export type RepairCell = { resolve: number; clock: TicketSlaClock; enabled: boolean };
/** Cells by repairKey(); a pair with no cell, or a cell not enabled, is unticked. */
export type RepairCells = Record<string, RepairCell>;
export type ClockTarget = { resolve: number; clock: TicketSlaClock };

export const repairKey = (pair: Pick<RepairPair, 'category' | 'work_class'>) => `${pair.category}:${pair.work_class}`;
/** The hours field's id, which the error list jumps to. */
export const repairFieldId = (pair: RepairPair) => `sla-rep-${pair.category}-${pair.work_class}`;

/** Every pair, technician first so each technician's case types sit together. */
export function repairPairs(categories: readonly TicketCategory[]): RepairPair[] {
    return REPAIR_WORK_CLASSES.flatMap((work_class) => categories.map((category) => ({ category, work_class })));
}

export const isTicked = (cells: RepairCells, pair: RepairPair) => cells[repairKey(pair)]?.enabled === true;

/** The stored rows as cells; a stored row that is switched off loads unticked. */
export function cellsFrom(stored: TicketSlaWorkClassTarget[]): RepairCells {
    return Object.fromEntries(stored.map((row) => [repairKey(row), { resolve: row.resolve, clock: row.clock, enabled: row.enabled }]));
}

/**
 * Ticks a pair on. A pair that was ticked when the form opened gets its saved target back;
 * any other pair starts at the Medium priority target.
 */
export function tickCell(cells: RepairCells, opening: RepairCells, pair: RepairPair, medium: ClockTarget): RepairCells {
    const key = repairKey(pair);
    const saved = opening[key]?.enabled ? opening[key] : null;
    return { ...cells, [key]: { resolve: saved?.resolve ?? medium.resolve, clock: saved?.clock ?? medium.clock, enabled: true } };
}

/**
 * Ticks a pair off and puts back what the form opened with: a pair that had no row loses its cell, so ticking
 * one on and off again leaves the cells equal to the opening ones and the form takes fresh server values again.
 */
export function untickCell(cells: RepairCells, opening: RepairCells, pair: RepairPair): RepairCells {
    const key = repairKey(pair);
    if (!cells[key]) return cells;
    const next = { ...cells };
    if (opening[key]) next[key] = { ...opening[key], enabled: false };
    else delete next[key];
    return next;
}

const sameCell = (a: RepairCell | undefined, b: RepairCell | undefined) =>
    a && b ? a.resolve === b.resolve && a.clock === b.clock && a.enabled === b.enabled : a === b;

/**
 * The cells after a refresh of the stored settings, pair by pair: a pair still as it was in `base` takes the
 * fresh cell (or goes when the server has none), and a pair changed here keeps its cell.
 */
export function rebaseCells(base: RepairCells, cells: RepairCells, fresh: RepairCells): RepairCells {
    const next: RepairCells = {};
    for (const key of new Set([...Object.keys(fresh), ...Object.keys(cells), ...Object.keys(base)])) {
        const cell = sameCell(cells[key], base[key]) ? fresh[key] : cells[key];
        if (cell) next[key] = cell;
    }
    return next;
}

export function setCell(cells: RepairCells, pair: RepairPair, patch: Partial<ClockTarget>): RepairCells {
    const key = repairKey(pair);
    return cells[key] ? { ...cells, [key]: { ...cells[key], ...patch } } : cells;
}

/** Ticked pairs only, in grid order; an unticked pair is left out, so the server deletes it. */
export function repairPayload(cells: RepairCells, pairs: RepairPair[]): TicketSlaWorkClassTarget[] {
    return pairs
        .filter((pair) => isTicked(cells, pair))
        .map((pair) => {
            const cell = cells[repairKey(pair)];
            return { ...pair, resolve: cell.resolve, clock: cell.clock, enabled: true };
        });
}

/** Pairs that differ from the opening values; the hidden numbers of an unticked pair don't count. */
export function repairChanges(cells: RepairCells, opening: RepairCells, pairs: RepairPair[]): number {
    const signature = (c: RepairCells, pair: RepairPair) => {
        const cell = c[repairKey(pair)];
        return cell?.enabled ? `${cell.resolve}:${cell.clock}` : 'off';
    };
    return pairs.filter((pair) => signature(cells, pair) !== signature(opening, pair)).length;
}

export const tickedCount = (cells: RepairCells, pairs: RepairPair[]) => pairs.filter((pair) => isTicked(cells, pair)).length;
