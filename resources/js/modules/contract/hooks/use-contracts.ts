import { SIDEBAR_BADGES_KEY } from '@/shared/hooks/use-sidebar-badges';
import { FRESH_VIEW } from '@/shared/lib/freshness';
import type { Lang } from '@/shared/types';
import { dropNew, markNew } from '@/stores/new-rows';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { contractApi, type ContractPayload } from '../api/contractApi';

const CONTRACTS = ['contracts'] as const;
const SUMMARY = ['contracts-summary'] as const;

/** Paginated contract list; the "expiring" tab is server-filtered. */
export const useContracts = (
    params: { page: number; per_page: number; search: string; tab: string; type?: string; sort?: string; sort_lang?: Lang },
    enabled = true,
) => {
    return useQuery({
        queryKey: ['contracts-list', params],
        queryFn: () =>
            contractApi.list({
                page: params.page,
                per_page: params.per_page,
                search: params.search || undefined,
                tab: params.tab,
                type: params.type || undefined,
                sort: params.sort || undefined,
                sort_lang: params.sort_lang,
            }),
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
        enabled,
    });
};

export const useContractSummary = (enabled = true) => useQuery({ queryKey: SUMMARY, queryFn: contractApi.summary, enabled, ...FRESH_VIEW });

/** Fetches one full contract by id — used when opening the detail drawer. */
export const useContract = (id: number | null) =>
    useQuery({
        queryKey: ['contract', id],
        queryFn: () => contractApi.get(id as number),
        enabled: id != null,
        ...FRESH_VIEW,
    });

export function useContractMutations() {
    const qc = useQueryClient();
    /**
     * Refresh everything a contract change can touch.
     * `goneId` is a contract just deleted: its own read is left alone, as its drawer stays open under
     * the confirm's tick and a read now answers 404, which shows "not found" over the drawer.
     * Settles once the open contract is read again.
     */
    const refresh = (goneId?: number) => {
        qc.invalidateQueries({ queryKey: CONTRACTS });
        qc.invalidateQueries({ queryKey: ['contracts-list'] });
        const contractRead = qc.invalidateQueries({
            queryKey: ['contract'],
            predicate: (query) => goneId === undefined || query.queryKey[1] !== goneId,
        });
        qc.invalidateQueries({ queryKey: SUMMARY });
        qc.invalidateQueries({ queryKey: SIDEBAR_BADGES_KEY });
        // Saving links or unlinks assets, and an asset shows its contract and status
        for (const key of ['assets-list', 'asset', 'asset-contract', 'asset-contract-options', 'assets-linkable']) {
            qc.invalidateQueries({ queryKey: [key] });
        }
        return contractRead;
    };
    const invalidate = () => {
        refresh();
    };
    // Returned, so the action stays pending until the detail left open shows the new status
    const refreshStatus = () => refresh();
    return {
        create: useMutation({
            mutationFn: (p: ContractPayload) => contractApi.create(p),
            onSuccess: (c) => {
                markNew('contracts', c.id);
                invalidate();
            },
        }),
        update: useMutation({
            mutationFn: (v: { id: number; payload: ContractPayload }) => contractApi.update(v.id, v.payload),
            onSuccess: invalidate,
        }),
        cancel: useMutation({ mutationFn: (v: { id: number; reason: string }) => contractApi.cancel(v.id, v.reason), onSuccess: refreshStatus }),
        expire: useMutation({ mutationFn: (id: number) => contractApi.expire(id), onSuccess: refreshStatus }),
        reactivate: useMutation({ mutationFn: (id: number) => contractApi.reactivate(id), onSuccess: refreshStatus }),
        remove: useMutation({
            mutationFn: (id: number) => contractApi.remove(id),
            onSuccess: (_, id) => {
                dropNew('contracts', id);
                refresh(id);
            },
        }),
        uploadAttachments: useMutation({
            mutationFn: (v: { id: number; files: File[] }) => contractApi.uploadAttachments(v.id, v.files),
            onSuccess: invalidate,
        }),
        deleteAttachment: useMutation({
            mutationFn: (v: { id: number; attachmentId: number }) => contractApi.deleteAttachment(v.id, v.attachmentId),
            onSuccess: invalidate,
        }),
    };
}
