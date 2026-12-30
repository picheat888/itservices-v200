// My Profile drawer, Assets tab: hand-overs waiting for the reader's acceptance first,
// then the assets they hold, each with its return action.
import { useT } from '@/lang';
import {
    ACCEPT_KEY,
    acceptFailureReason,
    AssetTagBadge,
    AssetTypeIcon,
    useAssetMutations,
    type AcceptFailure,
    type AcceptFailureReason,
    type AcceptVariables,
} from '@/modules/asset';
import { HELD_STATUS_META, heldAssetName } from '@/modules/employee';
import { EmptyPane } from '@/shared/components/empty-pane';
import { ModelPhoto } from '@/shared/components/model-photo';
import { ModelPhotoLightbox, type LightboxPhoto } from '@/shared/components/model-photo-lightbox';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { localPair } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import type { Asset } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { useUiStore } from '@/stores/ui';
import { useMutationState } from '@tanstack/react-query';
import { Check, CheckCheck, Inbox, Loader2, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { acceptRows, stillPending, unsettled, type AcceptAttempt } from '../lib/accept-rows';
import { HeadRow, LoadingRows, PAGE, SectionHeading, ShowAllRow, TableCard } from './profile-table';

// Finished rows hold their place this long after the last accept
const SETTLE_MS = 3000;

// Column template shared by both tables; Tag and Serial columns from lg up
const ROW_GRID =
    'grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_132px] lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_150px] items-center gap-3 px-4';
const WIDE_ONLY = 'hidden lg:block';

/** A small dot separator between condensed metadata items. */
function Sep({ className }: { className?: string }) {
    return <span className={cn('bg-muted-foreground/50 h-[3px] w-[3px] shrink-0 rounded-full', className)} />;
}

function ColumnHeader({ dateLabel }: { dateLabel: string }) {
    const t = useT();
    return (
        <HeadRow grid={ROW_GRID}>
            <div>{t('emp_v_col_device')}</div>
            <div className={WIDE_ONLY}>{t('emp_v_col_tag')}</div>
            <div className={WIDE_ONLY}>{t('emp_v_col_serial')}</div>
            <div className="text-center">{dateLabel}</div>
            <div />
        </HeadRow>
    );
}

/** Brand in grey, then the model. */
function DeviceName({ asset, className }: { asset: Asset; className: string }) {
    const name = heldAssetName(asset);
    return (
        <span className={cn('truncate text-xs', className)} title={name.full}>
            {name.brand && <span className="text-muted-foreground font-medium">{name.brand} </span>}
            {name.model}
        </span>
    );
}

function TagCell({ tag }: { tag: string | null }) {
    return (
        <div className={cn('min-w-0', WIDE_ONLY)}>{tag ? <AssetTagBadge tag={tag} /> : <span className="text-muted-foreground text-xs">—</span>}</div>
    );
}

function SerialCell({ asset }: { asset: Asset }) {
    return <div className={cn('truncate text-xs', WIDE_ONLY)}>{asset.serial ?? asset.asset_code}</div>;
}

// Serial on the device cell's second line below lg
function InlineSerial({ asset }: { asset: Asset }) {
    return (
        <>
            <Sep className="lg:hidden" />
            <span className="truncate lg:hidden">{asset.serial ?? asset.asset_code}</span>
        </>
    );
}

export function MyAssetsTab({ assets, loading, canReturn }: { assets: Asset[]; loading: boolean; canReturn: boolean }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fmt = useDateFormat();
    const lang = useUiStore((s) => s.lang);
    const confirm = useConfirm();
    const { accept, reportAcceptFailures, requestReturn } = useAssetMutations();
    const [showAllPending, setShowAllPending] = useState(false);
    const [showAllHeld, setShowAllHeld] = useState(false);
    const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);
    const openPhoto = (a: Asset) => {
        if (a.model_photo_url) setLightbox({ src: a.model_photo_url, model: a.model ?? a.asset_code, brand: a.brand });
    };
    // Accepts of this sitting: their rows stay put with the result, so nothing shifts under a click
    const [attempts, setAttempts] = useState<ReadonlyMap<number, AcceptAttempt>>(() => new Map());
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

    // Ids with an accept in flight, read from the mutation cache
    const acceptingIds = useMutationState({
        filters: { mutationKey: ACCEPT_KEY, status: 'pending' },
        select: (mutation) => (mutation.state.variables as AcceptVariables).asset.id,
    });

    // Once no accept is in flight for a moment, the finished rows leave this table; one worth another try stays
    const hasSettled = unsettled(attempts).size < attempts.size;
    const accepting = acceptingIds.length > 0;
    useEffect(() => {
        if (!hasSettled || accepting) return;
        const timer = window.setTimeout(() => setAttempts(unsettled), SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [hasSettled, accepting]);

    if (loading) return <LoadingRows />;

    const pending = stillPending(assets, attempts);
    const pendingRows = acceptRows(assets, attempts);
    const held = assets.filter((a) => a.status !== 'pending_acceptance' && !attempts.has(a.id));
    const pendingShown = showAllPending ? pendingRows : pendingRows.slice(0, PAGE);
    const heldShown = showAllHeld ? held : held.slice(0, PAGE);

    /** Accepts the assets side by side: each row shows its result as it lands, one toast sums up the failures. */
    const acceptAssets = async (targets: Asset[]) => {
        const failures: AcceptFailure[] = [];
        // One row retried while a batch runs must not touch the batch's count
        const isBatch = targets.length > 1;
        const countOne = () => isBatch && setProgress((p) => p && { ...p, done: p.done + 1 });
        const mark = (asset: Asset, failure?: AcceptFailureReason) =>
            setAttempts((prev) => new Map(prev).set(asset.id, { asset, row: prev.get(asset.id)?.row ?? pendingRows.indexOf(asset), failure }));

        if (isBatch) setProgress({ done: 0, total: targets.length });
        await Promise.all(
            targets.map((asset) => {
                mark(asset);
                const onFailed = (error: unknown) => {
                    failures.push({ asset, error });
                    mark(asset, acceptFailureReason(error));
                    countOne();
                };
                // Rejects after onFailed has marked the row
                return accept.mutateAsync({ asset, onFailed }).then(countOne, () => undefined);
            }),
        );
        if (isBatch) setProgress(null);
        reportAcceptFailures(failures);
    };
    const acceptAll = async () => {
        const confirmed = await confirm({
            variant: 'edit',
            title: t('profile_assets_accept_all'),
            description: t('profile_assets_accept_all_confirm').replace('{n}', fmtN(pending.length)),
            confirmText: t('profile_assets_accept_all'),
        });
        if (confirmed) await acceptAssets(pending.filter((a) => !acceptingIds.includes(a.id)));
    };
    const typeLabel = (a: Asset) => localPair(a.type, a.type_th, lang);

    const onReturn = (a: Asset) =>
        confirm({
            variant: 'warn',
            title: t('asset_return'),
            description: t('my_assets_return_confirm'),
            entity: { name: heldAssetName(a).full, sub: a.asset_code },
            confirmText: t('asset_return'),
            action: () => requestReturn.mutateAsync({ id: a.id }),
        });

    return (
        <div className="flex flex-col gap-3.5">
            {/* Pending acceptance */}
            {pendingRows.length > 0 && (
                <TableCard className="border-emerald-500/30">
                    <div className="flex items-center gap-2 border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-2 text-[13px] font-extrabold text-emerald-700 dark:text-emerald-400">
                        <Inbox className="h-4 w-4 shrink-0" aria-hidden />
                        {t('profile_assets_pending_caption')}
                        <span className="font-bold">{fmtN(pending.length)}</span>
                        {(pending.length > 1 || progress) && (
                            <Button
                                size="sm"
                                variant="outline"
                                className="ml-auto h-7 border-emerald-500/40 text-emerald-700 tabular-nums hover:bg-emerald-500/10 dark:text-emerald-400"
                                onClick={acceptAll}
                                disabled={acceptingIds.length > 0}
                            >
                                {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
                                {progress
                                    ? t('asset_accept_progress').replace('{done}', fmtN(progress.done)).replace('{total}', fmtN(progress.total))
                                    : t('profile_assets_accept_all')}
                            </Button>
                        )}
                    </div>
                    <ColumnHeader dateLabel={t('profile_assets_col_handed_over')} />
                    {pendingShown.map((a, i) => {
                        const failure = attempts.get(a.id)?.failure;
                        const refused = failure === 'gone' || failure === 'refused';
                        const accepting = failure === undefined && acceptingIds.includes(a.id);
                        const accepted = !refused && a.status !== 'pending_acceptance';
                        return (
                            <div
                                key={a.id}
                                className={cn(
                                    ROW_GRID,
                                    'min-h-[52px] py-2',
                                    accepted || refused ? 'bg-muted/40 opacity-70' : 'bg-emerald-500/[0.04]',
                                    i > 0 && 'border-border/60 border-t',
                                )}
                            >
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <ModelPhoto
                                        size={40}
                                        src={a.model_photo_url}
                                        alt={heldAssetName(a).full}
                                        onOpen={() => openPhoto(a)}
                                        fallback={
                                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                                <AssetTypeIcon type={a.type} className="h-4 w-4" />
                                            </div>
                                        }
                                    />
                                    <div className="flex min-w-0 flex-col gap-0.5">
                                        <div className="flex min-w-0 items-center gap-1.5">
                                            <DeviceName asset={a} className="font-bold" />
                                            {!accepted && !refused && (
                                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                                    {t('my_assets_new')}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px] font-medium">
                                            {failure === 'retry' ? (
                                                <span className="text-destructive shrink-0">{t('asset_accept_row_retry')}</span>
                                            ) : (
                                                <span className="shrink-0">{typeLabel(a)}</span>
                                            )}
                                            <InlineSerial asset={a} />
                                            {a.last_reason && (
                                                <>
                                                    <Sep />
                                                    <span className="truncate">{a.last_reason}</span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <TagCell tag={a.tag} />
                                <SerialCell asset={a} />
                                <div className="text-center text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                    {fmt.date(a.handed_over_at)}
                                </div>
                                <div className="flex justify-end">
                                    {refused && (
                                        <span className="text-muted-foreground inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold">
                                            <X className="text-destructive h-4 w-4 shrink-0" aria-hidden />
                                            {t(failure === 'gone' ? 'asset_accept_row_gone' : 'asset_accept_row_refused')}
                                        </span>
                                    )}
                                    {accepted && (
                                        <span className="text-muted-foreground inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold">
                                            <CheckCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                            {t('profile_assets_accepted')}
                                        </span>
                                    )}
                                    {!accepted && !refused && (
                                        <Button
                                            size="sm"
                                            className="bg-emerald-700 text-white hover:bg-emerald-800"
                                            onClick={() => acceptAssets([a])}
                                            disabled={accepting}
                                        >
                                            {accepting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                            {t(failure === 'retry' ? 'retry' : 'asset_accept')}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    <ShowAllRow total={pendingRows.length} expanded={showAllPending} onToggle={() => setShowAllPending((v) => !v)} />
                </TableCard>
            )}

            {/* Held */}
            <SectionHeading title={t('profile_assets_held_heading')} count={held.length} />
            {held.length === 0 ? (
                <EmptyPane kind="empty" title={t('profile_empty_assets_held')} hint={t('profile_empty_assets_held_hint')} />
            ) : (
                <TableCard>
                    <ColumnHeader dateLabel={t('emp_v_col_received')} />
                    {heldShown.map((a, i) => {
                        const meta = HELD_STATUS_META[a.status] ?? null;
                        return (
                            <div key={a.id} className={cn(ROW_GRID, 'min-h-12 py-2', i > 0 && 'border-border/60 border-t')}>
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <ModelPhoto
                                        size={40}
                                        src={a.model_photo_url}
                                        alt={heldAssetName(a).full}
                                        onOpen={() => openPhoto(a)}
                                        fallback={
                                            <div className="bg-muted text-muted-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                                                <AssetTypeIcon type={a.type} className="h-4 w-4" />
                                            </div>
                                        }
                                    />
                                    <div className="flex min-w-0 flex-col gap-0.5">
                                        <DeviceName asset={a} className="font-medium" />
                                        <div className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px] font-medium">
                                            <span className="truncate">{typeLabel(a)}</span>
                                            <span className={cn('ml-1 h-1.5 w-1.5 shrink-0 rounded-full', meta?.dot ?? 'bg-muted-foreground')} />
                                            <span className="shrink-0">{meta ? t(meta.key) : a.status}</span>
                                            <InlineSerial asset={a} />
                                        </div>
                                    </div>
                                </div>
                                <TagCell tag={a.tag} />
                                <SerialCell asset={a} />
                                <div className="text-muted-foreground text-center text-xs font-semibold">{fmt.date(a.owned_since)}</div>
                                <div className="flex justify-end">
                                    {canReturn && a.status === 'deployed' && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => onReturn(a)}
                                            disabled={requestReturn.isPending && requestReturn.variables?.id === a.id}
                                        >
                                            <Undo2 className="h-4 w-4" />
                                            {t('asset_return')}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    <ShowAllRow total={held.length} expanded={showAllHeld} onToggle={() => setShowAllHeld((v) => !v)} />
                </TableCard>
            )}
            <ModelPhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
        </div>
    );
}
