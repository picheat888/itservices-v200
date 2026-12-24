import { useT } from '@/lang';
import { overviewPeriodKey, type OverviewPeriod } from '@/shared/components/overview-period';
import { SIDEBAR_BADGES_KEY } from '@/shared/hooks/use-sidebar-badges';
import { FRESH_LIST, FRESH_VIEW } from '@/shared/lib/freshness';
import { dropNew, markNew } from '@/stores/new-rows';
import { useToastStore } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { assetApi, type AssetPayload, type AssetTransferPayload } from '../api/assetApi';

const ASSETS = ['assets'] as const;
const SUMMARY = ['assets-summary'] as const;
/** Mutation key for accepting a hand-over — see the accept mutation and the drawer's Assets tab (my-assets-tab.tsx). */
export const ACCEPT_KEY = ['asset-accept'] as const;

/** Paginated asset list with search, filters and sort; names sort in the reader's language, so it loads again on a switch. */
export const useAssets = (
    params: {
        page: number;
        per_page: number;
        search: string;
        type?: string;
        source?: string;
        status?: string;
        warehouse?: string;
        sort?: string;
    },
    enabled = true,
) => {
    const lang = useUiStore((s) => s.lang);
    return useQuery({
        queryKey: ['assets-list', params, lang],
        enabled,
        queryFn: () =>
            assetApi.list({
                page: params.page,
                per_page: params.per_page,
                search: params.search || undefined,
                type: params.type || undefined,
                source: params.source || undefined,
                status: params.status || undefined,
                warehouse: params.warehouse || undefined,
                sort: params.sort || undefined,
            }),
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });
};

/** Full single asset (incl. transfer history + related tickets) — used by the detail dialog. */
export const useAsset = (id: number | null | undefined) =>
    useQuery({
        queryKey: ['asset', id],
        queryFn: () => assetApi.get(id as number),
        enabled: id != null,
        ...FRESH_VIEW,
    });

/** The contract linked to an asset — powers the read-only Contract peek (gated by assets.view). */
export const useAssetContract = (assetId: number | null | undefined, enabled = true) =>
    useQuery({
        queryKey: ['asset-contract', assetId],
        queryFn: () => assetApi.getContract(assetId as number),
        ...FRESH_VIEW,
        enabled: assetId != null && enabled,
    });

/** Minimal contract list for the rented-asset form picker (gated by assets.register/edit,
 *  so an asset admin without contracts.view can still link a rented asset to its contract). */
export const useAssetContractOptions = (enabled = true) =>
    useQuery({ queryKey: ['asset-contract-options'], queryFn: assetApi.contractOptions, enabled, ...FRESH_LIST });

/** Who cannot accept a hand-over on their own — fetched only while the transfer dialog is open. */
export const useRecipientReadiness = (enabled = true) =>
    useQuery({ queryKey: ['asset-recipient-readiness'], queryFn: assetApi.recipientReadiness, enabled, ...FRESH_LIST });

/** Labels Common assets carry now, for the hand-over dialog's Common mode. */
export const useCommonLabels = () => useQuery({ queryKey: ['asset-common-labels'], queryFn: assetApi.commonLabels, ...FRESH_LIST });

/** Assets assigned to the current user, for the profile drawer's Assets tab; polls in step with the bell. */
export const useMyAssets = (enabled = true) =>
    useQuery({
        queryKey: ['assets-mine'],
        queryFn: assetApi.mine,
        enabled,
        staleTime: 10_000,
        refetchInterval: 15_000,
        refetchIntervalInBackground: true,
    });

export const useAssetSummary = (period: OverviewPeriod = 'all', enabled = true) =>
    useQuery({
        queryKey: [...SUMMARY, overviewPeriodKey(period)],
        queryFn: () => assetApi.summary(period),
        enabled,
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });

export const useAssetTransfers = (params: { page: number; per_page: number; search?: string; sort?: string }, enabled = true) => {
    const lang = useUiStore((s) => s.lang);
    return useQuery({
        queryKey: ['asset-transfers', params, lang],
        queryFn: () => assetApi.transfers(params),
        enabled,
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });
};

export function useAssetMutations() {
    const qc = useQueryClient();
    const t = useT();
    /**
     * Refresh everything an asset change can touch. Returns the combined promise so a caller
     * that needs to stay busy until the screen agrees with the server can await it; callers
     * that pass it as `onSuccess: invalidate` ignore the return value.
     * `goneId` is an asset just deleted: its own read is left alone, as its drawer stays open under
     * the confirm's tick and a read now answers 404, which shows "not found" over the drawer.
     */
    const refresh = (goneId?: number) =>
        Promise.all([
            qc.invalidateQueries({ queryKey: ASSETS }),
            qc.invalidateQueries({ queryKey: ['assets-list'] }),
            qc.invalidateQueries({ queryKey: ['asset'], predicate: (query) => goneId === undefined || query.queryKey[1] !== goneId }),
            qc.invalidateQueries({ queryKey: ['asset-contract'] }),
            qc.invalidateQueries({ queryKey: ['assets-mine'] }),
            qc.invalidateQueries({ queryKey: ['asset-transfers'] }),
            qc.invalidateQueries({ queryKey: SUMMARY }),
            qc.invalidateQueries({ queryKey: ['stock-items'] }),
            qc.invalidateQueries({ queryKey: ['dashboard-summary'] }),
            qc.invalidateQueries({ queryKey: SIDEBAR_BADGES_KEY }),
        ]);
    const invalidate = () => refresh();
    return {
        create: useMutation({
            mutationFn: (p: AssetPayload) => assetApi.create(p),
            onSuccess: (asset) => {
                markNew('assets', asset.id);
                return invalidate();
            },
        }),
        update: useMutation({
            mutationFn: (v: { id: number; payload: AssetPayload }) => assetApi.update(v.id, v.payload),
            onSuccess: invalidate,
        }),
        remove: useMutation({
            mutationFn: (id: number) => assetApi.remove(id),
            onSuccess: (_, id) => {
                dropNew('assets', id);
                return refresh(id);
            },
        }),
        transfer: useMutation({
            mutationFn: (v: { id: number; payload: AssetTransferPayload }) => assetApi.transfer(v.id, v.payload),
            onSuccess: invalidate,
        }),
        accept: useMutation({
            // Keyed so the drawer's Assets tab (my-assets-tab.tsx) reads in-flight accepts from the mutation cache
            mutationKey: ACCEPT_KEY,
            mutationFn: (id: number) => assetApi.accept(id),
            // A 403 means the hand-over is no longer this user's to accept — most often IT
            // cancelled/recalled it while they were on the page. Surface it instead of failing
            // silently, and refresh on settle so the stale "pending acceptance" row clears.
            onError: (err) => {
                const status = (err as { response?: { status?: number } }).response?.status;
                if (status === 403) {
                    useToastStore.getState().push(t('asset_accept_gone'), 'error', t('asset_accept_gone_title'));
                } else {
                    useToastStore.getState().push(t('asset_action_failed'), 'error');
                }
            },
            // Returned, not fired and forgotten: React Query holds the mutation `pending` until
            // this resolves, so the button keeps spinning until the refreshed list is on screen.
            // Without it the spinner stopped ~380ms before the row moved — a dead zone in which
            // the button was live again on a hand-over that had already been accepted.
            onSettled: () => invalidate(),
        }),
        requestReturn: useMutation({
            mutationFn: (v: { id: number; reason?: string }) => assetApi.requestReturn(v.id, v.reason),
            onSuccess: invalidate,
        }),
        receive: useMutation({
            mutationFn: (v: { id: number; warehouse?: string }) => assetApi.receive(v.id, v.warehouse),
            onSuccess: invalidate,
        }),
        recall: useMutation({
            mutationFn: (v: { id: number; warehouse: string; reason?: string }) => assetApi.recall(v.id, v.warehouse, v.reason),
            // Refresh on success AND failure: a 422 usually means the recipient accepted
            // under us, so we still want the stale "pending acceptance" row to update.
            onSettled: invalidate,
        }),
        cancelWriteoff: useMutation({ mutationFn: (id: number) => assetApi.cancelWriteoff(id), onSuccess: invalidate }),
        bulk: useMutation({
            mutationFn: (v: { ids: number[]; op: 'writeoff'; writeoffReasonId: number; reason?: string }) =>
                assetApi.bulk(v.ids, v.op, v.writeoffReasonId, v.reason),
            onSuccess: invalidate,
        }),
        returnToVendor: useMutation({
            mutationFn: (v: { ids: number[]; reason?: string }) => assetApi.returnToVendor(v.ids, v.reason),
            onSuccess: invalidate,
        }),
        bulkTransfer: useMutation({
            mutationFn: (v: {
                ids: number[];
                mode: 'employee' | 'shared';
                owner_employee_id?: number;
                owner_label?: string;
                location_id: number;
                reason?: string;
            }) => assetApi.bulkTransfer(v),
            onSuccess: invalidate,
        }),
        updateLocation: useMutation({
            mutationFn: (v: { ids: number[]; location_id: number; note?: string }) => assetApi.updateLocation(v),
            onSuccess: invalidate,
        }),
        linkContract: useMutation({
            mutationFn: (v: { ids: number[]; contract_id: number }) => assetApi.linkContract(v),
            onSettled: invalidate,
        }),
        bulkRecall: useMutation({
            mutationFn: (v: { ids: number[]; warehouse: string; reason?: string }) => assetApi.bulkRecall(v.ids, v.warehouse, v.reason),
            onSuccess: invalidate,
        }),
        bulkReceive: useMutation({
            mutationFn: (v: { ids: number[]; warehouse: string }) => assetApi.bulkReceive(v.ids, v.warehouse),
            onSuccess: invalidate,
        }),
    };
}
