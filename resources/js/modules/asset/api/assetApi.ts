import { overviewPeriodParams, type OverviewPeriod } from '@/shared/components/overview-period';
import { ensureCsrf, http, listConfig } from '@/shared/lib/http';
import type { ApiEnvelope, Asset, AssetSummary, AssetTransferLog, Contract, ContractLinkableAsset, Lang } from '@/shared/types';
import type { CommonLabel } from '../lib/common-label';

/** Employees who cannot press Accept on a hand-over because they have no login, keyed by employee id. */
export type RecipientReadiness = Record<number, 'no_account'>;
/** Minimal contract row for the rented-asset form picker (from /assets/contract-options). */
export interface AssetContractOption {
    id: number;
    code: string;
    vendor: string | null;
    vendor_th?: string | null;
    details: string | null;
    /** End date, Y-m-d */
    end_date?: string | null;
    /** Cancelled or expired: listed only as the asset's current contract. */
    closed?: boolean;
}

export interface AssetPageMeta {
    total: number;
    per_page: number;
    current_page: number;
    last_page: number;
}

export interface AssetPageResponse {
    data: Asset[];
    meta: AssetPageMeta;
}

export interface AssetPayload {
    asset_code?: string | null;
    tag?: string | null;
    category_id: number;
    brand_id?: number | null;
    model_id: number;
    serial?: string | null;
    source: Asset['source'];
    status?: Asset['status'];
    warehouse_id?: number | null;
    // Sent only for purchased assets; rented assets derive value from the contract.
    value?: number | null;
    vendor_id?: number | null;
    purchase_date?: string | null;
    warranty_end?: string | null;
    warranty_lifetime?: boolean;
    contract_id?: number | null;
    lease_start?: string | null;
    lease_end?: string | null;
    notes?: string | null;
}

export interface AssetTransferPayload {
    mode: 'employee' | 'shared';
    owner_employee_id?: number;
    owner_label?: string;
    location_id: number;
    reason?: string;
}

async function mutate<T>(method: 'post' | 'put' | 'delete', url: string, body?: unknown): Promise<T> {
    await ensureCsrf();
    const { data } = await http.request<ApiEnvelope<T>>({ method, url, data: body });
    return (data as ApiEnvelope<T>)?.data;
}

export const assetApi = {
    list: (params: {
        page: number;
        per_page: number;
        search?: string;
        type?: string;
        source?: string;
        status?: string;
        warehouse?: string;
        sort?: string;
        sort_lang?: Lang;
    }) => http.get<AssetPageResponse>('/assets', listConfig(params)).then((r) => r.data),
    summary: (period: OverviewPeriod) => http.get<AssetSummary>('/assets/summary', { params: overviewPeriodParams(period) }).then((r) => r.data),
    // One page of the contract form's link picker (free assets not written off + this contract's own), searched on the server
    linkable: (params: { contract_id?: number; search?: string; page: number }) =>
        http
            .get<{
                data: ContractLinkableAsset[];
                meta: { total: number; per_page: number; current_page: number; last_page: number };
            }>('/assets/linkable', { params })
            .then((r) => r.data),
    // One page of the ownership log, searched on the server
    transfers: (params: { page: number; per_page: number; search?: string; sort?: string; sort_lang?: Lang }) =>
        http.get<{ data: AssetTransferLog[]; meta: { total: number } }>('/assets/transfers', listConfig(params)).then((r) => r.data),
    get: (id: number) => http.get<ApiEnvelope<Asset>>(`/assets/${id}`).then((r) => r.data.data),
    // The contract linked to an asset (read-only "peek"); gated by assets.view, not contracts.view.
    getContract: (id: number) => http.get<ApiEnvelope<Contract>>(`/assets/${id}/contract`).then((r) => r.data.data),
    // Minimal contract list for the rented-asset form picker; gated by assets.register/edit.
    contractOptions: () => http.get<ApiEnvelope<AssetContractOption[]>>('/assets/contract-options').then((r) => r.data.data),
    // Employees who cannot confirm receipt themselves — warns the hand-over dialog. Gated by assets.transfer.
    recipientReadiness: () => http.get<ApiEnvelope<RecipientReadiness>>('/assets/recipient-readiness').then((r) => r.data.data),
    // Labels Common assets carry now, offered by the hand-over dialog. Gated by assets.transfer.
    commonLabels: () => http.get<ApiEnvelope<CommonLabel[]>>('/assets/common-labels').then((r) => r.data.data),
    // Assets assigned to the current user (employee self-service; no assets.view needed).
    mine: () => http.get<ApiEnvelope<Asset[]>>('/assets/mine').then((r) => r.data.data),
    create: (payload: AssetPayload) => mutate<Asset>('post', '/assets', payload),
    update: (id: number, payload: AssetPayload) => mutate<Asset>('put', `/assets/${id}`, payload),
    remove: (id: number) => mutate<void>('delete', `/assets/${id}`),
    transfer: (id: number, payload: AssetTransferPayload) => mutate<Asset>('post', `/assets/${id}/transfer`, payload),
    accept: (id: number) => mutate<Asset>('post', `/assets/${id}/accept`),
    requestReturn: (id: number, reason?: string) => mutate<Asset>('post', `/assets/${id}/request-return`, reason ? { reason } : {}),
    receive: (id: number, warehouse?: string) => mutate<Asset>('post', `/assets/${id}/receive`, warehouse ? { warehouse } : {}),
    // Cancel a not-yet-accepted hand-over and pull the asset back into the pool (pending_acceptance → ready).
    recall: (id: number, warehouse: string, reason?: string) =>
        mutate<Asset>('post', `/assets/${id}/recall`, reason ? { warehouse, reason } : { warehouse }),
    // Undo a write-off — restore a retired asset to the Ready pool.
    cancelWriteoff: (id: number) => mutate<Asset>('post', `/assets/${id}/cancel-writeoff`),
    // Write off: the reason is picked from Settings → Assets, the note (reason) adds the details.
    bulk: async (ids: number[], op: 'writeoff', writeoffReasonId: number, reason?: string): Promise<{ updated: number }> => {
        await ensureCsrf();
        const { data } = await http.post<{ updated: number }>('/assets/bulk', { ids, op, writeoff_reason_id: writeoffReasonId, reason });
        return data;
    },
    // Return rented Ready assets to their lessor — a write-off of its own kind, no reason from the list.
    returnToVendor: async (ids: number[], reason?: string): Promise<{ updated: number }> => {
        await ensureCsrf();
        const { data } = await http.post<{ updated: number }>('/assets/bulk-return-to-vendor', { ids, reason });
        return data;
    },
    // Bulk transfer many Ready/Common assets to one owner — an employee or a shared label.
    bulkTransfer: (payload: {
        ids: number[];
        mode: 'employee' | 'shared';
        owner_employee_id?: number;
        owner_label?: string;
        location_id: number;
        reason?: string;
    }) => mutate<void>('post', '/assets/bulk-transfer', payload),
    // Correct where in-use assets physically sit (one or many). Not a transfer: the holder
    // keeps the asset, only the place changes. Gated by assets.edit.
    updateLocation: (payload: { ids: number[]; location_id: number; note?: string }) => mutate<void>('post', '/assets/bulk-location', payload),
    // Put rented assets that have no contract onto one open hardware contract (assets.edit).
    linkContract: (payload: { ids: number[]; contract_id: number }) => mutate<void>('post', '/assets/bulk-contract', payload),
    // Bulk recall (Common → pool, or force-recall any out asset) into a warehouse.
    bulkRecall: (ids: number[], warehouse: string, reason?: string) => mutate<void>('post', '/assets/bulk-recall', { ids, warehouse, reason }),
    // Bulk receive many pending-return assets back into a warehouse.
    bulkReceive: (ids: number[], warehouse: string) => mutate<void>('post', '/assets/bulk-receive', { ids, warehouse }),
};
