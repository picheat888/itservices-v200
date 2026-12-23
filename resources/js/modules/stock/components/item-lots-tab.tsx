// Lot tab of the item detail: scan/type filter, in-stock chips, and the lot table with print buttons.
import { useT } from '@/lang';
import { useCurrency } from '@/modules/settings';
import { DataTable, type Column } from '@/shared/components/data-table';
import { EmptyState } from '@/shared/components/empty-state';
import { TruncText } from '@/shared/components/trunc-text';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { cn } from '@/shared/lib/utils';
import type { StockLotRow } from '@/shared/types';
import { Input } from '@/shared/ui/input';
import { Printer, Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { lotLabelsPdfUrl } from '../api/stockApi';
import { parseLotCode } from '../lib/lot-code';
import { LotLink } from './lot-link';

type LotView = 'in_stock' | 'empty' | 'all';

const CHIP =
    'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:outline-hidden';

export function ItemLotsTab({ lots }: { lots: StockLotRow[] }) {
    const t = useT();
    const fmt = useDateFormat();
    const dateWidth = useDateColumnWidth();
    const fmtN = useNumberFormat();
    const { format } = useCurrency();
    const searchId = useId();
    const [view, setView] = useState<LotView>('in_stock');
    const [raw, setRaw] = useState('');

    const inStock = useMemo(() => lots.filter((l) => l.qty_remaining > 0), [lots]);
    const totalValue = useMemo(() => inStock.reduce((sum, l) => sum + l.value, 0), [inStock]);
    const needle = (parseLotCode(raw) ?? raw).trim().toLowerCase();
    const shown = lots.filter((l) => {
        if (view === 'in_stock' && l.qty_remaining <= 0) return false;
        if (view === 'empty' && l.qty_remaining > 0) return false;
        return needle === '' || (l.lot_no ?? '').toLowerCase().includes(needle);
    });

    const sorted = useRowSort(
        shown,
        {
            lot_no: (l) => l.lot_no,
            warehouse: (l) => l.warehouse,
            received_at: (l) => l.received_at,
            unit_cost: (l) => l.unit_cost,
            qty_received: (l) => l.qty_received,
            qty_issued: (l) => l.qty_issued,
            qty_returned: (l) => l.qty_returned,
            qty_remaining: (l) => l.qty_remaining,
            value: (l) => l.value,
        },
        { key: 'received_at', dir: 'asc' },
    );
    const columns: Column<StockLotRow>[] = [
        {
            key: 'lot_no',
            sortable: 'asc',
            resizeMin: 120,
            header: t('stock_hist_col_lot'),
            width: '146px',
            className: 'whitespace-nowrap text-xs',
            render: (l) => <LotLink lotNo={l.lot_no} newTab />,
        },
        {
            key: 'warehouse',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_lots_col_held_at'),
            minWidth: '120px',
            className: 'whitespace-nowrap',
            render: (l) => <TruncText text={l.warehouse} className="text-xs" />,
        },
        {
            key: 'received_at',
            sortable: 'asc',
            resizeMin: 100,
            header: t('stock_lots_col_received_on'),
            width: `max(${dateWidth}, 118px)`,
            className: 'whitespace-nowrap text-xs',
            render: (l) => (
                <>
                    <div>{fmt.date(l.received_at)}</div>
                    <div className="text-muted-foreground" translate="no">
                        {l.received_doc_no ?? l.doc_no ?? '—'}
                    </div>
                </>
            ),
        },
        {
            key: 'unit_cost',
            sortable: 'desc',
            resizeMin: 90,
            header: t('stock_unit_cost_short'),
            align: 'right',
            width: '104px',
            className: 'whitespace-nowrap text-xs tabular-nums',
            render: (l) => format(l.unit_cost),
        },
        {
            key: 'qty_received',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_lots_col_received'),
            align: 'right',
            width: '96px',
            className: 'whitespace-nowrap tabular-nums',
            render: (l) => fmtN(l.qty_received),
        },
        {
            key: 'qty_issued',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_lots_col_out'),
            align: 'right',
            width: '80px',
            className: 'whitespace-nowrap tabular-nums',
            render: (l) => fmtN(l.qty_issued),
        },
        {
            key: 'qty_returned',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_lots_col_back'),
            align: 'right',
            width: '104px',
            className: 'whitespace-nowrap tabular-nums',
            render: (l) => fmtN(l.qty_returned),
        },
        {
            key: 'qty_remaining',
            sortable: 'desc',
            resizeMin: 72,
            header: t('stock_lot_remaining'),
            align: 'right',
            width: '110px',
            className: 'whitespace-nowrap font-semibold tabular-nums',
            render: (l) => fmtN(l.qty_remaining),
        },
        {
            key: 'value',
            sortable: 'desc',
            resizeMin: 90,
            header: t('stock_lot_value'),
            align: 'right',
            width: '112px',
            className: 'whitespace-nowrap tabular-nums',
            render: (l) => format(l.value),
        },
        {
            key: 'print',
            header: <span className="sr-only">{t('stock_lot_print_sticker')}</span>,
            width: '52px',
            render: (l) =>
                l.lot_no && (
                    <a
                        href={lotLabelsPdfUrl(l.lot_no)}
                        target="_blank"
                        rel="noopener"
                        aria-label={`${t('stock_lot_print_sticker')} ${l.lot_no}`}
                        className="hover:bg-accent focus-visible:ring-ring flex h-8 w-8 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-hidden"
                    >
                        <Printer className="h-4 w-4" aria-hidden />
                    </a>
                ),
        },
    ];

    const chips: { id: LotView; label: string; count: number }[] = [
        { id: 'in_stock', label: t('stock_lots_in_stock'), count: inStock.length },
        { id: 'empty', label: t('stock_lots_emptied'), count: lots.length - inStock.length },
        { id: 'all', label: t('stock_lots_all'), count: lots.length },
    ];

    return (
        <div className="space-y-3">
            {/* Scan or type a Lot number (never autofocused, so the iPad keyboard stays down) */}
            <div className="relative max-w-xs">
                <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" aria-hidden />
                <Input
                    id={searchId}
                    value={raw}
                    onChange={(e) => setRaw(e.target.value)}
                    placeholder={t('stock_scan_lot_ph')}
                    aria-label={t('stock_scan_lot_ph')}
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    className="pl-9 text-ellipsis"
                />
            </div>

            {/* Chips and total */}
            <div className="flex flex-wrap items-center gap-2">
                {chips.map((c) => (
                    <button
                        key={c.id}
                        type="button"
                        aria-pressed={view === c.id}
                        onClick={() => setView(c.id)}
                        className={cn(CHIP, view === c.id ? 'border-brand bg-brand/10 text-brand-ink' : 'border-border bg-card hover:bg-accent')}
                    >
                        {c.label}
                        <span className="tabular-nums">{fmtN(c.count)}</span>
                    </button>
                ))}
                <span className="text-muted-foreground ml-auto text-xs">
                    {t('stock_lots_total_value')} <span className="text-foreground text-sm font-semibold tabular-nums">{format(totalValue)}</span>
                </span>
            </div>

            {shown.length > 0 ? (
                // Tighter cells, so the ten columns fit the dialog
                <div className="[--row-px:0.625rem]">
                    <DataTable
                        hidePagination
                        columns={columns}
                        rows={sorted.rows}
                        rowKey={(l) => l.id}
                        sort={sorted.table}
                        resizeKey="stock-item-lots"
                    />
                </div>
            ) : lots.length === 0 ? (
                <EmptyState
                    title={t('stock_empty_item_modal_lots')}
                    hint={t('stock_empty_item_modal_lots_hint')}
                    className="min-h-0 rounded-lg border border-dashed py-5"
                />
            ) : (
                <EmptyState
                    kind="search"
                    title={t('stock_empty_item_lots_filtered')}
                    hint={t('stock_empty_item_lots_filtered_hint')}
                    className="min-h-0 rounded-lg border border-dashed py-5"
                />
            )}

            <p className="text-muted-foreground text-xs">{t('stock_lots_formula_note')}</p>
        </div>
    );
}
