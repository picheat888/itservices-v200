import { translate, useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { type Column, DataTable } from '@/shared/components/data-table';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { EmptyState } from '@/shared/components/empty-state';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { localPair } from '@/shared/lib/local-name';
import type { AssetTicket, TicketPriority, TicketStatus } from '@/shared/types';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

// Tones + i18n keys mirror the Tickets module's ticket-meta. Kept inline (like
// contract-assets-tab does for asset status) so this module stays independent of
// @/modules/ticket — a barrel import would close an asset ⇄ ticket dependency cycle.
const STATUS_META: Record<TicketStatus, { tone: 'blue' | 'violet' | 'green' | 'gray'; key: string }> = {
    open: { tone: 'blue', key: 'ticket_open' },
    in_progress: { tone: 'violet', key: 'ticket_in_progress' },
    completed: { tone: 'green', key: 'ticket_completed' },
    canceled: { tone: 'gray', key: 'ticket_canceled' },
};

const PRIORITY_META: Record<TicketPriority, { tone: 'red' | 'amber' | 'blue' | 'gray'; key: string }> = {
    critical: { tone: 'red', key: 'ticket_prio_critical' },
    high: { tone: 'amber', key: 'ticket_prio_high' },
    medium: { tone: 'blue', key: 'ticket_prio_medium' },
    low: { tone: 'gray', key: 'ticket_prio_low' },
};

const STATUS_ORDER = Object.keys(STATUS_META);
const PRIORITY_ORDER = Object.keys(PRIORITY_META);

/**
 * Repair-tickets tab: service tickets that reference this asset, rendered as a fill-height
 * table. Clicking a row deep-links into the Tickets module (/tickets?view=<id>).
 */
export function AssetTicketsTab({ tickets, loading }: { tickets: AssetTicket[]; loading?: boolean }) {
    const t = useT();
    const pairOf = useLocalPair();
    const navigate = useNavigate();
    const { can } = useAuth();
    const canSeePriority = can('tickets.resolve');
    const [query, setQuery] = useState('');
    const dateWidth = useDateColumnWidth();
    const sorted = useRowSort(
        tickets,
        {
            subject: (tk) => tk.subject,
            category: (tk, lang) => translate(lang, `ticket_cat_${tk.category}`),
            priority: (tk) => (tk.priority ? PRIORITY_ORDER.indexOf(tk.priority) : null),
            status: (tk) => STATUS_ORDER.indexOf(tk.status),
            created_at: (tk) => tk.created_at,
            assignee: (tk, lang) => localPair(tk.assignee_name, tk.assignee_name_th, lang),
        },
        { key: 'created_at', dir: 'desc' },
    );

    // Empty is a fact about the asset; while its tickets are still loading the
    // table's own loading rows say "not yet" instead.
    if (tickets.length === 0 && !loading) {
        return <EmptyState kind="empty" title={t('asset_empty_drawer_tickets')} hint={t('asset_empty_drawer_tickets_hint')} className="h-full" />;
    }

    const columns: Column<AssetTicket>[] = [
        {
            key: 'subject',
            sortable: 'asc',
            resizeMin: 140,
            minWidth: '12rem',
            header: t('asset_tk_subject'),
            render: (tk) => (
                <div>
                    <span className="text-muted-foreground block text-[11px]">{tk.ticket_no}</span>
                    <span className="font-medium">{tk.subject}</span>
                </div>
            ),
        },
        {
            key: 'category',
            sortable: 'asc',
            resizeMin: 96,
            width: '130px',
            header: t('asset_tk_category'),
            render: (tk) => <span className="text-sm">{t(`ticket_cat_${tk.category}`)}</span>,
        },
        // Priority belongs to whoever can take a case (tickets.resolve) — the same rule the
        // Tickets module applies, and the API leaves the value out for everyone else.
        ...(canSeePriority
            ? [
                  {
                      key: 'priority',
                      sortable: 'asc' as const,
                      resizeMin: 100,
                      width: '130px',
                      header: t('asset_tk_priority'),
                      render: (tk: AssetTicket) =>
                          tk.priority ? (
                              <StatusBadge tone={PRIORITY_META[tk.priority].tone}>{t(PRIORITY_META[tk.priority].key)}</StatusBadge>
                          ) : (
                              <span className="text-muted-foreground text-sm">—</span>
                          ),
                  },
              ]
            : []),
        {
            key: 'status',
            sortable: 'asc',
            resizeMin: 110,
            width: '140px',
            header: t('asset_tk_status'),
            render: (tk) => <StatusBadge tone={STATUS_META[tk.status].tone}>{t(STATUS_META[tk.status].key)}</StatusBadge>,
        },
        {
            key: 'created_at',
            sortable: 'desc',
            resizeMin: 90,
            width: `max(${dateWidth}, 110px)`,
            header: t('asset_tk_date'),
            render: (tk) => <DateTimeCell value={tk.created_at} className="text-muted-foreground" />,
        },
        {
            key: 'assignee',
            sortable: 'asc',
            resizeMin: 100,
            width: '150px',
            header: t('asset_tk_assignee'),
            render: (tk) => <span className="text-sm">{pairOf(tk.assignee_name, tk.assignee_name_th) ?? '—'}</span>,
        },
    ];

    return (
        <div className="h-full">
            <DataTable
                fillHeight
                columns={columns}
                rows={sorted.rows}
                rowKey={(tk) => tk.id}
                loading={loading}
                sort={sorted.table}
                resizeKey="asset-tickets"
                search={{ value: query, onChange: setQuery }}
                empty={{ kind: 'search', title: t('asset_empty_drawer_tickets_search'), hint: t('asset_empty_drawer_tickets_search_hint') }}
                searchPlaceholder={t('asset_tickets_search')}
                searchable={(tk) => `${tk.ticket_no} ${tk.subject}`}
                onRowClick={(tk) => navigate(`/tickets?view=${tk.id}`)}
            />
        </div>
    );
}
