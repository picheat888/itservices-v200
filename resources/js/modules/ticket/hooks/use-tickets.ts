import { useT } from '@/lang';
import { overviewPeriodKey, type OverviewPeriod } from '@/shared/components/overview-period';
import { normalizeSearch, useDebouncedSearch } from '@/shared/hooks/use-debounced-search';
import { SIDEBAR_BADGES_KEY } from '@/shared/hooks/use-sidebar-badges';
import { FRESH_LIST, FRESH_MS, FRESH_VIEW } from '@/shared/lib/freshness';
import type { TicketPriority, TicketWorkClass } from '@/shared/types';
import { markNew } from '@/stores/new-rows';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ticketApi, type CreateTicketPayload, type TicketListParams, type UpdateTicketPayload } from '../api/ticketApi';

const SUMMARY = ['tickets-summary'] as const;

/** Paginated ticket list with search + status/category/priority filters and a "mine" scope; a language switch keeps the order. */
export const useTickets = (params: TicketListParams, enabled = true) =>
    useQuery({
        enabled,
        queryKey: ['tickets-list', params],
        queryFn: () =>
            ticketApi.list({
                page: params.page,
                per_page: params.per_page,
                search: params.search || undefined,
                status: params.status || undefined,
                category: params.category || undefined,
                priority: params.priority || undefined,
                sort: params.sort || undefined,
                sort_lang: params.sort_lang,
                sla: params.sla || undefined,
                mine: params.mine || undefined,
                requested: params.requested || undefined,
            }),
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });

export const useTicketSummary = (enabled: boolean, range: OverviewPeriod) =>
    useQuery({
        queryKey: [...SUMMARY, overviewPeriodKey(range)],
        queryFn: () => ticketApi.summary(range),
        enabled,
        // Keep the prior window's numbers on screen while a new range loads (no skeleton flash).
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });

/** Staff able to receive a case (tickets.resolve), narrowed to the case's category Level. */
export const useTicketStaff = (enabled = true, category?: string) =>
    useQuery({ queryKey: ['tickets-staff', category ?? 'all'], queryFn: () => ticketApi.staff(category), enabled, ...FRESH_LIST });

/** Assets the case's requester holds — one-click Related-asset picks in the Take Case dialog (tickets.resolve). */
export const useTicketRequesterAssets = (ticketId?: number | null) =>
    useQuery({
        queryKey: ['tickets-requester-assets', ticketId],
        queryFn: () => ticketApi.requesterAssets(ticketId!),
        enabled: !!ticketId,
    });

/** Any asset by typing, for the Take Case picker (tickets.resolve); asks the server only while the list is open. */
export function useTicketAssetPicker(enabled: boolean) {
    const t = useT();
    const [term, setTerm] = useState('');
    const [open, setOpen] = useState(false);
    const search = useDebouncedSearch(term);
    const query = useQuery({
        queryKey: ['tickets-asset-options', search],
        queryFn: () => ticketApi.assetOptions(search),
        enabled: enabled && open,
        placeholderData: (prev) => prev,
        staleTime: FRESH_MS,
    });
    const pending = normalizeSearch(term) !== search || query.isFetching;
    const searchPlaceholder = t('ticket_asset_search');
    const pickerProps = useMemo(
        () => ({ onSearch: setTerm, onOpenChange: setOpen, loading: pending, searchPlaceholder }),
        [pending, searchPlaceholder],
    );
    return { assets: query.data ?? [], pickerProps };
}

/** Every write on a case; all but `create` refresh on failure too, since a refusal usually means the case moved on. */
export function useTicketMutations() {
    const qc = useQueryClient();
    // Returns the detail refetch so the action dialog stays busy until the case behind it is current
    const invalidate = () => {
        qc.invalidateQueries({ queryKey: ['tickets-list'] });
        qc.invalidateQueries({ queryKey: SIDEBAR_BADGES_KEY });
        qc.invalidateQueries({ queryKey: SUMMARY });
        // Employee detail's read-only Tickets tab mirrors this data
        qc.invalidateQueries({ queryKey: ['employee-tickets'] });
        return qc.invalidateQueries({ queryKey: ['ticket', 'view'] });
    };
    return {
        create: useMutation({
            mutationFn: (p: CreateTicketPayload) => ticketApi.create(p),
            onSuccess: (ticket) => {
                markNew('tickets', ticket.id);
                return invalidate();
            },
        }),
        update: useMutation({
            mutationFn: (v: { id: number; payload: UpdateTicketPayload }) => ticketApi.update(v.id, v.payload),
            onSettled: invalidate,
        }),
        take: useMutation({
            mutationFn: (v: { id: number; priority?: TicketPriority; note?: string | null; related_asset_id?: number | null }) =>
                ticketApi.take(v.id, { ...(v.priority ? { priority: v.priority } : {}), note: v.note, related_asset_id: v.related_asset_id }),
            onSettled: invalidate,
        }),
        assign: useMutation({
            mutationFn: (v: { id: number; assignee_id: number; priority?: TicketPriority }) =>
                ticketApi.assign(v.id, { assignee_id: v.assignee_id, ...(v.priority ? { priority: v.priority } : {}) }),
            onSettled: invalidate,
        }),
        forward: useMutation({
            mutationFn: (v: { id: number; assignee_id: number }) => ticketApi.forward(v.id, { assignee_id: v.assignee_id }),
            onSettled: invalidate,
        }),
        addUpdate: useMutation({
            mutationFn: (v: { id: number; body: string; work_class?: TicketWorkClass }) =>
                ticketApi.addUpdate(v.id, { body: v.body, ...(v.work_class ? { work_class: v.work_class } : {}) }),
            onSettled: invalidate,
        }),
        resolve: useMutation({
            mutationFn: (v: { id: number; mode: 'complete' | 'cancel'; resolution: string }) =>
                ticketApi.resolve(v.id, { mode: v.mode, resolution: v.resolution }),
            onSettled: invalidate,
        }),
        uploadAttachments: useMutation({
            mutationFn: (v: {
                id: number;
                files: File[];
                onProgress?: (index: number, percent: number) => void;
                onSaved?: (index: number) => void;
            }) => ticketApi.uploadAttachments(v.id, v.files, v.onProgress, v.onSaved),
            onSettled: invalidate,
        }),
        deleteAttachment: useMutation({
            mutationFn: (v: { id: number; attachmentId: number }) => ticketApi.deleteAttachment(v.id, v.attachmentId),
            onSettled: invalidate,
        }),
    };
}
