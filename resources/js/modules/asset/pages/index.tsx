import { useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { useCategories, useWarehouses } from '@/modules/settings';
import { ClearFiltersButton } from '@/shared/components/clear-filters-button';
import { DataTable, PAGE_SIZES, type Column } from '@/shared/components/data-table';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { EmptyState } from '@/shared/components/empty-state';
import { FilterPopover } from '@/shared/components/filter-popover';
import { InfoPopover, NoteRow } from '@/shared/components/info-popover';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { NEW_ROW_CLASS, NewBadge } from '@/shared/components/new-badge';
import { OverviewHeader, periodReachesToday, useOverviewPeriod, usePeriodWords } from '@/shared/components/overview-period';
import { PageTabs } from '@/shared/components/page-tabs';
import { RecordMissingDialog } from '@/shared/components/record-missing';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { StatCard } from '@/shared/components/stat-card';
import { StatusBadge, ToneDot } from '@/shared/components/status-badge';
import { ResetWidthsButton } from '@/shared/components/table-head-cell';
import { TruncText } from '@/shared/components/trunc-text';
import { SPARE_COLUMN } from '@/shared/hooks/use-column-widths';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useDebouncedSearch } from '@/shared/hooks/use-debounced-search';
import { useHeldHeight } from '@/shared/hooks/use-held-height';
import { useListParams, usePageInRange } from '@/shared/hooks/use-list-params';
import { useNewRows } from '@/shared/hooks/use-new-rows';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { usePageDialogs } from '@/shared/hooks/use-page-dialogs';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { useSidebarBadge } from '@/shared/hooks/use-sidebar-badges';
import { useTabFreshness } from '@/shared/hooks/use-tab-freshness';
import { useTabParam } from '@/shared/hooks/use-tab-param';
import { useTableFitsWidth } from '@/shared/hooks/use-table-fits-width';
import { useTableSort } from '@/shared/hooks/use-table-sort';
import { DARK_GROUND, LIGHT_GROUND, readableInk } from '@/shared/lib/contrast';
import { isRecordMissing } from '@/shared/lib/http-errors';
import { localName, localPair } from '@/shared/lib/local-name';
import { splitPinned } from '@/shared/lib/new-rows';
import { formatNumber } from '@/shared/lib/number';
import { rowDelay } from '@/shared/lib/row-in';
import { searchLabel } from '@/shared/lib/search-words';
import { seedRowCopy } from '@/shared/lib/seed-row';
import { CARD_HEADING } from '@/shared/lib/surface';
import { sortByName, type TableSort } from '@/shared/lib/table-sort';
import { cn, toRecordId } from '@/shared/lib/utils';
import type { Asset, AssetStatus, AssetSummary, AssetTransferLog, AssetType } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { useUiStore } from '@/stores/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
    Box,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    CircleDot,
    Clock,
    FileText,
    Filter,
    FlaskConicalOff,
    Import,
    Layers,
    Link2,
    Lock,
    MapPin,
    MoreHorizontal,
    Plus,
    RefreshCcw,
    Search,
    Share2,
    Tag,
    Undo2,
    Warehouse,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { assetApi } from '../api/assetApi';
import { AssetActivityCard } from '../components/asset-activity-card';
import { AssetDetailDrawer } from '../components/asset-detail-drawer';
import { AssetEventBadge } from '../components/asset-event-badge';
import { AssetFormDrawer } from '../components/asset-form-drawer';
import { Party } from '../components/asset-history-tab';
import { INVENTORY_SORT_KEYS, InventoryHead, useInventoryColumns } from '../components/asset-inventory-head';
import { AssetLinkContractDialog } from '../components/asset-link-contract-dialog';
import { AssetLocationDialog } from '../components/asset-location-dialog';
import { ASSET_STATUS_META, AssetStatusBadge, AssetStatusDot, AssetTypeIcon } from '../components/asset-meta';
import { AssetReceiveModal } from '../components/asset-receive-modal';
import { AssetReturnToVendorDialog } from '../components/asset-return-to-vendor-dialog';
import { AssetRowMenu } from '../components/asset-row-menu';
import { AssetTagBadge } from '../components/asset-tag-badge';
import { TopPurchasedCard, TopRentedCard } from '../components/asset-top-tables';
import { AssetTransferDialog } from '../components/asset-transfer-dialog';
import { AssetWriteoffDialog } from '../components/asset-writeoff-dialog';
import { AwaitingContractButton } from '../components/awaiting-contract-button';
import { AssetImportDialog, useAssetImportDialog } from '../components/import/asset-import-dialog';
import { PendingReturnButton } from '../components/pending-return-button';
import { useAsset, useAssetMutations, useAssets, useAssetSummary, useAssetTransfers } from '../hooks/use-assets';
import { AWAITING_CONTRACT, isAwaitingContract, statusFilterValue } from '../lib/awaiting-contract';
import { coverDaysLeft } from '../lib/cover-days';
import { allFreeRentals, bulkActionFor as assetBulkAction, canTickRow, selectionStillValid, toggleGroup } from '../lib/selection';

// The page's tabs. The active tab is mirrored in the URL (?tab=) so a reload / shared link stays put.
const TAB_IDS = ['overview', 'inventory', 'transfers'] as const;
type Tab = (typeof TAB_IDS)[number];

const isAssetTab = (v: string | null): v is Tab => (TAB_IDS as readonly string[]).includes(v ?? '');
// List keys of the Inventory and Transfers tabs (rows-per-page `per` is shared and kept).
const LIST_KEYS = ['search', 'type', 'source', 'status', 'warehouse', 'sort', 'page'];
// What ?sort= may name on the Transfers tab; the log is newest first
const TRANSFER_SORT_KEYS = ['date', 'asset', 'event', 'from', 'to', 'by'];
const TRANSFER_SORT_FALLBACK: TableSort = { key: 'date', dir: 'desc' };

const ALL = '__all__';

/**
 * The three lifecycle buckets the "By type" bars are split into, in stack order.
 *
 * `status` is the bucket's representative status, and it is what colors the bar segment: the
 * card reads the same palette the status badges do (Settings -> Assets, so an admin who
 * recolors "Ready" recolors this chart too) instead of picking colors of its own. Anything
 * else would have the bar disagree with the badges sitting right below it on the same page.
 *
 * One list drives the legend, the bar segments and the per-row counts, so the three can
 * never fall out of step.
 */
const TYPE_BUCKETS = [
    { key: 'ready', labelKey: 'asset_bucket_ready', status: 'ready' },
    { key: 'used', labelKey: 'asset_bucket_used', status: 'deployed' },
    { key: 'writeoff', labelKey: 'asset_writeoff', status: 'writeoff' },
] as const;

/** How many types the "Assets in the system" card lists before folding the rest into one row. */
const TYPE_ROWS_SHOWN = 3;

/** Marker type of the folded row — not a category name any master data can take. */
const OTHER_TYPES = '__other__';

/** A row of that card: one type, or the folded rest (`folded` = how many types it holds). */
type TypeBar = AssetSummary['by_type'][number] & { folded?: number };

/** Sums the leftover types into the single "other" row. */
function foldTypeBars(rest: AssetSummary['by_type']): TypeBar {
    const sum = (key: 'count' | 'ready' | 'used' | 'writeoff') => rest.reduce((n, b) => n + b[key], 0);
    return {
        type: OTHER_TYPES as AssetSummary['by_type'][number]['type'],
        count: sum('count'),
        ready: sum('ready'),
        used: sum('used'),
        writeoff: sum('writeoff'),
        folded: rest.length,
    };
}

/** Pulse skeleton mirroring the dashboard layout (KPI row + card pair + table) while the summary loads. */
function AssetOverviewSkeleton() {
    return (
        <div className="space-y-4 px-5 pb-5">
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <Card key={i} className="p-5">
                        <div className="flex items-start justify-between">
                            <div className="bg-muted h-4 w-20 animate-pulse rounded" />
                            <div className="bg-muted h-9 w-9 animate-pulse rounded-lg" />
                        </div>
                        <div className="bg-muted mt-3 h-8 w-14 animate-pulse rounded" />
                    </Card>
                ))}
            </div>
            {/* The pair stretches to one height, as the loaded cards do. */}
            <div className="grid gap-4 lg:grid-cols-2">
                <Card className="overflow-hidden">
                    <div className={cn(CARD_HEADING, 'border-border border-b px-5 py-3.5')}>
                        <div className="bg-muted h-4 w-40 animate-pulse rounded" />
                    </div>
                    {/* By type: one line per row — name, the split bar under its counts, the total —
                        for the rows shown folded (TYPE_ROWS_SHOWN and the "others" row), then the toggle. */}
                    <div className="space-y-4 p-5">
                        {Array.from({ length: TYPE_ROWS_SHOWN + 1 }).map((_, i) => (
                            <div key={i} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3rem] items-end gap-3">
                                <div className="bg-muted h-4 animate-pulse rounded" />
                                <div className="bg-muted mt-5 h-2 animate-pulse rounded-full" />
                                <div className="bg-muted ml-auto h-4 w-8 animate-pulse rounded" />
                            </div>
                        ))}
                        <div className="bg-muted mx-auto h-3 w-24 animate-pulse rounded" />
                    </div>
                </Card>
                {/* Activity chart: header with its view switch, then twelve bars of
                    staggered height so the placeholder reads as a chart, not a block. */}
                <Card className="flex flex-col overflow-hidden">
                    <div className={cn(CARD_HEADING, 'border-border flex items-center justify-between border-b px-5 py-3.5')}>
                        <div className="bg-muted h-4 w-40 animate-pulse rounded" />
                        <div className="bg-muted h-6 w-28 animate-pulse rounded-lg" />
                    </div>
                    <div className="flex flex-1 flex-col px-5 pt-5 pb-3.5">
                        <div className="mb-2.5 flex items-center justify-between gap-3">
                            <div className="bg-muted h-3 w-48 animate-pulse rounded" />
                            <div className="bg-muted h-3 w-16 animate-pulse rounded" />
                        </div>
                        <div className="flex min-h-[172px] flex-1 items-end gap-2.5 pt-[22px]">
                            {[40, 65, 30, 80, 55, 45, 70, 35, 60, 50, 75, 90].map((h, i) => (
                                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                                    <div className="bg-muted w-full max-w-[32px] animate-pulse rounded-t-md" style={{ height: `${h}%` }} />
                                    <div className="bg-muted h-6 w-6 animate-pulse rounded" />
                                </div>
                            ))}
                        </div>
                    </div>
                </Card>
            </div>
            <Card className="overflow-hidden">
                <div className={cn(CARD_HEADING, 'border-border border-b px-5 py-3.5')}>
                    <div className="bg-muted h-4 w-40 animate-pulse rounded" />
                </div>
                <div className="space-y-2 p-5">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="bg-muted h-8 w-full animate-pulse rounded" />
                    ))}
                </div>
            </Card>
        </div>
    );
}

/** Pinned body cells: solid like the card, with the row's tint on top (.pin-cell). */
const PINNED_CELL = 'pin-cell sticky z-[1]';
// Row tints, through --row-tint so the pinned cells carry them too
const ROW_SELECTED = 'bg-(--row-tint) [--row-tint:color-mix(in_oklab,var(--color-brand)_5%,transparent)]';
const ROW_LOCKED = 'bg-(--row-tint) [--row-tint:color-mix(in_oklab,var(--color-muted)_40%,transparent)]';

/** Warranty end for an owned asset, lease end for a rented one: a date, or how close it is when that matters. */
function AssetCoverCell({ asset }: { asset: Asset }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fmt = useDateFormat();
    if (asset.source !== 'rented' && asset.warranty_lifetime) return <span className="text-xs">{t('asset_warranty_lifetime')}</span>;
    if (!asset.cover_end) return <span className="text-muted-foreground">—</span>;
    const days = coverDaysLeft(asset.cover_end);
    if (days < 0) return <StatusBadge tone="gray">{t('asset_cover_ended')}</StatusBadge>;
    if (days === 0) return <StatusBadge tone="amber">{t('asset_cover_ends_today')}</StatusBadge>;
    if (days <= 90) return <StatusBadge tone="amber">{t('asset_cover_days_left').replace('{n}', fmtN(days))}</StatusBadge>;
    return <span className="text-xs">{fmt.date(asset.cover_end)}</span>;
}

/**
 * Where an asset is, for the inventory's "Warehouse / Place" column: the warehouse while it sits
 * in the pool (Ready, or waiting to be received back), otherwise where it was put to use (the
 * location), falling back to the warehouse. The icon tells the two apart; the words say it to a
 * screen reader too.
 */
function AssetPlace({ asset, t }: { asset: Asset; t: (key: string) => string }) {
    const inPool = asset.status === 'ready' || asset.status === 'pending_return';
    const place = inPool
        ? { kind: 'warehouse' as const, name: asset.warehouse }
        : asset.location
          ? { kind: 'location' as const, name: asset.location }
          : { kind: 'warehouse' as const, name: asset.warehouse };
    if (!place.name) return <span className="text-muted-foreground">—</span>;
    const Icon = place.kind === 'warehouse' ? Warehouse : MapPin;
    const kindLabel = t(place.kind === 'warehouse' ? 'asset_place_warehouse' : 'asset_place_location');

    // `relative` anchors the sr-only label to this cell. Without it the label's position:absolute
    // resolves against the document (nothing up to the app's scrolling <main> is positioned), so
    // labels in lower rows stretched the page and added a second, outer scrollbar.
    return (
        <span className="relative flex min-w-0 items-center gap-1.5">
            <Icon className="text-muted-foreground/70 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">{kindLabel}: </span>
            <TruncText text={place.name} />
        </span>
    );
}

export default function AssetsPage() {
    const t = useT();
    const fmtN = useNumberFormat();
    const lang = useUiStore((s) => s.lang);
    const fmt = useDateFormat();
    const { user, can } = useAuth();
    const canCreate = can('assets.register');
    const canEdit = can('assets.edit');
    const canTransfer = can('assets.transfer');
    const canReceive = can('assets.receive');
    const canRetire = can('assets.retire');
    const canForceRecall = can('assets.force_recall');
    const canCancelWriteoff = can('assets.cancel_writeoff');
    const canDelete = can('assets.delete');
    const canViewOverview = can('assets.view_dashboard');
    // Accepting a hand-over is the recipient's action only — matched by their employee code.
    const myEmpCode = user?.employee_code ?? null;

    const [searchParams, setSearchParams] = useSearchParams();
    // The tab lives in ?tab= (useTabParam): reloads / shared links are exact, Back steps through tabs.
    const [tab, setTab] = useTabParam(isAssetTab, 'overview');
    // Unfolds the "Assets in the system" card — a way of looking at one card, so component
    // state rather than a URL parameter.
    const [showAllTypes, setShowAllTypes] = useState(false);

    // A tab switch drops the list keys of the tab being left (rows-per-page stays).
    const changeTab = (next: Tab) => {
        if (next === tab) return;
        setTab(next, { extra: (p) => LIST_KEYS.forEach((key) => p.delete(key)) });
    };

    // The Overview tab is gated by assets.view_dashboard — bounce a role without it to Inventory
    // (replace: the reader never chose Overview, so Back must not bounce them into it again).
    useEffect(() => {
        if (tab === 'overview' && !canViewOverview) {
            setTab('inventory', { replace: true });
        }
    }, [tab, canViewOverview]); // eslint-disable-line react-hooks/exhaustive-deps

    // Inventory search, filters and page live in the URL (?search, type, source, status, warehouse, page, per).
    const list = useListParams();
    const inventorySort = useTableSort(list, INVENTORY_SORT_KEYS, null);
    const transferSort = useTableSort(list, TRANSFER_SORT_KEYS, TRANSFER_SORT_FALLBACK);
    const setListParams = list.setParams;
    const search = searchParams.get('search') ?? '';
    const sentSearch = useDebouncedSearch(search);
    const typeFilter = (searchParams.get('type') ?? '') as AssetType | '';
    const sourceFilter = searchParams.get('source') ?? '';
    const statusParam = searchParams.get('status');
    const statusFilter = statusFilterValue(statusParam);
    const warehouseFilter = searchParams.get('warehouse') ?? '';
    // True when any inventory list control differs from its default — drives the quick "Clear filters" pill.
    const hasActiveFilters = !!search || !!typeFilter || !!sourceFilter || !!statusFilter || !!warehouseFilter;
    const { page, perPage } = list;
    // Typing only writes ?search; the page returns to 1 when the debounced search is sent.
    const setSearch = (value: string) => setListParams({ search: value });
    const pageSearch = useRef(sentSearch);
    const searchChanged = sentSearch !== pageSearch.current;
    useEffect(() => {
        if (!searchChanged) return;
        if (page > 1) {
            setListParams({ page: null });
            return;
        }
        pageSearch.current = sentSearch;
    }, [searchChanged, sentSearch, page]); // eslint-disable-line react-hooks/exhaustive-deps
    const setTypeFilter = (value: AssetType | '') => setListParams({ type: value });
    const setSourceFilter = (value: string) => setListParams({ source: value });
    const setStatusFilter = (value: AssetStatus | typeof AWAITING_CONTRACT | '') => setListParams({ status: value });
    const setWarehouseFilter = (value: string) => setListParams({ warehouse: value });
    // A strip's button: list the assets of one status, or — if already listed — show all again.
    // Switching tab and filter is one URL write (tab change is a history step, like any tab click).
    const showStatus = (status: string) => {
        const listed = tab === 'inventory' && searchParams.get('status') === status;
        if (listed) {
            setListParams({ status: null, page: null });
            return;
        }
        setSearchParams((sp) => {
            const next = new URLSearchParams(sp);
            if (tab !== 'inventory') LIST_KEYS.forEach((key) => next.delete(key));
            next.set('tab', 'inventory');
            next.set('status', status);
            next.delete('page');
            return next;
        });
    };
    const setPage = (value: number | ((current: number) => number)) => {
        const next = typeof value === 'function' ? value(page) : value;
        setListParams({ page: next > 1 ? String(next) : null });
    };
    const setPerPage = (value: number) => setListParams({ per: value === PAGE_SIZES[0] ? null : String(value) });
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    // Multi-select is locked to one status group; `selectionStatus` is that group.
    const [selectionStatus, setSelectionStatus] = useState<AssetStatus | null>(null);
    // Where each ticked asset came from, kept as rows are ticked (the selection spans pages, so
    // the rows themselves may no longer be loaded): Return to lessor is offered only for rented ones.
    const [selectedSource, setSelectedSource] = useState<Record<number, Asset['source']>>({});
    // Which ticked assets are rented ones awaiting a contract (the link button needs all of them to be).
    const [selectedFree, setSelectedFree] = useState<Record<number, boolean>>({});
    const [bulkDialog, setBulkDialog] = useState<
        null | 'transfer' | 'recall' | 'receive' | 'location' | 'writeoff' | 'returnToVendor' | 'linkContract'
    >(null);
    const [receiveAsset, setReceiveAsset] = useState<Asset | null>(null);
    // One asset leaving from its detail dialog — the same dialogs the bulk bar opens, for one id.
    // Closing only clears open: the id stays so the dialog keeps its content while it fades out.
    const [exitAsset, setExitAsset] = useState<{ id: number; kind: 'writeoff' | 'returnToVendor'; open: boolean } | null>(null);
    const closeExit = () => setExitAsset((e) => (e ? { ...e, open: false } : e));

    const warehousesQuery = useWarehouses();
    const categoriesQuery = useCategories();
    const warehousesRefresh = useSelectRefresh(warehousesQuery);
    const categoriesRefresh = useSelectRefresh(categoriesQuery);
    const warehouses = useMemo(() => warehousesQuery.data ?? [], [warehousesQuery.data]);
    const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

    // The detail drawer is URL-driven (?view=<id>): a reload / shared link reopens it and closing
    // drops the param. Opening seeds the query cache with the clicked row so the drawer shows
    // instantly; a deep-link (id not on the current page) fetches by id. URL = single source of truth.
    const qc = useQueryClient();
    // Only a real record id opens the drawer: Number('abc') is NaN, which passes an
    // `!= null` guard and used to fetch /assets/NaN.
    const openId = toRecordId(searchParams.get('view'));
    const detailQuery = useAsset(openId);
    const detail = detailQuery.data;
    const detailMissing = isRecordMissing(detailQuery.error, detail !== undefined);
    useRefetchOnOpen(openId != null, detailQuery);
    // Opening pushes a history entry so Back closes the drawer
    const dialogs = usePageDialogs();
    /** Open the drawer for an id alone — the transfer log knows the id, not the record. */
    const openAssetId = (id: number) => dialogs.open({ view: String(id) });
    const openAsset = (a: Asset) => {
        seedRowCopy(qc, ['asset', a.id], a);
        dialogs.open({ view: String(a.id) });
    };
    const closeAsset = () => dialogs.close(['view']);

    // Edit lives in ?edit=<id>: from the row menu the form opens alone, from the detail ?view stays under it
    const editId = toRecordId(searchParams.get('edit'));
    const editQuery = useAsset(editId);
    const { data: editSource, isFetching: editFetching } = editQuery;
    const editMissing = isRecordMissing(editQuery.error, editSource !== undefined);
    useRefetchOnOpen(editId != null, editQuery);
    const [editing, setEditing] = useState<Asset | null>(null);
    // Not cleared when ?edit goes: the copy stays for the closing animation, and the row's copy survives the URL lagging a render
    useEffect(() => {
        if (editId != null && editSource && !editFetching && editing?.id !== editId) setEditing(editSource);
    }, [editId, editSource, editFetching, editing?.id]);
    // A link or reload cannot open a form the menus would not offer
    const editOpen = editing != null && editing.id === editId && canEdit && editing.status !== 'writeoff';
    const [transferAsset, setTransferAsset] = useState<Asset | null>(null);
    const [recallAsset, setRecallAsset] = useState<Asset | null>(null);

    const [period, setPeriod] = useOverviewPeriod();
    const periodWords = usePeriodWords();
    const summaryQuery = useAssetSummary(period, tab === 'overview' && canViewOverview);
    const { data: summary, isLoading: summaryLoading, isError: summaryFailed, refetch: refetchSummary } = summaryQuery;
    const listQuery = useAssets(
        {
            // ?search and ?page belong to the Transfers log while that tab is open
            page: tab === 'transfers' || searchChanged ? 1 : page,
            per_page: perPage,
            search: tab === 'transfers' ? '' : sentSearch,
            type: typeFilter || undefined,
            source: sourceFilter || undefined,
            status: statusFilter || undefined,
            warehouse: warehouseFilter || undefined,
            ...inventorySort.query,
        },
        tab === 'inventory',
    );
    const { data: listData, isLoading, isFetching, isPlaceholderData } = listQuery;
    const { accept } = useAssetMutations();
    const transfersQuery = useAssetTransfers(
        { page: searchChanged ? 1 : page, per_page: perPage, search: sentSearch, ...transferSort.query },
        tab === 'transfers',
    );
    const { data: transferLog, isLoading: transfersLoading, isFetching: transfersFetching, isPlaceholderData: transfersPlaceholder } = transfersQuery;
    const marks = useTabFreshness(tab, { overview: [summaryQuery], inventory: [listQuery], transfers: [transfersQuery] });
    const transfers = transferLog?.data ?? [];
    // Assets sent back and awaiting IT receipt — the sidebar badge's count (same query, loaded
    // by ProtectedRoute before any page draws).
    const pendingReturnCount = useSidebarBadge('assets');
    const awaitingContractCount = useSidebarBadge('assets_awaiting_contract');

    // Transfer log — the same columns the asset's own History tab uses, plus the asset itself,
    // since this list spans every asset in the system.
    const dateWidth = useDateColumnWidth();
    const transferLogColumns: Column<AssetTransferLog>[] = [
        {
            key: 'date',
            sortable: 'desc',
            resizeMin: 90,
            width: `max(${dateWidth}, 108px)`,
            header: t('asset_hist_date'),
            render: (tr) => <DateTimeCell value={tr.date} className="text-muted-foreground" />,
        },
        {
            key: 'asset',
            sortable: 'asc',
            resizeMin: 110,
            width: '160px',
            header: t('asset_no'),
            render: (tr) => (
                <div className="leading-tight">
                    <span className="text-[11px] font-medium">{tr.asset_tag}</span>
                    <span className="text-muted-foreground block text-[11px]">{tr.asset_model || '—'}</span>
                </div>
            ),
        },
        {
            key: 'event',
            sortable: 'asc',
            resizeMin: 100,
            width: lang === 'th' ? '122px' : '142px',
            header: t('asset_hist_event'),
            render: (tr) => <AssetEventBadge kind={tr.kind} />,
        },
        {
            key: 'from',
            sortable: 'asc',
            resizeMin: 100,
            width: '146px',
            header: t('asset_hist_from'),
            render: (tr) => <Party label={tr.from_owner} name={localPair(tr.from_name, tr.from_name_th, lang)} muted />,
        },
        {
            key: 'to',
            sortable: 'asc',
            resizeMin: 100,
            width: '148px',
            header: t('asset_hist_to'),
            render: (tr) => <Party label={tr.to_owner} name={localPair(tr.to_name, tr.to_name_th, lang)} />,
        },
        {
            key: 'reason',
            resizeMin: 120,
            minWidth: '11rem',
            header: t('asset_hist_reason'),
            render: (tr) => <span className="text-[13px]">{tr.reason ?? '—'}</span>,
        },
        {
            key: 'by',
            sortable: 'asc',
            resizeMin: 100,
            width: '146px',
            header: t('asset_hist_by'),
            render: (tr) => <span className="text-muted-foreground text-[13px]">{localPair(tr.performed_by, tr.performed_by_th, lang) ?? '—'}</span>,
        },
    ];

    const rows = listData?.data ?? [];
    const meta = listData?.meta;
    // A new asset stays on top for a minute, but a searched or filtered list pins only those it holds; select-all reads only `rows`
    const newAssets = useNewRows({
        scope: 'assets',
        rows,
        rowKey: (a) => a.id,
        detail: { key: (id) => ['asset', id], fetch: (id) => assetApi.get(Number(id)) },
        active: tab === 'inventory' && !hasActiveFilters,
        waiting: isFetching,
    });
    const tableRows = [...newAssets.pinned, ...splitPinned(rows, newAssets.pinned, (a) => a.id)];

    // Pagination footer values with fallbacks so the footer (incl. "Rows per page") renders
    // even during the initial load on a fresh reload, when `meta` is not yet available —
    // matching the Stock/Contract tables whose footers stay visible.
    const totalRows = meta?.total ?? 0;
    const perPageDisplay = meta?.per_page ?? perPage;
    const currentPage = meta?.current_page ?? page;
    const lastPage = meta?.last_page ?? 1;
    usePageInRange(list, tab === 'inventory' ? meta?.last_page : undefined);

    // The create form is URL-driven (?add=1) so a reload / shared link reopens it; edit stays local.
    const adding = searchParams.get('add') != null;
    const openCreate = () => dialogs.open({ add: '1' });
    const importDialog = useAssetImportDialog();
    // Lists the assets waiting for a contract; already listed stays listed
    const showAwaiting = () => {
        if (!(tab === 'inventory' && searchParams.get('status') === AWAITING_CONTRACT)) showStatus(AWAITING_CONTRACT);
    };
    // Lists the imported rows on top: the inventory newest first, with no search or filter they might not match, in one URL write
    const showImported = () => {
        if (tab === 'inventory' && !hasActiveFilters && !inventorySort.param) return;
        setSearchParams((sp) => {
            const next = new URLSearchParams(sp);
            LIST_KEYS.forEach((key) => next.delete(key));
            next.set('tab', 'inventory');
            return next;
        });
    };
    // The import's done screen closes the dialog first (an async history pop), so its choice waits until ?dialog= is gone
    const [afterImport, setAfterImport] = useState<'awaiting' | 'imported' | null>(null);
    const latest = useRef({ showAwaiting, showImported });
    useEffect(() => {
        latest.current = { showAwaiting, showImported };
    });
    useEffect(() => {
        if (afterImport === null || importDialog.open) return;
        setAfterImport(null);
        const current = latest.current;
        if (afterImport === 'awaiting') current.showAwaiting();
        else current.showImported();
    }, [afterImport, importDialog.open]);
    // The clicked row opens the form at once; a link or reload fetches it
    const openEdit = (a: Asset) => {
        setEditing(a);
        dialogs.open({ edit: String(a.id) });
    };
    const closeForm = () => dialogs.close(['add', 'edit']);
    // A saved edit always lands on the asset's detail: back to it when it is underneath, else in place
    const showSaved = () => {
        if (editId != null && searchParams.get('view') === String(editId)) {
            dialogs.close(['edit']);
            return;
        }
        dialogs.replace(
            (p) => {
                p.delete('edit');
                if (editId != null) p.set('view', String(editId));
            },
            ['view'],
        );
    };

    // Bulk actions are locked to one status group; this maps a status to its action (null = not bulk-actionable).
    const linkFilterOn = canEdit && statusFilter === AWAITING_CONTRACT;
    const bulkPerms = useMemo(
        () => ({
            transfer: canTransfer,
            receive: canReceive,
            forceRecall: canForceRecall,
            edit: canEdit,
            retire: canRetire,
            linkContract: linkFilterOn,
        }),
        [canTransfer, canReceive, canForceRecall, canEdit, canRetire, linkFilterOn],
    );
    const bulkActionFor = useCallback((status: AssetStatus | null) => assetBulkAction(status, bulkPerms), [bulkPerms]);

    const clearSelection = () => {
        setSelectedIds([]);
        setSelectionStatus(null);
    };

    // A row is tickable only if it starts (or matches) the active status group.
    const rowSelectable = (a: Asset) => canTickRow(a.status, selectionStatus, bulkPerms);
    // A status that can never take part in any bulk action (e.g. written-off) shows no checkbox at all.
    const rowActionable = (a: Asset) => bulkActionFor(a.status) != null;
    // A group is locked and this row could normally be bulk-actioned, but its status differs from the
    // locked group — so it is temporarily off-limits. These rows get a lock icon + dimmed treatment
    // (as opposed to write-off rows, which are never selectable and show nothing).
    const rowLockedOut = (a: Asset) => selectionStatus != null && rowActionable(a) && !rowSelectable(a);

    const toggleRow = (a: Asset, on: boolean) => {
        setSelectedIds((prev) => (on ? [...new Set([...prev, a.id])] : prev.filter((x) => x !== a.id)));
        if (on) setSelectedSource((prev) => ({ ...prev, [a.id]: a.source }));
        if (on) setSelectedFree((prev) => ({ ...prev, [a.id]: isAwaitingContract(a) }));
        if (on) setSelectionStatus((s) => s ?? a.status);
    };

    // Reset the locked status once the selection empties.
    useEffect(() => {
        if (selectedIds.length === 0 && selectionStatus !== null) setSelectionStatus(null);
    }, [selectedIds, selectionStatus]);

    // Turning the awaiting-contract filter on or off starts a fresh selection
    const linkFilterPrev = useRef(linkFilterOn);
    useEffect(() => {
        if (linkFilterPrev.current === linkFilterOn) return;
        linkFilterPrev.current = linkFilterOn;
        clearSelection();
    }, [linkFilterOn]);

    // Drop a selection whose status lost its action (the awaiting-contract filter was removed)
    useEffect(() => {
        if (!selectionStillValid(selectionStatus, bulkPerms)) clearSelection();
    }, [selectionStatus, bulkPerms]);

    // The status group "select all" acts on: the active group, or the first bulk-actionable row.
    const eligibleStatus: AssetStatus | null = selectionStatus ?? rows.find((a) => bulkActionFor(a.status) != null)?.status ?? null;
    // Under the awaiting-contract filter select-all takes every tickable row; otherwise one status group
    const groupRows = linkFilterOn
        ? rows.filter((a) => canTickRow(a.status, null, bulkPerms))
        : eligibleStatus
          ? rows.filter((a) => a.status === eligibleStatus)
          : [];
    const allGroupSelected = groupRows.length > 0 && groupRows.every((a) => selectedIds.includes(a.id));

    const toggleAllOnPage = (on: boolean) => {
        if (!eligibleStatus) return;
        const groupIds = groupRows.map((a) => a.id);
        const groupStatus = eligibleStatus;
        // From the latest ticks, not this render's; the lock clears in the effect above once nothing is ticked
        setSelectedIds((prev) => toggleGroup(prev, groupIds, on, null, groupStatus).ids);
        if (on) setSelectedSource((prev) => ({ ...prev, ...Object.fromEntries(groupRows.map((a) => [a.id, a.source])) }));
        if (on) setSelectedFree((prev) => ({ ...prev, ...Object.fromEntries(groupRows.map((a) => [a.id, isAwaitingContract(a)])) }));
        if (on) setSelectionStatus((locked) => locked ?? groupStatus);
    };
    const allSelectedRented = selectedIds.length > 0 && selectedIds.every((id) => selectedSource[id] === 'rented');
    const allSelectedFree = allFreeRentals(selectedIds, selectedFree);
    // Link mode follows the selection: the filter is on and every ticked asset is a free rental
    const linkMode = linkFilterOn && allSelectedFree;

    // Skeleton rows on a first load or a page/filter change, never on a background refresh
    const tableLoading = isLoading || (isFetching && isPlaceholderData);
    // Steady pager + sticky header (see the hooks): hold the height while a page loads; let the
    // header stick while the table fits its width.
    const tableBoxRef = useRef<HTMLDivElement>(null);
    const heldTableHeight = useHeldHeight(tableBoxRef, tableLoading);
    const tableFitsWidth = useTableFitsWidth(tableBoxRef);
    const inventoryTable = useInventoryColumns();
    const inventoryColumns = inventoryTable.columns;
    const hasSpareColumn = inventoryColumns.some((c) => c.key === SPARE_COLUMN.key);
    const inventoryMinWidth = `calc(${inventoryColumns.map((c) => c.width ?? c.minWidth ?? '0px').join(' + ')})`;
    /** Tints a cell of the column the reader ordered the register by. */
    const sortedCell = (key: string) => inventorySort.table.value?.key === key && 'sorted-cell';
    const searchRef = useRef<HTMLInputElement>(null);
    const filterIdBase = useId();
    const filterIds = {
        type: `${filterIdBase}-type`,
        source: `${filterIdBase}-source`,
        status: `${filterIdBase}-status`,
        warehouse: `${filterIdBase}-warehouse`,
    };
    const perPageLabelId = `${filterIdBase}-per-page`;
    const formatCount = (n: number) => formatNumber(n, lang);
    const selectionCountText = t('asset_selected_count').replace('{n}', formatCount(selectedIds.length));

    /** Reset the inventory search + type/source/status/warehouse filters back to their defaults. */
    const clearFilters = () => {
        setSearch('');
        setTypeFilter('');
        setSourceFilter('');
        setStatusFilter('');
        setWarehouseFilter('');
        setPage(1);
    };

    // Active filter chips (Stock pattern): one removable chip per set filter; also drives
    // the FilterPopover's count badge. Search has its own input, so it is not a chip.
    const activeChips = [
        typeFilter ? { key: 'type', label: typeFilter, clear: () => setTypeFilter('') } : null,
        sourceFilter
            ? { key: 'source', label: sourceFilter === 'purchased' ? t('asset_purchase') : t('asset_lease'), clear: () => setSourceFilter('') }
            : null,
        statusFilter
            ? {
                  key: 'status',
                  label:
                      statusFilter === AWAITING_CONTRACT
                          ? `${t('asset_status')} ${t('asset_awaiting_contract')}`
                          : t(ASSET_STATUS_META[statusFilter].key),
                  clear: () => setStatusFilter(''),
              }
            : null,
        warehouseFilter ? { key: 'warehouse', label: warehouseFilter, clear: () => setWarehouseFilter('') } : null,
    ].filter((c): c is { key: string; label: string; clear: () => void } => c !== null);
    const activeFilterCount = activeChips.length;

    // The card grows a row per category, and categories are master data an admin can keep
    // adding to — so it shows the biggest few and folds the rest into one "other" row, which
    // keeps every asset in the picture at a fixed height. Folding only pays off from two
    // leftover types up; a single one is shown as itself. The list arrives sorted by count.
    const allTypeBars = summary?.by_type ?? [];
    const foldTypes = !showAllTypes && allTypeBars.length > TYPE_ROWS_SHOWN + 1;
    const typeBars: TypeBar[] = foldTypes
        ? [...allTypeBars.slice(0, TYPE_ROWS_SHOWN), foldTypeBars(allTypeBars.slice(TYPE_ROWS_SHOWN))]
        : allTypeBars;
    // Same status palette the badges use, so the chart and the table below it agree.
    const statusColors = useUiStore((s) => s.assetStatusColors);
    // Localize the asset-type name from Master Data (categories carry both name + name_th).
    const catLabel = (type: string) => {
        const c = categories.find((x) => x.name === type);
        return c ? localName(c, lang) : type;
    };
    // Spoken/hover description of a bar — the row's counts are marked by color alone, so the
    // written-out split is what a screen reader and a hover both get.
    const typeLabel = (b: TypeBar) => (b.type === OTHER_TYPES ? t('asset_type_others').replace('{n}', fmtN(b.folded ?? 0)) : catLabel(b.type));
    const typeBarTitle = (b: TypeBar) => `${typeLabel(b)}: ${TYPE_BUCKETS.map((s) => `${fmtN(b[s.key])} ${t(s.labelKey)}`).join(', ')}`;

    return (
        <div className="space-y-6">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold">{t('assets_title')}</h1>
                    <p className="text-muted-foreground text-sm">{t('assets_sub')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                        <AwaitingContractButton
                            count={awaitingContractCount}
                            active={tab === 'inventory' && statusFilter === AWAITING_CONTRACT}
                            onToggle={() => showStatus(AWAITING_CONTRACT)}
                            t={t}
                        />
                    )}
                    {canReceive && (
                        <PendingReturnButton
                            count={pendingReturnCount}
                            active={tab === 'inventory' && statusFilter === 'pending_return'}
                            onToggle={() => showStatus('pending_return')}
                            t={t}
                        />
                    )}
                    {canCreate && (
                        <>
                            <Button variant="outline" onClick={importDialog.openImport}>
                                <Import className="h-4 w-4" />
                                {t('asset_import')}
                            </Button>
                            <Button onClick={openCreate}>
                                <Plus className="h-4 w-4" />
                                {t('register_asset')}
                            </Button>
                        </>
                    )}
                </div>
            </div>

            <Card className="overflow-clip">
                <PageTabs
                    tabs={(['overview', 'inventory', 'transfers'] as Tab[])
                        .filter((tb) => tb !== 'overview' || canViewOverview)
                        .map((tb) => ({
                            id: tb,
                            label: tb === 'overview' ? t('asset_overview') : tb === 'inventory' ? t('asset_inventory') : t('asset_transfers'),
                            refresh: marks[tb],
                        }))}
                    active={tab}
                    onChange={changeTab}
                />

                {tab === 'overview' && (
                    <div className="px-5 pt-5">
                        <OverviewHeader value={period} onChange={setPeriod} />
                    </div>
                )}
                {tab === 'overview' && summaryLoading && <AssetOverviewSkeleton />}
                {tab === 'overview' && !summaryLoading && !summary && summaryFailed && <LoadFailedPanel onRetry={() => refetchSummary()} />}
                {tab === 'overview' && !summaryLoading && summary && (
                    <div className="space-y-4 px-5 pb-5">
                        {/* Summary stats live on the Overview tab. */}
                        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                            <StatCard label={t('asset_total')} value={summary?.total ?? 0} footer={periodWords.nowOnly} icon={Box} />
                            <StatCard
                                label={t('asset_deployed')}
                                value={summary?.deployed ?? 0}
                                footer={periodWords.now(t('asset_ready_n').replace('{n}', fmtN(summary?.ready ?? 0)))}
                                icon={CheckCircle2}
                            />
                            <StatCard
                                label={t('asset_pending_accept')}
                                value={summary?.pending_acceptance ?? 0}
                                footer={periodWords.nowOnly}
                                icon={Clock}
                            />
                            <StatCard
                                label={t('asset_pending_return')}
                                value={summary?.pending_return ?? 0}
                                footer={periodWords.nowOnly}
                                icon={RefreshCcw}
                            />
                        </div>

                        {/* The two cards stand the same height: the row stretches both to the taller,
                            and the activity chart grows into whatever height "By type" takes —
                            folded or opened to every category. */}
                        <div className="grid gap-4 lg:grid-cols-2">
                            <Card className="overflow-hidden">
                                <div className={cn(CARD_HEADING, 'border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3.5')}>
                                    <div className="flex items-center gap-2">
                                        <Layers className="text-muted-foreground h-4 w-4" />
                                        <span className="text-sm font-semibold">{t('asset_by_type')}</span>
                                    </div>
                                    {/* Legend — the one place the three colors are named (the counts over the bars
                                        wear them), then what the number closing each row is. */}
                                    <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
                                        {TYPE_BUCKETS.map((s) => (
                                            <span key={s.key} className="text-muted-foreground flex items-center gap-1.5 text-xs">
                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: statusColors[s.status] }} />
                                                {t(s.labelKey)}
                                            </span>
                                        ))}
                                        <span className="text-muted-foreground border-border border-l pl-3 text-xs">{t('asset_types_total')}</span>
                                    </div>
                                </div>
                                <div className="space-y-4 p-5">
                                    {typeBars.map((b, i) => (
                                        // One line per type: icon + name, the bar with each bucket's count over its
                                        // piece, then the total — name and total sit level with the bar itself.
                                        <div
                                            key={b.type}
                                            className="row-in grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3rem] items-end gap-3"
                                            style={rowDelay(i)}
                                        >
                                            <div className="flex min-w-0 items-center gap-2 text-sm leading-none" title={typeLabel(b)}>
                                                {b.type === OTHER_TYPES ? (
                                                    <MoreHorizontal className="text-muted-foreground h-4 w-4 shrink-0" />
                                                ) : (
                                                    <AssetTypeIcon type={b.type} className="text-muted-foreground h-4 w-4 shrink-0" />
                                                )}
                                                <span className="truncate">{typeLabel(b)}</span>
                                            </div>
                                            {/* Full-width bar per type, split by its own total; hover or tap opens the counts */}
                                            <InfoPopover
                                                label={typeBarTitle(b)}
                                                content={
                                                    <div className="space-y-1">
                                                        <div className="font-semibold">{typeLabel(b)}</div>
                                                        {TYPE_BUCKETS.map((s) => (
                                                            <NoteRow
                                                                key={s.key}
                                                                mark={
                                                                    <i
                                                                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
                                                                        style={{ backgroundColor: statusColors[s.status] }}
                                                                        aria-hidden
                                                                    />
                                                                }
                                                                text={t(s.labelKey)}
                                                                value={b[s.key]}
                                                            />
                                                        ))}
                                                        <div className="border-border border-t pt-1">
                                                            <NoteRow text={t('asset_types_total')} value={b.count} />
                                                        </div>
                                                    </div>
                                                }
                                                contentClassName="min-w-[11rem]"
                                                className="block w-full cursor-default text-left data-[state=open]:opacity-80"
                                            >
                                                <span className="flex h-4 items-end">
                                                    {TYPE_BUCKETS.filter((s) => b[s.key] > 0).map((s) => (
                                                        <span
                                                            key={s.key}
                                                            className="flex shrink-0 justify-center text-xs leading-none font-semibold whitespace-nowrap text-[var(--ink)] dark:text-[var(--ink-dark)]"
                                                            style={
                                                                {
                                                                    width: `${(b[s.key] / Math.max(1, b.count)) * 100}%`,
                                                                    '--ink': readableInk(statusColors[s.status], LIGHT_GROUND, 0),
                                                                    '--ink-dark': readableInk(statusColors[s.status], DARK_GROUND, 0),
                                                                } as CSSProperties
                                                            }
                                                        >
                                                            {fmtN(b[s.key])}
                                                        </span>
                                                    ))}
                                                </span>
                                                <span className="bg-secondary mt-1 flex h-2 overflow-hidden rounded-full">
                                                    {TYPE_BUCKETS.filter((s) => b[s.key] > 0).map((s) => (
                                                        <span
                                                            key={s.key}
                                                            // Never thinner than 3px, so 3 written off among a thousand still shows.
                                                            className="min-w-[3px]"
                                                            style={{
                                                                width: `${(b[s.key] / Math.max(1, b.count)) * 100}%`,
                                                                backgroundColor: statusColors[s.status],
                                                            }}
                                                        />
                                                    ))}
                                                </span>
                                            </InfoPopover>
                                            <span className="text-right text-sm leading-none font-semibold">{fmtN(b.count)}</span>
                                        </div>
                                    ))}
                                    {typeBars.length === 0 && (
                                        <EmptyState
                                            kind="empty"
                                            title={t('asset_empty_overview_by_type')}
                                            hint={t('asset_empty_overview_by_type_hint')}
                                        />
                                    )}
                                    {allTypeBars.length > TYPE_ROWS_SHOWN + 1 && (
                                        <button
                                            type="button"
                                            onClick={() => setShowAllTypes((v) => !v)}
                                            aria-expanded={showAllTypes}
                                            className="text-muted-foreground hover:text-foreground mx-auto flex items-center gap-1 text-xs font-medium transition-colors [@media(pointer:coarse)]:py-2"
                                        >
                                            {showAllTypes
                                                ? t('asset_types_show_less')
                                                : t('asset_types_show_all').replace('{n}', fmtN(allTypeBars.length))}
                                            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showAllTypes && 'rotate-180')} />
                                        </button>
                                    )}
                                </div>
                            </Card>

                            <AssetActivityCard
                                activity={summary?.activity ?? { unit: 'month', data: [] }}
                                highlightLast={periodReachesToday(period)}
                            />
                        </div>

                        <div className="grid gap-4 lg:grid-cols-2">
                            <TopPurchasedCard assets={summary?.top_purchased ?? []} onOpen={openAsset} />
                            <TopRentedCard leases={summary?.top_rented ?? []} />
                        </div>
                    </div>
                )}

                {tab === 'inventory' && (
                    <div className="space-y-3 p-5">
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative w-full max-w-xs">
                                <Search
                                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                                    aria-hidden="true"
                                />
                                <Input
                                    ref={searchRef}
                                    type="search"
                                    aria-label={searchLabel(t('asset_search'))}
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder={t('asset_search')}
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="pl-9 text-ellipsis"
                                />
                            </div>
                            <FilterPopover count={activeFilterCount} width={460} onClear={clearFilters} resultCount={totalRows}>
                                {() => (
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label
                                                htmlFor={filterIds.type}
                                                className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium"
                                            >
                                                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                                                {t('asset_type')}
                                            </label>
                                            <SearchableSelect
                                                id={filterIds.type}
                                                refresh={categoriesRefresh}
                                                active={!!typeFilter}
                                                value={typeFilter || ALL}
                                                onChange={(v) => {
                                                    setTypeFilter(v === ALL ? '' : (v as AssetType));
                                                    setPage(1);
                                                }}
                                                options={[
                                                    { value: ALL, label: t('asset_all'), search: t('asset_all'), icon: <ToneDot tone="gray" /> },
                                                    ...sortByName(categories, (c) => localName(c, lang), lang).map((c) => ({
                                                        value: c.name,
                                                        label: localName(c, lang),
                                                        search: `${c.name} ${c.name_th ?? ''}`,
                                                        icon: <AssetTypeIcon type={c.name} className="text-muted-foreground h-4 w-4" />,
                                                    })),
                                                ]}
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={filterIds.source}
                                                className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium"
                                            >
                                                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                                                {t('asset_source_filter')}
                                            </label>
                                            <SearchableSelect
                                                id={filterIds.source}
                                                active={!!sourceFilter}
                                                value={sourceFilter || ALL}
                                                onChange={(v) => {
                                                    setSourceFilter(v === ALL ? '' : v);
                                                    setPage(1);
                                                }}
                                                options={[
                                                    { value: ALL, label: t('asset_all'), search: t('asset_all'), icon: <ToneDot tone="gray" /> },
                                                    {
                                                        value: 'purchased',
                                                        label: t('asset_purchase'),
                                                        search: t('asset_purchase'),
                                                        icon: <ToneDot tone="orange" />,
                                                    },
                                                    {
                                                        value: 'rented',
                                                        label: t('asset_lease'),
                                                        search: t('asset_lease'),
                                                        icon: <ToneDot tone="violet" />,
                                                    },
                                                ]}
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={filterIds.status}
                                                className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium"
                                            >
                                                <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />
                                                {t('asset_status')}
                                            </label>
                                            <SearchableSelect
                                                id={filterIds.status}
                                                active={!!statusFilter}
                                                value={statusFilter || ALL}
                                                onChange={(v) => {
                                                    setStatusFilter(v === ALL ? '' : (v as AssetStatus | typeof AWAITING_CONTRACT));
                                                    setPage(1);
                                                }}
                                                options={[
                                                    { value: ALL, label: t('asset_all'), search: t('asset_all'), icon: <ToneDot tone="gray" /> },
                                                    ...(Object.keys(ASSET_STATUS_META) as AssetStatus[]).map((s) => ({
                                                        value: s,
                                                        label: t(ASSET_STATUS_META[s].key),
                                                        search: t(ASSET_STATUS_META[s].key),
                                                        icon: <AssetStatusDot status={s} />,
                                                    })),
                                                    {
                                                        value: AWAITING_CONTRACT,
                                                        label: t('asset_awaiting_contract'),
                                                        search: t('asset_awaiting_contract'),
                                                        icon: <ToneDot tone="amber" />,
                                                    },
                                                ]}
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor={filterIds.warehouse}
                                                className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium"
                                            >
                                                <Warehouse className="h-3.5 w-3.5" aria-hidden="true" />
                                                {t('asset_warehouse')}
                                            </label>
                                            <SearchableSelect
                                                id={filterIds.warehouse}
                                                refresh={warehousesRefresh}
                                                active={!!warehouseFilter}
                                                value={warehouseFilter || ALL}
                                                onChange={(v) => {
                                                    setWarehouseFilter(v === ALL ? '' : v);
                                                    setPage(1);
                                                }}
                                                options={[
                                                    { value: ALL, label: t('asset_all'), search: t('asset_all'), icon: <ToneDot tone="gray" /> },
                                                    ...warehouses.map((w) => ({
                                                        value: w.name,
                                                        label: w.name,
                                                        search: w.name,
                                                        icon: <Warehouse className="text-muted-foreground/70 h-4 w-4" />,
                                                    })),
                                                ]}
                                            />
                                        </div>
                                    </div>
                                )}
                            </FilterPopover>
                            <ClearFiltersButton active={hasActiveFilters} onClear={clearFilters} />
                        </div>

                        {activeChips.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {activeChips.map((c) => (
                                    <button
                                        key={c.key}
                                        type="button"
                                        aria-label={`${t('remove_filter')}: ${c.label}`}
                                        onClick={() => {
                                            c.clear();
                                            setPage(1);
                                            searchRef.current?.focus();
                                        }}
                                        className="bg-brand/10 text-brand hover:bg-brand/20 flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
                                    >
                                        {c.label}
                                        <X className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                ))}
                            </div>
                        )}

                        <div role="status" aria-live="polite" className="sr-only">
                            {selectedIds.length > 0 ? selectionCountText : ''}
                        </div>
                        {selectedIds.length > 0 && (
                            <div className="bg-brand/5 border-border flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-2.5">
                                <span className="text-brand text-sm font-semibold">{selectionCountText}</span>
                                {/* Which status group the selection is locked to — explains why other rows can't be ticked. */}
                                {selectionStatus && (
                                    <span className="border-border bg-background inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs">
                                        {linkMode ? <ToneDot tone="amber" /> : <AssetStatusDot status={selectionStatus} />}
                                        <span className="text-muted-foreground">
                                            {t(linkMode ? 'asset_selection_only_short' : 'asset_selection_only')}
                                        </span>
                                        <span className="text-foreground font-medium">
                                            {t(linkMode ? 'asset_awaiting_contract' : ASSET_STATUS_META[selectionStatus].key)}
                                        </span>
                                    </span>
                                )}
                                <button
                                    type="button"
                                    className="text-muted-foreground rounded px-1 py-1 text-xs hover:underline"
                                    onClick={clearSelection}
                                >
                                    {t('asset_clear')}
                                </button>
                                <div className="flex-1" />
                                {/* Awaiting-contract filter: the only action is linking a contract */}
                                {linkMode && (
                                    <Button size="sm" onClick={() => setBulkDialog('linkContract')}>
                                        <Link2 className="h-4 w-4" />
                                        {t('asset_link_contract')}
                                    </Button>
                                )}
                                {!linkMode && (
                                    <>
                                        {/* Bulk actions per locked status group */}
                                        {selectionStatus === 'ready' && canTransfer && (
                                            <Button size="sm" onClick={() => setBulkDialog('transfer')}>
                                                <Share2 className="h-4 w-4" />
                                                {t('asset_transfer_action')}
                                            </Button>
                                        )}
                                        {/* Pending acceptance → cancel the not-yet-accepted hand-over (recall to pool). */}
                                        {selectionStatus === 'pending_acceptance' && (canTransfer || canForceRecall) && (
                                            <Button size="sm" variant="outline" onClick={() => setBulkDialog('recall')}>
                                                <RefreshCcw className="h-4 w-4" />
                                                {t('asset_recall')}
                                            </Button>
                                        )}
                                        {selectionStatus === 'common' && (canTransfer || canForceRecall) && (
                                            <Button size="sm" variant="outline" onClick={() => setBulkDialog('recall')}>
                                                <RefreshCcw className="h-4 w-4" />
                                                {t('asset_recall_action')}
                                            </Button>
                                        )}
                                        {selectionStatus === 'deployed' && canForceRecall && (
                                            <Button size="sm" variant="destructive" onClick={() => setBulkDialog('recall')}>
                                                <RefreshCcw className="h-4 w-4" />
                                                {t('asset_force_recall')}
                                            </Button>
                                        )}
                                        {selectionStatus === 'pending_return' && canReceive && (
                                            <Button size="sm" onClick={() => setBulkDialog('receive')}>
                                                <Check className="h-4 w-4" />
                                                {t('asset_mark_received')}
                                            </Button>
                                        )}
                                        {/* Desk move: the place changes, the holder keeps the asset (assets.edit) */}
                                        {(selectionStatus === 'deployed' || selectionStatus === 'common') && canEdit && (
                                            <Button size="sm" variant="outline" onClick={() => setBulkDialog('location')}>
                                                <MapPin className="h-4 w-4" />
                                                {t('asset_location_update')}
                                            </Button>
                                        )}
                                        {/* Write-off only from Ready */}
                                        {/* Rented assets go back to the lessor through their own action */}
                                        {canRetire && selectionStatus === 'ready' && allSelectedRented && (
                                            <Button size="sm" variant="outline" onClick={() => setBulkDialog('returnToVendor')}>
                                                <Undo2 className="h-4 w-4" />
                                                {t('asset_return_vendor')}
                                            </Button>
                                        )}
                                        {canRetire && selectionStatus === 'ready' && (
                                            <Button size="sm" variant="destructive" onClick={() => setBulkDialog('writeoff')}>
                                                <FlaskConicalOff className="h-4 w-4" />
                                                {t('asset_writeoff')}
                                            </Button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        {/* overflow-clip, not -hidden: clips the same rounded edge without being a scroll box, which would stop the header sticking. */}
                        <div className="border-border overflow-clip rounded-xl border">
                            <div
                                ref={tableBoxRef}
                                className={cn(!tableFitsWidth && 'overflow-x-auto')}
                                style={heldTableHeight ? { minHeight: heldTableHeight } : undefined}
                            >
                                {/* The columns' own padding, shared by the sort buttons and the measured date widths */}
                                <table
                                    className="w-full min-w-(--table-min) table-fixed text-sm [--row-px:0.625rem]"
                                    style={{ '--table-min': inventoryMinWidth } as CSSProperties}
                                    aria-label={t('asset_inventory_table')}
                                    aria-busy={tableLoading}
                                >
                                    <InventoryHead
                                        table={inventoryTable}
                                        sort={inventorySort.table}
                                        sticky={tableFitsWidth}
                                        selectAll={
                                            <th
                                                className={cn(
                                                    'px-2',
                                                    'bg-card dark:bg-muted sticky left-0 z-[2]',
                                                    eligibleStatus ? 'cursor-pointer' : 'cursor-not-allowed',
                                                )}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (eligibleStatus) toggleAllOnPage(!allGroupSelected);
                                                }}
                                            >
                                                <div className="flex items-center justify-center px-2">
                                                    <Checkbox
                                                        aria-label={t(linkFilterOn ? 'asset_select_page_all' : 'asset_select_page_group')}
                                                        checked={allGroupSelected}
                                                        disabled={!eligibleStatus}
                                                        onCheckedChange={(v) => toggleAllOnPage(v === true)}
                                                        onClick={(e) => e.stopPropagation()}
                                                    />
                                                </div>
                                                <ResetWidthsButton
                                                    overTickAll
                                                    active={Object.keys(inventoryTable.widths).length > 0}
                                                    onReset={inventoryTable.resetAll}
                                                />
                                            </th>
                                        }
                                    />
                                    <tbody>
                                        {tableLoading ? (
                                            // As many rows as the page on screen, each as tall as a real one, so the page does not jump
                                            Array.from({ length: rows.length || 8 }).map((_, r) => (
                                                <tr key={`skeleton-${r}`} aria-hidden="true" className="border-border/60 border-b last:border-0">
                                                    {inventoryColumns.map((c) => (
                                                        <td key={c.key} className="px-(--row-px) py-2.5">
                                                            <div className="flex h-9 flex-col justify-center gap-1.5">
                                                                <div className="bg-muted h-3 w-1/2 max-w-[90px] rounded motion-safe:animate-pulse" />
                                                                <div className="bg-muted h-4 w-3/4 max-w-[160px] rounded motion-safe:animate-pulse" />
                                                            </div>
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))
                                        ) : (
                                            <>
                                                {tableRows.map((a) => (
                                                    <tr
                                                        key={a.id}
                                                        onClick={() => openAsset(a)}
                                                        data-row-click=""
                                                        data-selected={selectedIds.includes(a.id)}
                                                        className={cn(
                                                            'border-border/60 cursor-pointer border-b transition-opacity last:border-0',
                                                            selectedIds.includes(a.id) ? ROW_SELECTED : 'row-hover',
                                                            !selectedIds.includes(a.id) && newAssets.isNew(a) && NEW_ROW_CLASS,
                                                            rowLockedOut(a) && ROW_LOCKED,
                                                        )}
                                                    >
                                                        <td
                                                            className={cn(
                                                                'px-2 py-2.5',
                                                                PINNED_CELL,
                                                                'left-0',
                                                                rowSelectable(a) ? 'cursor-pointer' : rowActionable(a) ? 'cursor-not-allowed' : '',
                                                            )}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (rowSelectable(a)) toggleRow(a, !selectedIds.includes(a.id));
                                                            }}
                                                        >
                                                            <div className="flex items-center justify-center px-2 py-1.5">
                                                                {rowLockedOut(a) ? (
                                                                    // Locked out by the active status group: the lock opens the reason
                                                                    <InfoPopover
                                                                        label={t('asset_locked_hint')}
                                                                        content={t('asset_locked_hint')}
                                                                        className="text-muted-foreground inline-flex"
                                                                    >
                                                                        <Lock className="size-4" aria-hidden />
                                                                    </InfoPopover>
                                                                ) : rowActionable(a) ? (
                                                                    <Checkbox
                                                                        aria-label={`${t('asset_select_row')} ${a.asset_code}`}
                                                                        checked={selectedIds.includes(a.id)}
                                                                        disabled={!rowSelectable(a)}
                                                                        onCheckedChange={(v) => toggleRow(a, v === true)}
                                                                        onClick={(e) => e.stopPropagation()}
                                                                    />
                                                                ) : (
                                                                    // Written-off (or other non-bulk-actionable) rows: no checkbox, keep the column width.
                                                                    <span className="block size-5" aria-hidden />
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className={cn(PINNED_CELL, 'left-13 px-(--row-px) py-2.5', sortedCell('code'))}>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    openAsset(a);
                                                                }}
                                                                aria-label={`${t('asset_open_detail')} ${a.asset_code}`}
                                                                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring block rounded text-left text-xs underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-hidden"
                                                            >
                                                                {a.asset_code}
                                                            </button>
                                                            {a.tag && <AssetTagBadge tag={a.tag} className="mt-1 max-w-28" />}
                                                            {newAssets.isNew(a) && (
                                                                <div className="mt-1">
                                                                    <NewBadge />
                                                                </div>
                                                            )}
                                                        </td>
                                                        {/* Brand over model: "Latitude 5440" alone does not say Dell. */}
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('model'))}>
                                                            {a.brand && (
                                                                <div className="text-muted-foreground truncate text-xs" title={a.brand}>
                                                                    {a.brand}
                                                                </div>
                                                            )}
                                                            <div className="truncate font-medium" title={a.model ?? undefined}>
                                                                {a.model ?? '—'}
                                                            </div>
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('type'))}>
                                                            <span className="flex items-center gap-2">
                                                                <AssetTypeIcon
                                                                    type={a.type}
                                                                    className="text-muted-foreground h-4 w-4 shrink-0"
                                                                    aria-hidden="true"
                                                                />
                                                                <TruncText text={catLabel(a.type)} />
                                                            </span>
                                                        </td>
                                                        {/* What IT reads off the sticker; the search already matches it. */}
                                                        <td
                                                            className={cn('truncate px-(--row-px) py-2.5 text-xs', sortedCell('serial'))}
                                                            title={a.serial ?? undefined}
                                                        >
                                                            {a.serial || <span className="text-muted-foreground">—</span>}
                                                        </td>
                                                        {/* Holder with their department under it */}
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('holder'))}>
                                                            {a.owner_name ? (
                                                                <>
                                                                    <TruncText text={localPair(a.owner_name, a.owner_name_th, lang)} />
                                                                    {a.department && (
                                                                        <TruncText
                                                                            text={localPair(a.department, a.department_th, lang)}
                                                                            className="text-muted-foreground text-xs"
                                                                        />
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <span className="text-muted-foreground">—</span>
                                                            )}
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('place'))}>
                                                            <AssetPlace asset={a} t={t} />
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('status'))}>
                                                            <div className="flex flex-col items-start gap-1">
                                                                <AssetStatusBadge status={a.status} t={t} returned={!!a.returned_to_vendor_at} />
                                                                {isAwaitingContract(a) && (
                                                                    <span className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                                                                        <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                                                        {t('asset_awaiting_contract')}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5 whitespace-nowrap', sortedCell('cover'))}>
                                                            <AssetCoverCell asset={a} />
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5 text-xs whitespace-nowrap', sortedCell('purchased'))}>
                                                            {a.purchase_date ? (
                                                                fmt.date(a.purchase_date)
                                                            ) : (
                                                                <span className="text-muted-foreground">—</span>
                                                            )}
                                                        </td>
                                                        <td
                                                            className={cn(
                                                                'px-(--row-px) py-2.5 text-xs whitespace-nowrap',
                                                                sortedCell('handed_over'),
                                                            )}
                                                        >
                                                            {a.handed_over_at ? (
                                                                fmt.date(a.handed_over_at)
                                                            ) : (
                                                                <span className="text-muted-foreground">—</span>
                                                            )}
                                                        </td>
                                                        <td className={cn('px-(--row-px) py-2.5', sortedCell('supplier'))}>
                                                            <TruncText text={localPair(a.supplier, a.supplier_th, lang)} />
                                                        </td>
                                                        <td
                                                            className={cn(
                                                                'px-(--row-px) py-2.5 text-right text-xs [overflow-wrap:anywhere] tabular-nums',
                                                                sortedCell('value'),
                                                            )}
                                                        >
                                                            {a.source === 'rented' ? (
                                                                // The rent covers the whole contract, so it is no value of this one unit
                                                                <div className="flex flex-col items-end">
                                                                    <StatusBadge tone="violet" dot={false}>
                                                                        {t('asset_rented_badge')}
                                                                    </StatusBadge>
                                                                    {a.contract_code && (
                                                                        <div className="text-muted-foreground text-xs">{a.contract_code}</div>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                a.value_display
                                                            )}
                                                        </td>
                                                        {hasSpareColumn && <td />}
                                                        <td className={cn(PINNED_CELL, 'right-0 px-(--row-px) py-2.5')}>
                                                            <AssetRowMenu
                                                                asset={a}
                                                                canAccept={a.status === 'pending_acceptance' && !!myEmpCode && a.owner === myEmpCode}
                                                                canReceive={canReceive && a.status === 'pending_return'}
                                                                canTransfer={canTransfer && a.status === 'ready'}
                                                                canEdit={canEdit && a.status !== 'writeoff'}
                                                                onView={() => openAsset(a)}
                                                                onAccept={() => accept.mutate({ asset: a })}
                                                                onReceive={() => setReceiveAsset(a)}
                                                                onTransfer={() => setTransferAsset(a)}
                                                                onEdit={() => openEdit(a)}
                                                            />
                                                        </td>
                                                    </tr>
                                                ))}
                                                {/* Nothing matched: said under any pinned new asset, like every other list */}
                                                {rows.length === 0 && (
                                                    <tr>
                                                        <td colSpan={inventoryColumns.length} className="px-4">
                                                            {hasActiveFilters ? (
                                                                <EmptyState
                                                                    kind="search"
                                                                    title={t('asset_empty_inventory_filtered')}
                                                                    hint={t('asset_empty_inventory_filtered_hint')}
                                                                >
                                                                    <Button size="sm" variant="outline" onClick={clearFilters}>
                                                                        <X className="h-4 w-4" aria-hidden="true" />
                                                                        {t('reset_filters')}
                                                                    </Button>
                                                                </EmptyState>
                                                            ) : (
                                                                <EmptyState
                                                                    kind="empty"
                                                                    title={t('asset_empty_inventory_none')}
                                                                    hint={
                                                                        canCreate
                                                                            ? t('asset_empty_inventory_none_hint').replace(
                                                                                  '{button}',
                                                                                  t('register_asset'),
                                                                              )
                                                                            : null
                                                                    }
                                                                />
                                                            )}
                                                        </td>
                                                    </tr>
                                                )}
                                            </>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
                            <div className="flex items-center gap-2">
                                <span id={perPageLabelId}>{t('asset_rows_per_page')}</span>
                                <Select
                                    value={String(perPage)}
                                    onValueChange={(v) => {
                                        setPerPage(Number(v));
                                        setPage(1);
                                    }}
                                >
                                    <SelectTrigger className="h-8 w-[72px]" aria-labelledby={perPageLabelId}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {PAGE_SIZES.map((n) => (
                                            <SelectItem key={n} value={String(n)}>
                                                {n}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="flex items-center gap-3">
                                <span role="status" aria-live="polite" className="tabular-nums">
                                    {formatCount(totalRows === 0 ? 0 : (currentPage - 1) * perPageDisplay + 1)}–
                                    {formatCount(Math.min(currentPage * perPageDisplay, totalRows))} {t('asset_of')} {formatCount(totalRows)}
                                </span>
                                <div className="flex items-center gap-1">
                                    <button
                                        type="button"
                                        aria-label={t('asset_prev_page')}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        disabled={page <= 1}
                                        className="border-border hover:bg-accent focus-visible:ring-ring flex h-8 w-8 items-center justify-center rounded-md border focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                                    >
                                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                    <span className="text-foreground px-1 font-medium tabular-nums">
                                        {formatCount(currentPage)} / {formatCount(lastPage)}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={t('asset_next_page')}
                                        onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
                                        disabled={page >= lastPage}
                                        className="border-border hover:bg-accent focus-visible:ring-ring flex h-8 w-8 items-center justify-center rounded-md border focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                                    >
                                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {tab === 'transfers' && (
                    <div className="space-y-3 p-5 [--row-py:0.3125rem]">
                        <DataTable
                            columns={transferLogColumns}
                            rows={transfers}
                            rowKey={(tr) => tr.id}
                            rowHeight={32}
                            loading={transfersLoading || (transfersFetching && transfersPlaceholder)}
                            search={list.table.search}
                            server={{ ...list.table.paging, total: transferLog?.meta.total ?? 0 }}
                            sort={transferSort.table}
                            resizeKey="asset-transfers"
                            // The box only; the server matches asset, brand, either end (Thai or English) and who moved it
                            searchPlaceholder={t('asset_transfer_search')}
                            searchable={() => ''}
                            empty={
                                list.get('search') !== ''
                                    ? { kind: 'search', title: t('asset_empty_transfers_search'), hint: t('asset_empty_transfers_search_hint') }
                                    : { kind: 'empty', title: t('asset_empty_transfers'), hint: t('asset_empty_transfers_hint') }
                            }
                            onRowClick={(tr) => tr.asset_id && openAssetId(tr.asset_id)}
                        />
                    </div>
                )}
            </Card>

            {/* The drawer bails out on a null record, so a dead ?view= link had nothing to
                render and said nothing. This says it instead. */}
            <RecordMissingDialog open={detailMissing || editMissing} onClose={() => dialogs.close(['view', 'edit'])} />
            <AssetDetailDrawer
                asset={detail ?? null}
                onClose={() => closeAsset()}
                onTransfer={(a) => {
                    closeAsset();
                    setTransferAsset(a);
                }}
                onReceive={(a) => {
                    closeAsset();
                    setReceiveAsset(a);
                }}
                onRecall={(a) => {
                    closeAsset();
                    setRecallAsset(a);
                }}
                onEdit={canEdit ? openEdit : undefined}
                onWriteoff={(a) => {
                    closeAsset();
                    setExitAsset({ id: a.id, kind: 'writeoff', open: true });
                }}
                onReturnToVendor={(a) => {
                    closeAsset();
                    setExitAsset({ id: a.id, kind: 'returnToVendor', open: true });
                }}
                canRetire={canRetire}
                canUpdateLocation={canEdit}
                canTransfer={canTransfer}
                canReceive={canReceive}
                canForceRecall={canForceRecall}
                canCancelWriteoff={canCancelWriteoff}
                canDelete={canDelete}
            />
            <AssetFormDrawer
                open={adding || editOpen}
                editing={adding ? null : editing}
                fresh={adding || !editOpen ? null : (editSource ?? null)}
                onClose={closeForm}
                onSaved={showSaved}
            />
            <AssetImportDialog
                open={canCreate && importDialog.open}
                onClose={importDialog.closeImport}
                onShowAwaiting={() => setAfterImport('awaiting')}
                onShowImported={() => setAfterImport('imported')}
            />
            <AssetTransferDialog asset={transferAsset} onClose={() => setTransferAsset(null)} />
            <AssetReceiveModal asset={receiveAsset} onClose={() => setReceiveAsset(null)} />
            <AssetReceiveModal mode="recall" asset={recallAsset} onClose={() => setRecallAsset(null)} />

            {/* Bulk actions on the current selection (locked to one status group) — reuse the
                single-asset dialogs in their `ids` mode. */}
            <AssetTransferDialog
                ids={selectedIds}
                open={bulkDialog === 'transfer'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetReceiveModal
                ids={selectedIds}
                mode="recall"
                open={bulkDialog === 'recall'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetLocationDialog
                ids={selectedIds}
                open={bulkDialog === 'location'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetReturnToVendorDialog
                ids={exitAsset ? [exitAsset.id] : []}
                open={!!exitAsset?.open && exitAsset.kind === 'returnToVendor'}
                onClose={closeExit}
                onDone={closeExit}
            />
            <AssetWriteoffDialog
                ids={exitAsset ? [exitAsset.id] : []}
                open={!!exitAsset?.open && exitAsset.kind === 'writeoff'}
                onClose={closeExit}
                onDone={closeExit}
            />
            <AssetReturnToVendorDialog
                ids={selectedIds}
                open={bulkDialog === 'returnToVendor'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetWriteoffDialog
                ids={selectedIds}
                open={bulkDialog === 'writeoff'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetLinkContractDialog
                ids={selectedIds}
                open={bulkDialog === 'linkContract'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
            <AssetReceiveModal
                ids={selectedIds}
                mode="receive"
                open={bulkDialog === 'receive'}
                onClose={() => setBulkDialog(null)}
                onDone={() => {
                    setBulkDialog(null);
                    clearSelection();
                }}
            />
        </div>
    );
}
