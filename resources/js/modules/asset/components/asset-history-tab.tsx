import { useT } from '@/lang';
import { type Column, DataTable } from '@/shared/components/data-table';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { EmptyState } from '@/shared/components/empty-state';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { localPair } from '@/shared/lib/local-name';
import type { AssetTransferEntry } from '@/shared/types';
import { AssetEventBadge } from './asset-event-badge';

// The order events sort in; the server's transfer log uses the same one
const EVENT_ORDER = ['handover', 'return', 'recall', 'relocate'];

/**
 * One end of a move. The trail stores an employee code, a warehouse name or a shared label in
 * the same field; a code the API resolved shows as the person's name instead — the code is
 * the system's way of naming them, not the reader's.
 */
export function Party({ label, name, muted }: { label: string | null; name: string | null; muted?: boolean }) {
    const text = name ?? label;
    if (!text) {
        return <span className="text-muted-foreground">—</span>;
    }
    return <span className={muted ? 'text-muted-foreground text-[13px]' : 'text-[13px] font-medium'}>{text}</span>;
}

/**
 * History tab: everything that happened to one asset — hand-overs, returns to the pool and
 * location corrections — as a table that paginates with Prev/Next.
 */
export function AssetHistoryTab({ transfers, loading }: { transfers: AssetTransferEntry[]; loading?: boolean }) {
    const t = useT();
    const pairOf = useLocalPair();
    const dateWidth = useDateColumnWidth();
    const sorted = useRowSort(
        transfers,
        {
            date: (r) => r.date,
            event: (r) => (r.kind ? EVENT_ORDER.indexOf(r.kind) : null),
            from: (r, lang) => localPair(r.from_name, r.from_name_th, lang) ?? r.from_owner,
            to: (r, lang) => localPair(r.to_name, r.to_name_th, lang) ?? r.to_owner,
            by: (r, lang) => localPair(r.performed_by, r.performed_by_th, lang),
        },
        { key: 'date', dir: 'desc' },
    );

    const columns: Column<AssetTransferEntry>[] = [
        {
            key: 'date',
            sortable: 'desc',
            resizeMin: 90,
            width: `max(${dateWidth}, 116px)`,
            header: t('asset_hist_date'),
            render: (r) => <DateTimeCell value={r.date} className="text-muted-foreground" />,
        },
        {
            key: 'event',
            sortable: 'asc',
            resizeMin: 100,
            width: '146px',
            header: t('asset_hist_event'),
            render: (r) => <AssetEventBadge kind={r.kind} />,
        },
        // From and To in their own columns so the trail reads down
        {
            key: 'from',
            sortable: 'asc',
            resizeMin: 100,
            width: '150px',
            header: t('asset_hist_from'),
            render: (r) => <Party label={r.from_owner} name={pairOf(r.from_name, r.from_name_th)} muted />,
        },
        {
            key: 'to',
            sortable: 'asc',
            resizeMin: 100,
            width: '150px',
            header: t('asset_hist_to'),
            render: (r) => <Party label={r.to_owner} name={pairOf(r.to_name, r.to_name_th)} />,
        },
        {
            key: 'reason',
            resizeMin: 110,
            minWidth: '9rem',
            header: t('asset_hist_reason'),
            render: (r) => <span className="text-[13px]">{r.reason ?? '—'}</span>,
        },
        {
            key: 'by',
            sortable: 'asc',
            resizeMin: 100,
            width: '140px',
            header: t('asset_hist_by'),
            render: (r) => <span className="text-muted-foreground text-[13px]">{pairOf(r.performed_by, r.performed_by_th) ?? '—'}</span>,
        },
    ];

    return (
        <div className="flex h-full flex-col gap-3">
            {/* Table title + what this history means */}
            <div>
                <div className="text-foreground text-sm font-semibold">{t('asset_history_title')}</div>
                <p className="text-muted-foreground text-xs">{t('asset_history_desc')}</p>
            </div>

            {/* "No history" is a claim about the asset, so it waits until this asset's
                trail has actually arrived — until then the table shows loading rows. */}
            {transfers.length === 0 && !loading ? (
                <EmptyState kind="empty" title={t('asset_empty_drawer_history')} hint={t('asset_empty_drawer_history_hint')} />
            ) : (
                // fillHeight, like the repair-tickets tab: rows-per-page is derived from the
                // space the tab actually has, so a two-row trail leaves no field of blank filler
                // rows and a long one fills the panel. rowHeight tells it how tall these rows
                // are — denser than the shell's density setting, the way the employee drawer's
                // tables do it, because a trail is scanned rather than read.
                <div className="min-h-0 flex-1 [--row-py:0.3125rem]">
                    <DataTable
                        fillHeight
                        rowHeight={32}
                        columns={columns}
                        rows={sorted.rows}
                        rowKey={(r) => r.id}
                        loading={loading}
                        sort={sorted.table}
                        resizeKey="asset-history"
                    />
                </div>
            )}
        </div>
    );
}
