// Words for accepts that did not go through: one toast per reason, naming the assets.
import type { Asset } from '@/shared/types';
import { countKey } from '../../../shared/lib/count-key.ts';
import { httpStatus } from '../../../shared/lib/http-errors.ts';

export interface AcceptFailure {
    asset: Pick<Asset, 'model' | 'serial' | 'asset_code'>;
    error: unknown;
}

const MAX_NAMED = 3;

const REASONS = {
    gone: { title: 'asset_accept_gone_title', body: 'asset_accept_gone' },
    refused: { title: 'asset_accept_gone_title', body: 'asset_refusal_accept_not_pending' },
    retry: { title: 'asset_accept_failed_title', body: 'asset_accept_failed' },
} as const;

export type AcceptFailureReason = keyof typeof REASONS;

/** 403: the hand-over is no longer this person's. 422: it is not waiting for acceptance any more. Anything else may work on another try. */
export function acceptFailureReason(error: unknown): AcceptFailureReason {
    const status = httpStatus(error);
    if (status === 403) return 'gone';
    return status === 422 ? 'refused' : 'retry';
}

/** The asset as its row shows it: the model, then the serial or the asset code. */
function assetLine({ model, serial, asset_code }: AcceptFailure['asset']): string {
    return model ? `${model} (${serial ?? asset_code})` : asset_code;
}

/** One toast per reason: how many, why, and the first names. */
export function acceptFailureToasts(failures: AcceptFailure[], t: (key: string) => string, formatCount: (n: number) => string) {
    return (['gone', 'refused', 'retry'] as const).flatMap((reason) => {
        const failed = failures.filter(({ error }) => acceptFailureReason(error) === reason);
        if (failed.length === 0) return [];

        const count = formatCount(failed.length);
        const { title, body } = REASONS[reason];
        const lines = [t(reason === 'gone' ? countKey(body, count) : body), ...failed.slice(0, MAX_NAMED).map(({ asset }) => assetLine(asset))];
        const unnamed = failed.length - MAX_NAMED;
        if (unnamed > 0) lines.push(t('asset_accept_more').replace('{n}', formatCount(unnamed)));
        return [{ title: t(countKey(title, count)).replace('{n}', count), message: lines.join('\n') }];
    });
}
