import { ensureCsrf, http, listConfig } from '@/shared/lib/http';
import type { ApiEnvelope, Contract, ContractAlertCounts, ContractSummary, Lang } from '@/shared/types';

export interface ContractPageMeta {
    total: number;
    per_page: number;
    current_page: number;
    last_page: number;
}

export interface ContractPageResponse {
    data: Contract[];
    meta: ContractPageMeta;
}

export interface ContractPayload {
    code?: string | null;
    vendor_id: number;
    name: string;
    details: string;
    type: Contract['type'];
    start_date: string;
    end_date: string;
    value: number;
    total_value?: number | null;
    billing_cycle: Contract['billing_cycle'];
    notify_150?: boolean;
    notify_120?: boolean;
    notify_90?: boolean;
    notify_60?: boolean;
    notify_45?: boolean;
    notify_30?: boolean;
    notify_7?: boolean;
    notes?: string | null;
    /** Asset ids to link to this contract (sets each asset's contract_id). */
    asset_ids?: number[];
}

async function mutate<T>(method: 'post' | 'put' | 'delete', url: string, body?: unknown): Promise<T> {
    await ensureCsrf();
    const { data } = await http.request<ApiEnvelope<T>>({ method, url, data: body });
    return (data as ApiEnvelope<T>)?.data;
}

export const contractApi = {
    list: (params: { page: number; per_page: number; search?: string; tab?: string; type?: string; sort?: string; sort_lang?: Lang }) =>
        http.get<ContractPageResponse>('/contracts', listConfig(params)).then((r) => r.data),
    summary: () => http.get<ContractAlertCounts | ContractSummary>('/contracts/summary').then((r) => r.data),
    get: (id: number) => http.get<ApiEnvelope<Contract>>(`/contracts/${id}`).then((r) => r.data.data),
    create: (payload: ContractPayload) => mutate<Contract>('post', '/contracts', payload),
    update: (id: number, payload: ContractPayload) => mutate<Contract>('put', `/contracts/${id}`, payload),
    cancel: (id: number, reason: string) => mutate<Contract>('post', `/contracts/${id}/cancel`, { reason }),
    expire: (id: number) => mutate<Contract>('post', `/contracts/${id}/expire`),
    reactivate: (id: number) => mutate<Contract>('post', `/contracts/${id}/reactivate`),
    remove: (id: number) => mutate<void>('delete', `/contracts/${id}`),
    uploadAttachments: async (id: number, files: File[]): Promise<Contract> => {
        await ensureCsrf();
        const fd = new FormData();
        files.forEach((f) => fd.append('files[]', f));
        const { data } = await http.post<ApiEnvelope<Contract>>(`/contracts/${id}/attachments`, fd);
        return data.data;
    },
    deleteAttachment: (id: number, attachmentId: number) => mutate<Contract>('delete', `/contracts/${id}/attachments/${attachmentId}`),
};
