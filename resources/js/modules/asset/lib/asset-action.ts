// The form acting on one asset, held in ?action=<kind>-<id>, and who may open which.
import type { Asset } from '@/shared/types';

const KINDS = ['transfer', 'receive', 'recall', 'writeoff', 'lessor'] as const;

/** `lessor` returns a rented asset to its lessor. */
export type AssetActionKind = (typeof KINDS)[number];

export interface AssetActionPerms {
    transfer: boolean;
    receive: boolean;
    forceRecall: boolean;
    retire: boolean;
}

export const assetActionParam = (kind: AssetActionKind, id: number) => `${kind}-${id}`;

/** Null for anything but a known form and a real record id. */
export function parseAssetAction(param: string | null): { kind: AssetActionKind; id: number } | null {
    const [, kind, id] = /^([a-z]+)-([1-9]\d*)$/.exec(param ?? '') ?? [];
    const known = KINDS.find((k) => k === kind);
    return known ? { kind: known, id: Number(id) } : null;
}

/** The same rule as the button that opens the form, for a link, a reload or Forward. */
export function canOpenAssetAction(
    kind: AssetActionKind,
    asset: Pick<Asset, 'status' | 'source' | 'owner_employee_id'>,
    perms: AssetActionPerms,
): boolean {
    const { status } = asset;
    switch (kind) {
        case 'transfer':
            return perms.transfer && status === 'ready';
        case 'receive':
            return perms.receive && status === 'pending_return';
        case 'recall':
            if (status === 'deployed') return perms.forceRecall && !!asset.owner_employee_id;
            return perms.transfer && (status === 'pending_acceptance' || status === 'common');
        case 'writeoff':
            return perms.retire && status === 'ready';
        case 'lessor':
            return perms.retire && status === 'ready' && asset.source === 'rented';
    }
}
