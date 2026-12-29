import { LucideIcon } from 'lucide-react';

export type Role = 'super' | 'admin' | 'hr' | 'user';

/**
 * The all-access role. It bypasses permission checks rather than being granted keys
 * (see useAuth's `can`), mirroring App\Enums\UserRole on the server. Compare against
 * this rather than writing the string, so the key lives in one place on each side.
 */
export const SUPER_ROLE: Role = 'super';

export type Lang = 'en' | 'th';
export type Density = 'compact' | 'normal' | 'cozy';
export type SidebarStyle = 'labeled' | 'icons';
// Map of asset status key -> hex color (e.g. { deployed: '#0284c7' }).
export type AssetStatusColors = Record<string, string>;

export interface UserPreferences {
    dark: boolean;
    lang: Lang;
    density: Density;
    radius: number;
    sidebar: SidebarStyle;
    accent: string;
}

export interface User {
    id: number;
    name: string;
    email: string;
    username: string | null;
    role: Role;
    role_label: string;
    group_name: string | null;
    employee_id: number | null;
    employee_code: string | null;
    photo_url: string | null;
    phone: string | null;
    name_th: string | null;
    first_name: string | null;
    last_name: string | null;
    first_name_th: string | null;
    last_name_th: string | null;
    permissions: string[];
    preferences: UserPreferences;
    email_verified_at: string | null;
    password_expired: boolean;
    /** True when an admin set the current password — the user must replace it before continuing. */
    must_change_password: boolean;
    /** This sign-in was made with "remember me" — it lasts the cookie's 7 days, not the idle window. */
    remembered: boolean;
    /** When that remember period ends (ISO); null when not remembered. */
    remember_expires_at?: string | null;
}

export interface ApiEnvelope<T> {
    data: T;
    message: string;
}

export type EmployeeStatus = 'active' | 'resigned';

export interface Department {
    id: number;
    code: string;
    tag: string;
    name: string;
    name_th: string | null;
    count?: number;
    active_employees_count?: number;
    sections_count?: number;
}

export interface Section {
    id: number;
    code: string;
    department_id: number;
    name: string;
    name_th: string | null;
    department?: string;
    members_count?: number;
    active_employees_count?: number;
}

export interface Position {
    id: number;
    code: string;
    title: string;
    /** "Special position": employees in it may be saved without a department or a report-to. */
    allow_special_position: boolean;
    employees_count?: number;
    /** Holders still active (the position list only). */
    active_employees_count?: number;
}

export interface ApproverNode {
    id: number;
    code: string;
    name: string;
    name_th: string | null;
    photo_url: string | null;
    position: string | null;
    department: string | null;
    status: string;
}

export interface OrgChartNode {
    id: number;
    code: string;
    name: string;
    name_th: string | null;
    title: string | null;
    section: string | null;
    section_th: string | null;
    department: string | null;
    department_th: string | null;
    department_code: string | null;
    photo_url: string | null;
    manager_id: number | null;
    reports_count: number;
    /** A resigned manager someone working still sits under. */
    resigned: boolean;
}

/** One person in My Profile's Organization tab; the counts are company-wide. No code or contact fields. */
export interface MyOrgNode {
    id: number;
    name: string;
    name_th: string | null;
    title: string | null;
    section: string | null;
    section_th: string | null;
    department: string | null;
    department_th: string | null;
    department_code: string | null;
    photo_url: string | null;
    manager_id: number | null;
    reports_direct: number;
    reports_total: number;
    resigned: boolean;
}

/** The signed-in person's manager line and department, and the department's name. */
export interface MyOrgChart {
    nodes: MyOrgNode[];
    department: string | null;
    department_th: string | null;
}

export interface LocationItem {
    id: number;
    name: string;
}

/** Slim employee row for pickers and lookups (GET /employees/options). */
export type EmployeeOption = Pick<
    Employee,
    'id' | 'code' | 'name' | 'name_th' | 'photo_url' | 'department_id' | 'department' | 'department_th' | 'position' | 'status'
>;

export interface Employee {
    id: number;
    code: string;
    first_name: string;
    last_name: string;
    first_name_th: string | null;
    last_name_th: string | null;
    // Composed full names from the API (read-only, derived from first/last).
    name: string;
    name_th: string | null;
    photo_url: string | null;
    department_id: number | null;
    position_id: number | null;
    manager_id: number | null;
    manager_name?: string | null;
    manager_name_th?: string | null;
    /** Direct reports the org chart lists (working, plus resigned managers with someone working below) — only on the single-employee endpoint. */
    direct_reports_count?: number;
    department: string | null;
    department_th: string | null;
    section_id: number | null;
    section: string | null;
    section_th?: string | null;
    position: string | null;
    email: string | null;
    phone: string | null;
    username: string | null;
    joined_at: string | null;
    status: EmployeeStatus;
    resign_reason: string | null;
    last_day: string | null;
    has_account: boolean;
    is_super_admin: boolean;
    /**
     * Why this record cannot be deleted; empty means nothing in the system refers to it yet.
     * Present only on the single-employee endpoint, so it is undefined on list rows.
     */
    delete_blockers?: string[];
    /** Requests about this person that stay on file after a delete; single-employee endpoint only. */
    kept_requests_count?: number;
    created_at?: string | null;
    updated_at?: string | null;
    /** Who added / last changed it — only on the single-employee endpoint. */
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

export type ContractType = 'software' | 'hardware' | 'service' | 'connectivity' | 'other';
/** Contract types whose contracts can have leased/owned assets linked to them. */
export const ASSET_LINKABLE_CONTRACT_TYPES: ContractType[] = ['hardware', 'connectivity', 'other'];
export type BillingCycle = 'monthly' | 'quarterly' | 'yearly';
export type ContractStatus = 'active' | 'overdue' | 'cancelled' | 'expired';

export interface ContractAttachment {
    id: number;
    name: string;
    size: number;
    url: string;
    created_at: string | null;
}

export interface ContractLinkedAsset {
    id: number;
    asset_code: string;
    name: string;
    type: string | null;
    type_th?: string | null;
    serial: string | null;
    status: string | null;
    /** Went back to the lessor rather than written off for a reason. */
    returned_to_vendor?: boolean;
    /** Holder's name (a shared label for a common asset); owner_th is the employee's Thai name. */
    owner: string | null;
    owner_th?: string | null;
}

/** Asset offered by the contract form's link picker (free assets + the ones already linked here). */
export interface ContractLinkableAsset {
    id: number;
    asset_code: string;
    name: string;
    /** Only when the name is the asset's type: a brand and model have one name. */
    name_th: string | null;
    type: string;
    status: string;
    /** Already linked to the contract being edited. */
    on_contract?: boolean;
}

export interface Contract {
    id: number;
    code: string;
    vendor: string;
    vendor_th?: string | null;
    vendor_id: number | null;
    name: string;
    details: string | null;
    type: ContractType;
    start: string;
    end: string;
    value: number;
    value_display: string;
    total_value: number | null;
    total_value_display: string | null;
    billing_cycle: BillingCycle;
    status: ContractStatus;
    days_remaining: number;
    duration_months: number;
    duration_days: number;
    in_reminder: boolean;
    reminder_days: number | null;
    notify_150: boolean;
    notify_120: boolean;
    notify_90: boolean;
    notify_60: boolean;
    notify_45: boolean;
    notify_30: boolean;
    notify_7: boolean;
    notes: string | null;
    attachments: ContractAttachment[];
    linked_assets: ContractLinkedAsset[];
    /** How many assets are linked; the list sends a count instead of the rows. */
    assets_count?: number;
    /** Linked assets not yet written off (list only). */
    open_assets_count?: number;
    cancelled_at: string | null;
    expired_at: string | null;
    cancel_reason: string | null;
    created_at: string | null;
    updated_at: string | null;
    // Who added / last changed / cancelled it — on the single-contract responses only.
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
    cancelled_by_name?: string | null;
}

/** The header alert counts: all a viewer without contracts.view_dashboard receives. */
export interface ContractAlertCounts {
    expiring: number;
    overdue: number;
}

export type ContractSummary = ContractAlertCounts & {
    total: number;
    active: number;
    expired: number;
    cancelled: number;
    annual_value: string;
    top_vendors: { vendor: string; vendor_th?: string | null; amount: number }[];
    timeline: {
        id: number;
        code: string;
        name: string;
        vendor: string;
        vendor_th?: string | null;
        end: string;
        days: number;
        in_reminder: boolean;
    }[];
    action_queue: { id: number; code: string; name: string; vendor: string; vendor_th?: string | null; days: number }[];
};

// Assets Management module
// Asset type is a free Master Data category (managed under Settings → Master Data).
// The known device names below still map to specific icons; anything else falls back to a generic icon.
export type AssetType = string;
export type AssetSource = 'purchased' | 'rented';
export type AssetStatus = 'ready' | 'pending_acceptance' | 'deployed' | 'common' | 'pending_return' | 'writeoff';

export interface Asset {
    id: number;
    /** The generated Asset code, e.g. INK-IT-26-0001. */
    asset_code: string;
    /** User-given "Tag" nickname to recognise the asset, separate from the Asset code. */
    tag: string | null;
    type: AssetType;
    /** Thai category name for locale-aware display; falls back to `type` when null. */
    type_th?: string | null;
    category_id: number | null;
    brand: string | null;
    brand_id: number | null;
    model: string | null;
    model_id: number | null;
    /** Photo of the asset's model, or null when the model has none. */
    model_photo_url?: string | null;
    serial: string | null;
    source: AssetSource;
    status: AssetStatus;
    owner: string | null;
    owner_employee_id: number | null;
    /** Display name of the holder: employee full name, shared label, or null (pool). */
    owner_name: string | null;
    owner_name_th?: string | null;
    /** Job title of the holding employee (null for pool / shared assets). */
    owner_position: string | null;
    /** Department of the holding employee (read from the employee; null for pool / shared). */
    department: string | null;
    department_th?: string | null;
    location: string | null;
    location_id: number | null;
    warehouse: string | null;
    warehouse_id: number | null;
    value: number;
    value_display: string;
    /** A rented asset's billing cycle (the fee is per cycle); null for an owned one. */
    value_cycle?: 'monthly' | 'quarterly' | 'yearly' | null;
    supplier: string | null;
    supplier_th?: string | null;
    vendor_id: number | null;
    purchase_date: string | null;
    warranty_end: string | null;
    warranty_lifetime: boolean;
    contract_id: number | null;
    contract_code?: string | null;
    lease_start: string | null;
    lease_end: string | null;
    cover_end: string | null;
    registered_date: string | null;
    owned_since: string | null;
    handed_over_at: string | null;
    notes: string | null;
    last_reason: string | null;
    /** Why it was written off (Settings → Assets); last_reason is the free-text note. */
    writeoff_reason_id?: number | null;
    writeoff_reason?: string | null;
    created_at: string | null;
    updated_at: string | null;
    // Present only on the single-asset endpoint (GET /assets/{id}).
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
    written_off_by_name?: string | null;
    written_off_by_name_th?: string | null;
    /** Set when a rented asset went back to its lessor (a kind of write-off); null otherwise. */
    returned_to_vendor_at?: string | null;
    returned_to_vendor_by_name?: string | null;
    returned_to_vendor_by_name_th?: string | null;
    transfers?: AssetTransferEntry[];
    tickets?: AssetTicket[];
}

/** One event (transfer / return-to-pool / location change) in an asset's history. */
export interface AssetTransferEntry {
    id: number;
    date: string | null;
    /** `relocate` rows carry location names in from/to, every other kind carries people. */
    kind: 'handover' | 'return' | 'recall' | 'relocate' | null;
    from_owner: string | null;
    to_owner: string;
    /** Full name behind the code, when that end of the move was an employee. */
    from_name: string | null;
    to_name: string | null;
    from_name_th?: string | null;
    to_name_th?: string | null;
    reason: string | null;
    performed_by: string | null;
    performed_by_th?: string | null;
}

/** Compact repair-ticket row shown on an asset's "งานแจ้งซ่อม" tab. */
export interface AssetTicket {
    id: number;
    ticket_no: string;
    subject: string;
    category: TicketCategory;
    priority: TicketPriority | null;
    status: TicketStatus;
    assignee_name: string | null;
    assignee_name_th?: string | null;
    created_at: string | null;
    resolved_at: string | null;
}

export interface AssetTransferLog {
    id: number;
    date: string | null;
    /** Null for a row whose asset was deleted — the trail outlives the record. */
    asset_id: number | null;
    asset_tag: string;
    asset_model: string;
    /** Never `relocate` here: the log is ownership moves only. */
    kind: 'handover' | 'return' | 'recall' | 'relocate' | null;
    from_owner: string | null;
    to_owner: string;
    /** Full name behind the code, when that end of the move was an employee. */
    from_name: string | null;
    to_name: string | null;
    from_name_th?: string | null;
    to_name_th?: string | null;
    reason: string | null;
    performed_by: string | null;
    performed_by_th?: string | null;
}

/** One open lease on the asset overview; `asset_id` is one of its assets, the way into the contract peek. */
export interface AssetTopLease {
    contract_id: number;
    asset_id: number;
    code: string;
    vendor: string | null;
    vendor_th: string | null;
    assets_count: number;
    value_display: string;
    billing_cycle: string;
}

export interface AssetSummary {
    total: number;
    deployed: number;
    ready: number;
    pending_acceptance: number;
    pending_return: number;
    writeoff: number;
    total_value: number;
    /**
     * One row per asset type, biggest first. `ready` + `used` + `writeoff` add up to `count`:
     * `used` folds the two pending states in with deployed/common, since a hand-over awaiting
     * acceptance and a return awaiting receipt are both still out of the pool.
     */
    by_type: { type: AssetType; count: number; ready: number; used: number; writeoff: number }[];
    top_purchased: Asset[];
    top_rented: AssetTopLease[];
    /**
     * Custody activity per month for the rolling 12-month window, oldest first. Every month
     * is present even when nothing happened in it, so the bars keep their place on the axis.
     * `returned` counts recalls too — both put the asset back in the pool.
     */
    /** Hand-overs and returns per chart column over the chosen period. */
    activity: { unit: 'day' | 'week' | 'month' | 'year'; data: { month: string; handover: number; returned: number }[] };
}

// Ticket module types
export type TicketStatus = 'open' | 'in_progress' | 'completed' | 'canceled';
export type TicketCategory = 'hardware' | 'software' | 'network' | 'cctv' | 'telephone' | 'other';
export type TicketPriority = 'critical' | 'high' | 'medium' | 'low';
export type TicketWorkClass = 'standard' | 'repair_internal' | 'repair_vendor';

export interface TicketAttachment {
    id: number;
    name: string;
    size: number;
    mime: string;
    url: string;
    created_at: string | null;
    /**
     * Reference of the service request this file was filed with, when the case is
     * only mirroring it (one file on disk, owned by the request). Null for a file
     * uploaded to the ticket itself — which is the only kind that can be removed.
     */
    from_request?: string | null;
}

/** State of the SLA clock that currently matters (backend-computed; see App\Support\TicketSla). */
export type TicketSlaState = 'on_track' | 'near_due' | 'over_sla' | 'met' | 'missed';

export interface TicketSlaSnapshot {
    /** ISO instants in local wall time (APP_TIMEZONE) — display via useDateFormat().dateTime. */
    response_due_at: string;
    resolve_due_at: string;
    state: TicketSlaState;
    pct_elapsed: number;
    /** The clock that decided resolve_due_at — business hours or calendar time (see TicketSla::forTicket). */
    clock: 'business' | 'calendar';
}

/** One option's predicted outcome in the classify dialog — see Ticket['work_class_forecast']. */
export interface TicketWorkClassForecast {
    work_class: TicketWorkClass;
    hours: number;
    /** 'work_class' only when a dedicated rule for THIS class won. Anything else means this
     *  class fell through to priority/request_type/the built-in default — that alone does NOT
     *  prove `due_at` matches the case's current deadline; compare `due_at` itself for that. */
    scope: 'work_class' | 'priority' | 'request_type' | null;
    value: string | null;
    clock: 'business' | 'calendar';
    /** ISO instant, local wall time — display via useDateFormat().dateTime. */
    due_at: string;
}

export interface Ticket {
    id: number;
    ticket_no: string;
    subject: string;
    description: string;
    category: TicketCategory;
    /** Absent for viewers without the Take Case gate — the API leaves it out, see TicketResource. */
    priority?: TicketPriority | null;
    /** Reference of the request this case was opened from, or null when somebody reported it
     *  directly. Decides whether the Take dialog asks for a priority at all. */
    from_request?: string | null;
    /** Absent for viewers without the Take Case gate — the API leaves it out, see TicketResource. */
    work_class?: TicketWorkClass;
    status: TicketStatus;
    requester_id: number;
    requester_code?: string | null;
    requester_name?: string | null;
    requester_name_th?: string | null;
    assignee_id: number | null;
    assignee_name?: string | null;
    assignee_name_th?: string | null;
    callback_phone: string | null;
    related_asset_id: number | null;
    related_asset_tag?: string | null;
    related_asset_tag_name?: string | null;
    related_asset_type?: string | null;
    related_asset_type_th?: string | null;
    related_asset_brand?: string | null;
    related_asset_model?: string | null;
    related_asset_model_photo_url?: string | null;
    related_asset_serial?: string | null;
    take_note: string | null;
    resolution: string | null;
    sla?: TicketSlaSnapshot | null;
    /** Where this case's resolution target came from — scope null means the built-in default. */
    sla_target?: {
        hours: number;
        scope: 'work_class' | 'priority' | 'request_type' | null;
        value: string | null;
        clock: 'business' | 'calendar';
    };
    /**
     * The deadline each selectable work class (standard included) would produce for THIS ticket,
     * computed server-side (see TicketResource::workClassForecast) — a technician cannot see the
     * SLA rules (settings.sla) or reproduce the clock math themselves, so the classify dialog
     * reads a fact here instead of guessing one.
     *
     * Three distinct states, and the dialog must not collapse them:
     * - `undefined` — omitted entirely: either the viewer lacks tickets.resolve (showsDeskInternals),
     *   or this response isn't a single-ticket read (only those compute it; see TicketResource).
     *   The classify button is gated on a DIFFERENT permission (tickets.set_work_class), so this
     *   case is reachable even when the button is drawn — the dialog must treat it as "no data",
     *   never silently as "no dedicated rule" (that would print a false "won't move" promise).
     * - `null` — present but empty: SLA does not apply to this ticket at all (canceled, or no
     *   created_at yet). Same "no data" treatment as undefined.
     * - an array — always all 3 classes when present; a class entry with `scope !== 'work_class'`
     *   means THAT class has no dedicated rule and picking it will not move the deadline.
     */
    work_class_forecast?: TicketWorkClassForecast[] | null;
    /** When the desk expects to finish — null until somebody takes it, and once it is closed. */
    expected_at: string | null;
    responded_at: string | null;
    resolved_at: string | null;
    attachments?: TicketAttachment[];
    /** Progress notes, oldest first — only present on the single-ticket read. */
    updates?: TicketUpdate[];
    created_at: string | null;
    updated_at: string | null;
}

/** One row of a case's timeline between taking and closing it: a typed note, or an event. */
export interface TicketUpdate {
    id: number;
    author_name: string;
    author_name_th?: string | null;
    /** 'note' = typed by someone; 'forwarded' = the case changed hands (`meta.from` → `meta.to`). */
    kind: 'note' | 'forwarded';
    meta: { from?: string | null; from_th?: string | null; to?: string | null; to_th?: string | null } | null;
    body: string;
    created_at: string | null;
}

export interface TicketSummary {
    range_days: number;
    // Inbound / closed flow over the window, each with a trend vs the previous window
    // (created trends by absolute ticket count, resolved by percent change).
    created: number;
    created_delta_count: number | null;
    resolved: number;
    resolved_delta_count: number | null;
    // Point-in-time unresolved backlog (open + in progress).
    backlog: number;
    backlog_open: number;
    backlog_in_progress: number;
    // Active cases currently past their SLA deadline (right now, not window-scoped).
    over_sla_now: number;
    over_sla_oldest_days: number | null;
    // Opened vs closed in six even slices of the window, oldest first.
    flow: { opened: number; closed: number }[];
    // The window's SLA as the "ภาพรวม Ticket & SLA" report counts it.
    period_sla: {
        from: string;
        to: string;
        goal: number;
        met: number;
        measured: number;
        rate: number | null;
        delta_pts: number | null;
        request_rate: number | null;
        manual_rate: number | null;
    };
    // Window SLA % and its change in percentage points vs the previous window.
    sla_met_pct: number | null;
    sla_delta_pts: number | null;
    // Repair-class cases measured against their own work-class KPI target, split out
    // from sla_met_pct above. Null until a repair case has actually closed in the window.
    repair_kpi_met_pct: number | null;
    repair_kpi_delta_pts: number | null;
    // Repair cases still open right now (not window-scoped, mirrors over_sla_now).
    repair_backlog: number;
    // Whether any enabled work-class target exists — gates whether the KPI card renders.
    has_repair_rules: boolean;
    // Same pair for the first-response clock (tickets responded within the window).
    response_sla_met_pct: number | null;
    response_sla_delta_pts: number | null;
    // The configured response target in working minutes (Settings → Ticket & SLA).
    response_target_minutes: number;
    avg_response_minutes: number | null;
    // Change vs the previous window in minutes: negative = faster, positive = slower.
    avg_response_delta_minutes: number | null;
    by_category: { category: TicketCategory; count: number }[];
}

export interface NavItem {
    id: string;
    label: string;
    to: string;
    icon: LucideIcon;
    count?: number;
    roles?: Role[];
    permission?: string;
    anyOf?: string[];
}

export interface NavGroup {
    label: string;
    items: NavItem[];
}

// Master Data types
export interface Brand {
    id: number;
    name: string;
    description?: string | null;
}

export interface AssetModel {
    id: number;
    name: string;
    brand_id?: number | null;
    brand?: Brand | null;
    description?: string | null;
    photo_url?: string | null;
}

export interface Category {
    id: number;
    name: string;
    name_th?: string | null;
    /** Lucide icon name (e.g. "Laptop") used when this category is an asset type. */
    icon?: string | null;
    description?: string | null;
}

export interface Vendor {
    id: number;
    name: string;
    name_th?: string | null;
    contact?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
}

export interface Warehouse {
    id: number;
    name: string;
    description?: string | null;
}

export interface Unit {
    id: number;
    name: string;
    description?: string | null;
}

/** A write-off reason (Settings → Assets) — picked in the write-off dialog, counted by the write-off report. */
export interface WriteoffReason {
    id: number;
    name: string;
    description?: string | null;
}

export interface WarrantyType {
    id: number;
    name: string;
    description?: string | null;
}

export type StockItemStatus = 'ok' | 'low' | 'out' | 'over' | 'dead';

export interface StockBalance {
    warehouse: string;
    qty: number;
}

export type StockSerialStatus = 'in_stock' | 'issued' | 'returned' | 'retired' | 'adjusted';

export interface StockItemSerial {
    id: number;
    serial: string;
    status: StockSerialStatus;
    warehouse: string | null;
    reference: string | null;
    received_at: string | null;
    /** The lot the serial came in with; null for serials received before lot tracking. */
    stock_lot_id: number | null;
}

/** One lot row of the item resource (show response). */
export interface StockLotRow {
    id: number;
    lot_no: string | null;
    /** Where the lot sits now ("Unassigned" when it has no warehouse). */
    warehouse: string;
    received_doc_no: string | null;
    qty_issued: number;
    qty_returned: number;
    unit_cost: number;
    qty_received: number;
    qty_remaining: number;
    value: number;
    received_at: string | null;
    /** Receive-movement details (null for seeded lots without a movement). */
    doc_no?: string | null;
    reference?: string | null;
    supplier?: string | null;
    recorded_by?: string | null;
    recorded_by_th?: string | null;
    reason?: CountReason | null;
    notes?: string | null;
}

export interface StockItem {
    id: number;
    sku: string;
    name: string;
    serial: string | null;
    track_serial: boolean;
    /** Serial tracking can no longer switch: the item has stock, a movement or a serial on record. */
    serial_locked?: boolean;
    category: string | null;
    category_th?: string | null;
    category_id: number | null;
    brand: string | null;
    brand_id: number | null;
    model: string | null;
    model_id: number | null;
    model_photo_url?: string | null;
    unit: string | null;
    unit_id: number | null;
    cost: number;
    current_stock: number;
    min_stock: number;
    max_stock: number;
    warranty: string | null;
    warranty_type_id: number | null;
    last_move_at: string | null;
    days_since_move: number | null;
    status: StockItemStatus;
    total_value: number;
    /** Qty committed by approved-but-unfulfilled requests (list endpoint). */
    reserved?: number;
    created_at?: string | null;
    updated_at?: string | null;
    /** Who added / last changed it — only on the single-item (show) response. */
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
    /** Per-unit serials — only present on the single-item (show) response. */
    serials?: StockItemSerial[];
    /** FIFO cost lots — only present on the single-item (show) response. */
    lots?: StockLotRow[];
    /** Per-warehouse balances — only present on the single-item (show) response. */
    balances?: StockBalance[];
    /** Draft stock counts holding the item: no movement on that warehouse (every one when null) until it closes. */
    counting?: { id: number; reference: string; warehouse: string | null }[];
}

export type StockMovementType = 'receive' | 'issue' | 'return' | 'transfer' | 'adjust_up' | 'adjust_down';

export type CountReason = 'lost' | 'broken' | 'used' | 'inbound' | 'returned' | 'miscount' | 'custom';

export interface SerialEvent {
    event: 'received' | 'issued' | 'adjusted' | 'found' | 'transferred' | 'returned';
    occurred_at: string | null;
    stock_movement_id: number | null;
    doc_no: string | null;
    reference: string | null;
    recorded_by: string | null;
    recorded_by_th?: string | null;
    from_label: string | null;
    to_label: string | null;
}

export interface StockItemHistory {
    item: { id: number; sku: string; name: string; unit: string | null; current_stock: number; stock_value: number; track_serial: boolean };
    reconciliation: {
        lines: { type: StockMovementType; count: number; qty: number; sign: 1 | -1 | 0 }[];
        computed: number;
        current: number;
        difference: number;
    };
    balances: { warehouse: string | null; qty: number; lot_count: number }[];
    movements: {
        id: number;
        doc_no: string | null;
        type: StockMovementType;
        qty: number;
        unit_cost: number | null;
        from_label: string | null;
        to_label: string | null;
        reference: string | null;
        recorded_by: string | null;
        recorded_by_th?: string | null;
        reason?: CountReason | null;
        notes: string | null;
        moved_at: string | null;
        /** Lots this movement drew from, returned into, moved or opened. */
        lots: { lot_no: string | null; qty: number }[];
        request_reference: string | null;
        requester: string | null;
        requester_th: string | null;
    }[];
    lots: {
        unit_cost: number;
        qty_received: number;
        qty_remaining: number;
        received_at: string | null;
        doc_no: string | null;
        lot_no: string | null;
        warehouse: string;
        serials: string[];
    }[];
    serials: { serial: string; status: StockSerialStatus; warehouse: string | null; events: SerialEvent[] }[];
}

export type StockCountStatus = 'draft' | 'committed' | 'canceled';
export type StockCountAdjustMode = 'auto' | 'manual';

export interface StockCountLine {
    id: number;
    stock_item_id: number;
    sku: string | null;
    name: string | null;
    system_qty: number;
    counted_qty: number | null;
    variance: number | null;
    track_serial: boolean;
    reason: CountReason | null;
    reason_note: string | null;
    missing_serial_ids: number[];
    found_serial_ids: number[];
    /** Serials the original count wrote off, open to tick back on a recount. */
    lost_serials?: { id: number; serial: string }[];
    /** Numbers of the serials recorded missing, readable after they leave stock. */
    missing_serials?: { id: number; serial: string }[];
    serials?: { id: number; serial: string }[];
}

export interface StockCount {
    id: number;
    reference: string;
    warehouse: string | null;
    warehouse_id: number | null;
    category: string | null;
    category_th?: string | null;
    status: StockCountStatus;
    adjust_mode: StockCountAdjustMode | null;
    note: string | null;
    counted_by?: string | null;
    committed_by?: string | null;
    counted_by_th?: string | null;
    committed_by_th?: string | null;
    recount_of?: { id: number; reference: string } | null;
    committed_at: string | null;
    created_at: string | null;
    lines?: StockCountLine[];
    line_count?: number;
    counted_lines?: number;
    /** Counted lines off the system figure (the confirmed sheet lists these first). */
    differing_lines?: number;
}

export interface StockMovement {
    id: number;
    doc_no: string | null;
    type: StockMovementType;
    stock_item_id: number;
    sku: string | null;
    item_name: string | null;
    qty: number;
    unit_cost: number | null;
    from: string | null;
    to: string | null;
    reference: string | null;
    recorded_by: string | null;
    recorded_by_th?: string | null;
    reason?: CountReason | null;
    notes: string | null;
    moved_at: string | null;
    /** The lot a receive opened — only on the create response. */
    lot?: ReceiveLot;
}

/** The lot on a receive response. */
export interface ReceiveLot {
    id: number;
    lot_no: string;
    /** null = Unassigned. */
    warehouse: string | null;
    qty: number;
    unit_cost: number;
}

export type StockRequestStatus = 'pending' | 'approved' | 'fulfilled' | 'rejected' | 'cancelled';

export interface StockRequest {
    id: number;
    reference: string | null;
    stock_item_id: number;
    sku: string | null;
    item_name: string | null;
    /** Present when the item's model came with the request (the detail endpoint). */
    model?: string | null;
    brand?: string | null;
    model_photo_url?: string | null;
    requester_name: string;
    requester_name_th?: string | null;
    unit?: string | null;
    qty: number;
    reason: string;
    status: StockRequestStatus;
    approver_name: string | null;
    approver_name_th?: string | null;
    approved_at: string | null;
    fulfilled_at: string | null;
    fulfilled_by: string | null;
    fulfilled_by_th?: string | null;
    /** ISS number of the issue sheet, once fulfilled. */
    issue_doc_no?: string | null;
    rejected_at: string | null;
    cancelled_by: string | null;
    cancelled_at: string | null;
    created_at: string | null;
    /** Approve / Reject offered to this reader: pending, holds stock.approve, not their own. */
    can_decide: boolean;
    /** Cancel offered to this reader: their own pending request, or an approver / fulfiller. */
    can_cancel: boolean;
    /** The reader filed it. */
    is_own: boolean;
}

/** The issue on a fulfil response; a null warehouse is Unassigned. */
export interface IssueResult {
    doc_no: string | null;
    lines: { warehouse: string | null; lot_id: number; lot_no: string | null; qty: number }[];
}

export type LotState = 'in_stock' | 'empty';

export interface LotItemFacts {
    id: number | null;
    sku: string | null;
    name: string | null;
    unit: string | null;
    track_serial: boolean;
}

export type LotEntryType = StockMovementType;

/** GET /stock-lots/{lotNo} — the lot page. */
export interface LotDetail {
    lot_no: string;
    item: LotItemFacts;
    warehouse: string;
    unit_cost: number;
    received_at: string | null;
    received_doc_no: string | null;
    tiles: { received: number; issued: number; returned: number; adjusted: number; remaining: number };
    check: { balanced: boolean; diff: number };
    entries: {
        id: number;
        occurred_at: string | null;
        doc_no: string | null;
        type: LotEntryType;
        /** The movement's own reference (a receive's PO). */
        reference: string | null;
        request_reference: string | null;
        person: string | null;
        person_th: string | null;
        recorded_by: string | null;
        recorded_by_th: string | null;
        warehouse: string;
        from_warehouse: string | null;
        qty: number;
        balance_after: number;
        reason: CountReason | string | null;
    }[];
}

/** GET /stock-lots/lookup?code= — what a scanned code points at. */
export interface LotLookup {
    lot_no: string;
    item: LotItemFacts;
    warehouse: string;
    remaining: number;
    received_at: string | null;
    unit_cost: number;
    state: LotState;
    /** Set when the code was a serial of that lot. */
    serial?: string;
}

/** GET /stock-movements/{id}/lots */
export interface MovementLots {
    lots: {
        lot_id: number;
        lot_no: string | null;
        warehouse: string;
        unit_cost: number;
        qty: number;
        returned: number;
        remaining: number;
        state: LotState;
    }[];
    returns: { doc_no: string | null; qty: number }[];
    returnable: number;
}

/** GET /stock-requests/{id}/trail — a null issue means nothing was issued yet; warehouses read "Unassigned". */
export interface RequestTrail {
    issue: {
        doc_no: string | null;
        moved_at: string | null;
        recorded_by: string | null;
        recorded_by_th: string | null;
        lines: {
            warehouse: string;
            lot_id: number;
            lot_no: string | null;
            received_at: string | null;
            unit_cost: number;
            qty: number;
            returned: number;
        }[];
    } | null;
    returns: {
        doc_no: string | null;
        moved_at: string | null;
        recorded_by: string | null;
        recorded_by_th: string | null;
        lines: { warehouse: string; lot_no: string | null; qty: number }[];
    }[];
    returnable: number;
}

/** GET /stock-requests/returnable — a fulfilled request with something left to return. */
export interface ReturnableRequest {
    id: number;
    reference: string | null;
    requester_name: string;
    requester_name_th: string | null;
    fulfilled_at: string | null;
    left: number;
    lots: { lot_id: number; lot_no: string | null; warehouse: string; issued: number; returned: number; left: number }[];
    serials: { id: number; serial: string; lot_no: string | null }[];
}

/** Slim item row the summary sends for the Overview reorder list. */
export type StockReorderItem = Pick<StockItem, 'id' | 'sku' | 'name' | 'current_stock' | 'min_stock' | 'max_stock'> & {
    balances: StockBalance[];
};

export interface StockSummary {
    skus: number;
    total_units: number;
    total_value: number;
    out_count: number;
    low_count: number;
    over_count: number;
    dead_count: number;
    out_items: StockReorderItem[];
    low_items: StockReorderItem[];
    by_warehouse: { warehouse: string; skus: number; units: number }[];
    by_category: { category: string; category_th?: string | null; skus: number; units: number }[];
    /** Latest movements folded in (view_events only; empty otherwise) so the card lands with the summary. */
    recent_movements: StockMovement[];
}

export interface EmailGroup {
    id: number;
    code: string;
    name: string;
    email: string;
    department_id: number | null;
    department?: string | null;
    department_th?: string | null;
    description?: string | null;
    owner_employee_id: number | null;
    owner?: string | null;
    owner_th?: string | null;
    owner_code?: string | null;
    owner_photo_url?: string | null;
    members?: AccessMemberPreview[];
    members_count?: number;
    /** When and by whom it was added / last changed (names on the registry list). */
    created_at?: string | null;
    updated_at?: string | null;
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

export interface FileShare {
    id: number;
    code: string;
    name: string;
    path: string;
    department_id: number | null;
    department?: string | null;
    department_th?: string | null;
    // Numeric size + unit (split for reporting). size 0 = unlimited, null = unspecified.
    size?: number | null;
    size_unit?: string | null;
    description?: string | null;
    owner_employee_id: number | null;
    owner?: string | null;
    owner_th?: string | null;
    owner_code?: string | null;
    owner_photo_url?: string | null;
    members?: AccessMemberPreview[];
    members_count?: number;
    /** When and by whom it was added / last changed (names on the registry list). */
    created_at?: string | null;
    updated_at?: string | null;
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

export interface SocialPlatform {
    id: number;
    code: string;
    name: string;
    url?: string | null;
    color?: string | null;
    policy?: string | null;
    logo_url?: string | null;
    logo_path?: string | null;
    members?: AccessMemberPreview[];
    members_count?: number;
    /** When and by whom it was added / last changed (names on the registry list). */
    created_at?: string | null;
    updated_at?: string | null;
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

export type SoftwareLicenseType = 'perpetual' | 'subscription' | 'free' | 'open_source';

export interface Software {
    id: number;
    code: string;
    name: string;
    publisher?: string | null;
    brand_id?: number | null;
    logo_url?: string | null;
    license_type: SoftwareLicenseType;
    seats?: number | null;
    seats_used?: number;
    /** Whether a product key is on file (visible to everyone). */
    has_product_key?: boolean;
    /** Decrypted product key — only present for users who can manage software. */
    product_key?: string | null;
    notes?: string | null;
    members?: AccessMemberPreview[];
    members_count?: number;
    /** When and by whom it was added / last changed (names on the registry list). */
    created_at?: string | null;
    updated_at?: string | null;
    created_by_name?: string | null;
    created_by_name_th?: string | null;
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

/** Lightweight member preview returned inline on the index endpoints. */
export interface AccessMemberPreview {
    id: number;
    employee_id: number;
    name: string | null;
    photo_url?: string | null;
    access_level?: string | null;
    purpose?: string | null;
}

export interface AccessMember {
    id: number;
    employee_id: number;
    employee?: string | null;
    photo_url?: string | null;
    access_level: string | null;
    purpose: string | null;
    granted_at: string | null;
    /** Display name of the admin who granted this membership (audit). */
    granted_by?: string | null;
    revoked_at: string | null;
    /** Display name of the admin who revoked it, when loaded. */
    revoked_by?: string | null;
}

/** When and by whom a resource's member list last changed (a member added or revoked). */
export interface AccessMemberChange {
    at: string | null;
    by_name: string | null;
    by_name_th: string | null;
}

export interface EmployeeAccessRow {
    id: number;
    resource_id: number;
    resource_name: string | null;
    resource_code: string | null;
    resource_detail: string | null;
    resource_color: string | null;
    /** Uploaded logo URL (social platforms + software); null for other resource types. */
    resource_logo: string | null;
    access_level: string | null;
    purpose: string | null;
    granted_at: string | null;
    // True when this employee owns the resource (email-group approver / file-share owner).
    is_owner?: boolean;
}

export interface EmployeeAccess {
    email_groups: EmployeeAccessRow[];
    file_shares: EmployeeAccessRow[];
    social: EmployeeAccessRow[];
    software: EmployeeAccessRow[];
    outstanding: boolean;
}

export type AccessKind = 'email-groups' | 'file-shares' | 'social-platforms' | 'software';

/** Per-channel figures on the Access Directory overview tab. */
export interface AccessChannelStat {
    resources: number;
    grants: number;
    /** Net change in active grants over the last 30 days (positive = grew, negative = shrank). */
    net_in_period: number;
}

/** A most-reached resource row (ranked by active-grant count) on the overview tab. */
export interface AccessTopResource {
    id: number;
    name: string;
    /** Type-appropriate detail line: email / path / url, or publisher for software. */
    detail: string | null;
    /** Uploaded logo URL when the resource has one (social / software); null otherwise. */
    logo: string | null;
    kind: AccessKind;
    grants: number;
}

/** Aggregate payload for the Access Directory overview tab (GET /access/dashboard). */
export interface AccessSummary {
    channels: {
        email_groups: AccessChannelStat;
        file_shares: AccessChannelStat;
        social: AccessChannelStat;
        software: AccessChannelStat;
    };
    total_grants: number;
    governance: {
        empty_resources: number;
        empty_sample: string | null;
        no_owner: number;
        owners_complete: boolean;
        resigned_holders: number;
        added_in_period: number;
        // Drill-down lists behind each status row. Resigned rows name the person whose grant
        // is still on; ownership rows say why the resource has no custodian — nobody was ever
        // named, or the one who was has left.
        issues: {
            empty: AccessIssueItem[];
            no_owner: (AccessIssueItem & { employee: string | null; reason: 'resigned' | 'none' })[];
            resigned: (AccessIssueItem & { employee: string | null; membership_id: number })[];
        };
    };
    top_resources: AccessTopResource[];
}

/** One problematic resource inside a governance drill-down list. */
export interface AccessIssueItem {
    kind: AccessKind;
    id: number;
    name: string | null;
    /** Thai name of the holder / owner on a governance row (the English one is `employee`). */
    employee_th?: string | null;
}

/* ============= Request + Workflow modules ============= */

/** The IT service request types (mirrors App\Enums\Request\RequestType). */
export type ServiceRequestType =
    | 'computer'
    | 'hardware'
    | 'mobile'
    | 'email'
    | 'social'
    | 'fileshare'
    | 'mailgroup'
    | 'software'
    | 'recovery'
    | 'telephone'
    | 'network'
    | 'cctv'
    | 'other';

export type ServiceRequestStatus = 'pending' | 'approved' | 'rejected' | 'completed' | 'cancelled';
/**
 * Why a request exists (mirrors App\Enums\Request\RequestOrigin): `direct` is
 * somebody asking for themselves, `onboarding` was filed for a new employee who
 * has no login yet — which is what approvers are shown.
 */
export type ServiceRequestOrigin = 'direct' | 'onboarding';
export type ApprovalRowStatus = 'waiting' | 'current' | 'approved' | 'rejected' | 'skipped';
/**
 * Why the engine skipped a step (mirrors App\Enums\Request\ApprovalSkipReason).
 * Stored as a code and written out through `req_skip_*`, so the trail reads in the
 * viewer's language instead of the language it was submitted in.
 */
export type ApprovalSkipReason = 'no_manager' | 'no_matching_position' | 'no_resource_owner' | 'requester_is_owner' | 'no_department_approver';
export type ApprovalBlock = 'left' | 'vacant' | 'no_account';
export type WorkflowActorType = 'chain' | 'owner' | 'it_staff' | 'department';
export type WorkflowStepKind = 'approval' | 'completion';

/** One frozen step of a request's resolved approval chain. */
export interface RequestApproval {
    id: number;
    position: number;
    actor_type: WorkflowActorType;
    kind: WorkflowStepKind;
    label: string;
    status: ApprovalRowStatus;
    approver_employee_id: number | null;
    approver_name: string | null;
    approver_name_th?: string | null;
    approver_position?: string | null;
    /** The named approver's own department, on the single-request endpoint. */
    approver_own_department?: string | null;
    approver_own_department_th?: string | null;
    /** Set only while a department step is still open to a group rather than to one person. */
    approver_department?: string | null;
    approver_department_th?: string | null;
    approver_positions?: string[];
    /**
     * The people a step names when it names more than one — alternates, so the first of
     * them to sign settles the step. Set only while it is still open; acting writes the
     * signer into `approver_name` and the row reads like any other.
     */
    approver_candidates?: string[];
    approver_candidates_th?: (string | null)[];
    /** What a person wrote on the step — never a system explanation. */
    note: string | null;
    skip_reason: ApprovalSkipReason | null;
    /** The approver signs in place of a position nobody in the reporting line holds. */
    stands_in: boolean;
    acted_by_name: string | null;
    acted_by_name_th?: string | null;
    became_current_at: string | null;
    acted_at: string | null;
    /** Why nobody can act on this open step — its approver (or whole group) has left, or nobody has a login; reported live. */
    blocked: ApprovalBlock | null;
}

/** An IT service request as the API returns it. */
/** One file filed with a service request. `url` is the authenticated download route. */
export interface RequestAttachment {
    id: number;
    name: string;
    size: number;
    mime: string;
    url: string;
    created_at: string | null;
}

export interface ServiceRequest {
    id: number;
    reference: string;
    type: ServiceRequestType;
    /**
     * The canonical English title the server composes from `type` (see
     * RequestService::canonicalTitle) — it is what the case subject, the approval emails
     * and the search index read. Do NOT render it: use requestTitle() from
     * shared/lib/request-meta, which writes the same thing in the reader's language.
     */
    title: string;
    reason: string;
    fields: Record<string, string | number | null>;
    /** Point-in-time labels + resolved values, snapshotted at submit. */
    // value_th is absent on rows snapshotted before it existed, and null where the value
    // has no Thai form to freeze (free text, a share path) — read it through `value`.
    fields_display: { key: string; label_en: string; label_th: string; value: string; value_th?: string | null }[];
    status: ServiceRequestStatus;
    auto_ticket: boolean;
    /** The last movement on this request: `kind` is a code the SPA writes out, `by` the name frozen on the row that moved. */
    activity: {
        at: string | null;
        kind: 'submitted' | 'approved_step' | 'approved' | 'rejected' | 'cancelled' | 'completed';
        by: string | null;
        by_th?: string | null;
    };
    /**
     * `name` / `department` are the snapshot taken at submit; `code` / `position` /
     * `photo_url` come off the live employee record and are present on the detail
     * payload only (the list does not load it).
     */
    requester: {
        employee_id: number | null;
        user_id: number | null;
        name: string;
        department: string | null;
        name_th?: string | null;
        department_th?: string | null;
        code?: string | null;
        position?: string | null;
        photo_url?: string | null;
    };
    origin: ServiceRequestOrigin;
    /** The account that filed it — set only when that is not the owner (on-behalf). */
    submitted_by: { user_id: number; name: string | null; name_th?: string | null } | null;
    workflow: { id: number | null; name?: string | null };
    ticket?: { id: number; ticket_no: string; status: string | null; assignee: string | null; assignee_th?: string | null } | null;
    approvals?: RequestApproval[];
    /** Compact chain summary for table rows (WorkflowMini). */
    progress: {
        total: number;
        done: number;
        current_label: string | null;
        current_approver: string | null;
        current_approver_th?: string | null;
        current_approver_position?: string | null;
    };
    can_approve: boolean;
    can_cancel: boolean;
    can_complete: boolean;
    /** Files filed with the request — present on the detail read only. Fixed at submit. */
    attachments?: RequestAttachment[];
    approved_at: string | null;
    rejected_at: string | null;
    completed_at: string | null;
    cancelled_at: string | null;
    /** Why the requester (or the HR filer) withdrew it, and who did. */
    cancel_reason: string | null;
    cancelled_by: string | null;
    created_at: string;
}

/** One step of a workflow definition (Workflows admin). */
export interface WorkflowStep {
    id?: number;
    position?: number;
    actor_type: WorkflowActorType;
    label: string;
    kind: WorkflowStepKind;
    /**
     * The job titles allowed to sign this rung. Resolution climbs the requester's
     * reporting line until it finds a holder, so a Staff member's Supervisor rung
     * reaches an actual Supervisor rather than whoever sits one level up. Empty on
     * owner / it_staff steps, which resolve by other means.
     */
    positions: { id: number; title: string }[];
    /**
     * Department steps only: which department signs, and the people in it the step names.
     * Naming several makes them alternates — the first to sign settles the step — not a
     * list of signatures to collect. Empty means anybody at the positions above.
     */
    department_id?: number | null;
    department_name?: string | null;
    approvers?: { id: number; name: string }[];
}

/**
 * How long a route actually took lately — measured from the requests that ran
 * through it (submitted → decided), never a configured target. Null when nothing
 * on that route was decided inside the window the API reports in `meta`.
 */
export interface WorkflowMeasured {
    avg_days: number;
    requests: number;
}

/** An approval workflow definition — one per request type. */
export interface Workflow {
    id: number;
    request_type: ServiceRequestType;
    name: string;
    active: boolean;
    auto_ticket: boolean;
    steps: WorkflowStep[];
    measured: WorkflowMeasured | null;
    updated_at: string | null;
    /** Who saved it last; null while nobody has. */
    updated_by_name?: string | null;
    updated_by_name_th?: string | null;
}

/** One dynamic field definition of the New Request dialog (from RequestSchemas). */
export interface RequestFieldSchema {
    key: string;
    label_en: string;
    label_th: string;
    input: 'text' | 'textarea' | 'email' | 'number' | 'date' | 'select' | 'source';
    options?: { value: string; label_en: string; label_th: string }[];
    /** The choices are rows of request_options, editable in Settings → Request data. */
    managed?: boolean;
    source?: 'email_groups' | 'file_shares' | 'social_platforms' | 'softwares' | 'locations';
    required?: boolean;
    placeholder?: string;
    default?: string | number;
    min?: number;
    max?: number;
    /** On a `source` field: the sibling key holding a typed-in value when the item isn't listed. */
    allow_other?: string;
    /** Not rendered on its own — revealed by its `allow_other` partner. */
    internal?: boolean;
}

/** One selectable row of a source-backed field (file share, mail group, …). */
export interface RequestSourceOption {
    id: number;
    label: string;
    detail: string | null;
}

/** One editable choice of a managed request-form list (Settings → Request data). */
export interface RequestOption {
    id: number;
    request_type: ServiceRequestType;
    field_key: string;
    label_en: string;
    label_th: string | null;
    sort_order: number;
    active: boolean;
}

/** A managed list: which request type and field its choices feed. */
export interface RequestOptionList {
    request_type: ServiceRequestType;
    field_key: string;
    label_en: string;
    label_th: string;
}
