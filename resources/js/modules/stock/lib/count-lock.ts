// The draft stock count that holds an item on any of the given warehouses, as StockCountLock refuses it (pure, node tests).
type Counting = { id: number; reference: string; warehouse: string | null };

/** The count holding one warehouse, named with that warehouse. */
export type CountHold = Counting;

/** The count that holds the item on this warehouse, or null when it is free there. An all-warehouse count (warehouse null) holds every one. */
export function countHoldFor(item: { counting?: Counting[] } | undefined, warehouse: string | null | undefined): CountHold | null {
    const hold = (item?.counting ?? []).find((c) => c.warehouse === null || c.warehouse === warehouse);
    return hold ? { ...hold, warehouse: warehouse ?? null } : null;
}

/** One hold per distinct warehouse of the list that is being counted; empty names are skipped. */
export function countHoldsFor(item: { counting?: Counting[] } | undefined, warehouses: (string | null | undefined)[]): CountHold[] {
    const names = [...new Set(warehouses.filter((w): w is string => !!w))];
    return names.map((w) => countHoldFor(item, w)).filter((h): h is CountHold => h !== null);
}

/** The draft count a new count of this warehouse (null = every warehouse) would overlap, as StockCountLock::overlap refuses it. */
export function countOverlapFor(item: { counting?: Counting[] } | undefined, warehouse: string | null): string | null {
    const hold = (item?.counting ?? []).find((c) => c.warehouse === null || warehouse === null || c.warehouse === warehouse);
    return hold?.reference ?? null;
}
