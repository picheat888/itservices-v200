import { useT } from '@/lang';
import { useCurrency } from '@/modules/settings';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { DialogTabs, type DialogTab } from '@/shared/components/dialog-tabs';
import { ModelPhoto } from '@/shared/components/model-photo';
import { ModelPhotoLightbox, type LightboxPhoto } from '@/shared/components/model-photo-lightbox';
import { RecordMissing, recordMissingContentClass } from '@/shared/components/record-missing';
import { RecordStamps } from '@/shared/components/record-stamps';
import { SectionLabel } from '@/shared/components/section-label';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRecordView } from '@/shared/hooks/use-record-view';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useTabFreshness } from '@/shared/hooks/use-tab-freshness';
import { isRecordMissing } from '@/shared/lib/http-errors';
import { localPair } from '@/shared/lib/local-name';
import { formatNumber } from '@/shared/lib/number';
import { cn } from '@/shared/lib/utils';
import type { StockItem, StockItemStatus } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooterBar, DialogTitle, focusDialogContentClass } from '@/shared/ui/dialog';
import { useUiStore } from '@/stores/ui';
import { Box, ExternalLink, History, Package, ShieldCheck, SquarePen, Warehouse } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useStockItem, useStockItemHistory } from '../hooks/use-stock';
import { ItemLotsTab } from './item-lots-tab';
import { ItemSerialsTab } from './item-serials-tab';
import { StockMovementsTab } from './stock-movements-tab';

const ITEM_TONE: Record<StockItemStatus, 'green' | 'amber' | 'red' | 'blue' | 'gray'> = {
    ok: 'green',
    low: 'amber',
    out: 'red',
    over: 'blue',
    dead: 'gray',
};

type TabId = 'overview' | 'movements' | 'lots' | 'serials';

/** A small label/value pair used in the meta grid and lot details. */
function Meta({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="min-w-0">
            <div className="text-muted-foreground text-[11px]">{label}</div>
            <div className="truncate text-sm">{children}</div>
        </div>
    );
}

/** A bold KPI cell in the Overview stat strip. */
function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
    return (
        <div className="px-4 py-3">
            <div className="text-muted-foreground text-[10px] font-medium">{label}</div>
            <div className="mt-0.5 text-xl leading-tight font-bold tabular-nums">{value}</div>
            {sub != null && <div className="text-muted-foreground mt-0.5 text-[11px]">{sub}</div>}
        </div>
    );
}

/**
 * StockItemDetailModal — read-only SKU detail as a tabbed focus dialog
 * (Overview / Movements / Lots / Serials); the last item is retained through the close animation.
 */
export function StockItemDetailModal({
    itemId,
    onClose,
    onEdit,
}: {
    itemId: number | null;
    onClose: () => void;
    onEdit?: (item: StockItem) => void;
}) {
    const fmt = useDateFormat();
    const t = useT();
    const fmtN = useNumberFormat();
    const lang = useUiStore((s) => s.lang);
    const { symbol } = useCurrency();
    const itemQuery = useStockItem(itemId);
    const { data } = itemQuery;
    // History is fetched here (same query key as the Movements tab) so the tab count is known up front
    const historyQuery = useStockItemHistory(itemId);
    const history = historyQuery.data;
    const open = itemId !== null;
    useRefetchOnOpen(open, itemQuery, historyQuery);
    // The id resolved to nothing: the record is gone, or the link was never valid
    const missing = isRecordMissing(itemQuery.error, data !== undefined);

    // Last item retained for the exit animation, never rendered under another item's id
    const { record: item } = useRecordView(itemId, data);

    const [tab, setTab] = useState<TabId>('overview');
    const marks = useTabFreshness(tab, { overview: [itemQuery], movements: [historyQuery], lots: [itemQuery], serials: [itemQuery] });
    const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);
    useEffect(() => {
        setTab('overview');
    }, [itemId]);

    const balances = useMemo(() => (item?.balances ?? []).filter((b) => b.qty > 0), [item]);
    const lots = (item?.lots ?? []).filter((l) => l.qty_remaining > 0);
    const serials = (item?.serials ?? []).filter((s) => s.status !== 'issued');

    const tabs: DialogTab<TabId>[] = [
        { id: 'overview', label: t('sub_overview'), refresh: marks.overview },
        { id: 'movements', label: t('stock_tab_movements'), count: history?.movements.length, refresh: marks.movements },
        { id: 'lots', label: t('stock_tab_lots'), count: lots.length, refresh: marks.lots },
        // Serials tab only exists for serialized items
        ...(item?.track_serial ? [{ id: 'serials' as TabId, label: t('stock_tab_serials'), count: serials.length, refresh: marks.serials }] : []),
    ];

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            {/* The not-found panel drops the fixed focus height */}
            <DialogContent className={cn(focusDialogContentClass, missing && recordMissingContentClass)}>
                {missing ? (
                    <RecordMissing onClose={onClose} />
                ) : !item ? (
                    <div className="space-y-4 px-6 py-6">
                        <DialogTitle className="text-base">{t('stock_detail')}</DialogTitle>
                        <DialogDescription className="sr-only">{t('stock_detail')}</DialogDescription>
                        <div className="bg-muted/50 h-20 animate-pulse rounded-xl" />
                        <div className="bg-muted/40 h-32 animate-pulse rounded-lg" />
                        <div className="bg-muted/30 h-48 animate-pulse rounded-lg" />
                    </div>
                ) : (
                    <>
                        {/* Header */}
                        <FocusDialogHeader
                            icon={Package}
                            media={
                                item.model_photo_url ? (
                                    <ModelPhoto
                                        size={56}
                                        src={item.model_photo_url}
                                        alt={item.model ?? item.name}
                                        onOpen={() =>
                                            setLightbox({ src: item.model_photo_url ?? '', model: item.model ?? item.name, brand: item.brand })
                                        }
                                        fallback={
                                            <div className="text-brand flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden>
                                                <Package className="h-8 w-8" strokeWidth={1.75} />
                                            </div>
                                        }
                                    />
                                ) : undefined
                            }
                            eyebrow={t('stock_item_eyebrow')}
                            title={item.name}
                            code={item.sku}
                            badgesBelow
                            srDescription={[item.sku, [item.brand, item.model].filter(Boolean).join(' ')].filter(Boolean).join(': ')}
                            titleSuffix={
                                <span
                                    className={cn(
                                        'inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold',
                                        item.track_serial ? 'bg-brand/10 text-brand-ink' : 'bg-muted text-muted-foreground',
                                    )}
                                >
                                    {item.track_serial ? <ShieldCheck className="h-3 w-3" aria-hidden /> : <Box className="h-3 w-3" aria-hidden />}
                                    {item.track_serial ? t('stock_serialized') : t('stock_qty_only')}
                                </span>
                            }
                            headerRight={
                                <div className="flex flex-col items-end gap-1">
                                    <StatusBadge tone={ITEM_TONE[item.status]}>{t(`stock_st_${item.status}` as Parameters<typeof t>[0])}</StatusBadge>
                                    <RecordStamps
                                        className="text-right"
                                        createdAt={item.created_at}
                                        createdBy={item.created_by_name}
                                        createdByTh={item.created_by_name_th}
                                        updatedAt={item.updated_at}
                                        updatedBy={item.updated_by_name}
                                        updatedByTh={item.updated_by_name_th}
                                    />
                                </div>
                            }
                        />

                        {/* Tab bar */}
                        <DialogTabs className="px-6" tabs={tabs} active={tab} onChange={setTab} />

                        {/* Body */}
                        <div
                            className={cn(
                                'min-h-0 flex-1 overscroll-contain',
                                tab === 'movements' ? 'overflow-hidden p-6' : 'overflow-y-auto px-6 py-5',
                            )}
                        >
                            {/* Overview */}
                            {tab === 'overview' && (
                                <div className="space-y-5">
                                    <div className="border-border bg-muted/20 divide-border/70 grid grid-cols-3 divide-x rounded-xl border">
                                        <Stat
                                            label={t('stock_current')}
                                            value={formatNumber(item.current_stock, lang)}
                                            sub={
                                                item.reserved != null && item.reserved > 0 ? (
                                                    <span className="flex flex-wrap gap-x-3">
                                                        <span>{t('stock_reserved_n').replace('{n}', fmtN(item.reserved))}</span>
                                                        <span>{t('stock_free_n').replace('{n}', fmtN(item.current_stock - item.reserved))}</span>
                                                    </span>
                                                ) : (
                                                    <span className="lowercase">{item.unit}</span>
                                                )
                                            }
                                        />
                                        <Stat
                                            label={t('stock_value')}
                                            value={
                                                <>
                                                    <span className="text-muted-foreground text-sm">{symbol}</span>
                                                    {formatNumber(item.total_value, lang, { decimals: 2 })}
                                                </>
                                            }
                                        />
                                        <Stat
                                            label={t('stock_avg_cost')}
                                            value={
                                                <>
                                                    <span className="text-muted-foreground text-sm">{symbol}</span>
                                                    {formatNumber(item.cost, lang, { decimals: 2 })}
                                                </>
                                            }
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
                                        <Meta label={t('stock_category')}>{localPair(item.category, item.category_th, lang) ?? '—'}</Meta>
                                        <Meta label={t('stock_brand_model')}>{[item.brand, item.model].filter(Boolean).join(' ') || '—'}</Meta>
                                        <Meta label={t('stock_unit')}>{item.unit}</Meta>
                                        <Meta label={t('stock_min_max')}>
                                            <span className="tabular-nums">
                                                {fmtN(item.min_stock)} / {fmtN(item.max_stock)}
                                            </span>
                                        </Meta>
                                        <Meta label={t('stock_warranty')}>{item.warranty ?? '—'}</Meta>
                                        <Meta label={t('stock_last_move')}>
                                            <span>{fmt.date(item.last_move_at)}</span>
                                        </Meta>
                                    </div>

                                    <div>
                                        <SectionLabel>{t('stock_by_warehouse')}</SectionLabel>
                                        {balances.length > 0 ? (
                                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                                {balances.map((b) => (
                                                    <div key={b.warehouse} className="border-border bg-card rounded-lg border px-3 py-2.5">
                                                        <div className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
                                                            <Warehouse className="h-3 w-3 shrink-0" aria-hidden />
                                                            <span className="truncate">{b.warehouse}</span>
                                                        </div>
                                                        <div className="mt-1 text-lg leading-none font-bold tabular-nums">
                                                            {fmtN(b.qty)}
                                                            <span className="text-muted-foreground ml-1 text-xs font-normal">{item.unit}</span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="text-muted-foreground rounded-lg border border-dashed py-4 text-center text-xs">—</div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Movements */}
                            {tab === 'movements' && itemId != null && <StockMovementsTab itemId={itemId} />}

                            {/* Lots */}
                            {tab === 'lots' && <ItemLotsTab lots={item.lots ?? []} />}

                            {/* Serials (tab only present when track_serial) */}
                            {tab === 'serials' && <ItemSerialsTab serials={serials} />}
                        </div>

                        {/* Footer — full history (left) / Edit (right) */}
                        <DialogFooterBar className="justify-start">
                            <a
                                href={`/stock/items/${item.id}/history`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring mr-auto inline-flex min-h-8 items-center gap-1.5 rounded text-sm font-medium focus-visible:ring-2 focus-visible:outline-hidden"
                            >
                                <History className="h-4 w-4" aria-hidden />
                                {t('stock_history_full')}
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                <span className="sr-only">{t('stock_opens_new_tab')}</span>
                            </a>
                            {onEdit && (
                                <Button variant="outline" onClick={() => onEdit(item)}>
                                    <SquarePen className="h-4 w-4" aria-hidden />
                                    {t('edit')}
                                </Button>
                            )}
                        </DialogFooterBar>
                    </>
                )}
            </DialogContent>
            <ModelPhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
        </Dialog>
    );
}
