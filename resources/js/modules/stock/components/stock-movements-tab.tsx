import { translate, useT } from '@/lang';
import { type Column, DataTable } from '@/shared/components/data-table';
import { EmptyPane } from '@/shared/components/empty-pane';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { localPair } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import { type StockMovementType } from '@/shared/types';
import { useEffect, useState } from 'react';
import { useStockItemHistory } from '../hooks/use-stock';
import { MV_META } from '../pages/shared';

/** One movement row as returned by the item-history endpoint. */
type Move = {
    id: number;
    doc_no: string | null;
    type: StockMovementType;
    qty: number;
    from_label: string | null;
    to_label: string | null;
    recorded_by: string | null;
    recorded_by_th?: string | null;
    moved_at: string | null;
};

const routeOf = (m: Move) => [m.from_label, m.to_label].filter(Boolean).join(' → ');

/** Movements tab: a fill-height table of the item's stock movements (date, doc, type, qty, route, by). */
export function StockMovementsTab({ itemId }: { itemId: number }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fmt = useDateFormat();
    const dateWidth = useDateColumnWidth();
    const pairOf = useLocalPair();
    const { data: history, isLoading } = useStockItemHistory(itemId);
    const [query, setQuery] = useState('');
    useEffect(() => setQuery(''), [itemId]);
    const moves = (history?.movements ?? []) as Move[];
    const typeLabel = (type: StockMovementType) => t(`stock_mv_${type}` as Parameters<typeof t>[0]);

    const sorted = useRowSort(
        moves,
        {
            moved_at: (m) => m.moved_at,
            doc_no: (m) => m.doc_no,
            type: (m, lang) => translate(lang, `stock_mv_${m.type}`),
            qty: (m) => MV_META[m.type].sign * m.qty || m.qty,
            route: (m) => routeOf(m),
            recorded_by: (m, lang) => localPair(m.recorded_by, m.recorded_by_th, lang),
        },
        { key: 'moved_at', dir: 'desc' },
    );

    const columns: Column<Move>[] = [
        {
            key: 'moved_at',
            sortable: 'desc',
            resizeMin: 100,
            width: `max(${dateWidth}, 120px)`,
            header: t('stock_date'),
            render: (m) => <span className="text-muted-foreground text-xs">{fmt.date(m.moved_at)}</span>,
        },
        {
            key: 'doc_no',
            sortable: 'asc',
            resizeMin: 110,
            width: '140px',
            header: t('stock_doc_no'),
            render: (m) => <span className="text-xs">{m.doc_no ?? '—'}</span>,
        },
        {
            key: 'type',
            sortable: 'asc',
            resizeMin: 100,
            width: '140px',
            header: t('stock_mv_type'),
            render: (m) => <StatusBadge tone={MV_META[m.type].tone}>{typeLabel(m.type)}</StatusBadge>,
        },
        {
            key: 'qty',
            sortable: 'desc',
            resizeMin: 80,
            width: '110px',
            header: t('stock_qty'),
            align: 'right',
            render: (m) => {
                const sign = MV_META[m.type].sign;
                return (
                    <span
                        className={cn(
                            'font-semibold tabular-nums',
                            sign > 0 ? 'text-emerald-700 dark:text-emerald-400' : sign < 0 ? 'text-destructive' : '',
                        )}
                    >
                        {sign > 0 ? '+' : sign < 0 ? '−' : ''}
                        {fmtN(m.qty)}
                    </span>
                );
            },
        },
        {
            key: 'route',
            sortable: 'asc',
            resizeMin: 140,
            minWidth: '14rem',
            header: `${t('stock_from')} → ${t('stock_to')}`,
            render: (m) => <span className="text-xs">{routeOf(m) || '—'}</span>,
        },
        {
            key: 'recorded_by',
            sortable: 'asc',
            resizeMin: 100,
            width: '180px',
            header: t('stock_by'),
            render: (m) => <span className="text-xs">{pairOf(m.recorded_by, m.recorded_by_th) ?? '—'}</span>,
        },
    ];

    if (!isLoading && moves.length === 0) {
        return <EmptyPane title={t('stock_empty_item_modal_movements')} hint={t('stock_empty_item_modal_movements_hint')} />;
    }

    return (
        <div className="h-full">
            <DataTable
                fillHeight
                loading={isLoading}
                columns={columns}
                rows={sorted.rows}
                sort={sorted.table}
                resizeKey="stock-item-movements"
                rowKey={(m) => m.id}
                search={{ value: query, onChange: setQuery }}
                empty={{
                    kind: 'search',
                    title: t('stock_empty_item_modal_movements_search'),
                    hint: t('stock_empty_item_modal_movements_search_hint'),
                }}
                searchPlaceholder={t('stock_movements_search')}
                searchable={(m) => `${m.doc_no ?? ''} ${m.recorded_by ?? ''} ${m.recorded_by_th ?? ''}`}
            />
        </div>
    );
}
