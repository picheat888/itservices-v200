import { useT } from '@/lang';
import { ClearFiltersButton } from '@/shared/components/clear-filters-button';
import { Column, DataTable } from '@/shared/components/data-table';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { EmptyState } from '@/shared/components/empty-state';
import { FormErrorBanner } from '@/shared/components/field';
import { FilterPopover } from '@/shared/components/filter-popover';
import { NEW_ROW_CLASS, NewBadge } from '@/shared/components/new-badge';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { StatusBadge, ToneDot } from '@/shared/components/status-badge';
import { TruncText } from '@/shared/components/trunc-text';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useDebouncedSearch } from '@/shared/hooks/use-debounced-search';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useListParams } from '@/shared/hooks/use-list-params';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useNewRows } from '@/shared/hooks/use-new-rows';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { usePageDialogs } from '@/shared/hooks/use-page-dialogs';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { useTableSort } from '@/shared/hooks/use-table-sort';
import { followRowOnRemoval, rowSpotOf, type RowSpot } from '@/shared/lib/menu-return-focus';
import { digitsOnly } from '@/shared/lib/number';
import { REQUEST_APPROVE_BUTTON } from '@/shared/lib/request-meta';
import { searchLabel } from '@/shared/lib/search-words';
import { CARD_HEADING } from '@/shared/lib/surface';
import { cn, toRecordId } from '@/shared/lib/utils';
import type { IssueResult, StockRequest, StockRequestStatus } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogBody, DialogFooterBar, FormDialogContent } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { useToastStore } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { ArrowUpFromLine, Ban, Check, CircleDot, FilePlus2, Search, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { CountHoldNote } from '../../components/count-hold-note';
import { FulfilDone } from '../../components/fulfil-done';
import { LotPickBox } from '../../components/lot-pick-box';
import { RequestDetailDialog } from '../../components/request-detail-dialog';
import { RequestRowMenu } from '../../components/request-row-menu';
import { NEW_REQUEST_DETAIL, useStockItem, useStockPrefetch, useStockRequest, useStockRequestActions, useStockRequests } from '../../hooks/use-stock';
import { countHoldFor, countHoldsFor } from '../../lib/count-lock';
import { allocKey, greedyAlloc, prunePicks, refillAlloc } from '../../lib/fulfil-alloc';
import { toPickableLots, type PickableLot } from '../../lib/lot-pick';
import { stockRefusalText } from '../../lib/refusal';
import { REQ_TONE } from '../../lib/request-detail';

// Fulfilling takes stock out: the issue colour of the movement list
const FULFIL_ACCENT = '#7c3aed';

const requestNo = (r: StockRequest) => r.reference ?? `REQ-${String(r.id).padStart(4, '0')}`;

// Statuses offered by the filter (and accepted from ?status=).
const REQUEST_STATUS_FILTERS: StockRequestStatus[] = ['pending', 'approved', 'fulfilled', 'rejected', 'cancelled'];

// Small section heading inside the fulfill dialog.
const EYEBROW = 'text-muted-foreground text-xs font-semibold';

const SORT_KEYS = ['reference', 'requested_at', 'requester', 'item', 'qty', 'unit', 'status', 'decided', 'fulfilled'];

export function RequestsTab({
    can,
    onNew,
    onReturn,
}: {
    can: (p: string) => boolean;
    onNew: () => void;
    /** Opens the return drawer with this request chosen; `returnFocus` puts focus back on the row once it closes. */
    onReturn?: (requestId: number, returnFocus?: (e: Event) => void) => void;
}) {
    const fmt = useDateFormat();
    const dateWidth = useDateColumnWidth();
    const dateTimeLineWidth = useDateColumnWidth('text-xs', { oneLine: true });
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const fmtN = useNumberFormat();
    const pairOf = useLocalPair();
    const confirm = useConfirm();
    // Page and rows-per-page live in the URL (?page, ?per).
    const list = useListParams();
    const sort = useTableSort(list, SORT_KEYS, null);
    const { page, perPage } = list;
    const statusFilterId = useId();
    // Status filter lives in the URL too (?status).
    const statusParam = list.get('status');
    const status = REQUEST_STATUS_FILTERS.includes(statusParam as StockRequestStatus) ? statusParam : 'all';
    const setStatus = (value: string) => list.setFilter('status', value === 'all' ? '' : value);
    const clearFilters = () => setStatus('all');
    // Search lives in ?search; the list asks the server once typing pauses.
    const search = list.get('search');
    const sentSearch = useDebouncedSearch(search);
    // The API returns actionable requests first (await approval → await fulfillment), server-paginated.
    const {
        data: requestsPage,
        dataUpdatedAt: requestsReadAt,
        isLoading: requestsLoading,
        isFetching: requestsFetching,
        isPlaceholderData: requestsPlaceholder,
    } = useStockRequests({
        page,
        per_page: perPage,
        ...sort.query,
        status: status === 'all' ? undefined : status,
        search: sentSearch || undefined,
    });
    const requests = requestsPage?.data ?? [];
    // A request the user just submitted stays on top for a minute
    const newReqs = useNewRows({
        scope: 'stock-requests',
        rows: requests,
        rowKey: (r) => r.id,
        detail: NEW_REQUEST_DETAIL,
        waiting: requestsFetching,
    });
    const { approve, reject, cancel, fulfill } = useStockRequestActions();
    const prefetch = useStockPrefetch();
    const dialogs = usePageDialogs();
    // The request being fulfilled is in the URL (?fulfil=<id>), over the detail (?request=) when opened from it; the copy stays through the close animation
    const fulfilId = toRecordId(list.get('fulfil') || null);
    const [fulfillReq, setFulfillReq] = useState<StockRequest | null>(null);
    const fulfillOpen = can('fulfill') && fulfilId !== null && fulfillReq?.id === fulfilId;
    // A reload or a link has no request yet: read it by id
    const linkedFulfil = useStockRequest(fulfilId, can('fulfill') && !fulfillOpen);
    const [issueSerialIds, setIssueSerialIds] = useState<number[]>([]);
    // Warehouse filter for the serial pick list (large serialized SKUs span many warehouses).
    const [serialWh, setSerialWh] = useState<string>('all');
    // Per-warehouse qty to draw when fulfilling a quantity-only item (warehouse → qty).
    const [alloc, setAlloc] = useState<Record<string, number>>({});
    const [seedAlloc, setSeedAlloc] = useState<Record<string, number>>({});
    // Live item detail (on-hand + per-unit serials + balances) for the request being fulfilled.
    const fulfillItemQuery = useStockItem(fulfillReq?.stock_item_id ?? null, fulfillOpen);
    // Picks a refresh took away, said once above the picking area until the user picks again
    const [gone, setGone] = useState<{ serials: number; warehouses: string[] } | null>(null);
    // After a fulfil the dialog stays open on the ISS summary; `at` tells a refreshed item from the one read before
    const [lastFulfil, setLastFulfil] = useState<{ requestId: number; issue: IssueResult; prevStock: number; at: number } | null>(null);
    // Back can leave a fulfil still being sent: its result never shows on another request opened meanwhile
    const fulfilDone = lastFulfil !== null && lastFulfil.requestId === fulfillReq?.id ? lastFulfil : null;
    const fulfillItem = fulfillItemQuery.data;
    useRefetchOnOpen(fulfillOpen, fulfillItemQuery);
    // Request detail (board 12): the open request is in the URL (?request=<id>) so Back closes it and a reload, a link or a bell reopens it
    const detailId = toRecordId(list.get('request') || null);
    const closeDetail = () => {
        if (detailId !== null) dialogs.close(['request']);
    };
    // The row it opened from shows until the request itself is read
    const [detailReq, setDetailReq] = useState<StockRequest | null>(null);
    // When the row was read: the detail's own copy shows only once read at or after it
    const [detailReadAt, setDetailReadAt] = useState(0);

    // Count freeze: only the warehouses not being counted are issued from
    const freeBalances = (fulfillItem?.balances ?? []).filter((b) => !countHoldFor(fulfillItem, b.warehouse));

    // Only an approved request can be fulfilled; anything else in ?fulfil= is dropped
    useEffect(() => {
        if (fulfilId === null || fulfillOpen || linkedFulfil.isFetching) return;
        if (linkedFulfil.data?.id === fulfilId && linkedFulfil.data.status === 'approved') {
            setLastFulfil(null);
            setFulfillReq(linkedFulfil.data);
        } else if (!can('fulfill') || linkedFulfil.isError || linkedFulfil.data) {
            dialogs.close(['fulfil']);
        }
    }, [fulfilId, fulfillOpen, linkedFulfil.data, linkedFulfil.isError, linkedFulfil.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps

    // Seed once per request, when its item first loads: greedy allocation (largest warehouse first); a refresh only updates what is shown
    useSeedOnce(fulfillOpen && fulfillReq && fulfillItem ? fulfillReq.id : null, () => {
        setIssueSerialIds([]);
        setSerialWh('all');
        setGone(null);
        const next = greedyAlloc(freeBalances, fulfillReq?.qty ?? 0);
        setAlloc(next);
        setSeedAlloc(next);
    });
    // Fresh balances refill the allocation while it is still the seeded one; a changed allocation stays the user's
    useEffect(() => {
        if (!fulfillOpen || !fulfillItem || !fulfillReq || fulfilDone) return;
        const refill = refillAlloc(alloc, seedAlloc, freeBalances, fulfillReq.qty);
        if (refill) {
            setAlloc(refill);
            setSeedAlloc(refill);
        }
        // Serials or warehouses that left the stock or are now being counted drop out of the picks, so the user can choose again
        const pickable = (fulfillItem.serials ?? [])
            .filter((s) => s.status === 'in_stock' && !countHoldFor(fulfillItem, s.warehouse))
            .map((s) => s.id);
        const pruned = prunePicks(issueSerialIds, pickable, refill ? {} : alloc, freeBalances);
        if (pruned.goneSerials > 0) setIssueSerialIds(pruned.serialIds);
        if (pruned.goneWarehouses.length > 0) setAlloc(pruned.alloc);
        if (pruned.goneSerials > 0 || pruned.goneWarehouses.length > 0) {
            setGone({ serials: pruned.goneSerials, warehouses: pruned.goneWarehouses });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fulfillItem]);

    const onError = (e: unknown) => {
        useToastStore.getState().push(stockRefusalText(e, t), 'error');
    };

    // Request identity shown inside the confirm dialogs.
    const reqEntity = (r: (typeof requests)[number]) => ({
        name: `${r.sku ?? ''} ${r.item_name ?? ''} ×${fmtN(r.qty)}`,
        sub: `${t('stock_requester')}: ${pairOf(r.requester_name, r.requester_name_th)}`,
    });

    const confirmApprove = async (r: (typeof requests)[number]) => {
        await confirm({
            variant: 'edit',
            title: t('stock_approve_confirm'),
            entity: reqEntity(r),
            confirmText: t('stock_approve'),
            action: () => approve.mutateAsync(r.id),
            errorMessage: (e) => stockRefusalText(e, t),
        });
    };

    const confirmReject = async (r: (typeof requests)[number]) => {
        await confirm({
            variant: 'warn',
            title: t('stock_reject_confirm'),
            entity: reqEntity(r),
            description: r.is_own ? undefined : t('stock_cancel_notify'),
            confirmText: t('stock_reject'),
            action: () => reject.mutateAsync(r.id),
            errorMessage: (e) => stockRefusalText(e, t),
        });
    };

    const confirmCancel = async (r: (typeof requests)[number]) => {
        const note =
            r.status === 'approved'
                ? t('stock_cancel_note_approved')
                      .replace('{qty}', fmtN(r.qty))
                      .replace('{unit}', r.unit ?? '')
                : t('stock_cancel_note_pending');
        await confirm({
            variant: 'danger',
            icon: Ban,
            title: t('stock_cancel_confirm'),
            entity: reqEntity(r),
            description: r.is_own ? note : `${note} ${t('stock_cancel_notify')}`,
            confirmText: t('stock_cancel_request'),
            cancelText: t('close'),
            busyText: t('stock_cancel_busy'),
            doneText: t('stock_cancel_done'),
            action: () => cancel.mutateAsync(r.id),
            errorMessage: (e) => stockRefusalText(e, t),
        });
    };

    // The row (or its menu button) a dialog chain started from: detail, fulfil and the return drawer hand focus back to it
    const originRef = useRef<HTMLElement | null>(null);
    const originSpotRef = useRef<RowSpot | null>(null);
    const rememberOrigin = (el?: HTMLElement | null) => {
        const from = el ?? (document.activeElement as HTMLElement | null);
        if (from && from !== document.body && !from.closest('[role="dialog"], [role="menu"]')) {
            originRef.current = from;
            originSpotRef.current = rowSpotOf(from);
        }
    };
    const pressedInDetailRef = useRef<HTMLElement | null>(null);
    const returnFocus = (e: Event) => {
        e.preventDefault();
        // The detail is still open underneath: back to the button pressed there, or to the detail once that button is gone
        const under = [...document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"]')].at(-1);
        if (under) {
            const pressed = pressedInDetailRef.current;
            if (!under.contains(document.activeElement)) (pressed && under.contains(pressed) ? pressed : under).focus();
            return;
        }
        const origin = originRef.current;
        if (origin?.isConnected) origin.focus();
        // A fulfilled or cancelled row can leave the filtered list: focus moves to the row now in its place
        if (origin && originSpotRef.current) followRowOnRemoval(origin, originSpotRef.current);
    };

    const openDetail = (r: StockRequest, readAt = requestsReadAt) => {
        rememberOrigin();
        setDetailReq(r);
        setDetailReadAt(readAt);
        dialogs.open({ request: String(r.id) });
    };

    const openFulfil = (r: StockRequest) => {
        rememberOrigin();
        pressedInDetailRef.current = document.activeElement as HTMLElement | null;
        setFulfillReq(r);
        setLastFulfil(null);
        dialogs.open({ fulfil: String(r.id) });
    };

    // Opened from the detail, which is still underneath
    const overDetail = detailId !== null && detailId === fulfilId;
    // Fulfil done screen opened from the row → "ดูคำขอเบิก", in place so Back returns to the list; the row read before the fulfil still says approved until the fresh request lands
    const viewFulfilled = (r: StockRequest) => {
        setDetailReq({ ...r, status: 'fulfilled', issue_doc_no: fulfilDone?.issue.doc_no ?? r.issue_doc_no });
        setDetailReadAt(Date.now());
        dialogs.replace(
            (p) => {
                p.delete('fulfil');
                p.set('request', String(r.id));
            },
            ['request'],
        );
    };

    const returnFrom = (requestId: number) => {
        pressedInDetailRef.current = document.activeElement as HTMLElement | null;
        onReturn?.(requestId, returnFocus);
    };

    const hasRowButtons = [...requests, ...newReqs.pinned].some((r) => r.can_decide || (can('fulfill') && r.status === 'approved'));

    const columns: Column<(typeof requests)[number]>[] = [
        // English headers need more room than the Thai ones
        {
            key: 'reference',
            sortable: 'asc',
            resizeMin: 110,
            sticky: 'left',
            header: t('stock_request_no'),
            width: lang === 'th' ? '126px' : '146px',
            className: 'whitespace-nowrap',
            render: (r) => (
                <div className="flex flex-col items-start gap-0.5">
                    <span className="text-xs font-semibold">{requestNo(r)}</span>
                    {newReqs.isNew(r) && <NewBadge />}
                </div>
            ),
        },
        {
            key: 'requested_at',
            sortable: 'desc',
            resizeMin: 100,
            header: t('stock_requested_at'),
            width: `max(116px, ${dateWidth})`,
            className: 'whitespace-nowrap',
            render: (r) => <DateTimeCell value={r.created_at} />,
        },
        {
            key: 'requester',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_requester'),
            width: '180px',
            render: (r) => <TruncText text={pairOf(r.requester_name, r.requester_name_th)} className="text-sm font-medium" />,
        },
        {
            key: 'item',
            sortable: 'asc',
            resizeMin: 140,
            header: t('stock_item'),
            minWidth: '11rem',
            render: (r) => (
                <div className="min-w-0">
                    <TruncText text={r.sku} className="text-xs" />
                    <TruncText text={r.item_name} className="text-muted-foreground text-xs" />
                </div>
            ),
        },
        {
            key: 'qty',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_qty'),
            align: 'right',
            width: lang === 'th' ? '78px' : '108px',
            render: (r) => <span className="font-bold tabular-nums">{fmtN(r.qty)}</span>,
        },
        {
            key: 'unit',
            sortable: 'asc',
            resizeMin: 72,
            header: t('stock_unit'),
            width: '80px',
            render: (r) => <TruncText text={r.unit} className="text-muted-foreground text-xs lowercase" />,
        },
        {
            key: 'reason',
            resizeMin: 120,
            header: t('stock_reason'),
            minWidth: '9rem',
            render: (r) => <TruncText text={r.reason} className="text-sm" />,
        },
        {
            key: 'status',
            sortable: 'asc',
            resizeMin: 96,
            header: t('status'),
            width: '96px',
            className: 'whitespace-nowrap',
            render: (r) => (
                <div className="min-w-0">
                    <StatusBadge tone={REQ_TONE[r.status]}>{t(`stock_rq_${r.status}` as Parameters<typeof t>[0])}</StatusBadge>
                    {r.status === 'cancelled' && r.cancelled_by && (
                        <TruncText
                            text={t('stock_cancelled_by').replace('{name}', r.cancelled_by)}
                            className="text-muted-foreground mt-0.5 text-xs"
                        />
                    )}
                </div>
            ),
        },
        {
            key: 'decided',
            sortable: 'desc',
            resizeMin: 120,
            header: t('stock_approver'),
            width: `max(176px, ${dateTimeLineWidth})`,
            render: (r) => {
                const decidedAt = r.approved_at ?? r.rejected_at;
                return (
                    <div className="min-w-0">
                        <TruncText text={pairOf(r.approver_name, r.approver_name_th)} className="text-sm" />
                        {decidedAt && <div className="text-muted-foreground text-xs whitespace-nowrap">{fmt.dateTime(decidedAt)}</div>}
                    </div>
                );
            },
        },
        {
            key: 'fulfilled',
            sortable: 'desc',
            resizeMin: 120,
            header: t('stock_fulfilled_by'),
            width: `max(176px, ${dateTimeLineWidth})`,
            render: (r) => (
                <div className="min-w-0">
                    <TruncText text={pairOf(r.fulfilled_by, r.fulfilled_by_th)} className="text-sm" />
                    {r.fulfilled_at && <div className="text-muted-foreground text-xs whitespace-nowrap">{fmt.dateTime(r.fulfilled_at)}</div>}
                    {r.issue_doc_no && (
                        <div className="text-muted-foreground text-xs whitespace-nowrap" translate="no">
                            {r.issue_doc_no}
                        </div>
                    )}
                </div>
            ),
        },
        {
            key: 'actions',
            header: t('actions'),
            align: 'right',
            // Room for the buttons only when this page has a request the reader can approve or fulfill; the menu is on every row
            width: hasRowButtons ? 'clamp(146px, calc(146px + (100vw - 1100px) * 0.5), 216px)' : '72px',
            render: (r) => (
                <div className="flex justify-end gap-1.5">
                    {r.can_decide && (
                        <>
                            <Button
                                size="sm"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    confirmApprove(r);
                                }}
                                aria-label={t('stock_approve')}
                                title={t('stock_approve')}
                                className={REQUEST_APPROVE_BUTTON}
                            >
                                <Check className="h-3.5 w-3.5" aria-hidden />
                                <span className="hidden xl:inline">{t('stock_approve')}</span>
                            </Button>
                            <Button
                                size="sm"
                                variant="destructive"
                                aria-label={t('stock_reject')}
                                title={t('stock_reject')}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    confirmReject(r);
                                }}
                            >
                                <X className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                        </>
                    )}
                    {can('fulfill') && r.status === 'approved' && (
                        <Button
                            size="sm"
                            aria-label={t('stock_fulfill')}
                            title={t('stock_fulfill')}
                            onClick={(e) => {
                                e.stopPropagation();
                                openFulfil(r);
                            }}
                        >
                            <ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden />
                            <span className="hidden xl:inline">{t('stock_fulfill')}</span>
                        </Button>
                    )}
                    <RequestRowMenu
                        request={r}
                        requestNo={requestNo(r)}
                        onOpen={(row, trigger) => {
                            rememberOrigin(trigger);
                            openDetail(row);
                        }}
                        onCancel={confirmCancel}
                    />
                </div>
            ),
        },
    ];

    // Fulfill dialog derivations.
    const fulfillSerialized = !!fulfillItem?.track_serial;
    // Warehouses holding stock for this item — the rows of the allocation grid.
    const fulfillBalances = (fulfillItem?.balances ?? []).filter((b) => b.qty > 0);
    const totalAvailable = fulfillBalances.reduce((s, b) => s + b.qty, 0);
    // Serialized: every in-stock serial is pickable across all warehouses, FIFO (oldest received first).
    const fulfillInStock = (fulfillItem?.serials ?? [])
        .filter((s) => s.status === 'in_stock')
        .sort((a, b) => (a.received_at ?? '').localeCompare(b.received_at ?? ''));
    const freeSerials = fulfillInStock.filter((s) => !countHoldFor(fulfillItem, s.warehouse));
    // Per-warehouse counts for the filter chips.
    const serialWhCounts = fulfillInStock.reduce<Record<string, number>>((m, s) => {
        const k = s.warehouse ?? '—';
        m[k] = (m[k] ?? 0) + 1;
        return m;
    }, {});
    const visibleSerials = serialWh === 'all' ? fulfillInStock : fulfillInStock.filter((s) => (s.warehouse ?? '—') === serialWh);
    // Auto-pick the oldest `qty` serials (pure FIFO across all warehouses) in one click.
    const pickFifo = () => {
        setGone(null);
        setIssueSerialIds(freeSerials.slice(0, fulfillReq?.qty ?? 0).map((s) => s.id));
    };
    const allocTotal = Object.values(alloc).reduce((s, n) => s + n, 0);
    // Ready when the chosen units cover exactly the requested qty.
    const fulfillReady = fulfillSerialized ? !!fulfillReq && issueSerialIds.length === fulfillReq.qty : !!fulfillReq && allocTotal === fulfillReq.qty;
    const serialHolds = countHoldsFor(
        fulfillItem,
        fulfillInStock.map((s) => s.warehouse),
    );
    // Everything in stock is being counted: nothing can go out until the count closes
    const fulfillStuck = fulfillSerialized
        ? fulfillInStock.length > 0 && freeSerials.length === 0
        : fulfillBalances.length > 0 && fulfillBalances.every((b) => countHoldFor(fulfillItem, b.warehouse));
    // Above 0 the request still needs units, below 0 too many are chosen
    const fulfillMissing = fulfillReq && fulfillItem ? fulfillReq.qty - (fulfillSerialized ? issueSerialIds.length : allocTotal) : 0;
    const toggleIssueSerial = (id: number) => {
        setGone(null);
        setIssueSerialIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };
    const fulfillDirty = issueSerialIds.length > 0 || allocKey(alloc) !== allocKey(seedAlloc);
    const guardFulfillClose = useDiscardGuard(fulfillOpen && !fulfilDone && fulfillDirty);
    const closeFulfill = () => dialogs.close(['fulfil']);
    // The item's open lots in the shape the lot preview reads
    const fulfillLots: PickableLot[] = toPickableLots(fulfillItem);
    const lotNoById = new Map((fulfillItem?.lots ?? []).map((l) => [l.id, l.lot_no]));
    const serialLotNo = (lotId: number | null) => (lotId !== null ? (lotNoById.get(lotId) ?? null) : null);
    const serialsShowLots = fulfillInStock.some((s) => serialLotNo(s.stock_lot_id) !== null);
    // New on-hand: the refreshed item once it lands, until then the stock read before the fulfil less what went out
    const fulfilNewOnHand = fulfilDone
        ? fulfillItem && fulfillItemQuery.dataUpdatedAt > fulfilDone.at
            ? fulfillItem.current_stock
            : fulfilDone.prevStock - (fulfillReq?.qty ?? 0)
        : 0;

    const setAllocFor = (warehouse: string, max: number, raw: number) => {
        setGone(null);
        setAlloc((a) => ({ ...a, [warehouse]: Math.max(0, Math.min(max, Math.trunc(raw) || 0)) }));
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <div className="relative max-w-xs min-w-48 flex-1">
                        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" aria-hidden />
                        <Input
                            value={search}
                            onChange={(e) => list.setFilter('search', e.target.value)}
                            placeholder={t('stock_requests_search')}
                            aria-label={searchLabel(t('stock_requests_search'))}
                            name="search"
                            autoComplete="off"
                            className="pl-9 text-ellipsis"
                        />
                    </div>
                    <FilterPopover count={status !== 'all' ? 1 : 0} onClear={clearFilters} resultCount={requestsPage?.meta.total}>
                        {() => (
                            <div>
                                <label htmlFor={statusFilterId} className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
                                    <CircleDot className="h-3.5 w-3.5" aria-hidden />
                                    {t('status')}
                                </label>
                                <SearchableSelect
                                    id={statusFilterId}
                                    active={status !== 'all'}
                                    value={status}
                                    onChange={setStatus}
                                    options={[
                                        {
                                            value: 'all',
                                            label: t('stock_all_statuses'),
                                            search: t('stock_all_statuses'),
                                            icon: <ToneDot tone="gray" />,
                                        },
                                        ...REQUEST_STATUS_FILTERS.map((k) => ({
                                            value: k,
                                            label: t(`stock_rq_${k}` as Parameters<typeof t>[0]),
                                            search: t(`stock_rq_${k}` as Parameters<typeof t>[0]),
                                            icon: <ToneDot tone={REQ_TONE[k]} />,
                                        })),
                                    ]}
                                />
                            </div>
                        )}
                    </FilterPopover>
                    <ClearFiltersButton active={status !== 'all'} onClear={clearFilters} />
                </div>
                {can('request') && (
                    <Button onClick={onNew}>
                        <FilePlus2 className="h-4 w-4" aria-hidden />
                        {t('stock_request')}
                    </Button>
                )}
            </div>
            <DataTable
                columns={columns}
                rows={requests}
                pinned={newReqs.pinned}
                rowKey={(r) => r.id}
                rowClassName={(r) => (newReqs.isNew(r) ? NEW_ROW_CLASS : undefined)}
                onRowClick={(r) => openDetail(r)}
                onRowIntent={(r) => prefetch.request(r, can('view'))}
                loading={requestsLoading || (requestsFetching && requestsPlaceholder)}
                server={{ ...list.table.paging, total: requestsPage?.meta.total ?? 0 }}
                sort={sort.table}
                resizeKey="stock-requests"
                empty={
                    status !== 'all' || search.trim() !== ''
                        ? { kind: 'search', title: t('stock_empty_requests_search'), hint: t('stock_empty_requests_search_hint') }
                        : { title: t('stock_empty_requests'), hint: t('stock_empty_requests_hint') }
                }
            />

            <RequestDetailDialog
                requestId={detailId}
                row={detailReq}
                readAt={detailReadAt}
                onClose={closeDetail}
                requestNo={requestNo}
                canViewStock={can('view')}
                onApprove={confirmApprove}
                onReject={confirmReject}
                onCancel={confirmCancel}
                onFulfil={can('fulfill') ? openFulfil : undefined}
                onReturn={can('return') && onReturn ? returnFrom : undefined}
                onCloseAutoFocus={returnFocus}
            />

            {/* Fulfill — review the deduction and issue stock to the requester from here. */}
            <Dialog open={fulfillOpen} onOpenChange={(o) => !o && guardFulfillClose(closeFulfill)}>
                <FormDialogContent onCloseAutoFocus={returnFocus}>
                    {fulfilDone && fulfillReq ? (
                        <FulfilDone
                            requestId={fulfillReq.id}
                            requestNo={requestNo(fulfillReq)}
                            itemName={fulfillReq.item_name}
                            qty={fulfillReq.qty}
                            newOnHand={fulfilNewOnHand}
                            recipient={pairOf(fulfillReq.requester_name, fulfillReq.requester_name_th) ?? fulfillReq.requester_name}
                            issue={fulfilDone.issue}
                            onViewRequest={overDetail ? undefined : () => viewFulfilled(fulfillReq)}
                            onDone={closeFulfill}
                        />
                    ) : (
                        <>
                            <FocusDialogHeader
                                icon={ArrowUpFromLine}
                                accent={FULFIL_ACCENT}
                                eyebrow={t('stock')}
                                title={t('stock_fulfill')}
                                code={fulfillReq ? requestNo(fulfillReq) : undefined}
                                srDescription={t('stock_fulfill_desc')}
                            />
                            <DialogBody locked={fulfill.isPending} scrollsInside>
                                {fulfillReq && (
                                    <div className="space-y-4">
                                        <div className="border-border rounded-lg border p-3">
                                            <div className="text-sm font-semibold">{fulfillReq.item_name}</div>
                                            <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
                                                <span>{fulfillReq.sku}</span>
                                                <span>
                                                    {t('stock_requester')} {pairOf(fulfillReq.requester_name, fulfillReq.requester_name_th)}
                                                </span>
                                                <span>
                                                    {t('stock_fulfil_asked')
                                                        .replace('{n}', fmtN(fulfillReq.qty))
                                                        .replace('{unit}', fulfillReq.unit ?? fulfillItem?.unit ?? '')}
                                                </span>
                                            </div>
                                        </div>

                                        <div role="status" aria-live="polite">
                                            {gone && (
                                                <p className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-400">
                                                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                                                    <span>
                                                        {gone.serials > 0 && t('stock_fulfil_serials_gone').replace('{n}', fmtN(gone.serials))}
                                                        {gone.serials > 0 && gone.warehouses.length > 0 && ' '}
                                                        {gone.warehouses.length > 0 &&
                                                            t('stock_fulfil_wh_gone').replace('{names}', gone.warehouses.join(', '))}
                                                    </span>
                                                </p>
                                            )}
                                        </div>
                                        {/* Quantity-only: spread the issue across warehouses (greedy pre-fill, editable). */}
                                        {!fulfillSerialized && (
                                            <div className="border-border overflow-hidden rounded-lg border">
                                                <div
                                                    className={cn(CARD_HEADING, 'border-border flex items-center justify-between border-b px-3 py-2')}
                                                >
                                                    <span className={EYEBROW}>{t('stock_issue_from')}</span>
                                                    <span
                                                        aria-live="polite"
                                                        className={cn(
                                                            'text-xs tabular-nums',
                                                            fulfillReady ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
                                                        )}
                                                    >
                                                        {!fulfillStuck && `${fmtN(allocTotal)}/${fmtN(fulfillReq.qty)}`}
                                                    </span>
                                                </div>
                                                {fulfillBalances.length === 0 ? (
                                                    <EmptyState
                                                        title={t('stock_empty_requests_fulfil_balances')}
                                                        hint={t('stock_empty_requests_fulfil_balances_hint')}
                                                        className="min-h-0 py-4"
                                                    />
                                                ) : (
                                                    fulfillBalances.map((b) => {
                                                        const hold = countHoldFor(fulfillItem, b.warehouse);
                                                        return (
                                                            <div key={b.warehouse} className="border-border/60 border-b last:border-0">
                                                                <div className="flex items-center gap-3 px-3 py-2">
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="truncate text-sm font-medium">{b.warehouse}</div>
                                                                        <div className="text-muted-foreground text-xs tabular-nums">
                                                                            {t('stock_fulfil_has_n')
                                                                                .replace('{n}', fmtN(b.qty))
                                                                                .replace('{unit}', fulfillItem?.unit ?? '')}
                                                                        </div>
                                                                    </div>
                                                                    {hold ? (
                                                                        <span className="text-muted-foreground text-xs whitespace-nowrap">
                                                                            {t('stock_fulfil_not_yet')}
                                                                        </span>
                                                                    ) : (
                                                                        <Input
                                                                            inputMode="numeric"
                                                                            name={`alloc-${b.warehouse}`}
                                                                            autoComplete="off"
                                                                            aria-label={b.warehouse}
                                                                            value={alloc[b.warehouse] ?? 0}
                                                                            onChange={(e) =>
                                                                                setAllocFor(b.warehouse, b.qty, Number(digitsOnly(e.target.value)))
                                                                            }
                                                                            className="h-8 w-20 text-right tabular-nums"
                                                                        />
                                                                    )}
                                                                </div>
                                                                {hold && <CountHoldNote hold={hold} text="stock_hold_row" className="mx-3 mb-3" />}
                                                                {(alloc[b.warehouse] ?? 0) > 0 && (
                                                                    <LotPickBox
                                                                        warehouse={b.warehouse}
                                                                        qty={alloc[b.warehouse] ?? 0}
                                                                        lots={fulfillLots}
                                                                    />
                                                                )}
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        )}
                                        {!fulfillSerialized && !fulfillStuck && fulfillBalances.length > 0 && (
                                            <p className="text-muted-foreground text-xs">{t('stock_fulfil_lot_note')}</p>
                                        )}

                                        {totalAvailable < fulfillReq.qty && (
                                            <FormErrorBanner message={`${t('stock_insufficient')} (${fmtN(totalAvailable)})`} />
                                        )}

                                        {/* Serialized: pick exactly the units (serials) that go out — across any warehouse. */}
                                        {fulfillSerialized && (
                                            <div className="border-border overflow-hidden rounded-lg border">
                                                <div
                                                    className={cn(CARD_HEADING, 'border-border flex items-center justify-between border-b px-3 py-2')}
                                                >
                                                    <span className={EYEBROW}>{t('stock_pick_serials')}</span>
                                                    <div className="flex items-center gap-2.5">
                                                        <button
                                                            type="button"
                                                            onClick={pickFifo}
                                                            className="text-brand hover:text-brand/80 inline-flex min-h-6 items-center px-1 text-xs font-medium transition-colors"
                                                        >
                                                            {t('stock_pick_fifo')} ({fmtN(fulfillReq.qty)})
                                                        </button>
                                                        <span
                                                            aria-live="polite"
                                                            className={cn(
                                                                'text-xs tabular-nums',
                                                                fulfillReady ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
                                                            )}
                                                        >
                                                            {fmtN(issueSerialIds.length)}/{fmtN(fulfillReq.qty)}
                                                        </span>
                                                    </div>
                                                </div>
                                                {serialHolds.length > 0 && (
                                                    <div className="space-y-2 px-3 pt-3 pb-2">
                                                        {serialHolds.map((hold) => (
                                                            <CountHoldNote key={hold.warehouse} hold={hold} text="stock_hold_issue" />
                                                        ))}
                                                    </div>
                                                )}
                                                {/* Warehouse filter — only when serials span more than one warehouse. */}
                                                {Object.keys(serialWhCounts).length > 1 && (
                                                    <div className="border-border/60 flex flex-wrap gap-1.5 border-b px-3 py-2">
                                                        {[['all', fulfillInStock.length] as const, ...Object.entries(serialWhCounts)].map(
                                                            ([wh, n]) => (
                                                                <button
                                                                    key={wh}
                                                                    type="button"
                                                                    aria-pressed={serialWh === wh}
                                                                    onClick={() => setSerialWh(wh as string)}
                                                                    className={cn(
                                                                        'inline-flex min-h-6 items-center rounded-full border px-2 py-1 text-[11px] font-medium transition-colors',
                                                                        serialWh === wh
                                                                            ? 'border-brand bg-brand/10 text-brand'
                                                                            : 'border-border text-muted-foreground hover:bg-accent/50',
                                                                    )}
                                                                >
                                                                    {wh === 'all' ? t('stock_all_warehouses') : (wh as string)}{' '}
                                                                    <span className="opacity-70">{fmtN(n)}</span>
                                                                </button>
                                                            ),
                                                        )}
                                                    </div>
                                                )}
                                                <div className="max-h-48 overflow-auto overscroll-contain">
                                                    {visibleSerials.length === 0 ? (
                                                        <EmptyState
                                                            kind="pick"
                                                            title={t('stock_empty_requests_fulfil_serials')}
                                                            hint={t('stock_empty_requests_fulfil_serials_hint')}
                                                            className="min-h-0 py-4"
                                                        />
                                                    ) : (
                                                        visibleSerials.map((s) => {
                                                            const checked = issueSerialIds.includes(s.id);
                                                            // Block extra picks once the requested qty is reached.
                                                            const atLimit = !checked && issueSerialIds.length >= fulfillReq.qty;
                                                            const blocked = atLimit || !!countHoldFor(fulfillItem, s.warehouse);
                                                            return (
                                                                <label
                                                                    key={s.id}
                                                                    className={cn(
                                                                        'border-border/60 flex w-full items-center gap-3 border-b px-3 py-2 text-left transition-colors last:border-0',
                                                                        blocked
                                                                            ? 'cursor-not-allowed opacity-40'
                                                                            : 'hover:bg-accent/40 cursor-pointer',
                                                                        checked && 'bg-brand/5',
                                                                    )}
                                                                >
                                                                    <input
                                                                        name="issue_serials"
                                                                        type="checkbox"
                                                                        className="accent-brand h-4 w-4 shrink-0 rounded"
                                                                        checked={checked}
                                                                        disabled={blocked}
                                                                        onChange={() => toggleIssueSerial(s.id)}
                                                                    />
                                                                    <span className="flex-1 text-xs">{s.serial}</span>
                                                                    {serialLotNo(s.stock_lot_id) && (
                                                                        <span className="text-[11px] font-medium tabular-nums" translate="no">
                                                                            {serialLotNo(s.stock_lot_id)}
                                                                        </span>
                                                                    )}
                                                                    <span className="text-muted-foreground text-[11px]">{s.warehouse ?? '—'}</span>
                                                                    {s.received_at && (
                                                                        <span className="text-muted-foreground text-[11px]">
                                                                            {fmt.date(s.received_at)}
                                                                        </span>
                                                                    )}
                                                                </label>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        {fulfillSerialized && serialsShowLots && (
                                            <p className="text-muted-foreground text-xs">{t('stock_fulfil_serial_lot_note')}</p>
                                        )}
                                    </div>
                                )}
                            </DialogBody>
                            <DialogFooterBar>
                                <p role="status" className="text-muted-foreground mr-auto min-w-0 text-xs tabular-nums">
                                    {!fulfillStuck &&
                                        fulfillMissing !== 0 &&
                                        t(fulfillMissing > 0 ? 'stock_fulfil_short' : 'stock_fulfil_over')
                                            .replace('{n}', fmtN(Math.abs(fulfillMissing)))
                                            .replace('{unit}', fulfillReq?.unit ?? fulfillItem?.unit ?? '')}
                                </p>
                                <Button variant="outline" onClick={() => guardFulfillClose(closeFulfill)} disabled={fulfill.isPending}>
                                    {t(fulfillStuck ? 'close' : 'cancel')}
                                </Button>
                                {!fulfillStuck && (
                                    <Button
                                        disabled={!fulfillReq || !fulfillReady || fulfill.isPending}
                                        onClick={() =>
                                            fulfillReq &&
                                            fulfill.mutate(
                                                {
                                                    id: fulfillReq.id,
                                                    serialIds: fulfillSerialized ? issueSerialIds : undefined,
                                                    allocations: fulfillSerialized
                                                        ? undefined
                                                        : Object.entries(alloc)
                                                              .filter(([, q]) => q > 0)
                                                              .map(([warehouse, qty]) => ({ warehouse, qty })),
                                                },
                                                {
                                                    onError,
                                                    onSuccess: (res) =>
                                                        setLastFulfil({
                                                            requestId: fulfillReq.id,
                                                            issue: res.issue,
                                                            prevStock: fulfillItem?.current_stock ?? 0,
                                                            at: Date.now(),
                                                        }),
                                                },
                                            )
                                        }
                                    >
                                        <ArrowUpFromLine className="h-4 w-4" aria-hidden />
                                        {t('stock_fulfill_deduct')}
                                    </Button>
                                )}
                            </DialogFooterBar>
                        </>
                    )}
                </FormDialogContent>
            </Dialog>
        </div>
    );
}
