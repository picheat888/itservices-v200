import { ensureCsrf, http } from '@/shared/lib/http';

export interface NotificationData {
    type: string;
    subtype?: string;
    // Employee notifications
    employee_id?: number;
    employee_name?: string;
    employee_code?: string;
    // Contract expiry notifications
    contract_id?: number;
    contract_code?: string;
    contract_vendor?: string;
    contract_vendor_th?: string | null;
    contract_name?: string;
    days_remaining?: number;
    // A year with no company holidays (sla_holidays) - subtype: upcoming | started
    year?: number;
    // Stock alert notifications (stock_alert)
    stock_item_id?: number;
    sku?: string;
    name?: string;
    qty?: number;
    // Stock request notifications (stock_request)
    stock_request_id?: number;
    reference?: string;
    // Stock count notifications (stock_count)
    stock_count_id?: number;
    // Ticket SLA alerts (ticket_sla) — subtype: response_near_due | response_over_sla | resolve_near_due | resolve_over_sla
    ticket_id?: number;
    ticket_no?: string;
    subject?: string;
    // Ticket owner notifications (ticket_owner) — event: taken | forwarded | updated | resolved | cancelled
    event?: string;
    by?: string | null;
    // Asset bells (asset_assigned, asset_return_requested, asset_recalled — the last one's
    // subtype says whether a hand-over was cancelled or a held device was taken back)
    asset_id?: number;
    asset_tag?: string;
    asset_model?: string;
    asset_nickname?: string | null;
    from?: string | null;
    // ticket_forwarded_away — who the case went to (`by` = who moved it)
    to?: string | null;
    // Service request notifications (request) — subtype: submitted | waiting | stalled |
    // ready_to_complete | approved_step | approved_final | rejected | completed | cancelled
    // (ready_to_complete carries ticket_no when the workflow opened its own case)
    service_request_id?: number;
    title?: string;
    request_type?: string;
    /** The request's status when the bell was sent: picks the list scope it opens over (requestBellTab). */
    request_status?: string | null;
    /** 'onboarding' when the request was filed for a new employee (see ServiceRequestOrigin). */
    origin?: string;
    step_label?: string | null;
    /** Who the request is for — the bell writes an on-behalf headline the way the list does. */
    requester_name?: string | null;
    requester_name_th?: string | null;
    actor_name?: string | null;
    remark?: string | null;
    /** Only on `stalled`: whole days the step has been waiting. */
    stalled_days?: number | null;
    // Access left behind by a departed employee (access_offboarding). Split as well as
    // totalled: a grant to revoke and a resource needing a new owner are different jobs.
    // A sample sent from the Notification tab: which notification it imitates, and the module
    // it should be tabbed under.
    source_key?: string;
    module?: string;
    /** asset_offboarding: how many devices the leaver still had in hand. */
    count?: number;
    grants?: number;
    owned?: number;
    total?: number;
    // A queued report file (report_export) - subtype: ready | failed
    report_export_id?: number;
    report_key?: string;
    format?: string;
    file_name?: string | null;
    // A scheduled report that did not go out (report_schedule) - error: forbidden | build_failed | template_disabled | delivery_failed
    report_schedule_id?: number;
    error?: string | null;
}

export interface AppNotification {
    id: string;
    data: NotificationData;
    read: boolean;
    /** Human-readable ("5 hours ago") — what the tray prints. */
    created_at: string;
    /** The same instant, machine-readable, for deciding what actually arrived just now. */
    created_at_iso?: string;
}

/** Tally of one kind (payload type, plus the imitated module on a test sample) for the tray's chips. */
export interface NotificationTypeCount {
    type: string | null;
    module: string | null;
    count: number;
    unread: number;
}

export interface NotificationsResponse {
    /** One page, newest first. */
    data: AppNotification[];
    unread: number;
    /** Every notification held, not just the ones in `data`. */
    total: number;
    /** Rows matching the requested kinds (all of them when none were asked for). */
    matching: number;
    has_more: boolean;
    /** Real totals per kind, so the chips do not count the page they were handed. */
    counts: NotificationTypeCount[];
    /** Unread rows created after `since`; only when the request passed one. */
    unread_since?: number;
}

/** A page of the tray: optionally only some kinds ("type|module"), starting at an offset. */
export interface NotificationListParams {
    kinds?: string[];
    offset?: number;
    /** ISO instant: the reply then counts unread rows created after it (`unread_since`). */
    since?: string;
}

export const notificationApi = {
    list: (params: NotificationListParams = {}): Promise<NotificationsResponse> =>
        http.get<NotificationsResponse>('/notifications', { params, quietServerError: true }).then((r) => r.data),

    markRead: (id: string): Promise<void> => http.put(`/notifications/${id}/read`).then(() => undefined),

    markAllRead: (): Promise<void> => http.put('/notifications/read-all').then(() => undefined),

    dismiss: (id: string): Promise<void> => http.delete(`/notifications/${id}`).then(() => undefined),
};

/** This browser's push subscription as the server stores it. */
export interface PushSubscriptionPayload {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    content_encoding?: 'aesgcm' | 'aes128gcm';
}

// Push on this device: callers show their own error, so a failure here never raises the full-screen one
const QUIET = { quietServerError: true, quietUnauthenticated: true } as const;

export const pushSubscriptionApi = {
    subscribe: async (payload: PushSubscriptionPayload): Promise<void> => {
        await ensureCsrf();
        await http.post('/push-subscriptions', payload, QUIET);
    },
    unsubscribe: async (endpoint: string): Promise<void> => {
        await ensureCsrf();
        await http.delete('/push-subscriptions', { ...QUIET, data: { endpoint } });
    },
    // The VAPID public key rides on the signed-in settings payload.
    publicKey: (): Promise<string | undefined> =>
        http.get<{ data: { vapid_public_key?: string } }>('/settings', QUIET).then((r) => r.data.data.vapid_public_key),
    // Queues a test push to this browser's subscription only.
    test: async (endpoint: string): Promise<void> => {
        await ensureCsrf();
        await http.post('/push-subscriptions/test', { endpoint }, QUIET);
    },
};

/* ------------------------------------------------------------------------------------
 * Bell CONFIGURATION — what each alert says and whether it fires.
 *
 * Lives beside the tray API rather than in its own file because both are the same
 * subject seen from two sides: the rows above are the alerts a person received, these
 * are the definitions those alerts are rendered from. One module, one api file.
 * ---------------------------------------------------------------------------------- */

/**
 * One configurable in-app bell, as the settings page sees it: the catalogue's description
 * joined to the wording an administrator can change.
 */
export interface NotificationTemplate {
    id: number;
    code: string; // NT-## display id, from the id like the email templates' ET-##
    key: string;
    module: string;
    // No name / trigger / audience here: those are UI text and live in the SPA's own
    // dictionary (notification_name_* / notification_when_* / notification_who_*), keyed off `key`.
    message_en: string;
    message_th: string;
    enabled: boolean;
    last_sent_at: string | null;
    /** Who reworded or switched it last; null while nobody has. */
    updated_at?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
    /** False once the wording has been changed from the standard. */
    is_standard: boolean;
    /** The catalogue's on/off state, which Reset also restores. */
    standard_enabled: boolean;
    /**
     * True when the same event also sends an email. A bell WITHOUT one is the only channel
     * its event has, so switching it off means nobody hears about that event at all.
     */
    has_email: boolean;
}

export interface NotificationTemplateStats {
    total: number;
    enabled: number;
    disabled: number;
    edited: number;
}

export interface NotificationTemplatesResponse {
    data: NotificationTemplate[];
    stats: NotificationTemplateStats;
}

export interface NotificationTemplatePayload {
    message_en: string;
    message_th: string;
    enabled: boolean;
}

/** The wording alone, keyed by message key — what the tray needs to render itself. */
export type NotificationMessages = Record<string, { en: string; th: string }>;

async function mutate<T>(method: 'put' | 'post', url: string, payload?: unknown): Promise<T> {
    await ensureCsrf();
    const res = await http.request<T>({ method, url, data: payload });

    return res.data;
}

export const notificationTemplateApi = {
    // Admin config; gated by notifications.module plus the finer right per action.
    list: () => http.get<NotificationTemplatesResponse>('/notification-templates').then((r) => r.data),
    update: (key: string, payload: NotificationTemplatePayload) => mutate<{ message: string }>('put', `/notification-templates/${key}`, payload),
    reset: (key: string) => mutate<{ message: string }>('post', `/notification-templates/${key}/reset`),
    // Sends a sample of one notification to the signed-in user's own tray.
    test: (key: string) => mutate<{ message: string }>('post', `/notification-templates/${key}/test`),
    // Wording only, for every signed-in user — rendering your own tray needs no admin rights.
    messages: () => http.get<{ data: NotificationMessages }>('/notification-messages').then((r) => r.data.data),
};
