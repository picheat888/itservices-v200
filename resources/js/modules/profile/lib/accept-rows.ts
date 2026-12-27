// The rows of "waiting for you to accept": what is pending now, plus those accepted or refused in this sitting, each kept in its place.
import type { AcceptFailureReason } from '@/modules/asset';
import type { Asset } from '@/shared/types';

/** One accept of this sitting: the asset, the row it was on, and why it failed, if it did. */
export interface AcceptAttempt {
    asset: Asset;
    row: number;
    failure?: AcceptFailureReason;
}

/** Still waiting on the reader: pending, and not already refused in this sitting. */
export function stillPending(assets: Asset[], attempts: ReadonlyMap<number, AcceptAttempt>): Asset[] {
    return assets.filter((a) => {
        const failure = attempts.get(a.id)?.failure;
        return a.status === 'pending_acceptance' && (failure === undefined || failure === 'retry');
    });
}

/** A recalled asset has left the list, so its row comes from the attempt, back at the place it held. */
export function acceptRows(assets: Asset[], attempts: ReadonlyMap<number, AcceptAttempt>): Asset[] {
    const rows = assets.filter((a) => a.status === 'pending_acceptance' || attempts.has(a.id));
    const listed = new Set(rows.map((a) => a.id));
    [...attempts.values()]
        .filter(({ asset }) => !listed.has(asset.id))
        .sort((a, b) => a.row - b.row)
        .forEach(({ asset, row }) => rows.splice(row, 0, asset));
    return rows;
}

/** What stays once the rest have been seen: only the rows worth another try. */
export function unsettled(attempts: ReadonlyMap<number, AcceptAttempt>): Map<number, AcceptAttempt> {
    return new Map([...attempts].filter(([, attempt]) => attempt.failure === 'retry'));
}
