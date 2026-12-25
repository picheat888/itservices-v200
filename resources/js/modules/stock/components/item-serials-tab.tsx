// Serials tab of the item detail: the serial numbers not issued out, ten a page.
import { translate, useT } from '@/lang';
import { DataTable, type Column } from '@/shared/components/data-table';
import { EmptyState } from '@/shared/components/empty-state';
import { SectionLabel } from '@/shared/components/section-label';
import { StatusBadge } from '@/shared/components/status-badge';
import { TruncText } from '@/shared/components/trunc-text';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import type { StockItem, StockSerialStatus } from '@/shared/types';

type Serial = NonNullable<StockItem['serials']>[number];

const SN_TONE: Record<StockSerialStatus, 'green' | 'violet' | 'blue' | 'gray'> = {
    in_stock: 'green',
    issued: 'violet',
    returned: 'blue',
    retired: 'gray',
    adjusted: 'gray',
};

const PER_PAGE = 10;

export function ItemSerialsTab({ serials }: { serials: Serial[] }) {
    const t = useT();
    const fmt = useDateFormat();
    const dateWidth = useDateColumnWidth();
    const fmtN = useNumberFormat();
    const statusText = (s: Serial) => t(`stock_sn_${s.status}` as Parameters<typeof t>[0]);
    const sorted = useRowSort(
        serials,
        {
            serial: (s) => s.serial,
            status: (s, lang) => translate(lang, `stock_sn_${s.status}`),
            warehouse: (s) => s.warehouse,
            received_at: (s) => s.received_at,
        },
        { key: 'serial', dir: 'asc' },
    );
    const rows = sorted.rows.map((s, index) => ({ ...s, no: index + 1 }));

    const columns: Column<Serial & { no: number }>[] = [
        {
            key: 'no',
            resizeMin: 56,
            header: '#',
            width: '64px',
            className: 'text-muted-foreground text-xs tabular-nums',
            render: (s) => fmtN(s.no),
        },
        {
            key: 'serial',
            sortable: 'asc',
            resizeMin: 140,
            header: t('stock_hist_serial'),
            minWidth: '180px',
            render: (s) => <span translate="no">{s.serial}</span>,
        },
        {
            key: 'status',
            sortable: 'asc',
            resizeMin: 110,
            header: t('status'),
            width: '150px',
            render: (s) => <StatusBadge tone={SN_TONE[s.status]}>{statusText(s)}</StatusBadge>,
        },
        {
            key: 'warehouse',
            sortable: 'asc',
            resizeMin: 90,
            header: t('stock_warehouse'),
            width: '220px',
            render: (s) => <TruncText text={s.warehouse ?? '—'} />,
        },
        {
            key: 'received_at',
            sortable: 'desc',
            resizeMin: 100,
            header: t('stock_serial_received'),
            width: `max(${dateWidth}, 150px)`,
            className: 'text-muted-foreground text-xs whitespace-nowrap',
            render: (s) => fmt.date(s.received_at),
        },
    ];

    if (serials.length === 0) {
        return (
            <EmptyState
                title={t('stock_empty_item_modal_serials')}
                hint={t('stock_empty_item_modal_serials_hint')}
                className="min-h-0 rounded-lg border border-dashed py-5"
            />
        );
    }

    const paged = serials.length > PER_PAGE;
    return (
        <div>
            <div className="flex items-start justify-between gap-3">
                <SectionLabel>{t('stock_serial_list')}</SectionLabel>
                <span className="text-muted-foreground text-xs tabular-nums">{fmtN(serials.length)}</span>
            </div>
            <DataTable
                columns={columns}
                rows={rows}
                rowKey={(s) => s.id}
                pageSize={paged ? PER_PAGE : undefined}
                hidePagination={!paged}
                sort={sorted.table}
                resizeKey="stock-item-serials"
            />
        </div>
    );
}
