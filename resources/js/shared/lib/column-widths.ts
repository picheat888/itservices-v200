// Column widths the reader dragged, remembered in this browser per table.

/** Width in px by column key; only the columns the reader changed. */
export type ColumnWidths = Record<string, number>;

export const MIN_COLUMN_WIDTH = 72;
/** Wider than a stretched column gets on a 2560px screen, so a drag never starts beyond it. */
export const MAX_COLUMN_WIDTH = 2400;

const storageKey = (tableKey: string) => `table.${tableKey}.widths`;

export const clampWidth = (px: number, min = MIN_COLUMN_WIDTH): number =>
    Number.isFinite(px) ? Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(min, px))) : min;

/** The widths `progress` (0 to 1) of the way back to the columns' own, slowing at the end. */
export function glideWidths(from: ColumnWidths, own: ColumnWidths, progress: number): ColumnWidths {
    const eased = 1 - (1 - progress) ** 3;
    return Object.fromEntries(Object.entries(own).map(([key, px]) => [key, from[key] + (px - from[key]) * eased]));
}

/** The saved widths; anything unreadable is left out. */
export function readWidths(tableKey: string): ColumnWidths {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(storageKey(tableKey)) ?? '{}');
        if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
        return Object.fromEntries(Object.entries(saved).filter(([, px]) => typeof px === 'number' && Number.isFinite(px)));
    } catch {
        return {};
    }
}

export function saveWidths(tableKey: string, widths: ColumnWidths): void {
    try {
        localStorage.setItem(storageKey(tableKey), JSON.stringify(widths));
    } catch {
        // Storage blocked: the widths hold for this visit only
    }
}
