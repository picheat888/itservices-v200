import { useT } from '@/lang';
import { useCurrency } from '@/modules/settings';
import { ClearFiltersButton } from '@/shared/components/clear-filters-button';
import { Column, DataTable } from '@/shared/components/data-table';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { FilterPopover } from '@/shared/components/filter-popover';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { NEW_ROW_CLASS, NewBadge } from '@/shared/components/new-badge';
import { RecordMissing, recordMissingContentClass } from '@/shared/components/record-missing';
import { ScrollTable } from '@/shared/components/scroll-table';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { StatusBadge, ToneDot } from '@/shared/components/status-badge';
import { TruncText } from '@/shared/components/trunc-text';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useDebouncedSearch } from '@/shared/hooks/use-debounced-search';
import { useListParams } from '@/shared/hooks/use-list-params';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useNewRows } from '@/shared/hooks/use-new-rows';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { usePageDialogs } from '@/shared/hooks/use-page-dialogs';
import { useRecordView } from '@/shared/hooks/use-record-view';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useTableSort } from '@/shared/hooks/use-table-sort';
import { isRecordMissing } from '@/shared/lib/http-errors';
import { searchLabel } from '@/shared/lib/search-words';
import type { TableSort } from '@/shared/lib/table-sort';
import { cn, toRecordId } from '@/shared/lib/utils';
import type { StockMovement, StockMovementType } from '@/shared/types';
import { buttonVariants } from '@/shared/ui/button';
import { detailDialogHeightClass, Dialog, DialogBody, DialogDescription, DialogTitle, FormDialogContent } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Skeleton } from '@/shared/ui/skeleton';
import { ArrowRight, Printer, Search, Tag } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { LotCard, LotCardSkeleton } from '../../components/lot-card';
import { LotsDrawnCard, LotsDrawnSkeleton } from '../../components/lots-drawn-card';
import {
    NEW_MOVEMENT_DETAIL,
    useMovementLots,
    useMovementSerials,
    useStockMovement,
    useStockMovements,
    useStockPrefetch,
} from '../../hooks/use-stock';
import { movementNote } from '../../lib/movement-note';
import { MV_META, MV_TONE_HEX } from '../shared';

// Types offered by the filter (and accepted from ?type=).
const MOVEMENT_TYPES: StockMovementType[] = ['receive', 'issue', 'return', 'transfer'];

// Small section heading inside the detail dialog.
const EYEBROW = 'text-muted-foreground text-xs font-semibold';

const SORT_KEYS = ['doc_no', 'moved_at', 'type', 'item', 'qty', 'unit_cost', 'value', 'from', 'to', 'reference', 'recorded_by'];
// The log is newest first
const SORT_FALLBACK: TableSort = { key: 'moved_at', dir: 'desc' };

export function MovementsTab() {
    const fmt = useDateFormat();
    const dateWidth = useDateColumnWidth();
    const t = useT();
    const fmtN = useNumberFormat();
    const pairOf = useLocalPair();
    const { format } = useCurrency();
    const typeFilterId = useId();
    // Type filter, page and rows-per-page live in the URL (?type, ?page, ?per).
    const list = useListParams();
    const sort = useTableSort(list, SORT_KEYS, SORT_FALLBACK);
    const { page, perPage } = list;
    const typeParam = list.get('type');
    const type = MOVEMENT_TYPES.includes(typeParam as StockMovementType) ? typeParam : 'all';
    const setType = (value: string) => list.setFilter('type', value === 'all' ? '' : value);
    const clearFilters = () => setType('all');
    // Search lives in ?search; the list asks the server once typing pauses.
    const search = list.get('search');
    const sentSearch = useDebouncedSearch(search);
    const {
        data: movementsPage,
        isLoading: movementsLoading,
        isFetching: movementsFetching,
        isPlaceholderData: movementsPlaceholder,
    } = useStockMovements({ type: type === 'all' ? undefined : type, search: sentSearch || undefined, page, per_page: perPage, ...sort.query });
    const movements = movementsPage?.data ?? [];
    // Movements the user just recorded stay on top for a minute
    const newMoves = useNewRows({
        scope: 'stock-movements',
        rows: movements,
        rowKey: (m) => m.id,
        detail: NEW_MOVEMENT_DETAIL,
        waiting: movementsFetching,
    });
    // The open movement is in the URL (?movement=<id>) so Back closes it and a reload or a link reopens it
    const moveId = toRecordId(list.get('movement') || null);
    const moveOpen = moveId !== null;
    const dialogs = usePageDialogs();
    const closeMove = () => dialogs.close(['movement']);
    // The row it opened from; with none (a link or a reload) the movement is read by id
    const [clicked, setClicked] = useState<StockMovement | null>(null);
    const seed = clicked?.id === moveId ? clicked : undefined;
    const moveQuery = useStockMovement(moveId, moveOpen && !seed);
    const moveMissing = isRecordMissing(moveQuery.error, (seed ?? moveQuery.data) !== undefined);
    // Last movement retained for the exit animation, never rendered under another id
    const { record: viewMove } = useRecordView(moveId, seed ?? moveQuery.data);
    const prefetch = useStockPrefetch();
    // Serial codes for the movement being viewed (fetched on demand for the detail dialog).
    const moveSerialsQuery = useMovementSerials(viewMove?.id ?? null, moveOpen);
    const moveSerials = useMemo(() => moveSerialsQuery.data ?? [], [moveSerialsQuery.data]);
    // The movement itself never changes once posted; its serials are asked again on open
    useRefetchOnOpen(moveOpen, moveSerialsQuery);
    // Lot a receive opened, or the lots an issue / return touched
    const showsLots = ['receive', 'issue', 'return'].includes(viewMove?.type ?? '');
    const moveLotsQuery = useMovementLots(viewMove?.id ?? null, moveOpen && showsLots);
    const receiveLot = moveLotsQuery.data?.lots[0];
    // Serial vs non-serial is only known once the serials have loaded (or failed: then no sticker block)
    const serialsSettled = moveSerialsQuery.isSuccess || moveSerialsQuery.isError;
    // The lot section waits for both reads, so the sticker block never pops in late
    const lotsPending = showsLots && !moveLotsQuery.isError && (!moveLotsQuery.data || (viewMove?.type === 'receive' && !serialsSettled));

    const columns: Column<(typeof movements)[number]>[] = [
        {
            key: 'doc_no',
            sortable: 'asc',
            resizeMin: 110,
            sticky: 'left',
            header: t('stock_doc_no'),
            width: '126px',
            className: 'whitespace-nowrap',
            render: (m) => (
                <div className="flex flex-col items-start gap-0.5">
                    <span className="text-xs font-semibold">{m.doc_no ?? '—'}</span>
                    {newMoves.isNew(m) && <NewBadge />}
                </div>
            ),
        },
        {
            key: 'moved_at',
            sortable: 'desc',
            resizeMin: 100,
            header: t('audit_time'),
            width: dateWidth,
            className: 'whitespace-nowrap',
            render: (m) => <DateTimeCell value={m.moved_at} />,
        },
        {
            key: 'type',
            sortable: 'asc',
            resizeMin: 110,
            header: t('stock_mv_type'),
            width: '114px',
            className: 'whitespace-nowrap',
            render: (m) => {
                const meta = MV_META[m.type];
                const Icon = meta.icon;
                return (
                    <StatusBadge tone={meta.tone} dot={false}>
                        <Icon className="h-3 w-3" aria-hidden />
                        {t(`stock_mv_${m.type}` as Parameters<typeof t>[0])}
                    </StatusBadge>
                );
            },
        },
        {
            key: 'item',
            sortable: 'asc',
            resizeMin: 140,
            header: t('stock_item'),
            minWidth: '12rem',
            render: (m) => (
                <div className="min-w-0">
                    <TruncText text={m.sku} className="text-xs" />
                    <TruncText text={m.item_name} className="text-muted-foreground text-xs" />
                </div>
            ),
        },
        {
            key: 'qty',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_qty'),
            align: 'right',
            width: '108px',
            render: (m) => <span className="font-bold tabular-nums">{fmtN(m.qty)}</span>,
        },
        {
            key: 'unit_cost',
            sortable: 'desc',
            resizeMin: 90,
            header: t('stock_unit_cost_short'),
            align: 'right',
            width: '110px',
            render: (m) => <span className="text-xs tabular-nums">{m.unit_cost != null ? format(m.unit_cost) : '—'}</span>,
        },
        {
            key: 'value',
            sortable: 'desc',
            resizeMin: 90,
            header: t('stock_value'),
            align: 'right',
            width: '110px',
            render: (m) => <span className="text-xs tabular-nums">{m.unit_cost != null ? format(m.unit_cost * m.qty) : '—'}</span>,
        },
        {
            key: 'from',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_events_from'),
            width: '130px',
            render: (m) => <TruncText text={m.from} className="text-sm" />,
        },
        {
            key: 'to',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_events_to'),
            width: '130px',
            render: (m) => <TruncText text={m.to} className="text-sm" />,
        },
        {
            key: 'reference',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_reference'),
            width: '120px',
            render: (m) => <TruncText text={m.reference} className="text-muted-foreground text-xs" />,
        },
        {
            key: 'recorded_by',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_by'),
            width: '150px',
            render: (m) => <TruncText text={pairOf(m.recorded_by, m.recorded_by_th)} className="text-sm" />,
        },
        {
            key: 'notes',
            resizeMin: 120,
            header: t('stock_notes'),
            minWidth: '10rem',
            render: (m) => <TruncText text={movementNote(m, t)} className="text-muted-foreground text-xs" />,
        },
    ];

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full max-w-xs">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" aria-hidden />
                    <Input
                        value={search}
                        onChange={(e) => list.setFilter('search', e.target.value)}
                        placeholder={t('stock_movements_tab_search')}
                        aria-label={searchLabel(t('stock_movements_tab_search'))}
                        name="search"
                        autoComplete="off"
                        className="pl-9 text-ellipsis"
                    />
                </div>
                <FilterPopover count={type !== 'all' ? 1 : 0} onClear={clearFilters} resultCount={movementsPage?.meta.total}>
                    {() => (
                        <div>
                            <label htmlFor={typeFilterId} className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
                                <Tag className="h-3.5 w-3.5" aria-hidden />
                                {t('stock_mv_type')}
                            </label>
                            <SearchableSelect
                                id={typeFilterId}
                                active={type !== 'all'}
                                value={type}
                                onChange={setType}
                                options={[
                                    { value: 'all', label: t('stock_all_types'), search: t('stock_all_types'), icon: <ToneDot tone="gray" /> },
                                    ...MOVEMENT_TYPES.map((k) => ({
                                        value: k,
                                        label: t(`stock_mv_${k}` as Parameters<typeof t>[0]),
                                        search: t(`stock_mv_${k}` as Parameters<typeof t>[0]),
                                    })),
                                ]}
                            />
                        </div>
                    )}
                </FilterPopover>
                <ClearFiltersButton active={type !== 'all'} onClear={clearFilters} />
            </div>
            <DataTable
                columns={columns}
                rows={movements}
                pinned={newMoves.pinned}
                rowKey={(m) => m.id}
                rowClassName={(m) => (newMoves.isNew(m) ? NEW_ROW_CLASS : undefined)}
                onRowClick={(m) => {
                    setClicked(m);
                    dialogs.open({ movement: String(m.id) });
                }}
                onRowIntent={prefetch.movement}
                loading={movementsLoading || (movementsFetching && movementsPlaceholder)}
                server={{ ...list.table.paging, total: movementsPage?.meta.total ?? 0 }}
                sort={sort.table}
                resizeKey="stock-movements"
                empty={
                    type !== 'all' || search.trim() !== ''
                        ? { kind: 'search', title: t('stock_empty_movements_search'), hint: t('stock_empty_movements_search_hint') }
                        : { title: t('stock_empty_movements'), hint: t('stock_empty_movements_hint') }
                }
            />

            {/* Movement detail — the per-entry audit-log view. */}
            <Dialog open={moveOpen} onOpenChange={(o) => !o && closeMove()}>
                {/* The not-found panel drops the fixed detail height */}
                <FormDialogContent className={cn(detailDialogHeightClass, moveMissing && recordMissingContentClass)}>
                    {moveMissing ? (
                        <RecordMissing onClose={closeMove} />
                    ) : !viewMove ? (
                        <MovementDetailLoading />
                    ) : (
                        (() => {
                            const meta = MV_META[viewMove.type];
                            const inbound = ['receive', 'return', 'adjust_up'].includes(viewMove.type);
                            const viewNote = movementNote(viewMove, t);
                            return (
                                <>
                                    <FocusDialogHeader
                                        icon={meta.icon}
                                        accent={MV_TONE_HEX[meta.tone]}
                                        eyebrow={viewMove.doc_no ?? '—'}
                                        title={t(`stock_mv_${viewMove.type}` as Parameters<typeof t>[0])}
                                        subtitle={
                                            viewMove.reference ? (
                                                <span className="text-muted-foreground text-xs">
                                                    {t('stock_reference')} {viewMove.reference}
                                                </span>
                                            ) : undefined
                                        }
                                        headerRight={<span className="text-muted-foreground text-xs">{fmt.dateTime(viewMove.moved_at)}</span>}
                                    />

                                    <DialogBody className="flex flex-col gap-6 space-y-0 overscroll-contain">
                                        {/* Item + signed quantity */}
                                        <div className="border-border flex items-center justify-between gap-3 rounded-xl border p-3.5">
                                            <div className="min-w-0">
                                                <div className="truncate text-sm font-semibold">{viewMove.item_name}</div>
                                                <div className="text-muted-foreground text-xs">
                                                    {t('stock_sku')}: {viewMove.sku}
                                                </div>
                                            </div>
                                            <div
                                                className={cn(
                                                    'shrink-0 text-2xl font-bold tabular-nums',
                                                    inbound ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive',
                                                )}
                                            >
                                                {inbound ? '+' : '−'}
                                                {fmtN(viewMove.qty)}
                                            </div>
                                        </div>

                                        {/* Source → destination (a return has no source; adjustments have neither). */}
                                        {!viewMove.from && viewMove.to ? (
                                            <div className="border-border rounded-xl border p-3">
                                                <div className={EYEBROW}>{viewMove.type === 'return' ? t('stock_to_warehouse') : t('stock_to')}</div>
                                                <div className="truncate text-sm">{viewMove.to}</div>
                                            </div>
                                        ) : viewMove.from || viewMove.to ? (
                                            <div className="border-border grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl border p-3">
                                                <div className="min-w-0">
                                                    <div className={EYEBROW}>
                                                        {viewMove.type === 'receive' ? t('stock_supplier') : t('stock_from')}
                                                    </div>
                                                    <div className="truncate text-sm">{viewMove.from || '—'}</div>
                                                </div>
                                                <ArrowRight className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden />
                                                <div className="min-w-0 text-right">
                                                    <div className={EYEBROW}>
                                                        {viewMove.type === 'receive' ? t('stock_warehouse') : t('stock_to')}
                                                    </div>
                                                    <div className="truncate text-sm">{viewMove.to || '—'}</div>
                                                </div>
                                            </div>
                                        ) : null}

                                        {/* Value: unit cost, qty, total (receive lots only) */}
                                        {viewMove.unit_cost != null && (
                                            <div>
                                                <div className={cn(EYEBROW, 'mb-1')}>{t('stock_value')}</div>
                                                <div className="border-border grid grid-cols-3 overflow-hidden rounded-lg border text-center text-sm">
                                                    <div className="bg-card px-2 py-2">
                                                        <div className={EYEBROW}>{t('stock_unit_cost')}</div>
                                                        <div className="mt-0.5 tabular-nums">{format(viewMove.unit_cost)}</div>
                                                    </div>
                                                    <div className="border-border bg-card border-l px-2 py-2">
                                                        <div className={EYEBROW}>{t('stock_qty')}</div>
                                                        <div className="mt-0.5 tabular-nums">{fmtN(viewMove.qty)}</div>
                                                    </div>
                                                    <div className="border-border bg-card border-l px-2 py-2">
                                                        <div className={EYEBROW}>{t('stock_mv_total')}</div>
                                                        <div className="mt-0.5 font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                                                            {format(viewMove.qty * viewMove.unit_cost)}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Lots: a skeleton shaped like the card while reading, retry if the read failed */}
                                        {lotsPending && (
                                            <div role="status">
                                                {viewMove.type === 'receive' ? (
                                                    <>
                                                        <div className={cn(EYEBROW, 'mb-1')}>{t('stock_recv_lots_title')}</div>
                                                        <LotCardSkeleton />
                                                    </>
                                                ) : (
                                                    <LotsDrawnSkeleton kind={viewMove.type === 'issue' ? 'issue' : 'return'} />
                                                )}
                                                <span className="sr-only">{t('loading')}</span>
                                            </div>
                                        )}
                                        {showsLots && moveLotsQuery.isError && <LoadFailedPanel onRetry={() => moveLotsQuery.refetch()} />}

                                        {/* Lot of this receive */}
                                        {!lotsPending && viewMove.type === 'receive' && receiveLot?.lot_no && (
                                            <div className="motion-content-in">
                                                <div className={cn(EYEBROW, 'mb-1')}>{t('stock_recv_lots_title')}</div>
                                                <LotCard
                                                    lotNo={receiveLot.lot_no}
                                                    warehouse={receiveLot.warehouse}
                                                    remaining={receiveLot.remaining}
                                                    state={receiveLot.state}
                                                    printable={moveSerialsQuery.isSuccess && moveSerials.length === 0}
                                                />
                                                {moveSerials.length > 0 && (
                                                    <p className="text-muted-foreground mt-1 text-xs">{t('stock_recv_serial_note')}</p>
                                                )}
                                            </div>
                                        )}

                                        {/* Lots drawn by an issue, or put back by a return */}
                                        {!lotsPending &&
                                            (viewMove.type === 'issue' || viewMove.type === 'return') &&
                                            moveLotsQuery.data &&
                                            moveLotsQuery.data.lots.length > 0 && (
                                                <div
                                                    className={cn(
                                                        'motion-content-in flex flex-col',
                                                        moveLotsQuery.data.lots.length > 3 ? 'min-h-56' : 'shrink-0',
                                                    )}
                                                >
                                                    <LotsDrawnCard data={moveLotsQuery.data} kind={viewMove.type} />
                                                </div>
                                            )}

                                        {/* Serial list + reprint labels (retroactive, e.g. for a Receive) */}
                                        {moveSerials.length > 0 && (
                                            <div className={cn('flex flex-col', moveSerials.length > 3 ? 'min-h-40' : 'shrink-0')}>
                                                <div className="mb-1 flex items-center justify-between gap-2">
                                                    <span className={EYEBROW}>{t('stock_serial_list')}</span>
                                                    <a
                                                        href={`/pdf/stock-movements/${viewMove.id}/labels`}
                                                        target="_blank"
                                                        rel="noopener"
                                                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                                                    >
                                                        <Printer className="h-3.5 w-3.5" aria-hidden />
                                                        {t('stock_print')}
                                                        <span className="sr-only">{t('stock_opens_new_tab')}</span>
                                                    </a>
                                                </div>
                                                <ScrollTable
                                                    className="border-border min-h-0 rounded-lg border"
                                                    tableClassName="w-full table-fixed text-sm"
                                                    cols={
                                                        <>
                                                            <col className="w-12" />
                                                            <col />
                                                        </>
                                                    }
                                                    heads={[{ label: '#' }, { label: t('stock_hist_serial') }]}
                                                    thClassName="px-3 py-1.5"
                                                    headRowClassName="text-muted-foreground text-left text-xs font-semibold"
                                                >
                                                    <tbody>
                                                        {moveSerials.map((s, i) => (
                                                            <tr key={s} className="border-border/60 border-t">
                                                                <td className="text-muted-foreground px-3 py-1.5 text-xs whitespace-nowrap tabular-nums">
                                                                    {i + 1}
                                                                </td>
                                                                <td className="px-3 py-1.5 text-xs whitespace-nowrap">{s}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </ScrollTable>
                                            </div>
                                        )}

                                        {/* Notes */}
                                        {viewNote && (
                                            <div>
                                                <div className={cn(EYEBROW, 'mb-1')}>{t('stock_notes')}</div>
                                                <div className="bg-muted/40 rounded-lg p-3 text-sm">{viewNote}</div>
                                            </div>
                                        )}

                                        {/* Recorded by (type-aware label) */}
                                        <div>
                                            <div className={EYEBROW}>
                                                {t(`stock_mv_${viewMove.type}` as Parameters<typeof t>[0])} {t('stock_by')}
                                            </div>
                                            <div className="text-sm">{pairOf(viewMove.recorded_by, viewMove.recorded_by_th) || '—'}</div>
                                        </div>
                                    </DialogBody>
                                </>
                            );
                        })()
                    )}
                </FormDialogContent>
            </Dialog>
        </div>
    );
}

/** The detail's own shape while a movement opened by a link or a reload loads: header, item and quantity, then its facts. */
function MovementDetailLoading() {
    const t = useT();
    return (
        <div className="flex min-h-0 flex-col" aria-busy="true">
            <DialogTitle className="sr-only">{t('stock_movements_tab')}</DialogTitle>
            <DialogDescription className="sr-only">{t('loading')}</DialogDescription>
            {/* Header: icon, document number and type, date */}
            <div className="flex items-center gap-3.5 px-6 pt-5 pb-4" aria-hidden>
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-2.5 w-24" />
                    <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-3 w-24" />
            </div>
            <div className="border-border/60 flex flex-col gap-6 border-t px-6 py-5" aria-hidden>
                {/* Item and signed quantity */}
                <Skeleton className="h-16 w-full rounded-xl" />
                {[0, 1, 2].map((i) => (
                    <div key={i} className="space-y-1.5">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-4 w-48" />
                    </div>
                ))}
            </div>
        </div>
    );
}
