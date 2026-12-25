import { ensureCsrf, http, listConfig } from '@/shared/lib/http';
import type { ApiEnvelope, Lang, RequestFieldSchema, RequestSourceOption, ServiceRequest, WorkflowStep } from '@/shared/types';

/** Aggregates the list endpoint returns next to the page (KPI cards + tab chips). */
export interface RequestPageMeta {
    total: number;
    per_page: number;
    current_page: number;
    last_page: number;
    pending: number;
    approved: number;
    rejected: number;
    completed: number;
    cancelled: number;
    awaiting_me: number;
    to_complete: number;
    /** The Overview's figures: requests filed in the chosen period, by status, and their mean days to a decision. */
    period: {
        pending: number;
        approved: number;
        rejected: number;
        completed: number;
        cancelled: number;
        avg_cycle_days: number | null;
    };
}

export interface RequestPageResponse {
    data: ServiceRequest[];
    meta: RequestPageMeta;
}

export interface RequestListParams {
    /** A list column (`<key>_asc|desc`); activity = last moved first (dashboard feed); oldest = filed first (approval queue card). */
    sort?: string;
    sort_lang?: Lang;
    page: number;
    per_page: number;
    search?: string;
    status?: string;
    type?: string;
    /** Tab scopes: approvals (awaiting me) | queue (IT completion) | mine. */
    scope?: 'approvals' | 'queue' | 'mine';
    /** Filed-date filter: the last N days, or a whole-day range. */
    filed_days?: string;
    filed_from?: string;
    filed_to?: string;
    /** The Overview period (overviewPeriodParams): ?days or ?from&to. */
    days?: string | number;
    from?: string | number;
    to?: string | number;
}

export interface SubmitRequestPayload {
    type: string;
    reason: string;
    fields: Record<string, string | number>;
    /** Files ride along with the submit — a service that requires one is validated on them. */
    files?: File[];
}

/** One service of the New Request catalog: schema + its workflow route. */
export interface RequestTypeOption {
    type: ServiceRequest['type'];
    fields: RequestFieldSchema[];
    /** How step ② lays this service's fields out: 1 = under the reason, 2 = beside it. */
    columns: 1 | 2;
    /** This service cannot be filed without at least one file (CCTV, today). */
    attachments_required: boolean;
    workflow: {
        id: number;
        name: string;
        active: boolean;
        auto_ticket: boolean;
        steps: Pick<WorkflowStep, 'label' | 'actor_type' | 'kind'>[];
    } | null;
}

/** Upload limits, mirrored from RequestAttachmentService so the two cannot drift. */
export interface RequestAttachmentLimits {
    max_files: number;
    max_size_kb: number;
    extensions: string[];
}

/** One choice of a managed list, as the per-field endpoint returns it. */
export interface RequestManagedChoice {
    value: string;
    label_en: string;
    label_th: string;
}

export interface RequestOptionsResponse {
    types: RequestTypeOption[];
    attachments: RequestAttachmentLimits;
    sources: Record<'email_groups' | 'file_shares' | 'social_platforms' | 'softwares' | 'locations', RequestSourceOption[]>;
}

async function mutate<T>(method: 'post' | 'put', url: string, body?: unknown): Promise<T> {
    await ensureCsrf();
    const { data } = await http.request<ApiEnvelope<T>>({ method, url, data: body });
    return (data as ApiEnvelope<T>)?.data;
}

export const requestApi = {
    list: (params: RequestListParams) => http.get<RequestPageResponse>('/service-requests', listConfig(params)).then((r) => r.data),
    get: (id: number) => http.get<ApiEnvelope<ServiceRequest>>(`/service-requests/${id}`).then((r) => r.data.data),
    options: () => http.get<ApiEnvelope<RequestOptionsResponse>>('/service-requests/options').then((r) => r.data.data),
    fieldOptions: <T extends RequestSourceOption | RequestManagedChoice>(type: string, field: string) =>
        http.get<ApiEnvelope<T[]>>(`/service-requests/options/${encodeURIComponent(type)}/${encodeURIComponent(field)}`).then((r) => r.data.data),
    /**
     * One multipart POST: the request AND its files, so a service that requires a
     * file is never created without one. `onProgress` reports the whole body's
     * upload as a single percentage — there is one request to measure.
     */
    submit: async (payload: SubmitRequestPayload, onProgress?: (percent: number) => void): Promise<ServiceRequest> => {
        await ensureCsrf();
        const form = new FormData();
        form.append('type', payload.type);
        form.append('reason', payload.reason);
        for (const [key, value] of Object.entries(payload.fields)) form.append(`fields[${key}]`, String(value));
        for (const file of payload.files ?? []) form.append('files[]', file);

        const { data } = await http.post<ApiEnvelope<ServiceRequest>>('/service-requests', form, {
            onUploadProgress: (e) => {
                if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
            },
        });
        return data.data;
    },
    approve: (id: number, stepId: number, note?: string) =>
        mutate<ServiceRequest>('post', `/service-requests/${id}/approve`, { step_id: stepId, note: note || null }),
    reject: (id: number, stepId: number, note: string) => mutate<ServiceRequest>('post', `/service-requests/${id}/reject`, { step_id: stepId, note }),
    complete: (id: number) => mutate<ServiceRequest>('post', `/service-requests/${id}/complete`),
    cancel: (id: number, reason: string) => mutate<ServiceRequest>('post', `/service-requests/${id}/cancel`, { reason }),
};
