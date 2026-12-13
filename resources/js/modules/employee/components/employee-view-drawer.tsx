import { useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { dialogTabId, DialogTabs, type DialogTab } from '@/shared/components/dialog-tabs';
import { InfoHint } from '@/shared/components/info-hint';
import { RecordStamps } from '@/shared/components/record-stamps';
import { StatusBadge } from '@/shared/components/status-badge';
import { initials } from '@/shared/components/user-avatar';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useTabFreshness } from '@/shared/hooks/use-tab-freshness';
import { localName, localPair, otherName } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import type { Employee } from '@/shared/types';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooterBar, DialogTitle, focusDialogContentClass } from '@/shared/ui/dialog';
import { useUiStore } from '@/stores/ui';
import {
    Briefcase,
    Building2,
    Clock,
    Crown,
    Hash,
    Inbox,
    Laptop,
    LayoutDashboard,
    Mail,
    Phone,
    Shield,
    ShieldCheck,
    SquarePen,
    Ticket,
    Trash2,
    TriangleAlert,
    UserCheck,
    UserMinus,
    Users,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import {
    useApprovalChain,
    useEmployee,
    useEmployeeAccess,
    useEmployeeAssets,
    useEmployeeRequests,
    useEmployeeTickets,
    useOrgChart,
    usePrefetchLoginReadiness,
} from '../hooks/use-employees';
import { accountDeleteBlockers } from '../lib/delete-account';
import { AccessPane, AssetsPane, IdChip, RAIL_HEADING, RailRow, RequestsPane, TicketsPane } from './employee-panes';
import { OrgPane } from './org-pane';

type DrawerTab = 'overview' | 'org' | 'assets' | 'tickets' | 'requests' | 'access';

/** Whole-year + month tenure from a YYYY-MM-DD joined date. */
function tenureOf(joined?: string | null) {
    if (!joined) return { y: 0, m: 0 };
    const d = new Date(joined);
    if (isNaN(d.getTime())) return { y: 0, m: 0 };
    const now = new Date();
    let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
    if (now.getDate() < d.getDate()) months -= 1;
    months = Math.max(0, months);
    return { y: Math.floor(months / 12), m: months % 12 };
}

export function EmployeeViewDrawer({
    employee,
    onClose,
    canEdit,
    isSuperViewer,
    canResetPassword,
    canResign,
    canCancelResign,
    canSetCredentials,
    canDelete,
    canViewOrg,
    onResign,
    onCancelResign,
    onResetPassword,
    onSetCredentials,
    onDelete,
    onEdit,
    onViewProfile,
}: {
    employee: Employee | null;
    onClose: () => void;
    canEdit: boolean;
    isSuperViewer: boolean;
    canResetPassword: boolean;
    canResign: boolean;
    canCancelResign: boolean;
    canSetCredentials: boolean;
    /** Offer Delete in the footer — true only for viewers who hold employees.delete. */
    canDelete: boolean;
    /** Holds employees.view_org: the org chart is fetched and the Organization tab shown. */
    canViewOrg: boolean;
    onResign: (e: Employee) => void;
    onCancelResign: (e: Employee) => void;
    onResetPassword: (e: Employee) => void;
    onSetCredentials: (e: Employee) => void;
    onDelete: (e: Employee) => void;
    onEdit: (e: Employee) => void;
    /** Open another person's profile (from the org explorer's "View profile"). */
    onViewProfile?: (employeeId: number) => void;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fmt = useDateFormat();
    const lang = useUiStore((s) => s.lang);
    const { user } = useAuth();

    const [tab, setTab] = useState<DrawerTab>('overview');
    const [copied, setCopied] = useState<string | null>(null);
    const panelId = useId();
    // Keep the last employee rendered so Radix can play the close animation
    const [shown, setShown] = useState(employee);
    useEffect(() => {
        if (employee) setShown(employee);
    }, [employee]);
    useEffect(() => {
        setTab('overview');
    }, [shown?.id]);

    // Keyed to the employee on screen; `isLoading` keeps "not loaded yet" apart from "has nothing"
    const open = !!employee;
    const current = employee ?? shown;
    const chainQuery = useApprovalChain(current?.id ?? null, open);
    const orgQuery = useOrgChart(open && canViewOrg);
    const accessQuery = useEmployeeAccess(current?.id ?? null, open);
    const assetsQuery = useEmployeeAssets(current?.id ?? null, open);
    const ticketsQuery = useEmployeeTickets(current?.id ?? null, open);
    const requestsQuery = useEmployeeRequests(current?.id ?? null, open);
    // Live copy so mutations (e.g. set credentials) show without a reload
    const liveQuery = useEmployee(current?.id ?? null, open);
    useRefetchOnOpen(open, liveQuery, chainQuery, orgQuery, accessQuery, assetsQuery, ticketsQuery, requestsQuery);
    // The no-account strip's button opens the create-login dialog: its question is asked while the strip is read
    const prefetchLoginReadiness = usePrefetchLoginReadiness();
    const loginOfferedFor = open && current && canSetCredentials && !current.has_account && current.status !== 'resigned' ? current.id : null;
    useEffect(() => {
        if (loginOfferedFor !== null) prefetchLoginReadiness(loginOfferedFor);
    }, [loginOfferedFor, prefetchLoginReadiness]);
    const marks = useTabFreshness(tab, {
        overview: [liveQuery, chainQuery, orgQuery],
        org: [orgQuery],
        access: [accessQuery],
        assets: [assetsQuery],
        tickets: [ticketsQuery],
        requests: [requestsQuery],
    });
    const approvalChain = useMemo(() => chainQuery.data ?? [], [chainQuery.data]);
    const orgNodes = useMemo(() => orgQuery.data ?? [], [orgQuery.data]);
    const { data: access, isLoading: accessLoading } = accessQuery;
    const heldAssets = useMemo(() => assetsQuery.data ?? [], [assetsQuery.data]);
    const assetsLoading = assetsQuery.isLoading;
    const requestedTickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data]);
    const ticketsLoading = ticketsQuery.isLoading;
    const ownedRequests = useMemo(() => requestsQuery.data ?? [], [requestsQuery.data]);
    const requestsLoading = requestsQuery.isLoading;
    const liveEmp = liveQuery.data;

    const nodeById = useMemo(() => new Map(orgNodes.map((n) => [n.id, n])), [orgNodes]);
    const directReports = useMemo(() => (shown ? orgNodes.filter((n) => n.manager_id === shown.id) : []), [orgNodes, shown]);

    if (!shown) return null;

    // The id check stops a previous employee's record from drawing under this name
    const emp = liveEmp && liveEmp.id === shown.id ? liveEmp : shown;
    const name = localName(emp, lang);
    const altName = otherName(emp, lang);
    const resigned = emp.status === 'resigned';
    // Un-deletable until the single-employee fetch brings the blockers
    const blockers = emp.delete_blockers;
    const allBlockers = [...accountDeleteBlockers(emp, user, isSuperViewer), ...(blockers ?? [])];
    const deletable = !!blockers && allBlockers.length === 0;
    const deleteBlockedReason = allBlockers.length > 0 ? allBlockers.map((b) => t(`emp_del_block_${b}`)).join('\n') : undefined;
    const tenure = tenureOf(emp.joined_at);
    // The person this employee reports to (their manager), resolved from the org list.
    const managerNode = emp.manager_id ? nodeById.get(emp.manager_id) : null;
    const manager = managerNode ?? (emp.manager_name ? { name: emp.manager_name, name_th: emp.manager_name_th ?? null } : null);
    const managerName = manager ? localName(manager, lang) : null;

    const accentCode = nodeById.get(emp.id)?.department_code ?? null;
    // The server's count once the single-employee fetch lands; the org list until then
    const reportsCount = emp.direct_reports_count ?? (canViewOrg ? directReports.length : null);

    const showCredentials = canSetCredentials && !emp.has_account && !resigned;

    // "Copied" only once the clipboard write has actually succeeded
    const copy = async (txt: string, key: string) => {
        try {
            await navigator.clipboard.writeText(txt);
        } catch {
            return;
        }
        setCopied(key);
        setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    };

    const tabs: DialogTab<DrawerTab>[] = [
        { id: 'overview', label: t('nav_overview'), icon: LayoutDashboard, refresh: marks.overview },
        ...(canViewOrg ? [{ id: 'org' as const, label: t('emp_v_tab_org'), icon: Users, refresh: marks.org }] : []),
        // No count until this person's own list is known
        { id: 'assets', label: t('emp_v_tab_assets'), icon: Laptop, count: assetsLoading ? undefined : heldAssets.length, refresh: marks.assets },
        {
            id: 'tickets',
            label: t('emp_v_tab_tickets'),
            icon: Ticket,
            count: ticketsLoading ? undefined : requestedTickets.length,
            refresh: marks.tickets,
        },
        { id: 'requests', label: t('requests'), icon: Inbox, count: requestsLoading ? undefined : ownedRequests.length, refresh: marks.requests },
        {
            id: 'access',
            label: t('emp_v_tab_access'),
            icon: Shield,
            count: access ? access.email_groups.length + access.file_shares.length + access.social.length + access.software.length : undefined,
            refresh: marks.access,
        },
    ];
    return (
        <Dialog open={!!employee} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className={focusDialogContentClass}>
                <DialogTitle className="sr-only">{name}</DialogTitle>
                <DialogDescription className="sr-only">
                    {[emp.position, localPair(emp.department, emp.department_th, lang)].filter(Boolean).join(', ')}
                </DialogDescription>
                <span role="status" aria-live="polite" className="sr-only">
                    {copied ? t('cred_copied') : ''}
                </span>

                {/* Cover */}
                <div className="border-border flex shrink-0 items-center gap-4 border-b bg-[radial-gradient(120%_160%_at_0%_0%,var(--accent)_0%,var(--card)_60%)] px-5 pt-6 pb-5 lg:gap-5 lg:px-7">
                    <Avatar className="ring-card h-[72px] w-[72px] shrink-0 rounded-full shadow-md ring-2">
                        {emp.photo_url && <AvatarImage src={emp.photo_url} alt="" className="rounded-full object-cover" />}
                        <AvatarFallback className="text-muted-foreground from-muted rounded-full bg-linear-135 to-[color-mix(in_oklch,var(--foreground)_8%,var(--muted))] text-2xl font-semibold tracking-tight">
                            {initials(emp.name || '?')}
                        </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2.5">
                            <h2 className="text-xl leading-tight font-extrabold tracking-tight">{name}</h2>
                            <StatusBadge tone={resigned ? 'red' : 'green'} className="px-2 text-[11px] font-semibold">
                                {resigned ? t('resigned') : t('active')}
                            </StatusBadge>
                            {emp.is_super_admin && (
                                <span className="bg-brand/10 text-brand-ink inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                                    <Crown className="h-3 w-3" />
                                    {t('emp_super_admin')}
                                </span>
                            )}
                            {/* Login-account state */}
                            {emp.has_account ? (
                                <span className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                                    <ShieldCheck className="text-brand h-3 w-3" />
                                    {t('emp_v_has_account')}
                                </span>
                            ) : (
                                <StatusBadge tone="amber" dot={false} className="gap-1 px-2 text-[11px] font-semibold">
                                    <TriangleAlert className="h-3 w-3" />
                                    {t('emp_v_no_account')}
                                </StatusBadge>
                            )}
                        </div>
                        {altName && <div className="text-muted-foreground mb-2.5 text-[13px]">{altName}</div>}
                        <div className="flex flex-wrap gap-1.5">
                            <IdChip icon={Hash}>{emp.code}</IdChip>
                            <IdChip icon={Briefcase}>{emp.position || '—'}</IdChip>
                            <IdChip icon={Building2}>{localPair(emp.department, emp.department_th, lang)}</IdChip>
                        </div>
                    </div>

                    {/* KPI strip */}
                    <div className="border-border bg-card hidden shrink-0 items-center rounded-xl border px-2.5 py-2 shadow-sm sm:flex">
                        <Kpi
                            val={
                                <>
                                    {tenure.y}
                                    <small className="text-muted-foreground ml-0.5 text-[11px] font-semibold">{t('emp_v_yr')}</small>
                                </>
                            }
                            lbl={t('emp_v_tenure')}
                        />
                        <div className="bg-border h-7 w-px" />
                        <Kpi val={reportsCount === null ? '—' : fmtN(reportsCount)} lbl={t('emp_v_reports')} />
                        <div className="bg-border h-7 w-px" />
                        <Kpi val={fmtN(approvalChain.length)} lbl={t('emp_v_approval')} />
                    </div>
                </div>

                {/* Resign strip */}
                {resigned && (
                    <div className="bg-destructive/10 dark:text-destructive border-border flex shrink-0 items-center gap-2 border-b px-5 py-2 text-[12.5px] font-medium text-red-700 lg:px-7">
                        <TriangleAlert className="h-[15px] w-[15px] shrink-0" />
                        <span>{t('emp_v_resigned_note')}</span>
                        {emp.last_day && (
                            <span className="ml-2">
                                {t('emp_v_last_day')} {fmt.date(emp.last_day)}
                            </span>
                        )}
                        {emp.resign_reason && <span className="ml-2">{emp.resign_reason}</span>}
                    </div>
                )}

                {/* No-account strip */}
                {showCredentials && (
                    <div className="flex shrink-0 items-center gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 lg:px-7 dark:border-amber-800 dark:bg-amber-950/20">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <div className="min-w-0 flex-1">
                            <span className="text-[12px] font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-400">
                                {t('cred_no_account')}
                            </span>
                            <span className="text-muted-foreground ml-2 text-xs">{t('cred_no_account_desc')}</span>
                        </div>
                        <Button size="sm" className="shrink-0" onClick={() => onSetCredentials(emp)}>
                            <ShieldCheck className="h-4 w-4" />
                            {t('emp_set_credentials')}
                        </Button>
                    </div>
                )}

                {/* Body */}
                <div className="flex min-h-0 flex-1">
                    {/* Rail */}
                    <aside className="border-border flex w-[232px] shrink-0 flex-col gap-5 overflow-y-auto border-r p-4 xl:w-[300px] xl:p-5">
                        <section className="flex flex-col gap-3">
                            <div className={RAIL_HEADING}>{t('emp_v_contact')}</div>
                            <RailRow
                                icon={<Mail className="h-3.5 w-3.5" />}
                                label={t('emp_email')}
                                value={emp.email}
                                copied={copied === 'email'}
                                onCopy={(v) => copy(v, 'email')}
                            />
                            <RailRow
                                icon={<Phone className="h-3.5 w-3.5" />}
                                label={t('emp_phone')}
                                value={emp.phone}
                                copied={copied === 'phone'}
                                onCopy={(v) => copy(v, 'phone')}
                            />
                        </section>

                        {/* Login credentials: username only, never the password */}
                        <section className="flex flex-col gap-3">
                            <div className={RAIL_HEADING}>{t('emp_v_credentials')}</div>
                            <RailRow
                                icon={<Shield className="h-3.5 w-3.5" />}
                                label={t('emp_username')}
                                value={emp.username}
                                copied={copied === 'user'}
                                onCopy={(v) => copy(v, 'user')}
                            />
                        </section>

                        <section className="flex flex-col gap-3">
                            <div className={RAIL_HEADING}>{t('emp_v_employment')}</div>
                            <RailRow
                                icon={<Users className="h-3.5 w-3.5" />}
                                label={t('emp_section')}
                                value={localPair(emp.section, emp.section_th, lang)}
                            />
                            <RailRow
                                icon={<Building2 className="h-3.5 w-3.5" />}
                                label={t('department')}
                                value={localPair(emp.department, emp.department_th, lang)}
                            />
                            <RailRow icon={<Briefcase className="h-3.5 w-3.5" />} label={t('position')} value={emp.position} />
                            <RailRow icon={<UserCheck className="h-3.5 w-3.5" />} label={t('emp_manager')} value={managerName} />
                            <RailRow icon={<Clock className="h-3.5 w-3.5" />} label={t('joined')} value={fmt.date(emp.joined_at)} />
                        </section>
                    </aside>

                    {/* Main */}
                    <div className="flex min-w-0 flex-1 flex-col">
                        <DialogTabs className="px-2 pt-1 lg:px-3" tabs={tabs} active={tab} onChange={setTab} label={name} panelId={panelId} />

                        {/* Pane: Org fills it; Assets/Tickets/Requests need flex-col or fillHeight tables collapse to one row */}
                        <div
                            role="tabpanel"
                            id={panelId}
                            aria-labelledby={dialogTabId(panelId, tab)}
                            className={cn(
                                'min-h-0 flex-1',
                                tab === 'org'
                                    ? 'flex flex-col'
                                    : tab === 'assets' || tab === 'tickets' || tab === 'requests'
                                      ? 'flex flex-col p-4 xl:p-5'
                                      : 'overflow-y-auto p-4 xl:p-5',
                            )}
                        >
                            {tab === 'overview' && <OverviewPane emp={emp} tenure={tenure} reports={reportsCount} steps={approvalChain.length} />}
                            {tab === 'org' && (
                                <OrgPane
                                    orgNodes={orgNodes}
                                    nodeById={nodeById}
                                    rootFocus={{
                                        id: emp.id,
                                        name: emp.name,
                                        nameTh: emp.name_th,
                                        title: emp.position,
                                        deptCode: accentCode,
                                        resigned,
                                    }}
                                    onViewProfile={onViewProfile}
                                />
                            )}
                            {tab === 'access' && (
                                <AccessPane
                                    access={access}
                                    loading={accessLoading}
                                    empty={{ title: t('emp_empty_drawer_access'), hint: t('emp_empty_drawer_access_hint') }}
                                />
                            )}
                            {tab === 'assets' && (
                                <AssetsPane
                                    assets={heldAssets}
                                    lang={lang}
                                    loading={assetsLoading}
                                    empty={{ title: t('emp_empty_drawer_assets'), hint: t('emp_empty_drawer_assets_hint') }}
                                />
                            )}
                            {tab === 'tickets' && (
                                <TicketsPane
                                    tickets={requestedTickets}
                                    loading={ticketsLoading}
                                    empty={{ title: t('emp_empty_drawer_tickets'), hint: t('emp_empty_drawer_tickets_hint') }}
                                />
                            )}
                            {tab === 'requests' && (
                                <RequestsPane
                                    requests={ownedRequests}
                                    loading={requestsLoading}
                                    empty={{ title: t('emp_empty_drawer_requests'), hint: t('emp_empty_drawer_requests_hint') }}
                                />
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <DialogFooterBar className="shrink-0 justify-between px-5 lg:px-7">
                    {/* Delete sits far left; disabled with its blockers in a hint once the person has history */}
                    {canDelete && (
                        <div className="flex items-center gap-1.5">
                            <Button variant="outline" className="text-destructive" disabled={!deletable} onClick={() => onDelete(emp)}>
                                <Trash2 className="h-4 w-4" />
                                {t('delete')}
                            </Button>
                            {deleteBlockedReason && <InfoHint text={`${t('emp_v_delete_blocked')}\n${deleteBlockedReason}`} />}
                        </div>
                    )}
                    {/* Account actions beside Edit; ml-auto keeps them right when Delete is absent */}
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                        {(canResetPassword || canSetCredentials) && emp.has_account && (
                            <Button variant="outline" onClick={() => onResetPassword(emp)}>
                                <ShieldCheck className="h-4 w-4" />
                                {t('emp_cred_manage_title')}
                            </Button>
                        )}
                        {canResign && !resigned && (
                            <Button variant="outline" className="text-destructive" onClick={() => onResign(emp)}>
                                <UserMinus className="h-4 w-4" />
                                {t('resign_employee')}
                            </Button>
                        )}
                        {canCancelResign && resigned && (
                            <Button variant="outline" className="text-emerald-700 dark:text-emerald-400" onClick={() => onCancelResign(emp)}>
                                <UserCheck className="h-4 w-4" />
                                {t('cancel_resign')}
                            </Button>
                        )}
                        {canEdit && !resigned && emp.is_super_admin && !isSuperViewer && <InfoHint text={t('emp_admin_protected')} />}
                        {canEdit && !resigned && (
                            <Button onClick={() => onEdit(emp)} disabled={emp.is_super_admin && !isSuperViewer}>
                                <SquarePen className="h-4 w-4" />
                                {t('edit')}
                            </Button>
                        )}
                    </div>
                </DialogFooterBar>
            </DialogContent>
        </Dialog>
    );
}

/** Overview tab — summary cards. */
function OverviewPane({ emp, tenure, reports, steps }: { emp: Employee; tenure: { y: number; m: number }; reports: number | null; steps: number }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const cards = [
        {
            icon: <Clock className="h-[17px] w-[17px]" />,
            val: `${tenure.y}${t('emp_v_y')} ${tenure.m}${t('emp_v_m')}`,
            lbl: t('emp_v_tenure'),
        },
        { icon: <Users className="h-[17px] w-[17px]" />, val: reports === null ? '—' : fmtN(reports), lbl: t('emp_v_direct_reports') },
        { icon: <Crown className="h-[17px] w-[17px]" />, val: fmtN(steps), lbl: t('emp_v_approval_steps') },
        { icon: <ShieldCheck className="h-[17px] w-[17px]" />, val: emp.has_account ? '✓' : '—', lbl: t('emp_v_account') },
    ];
    return (
        <div className="flex min-h-full flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {cards.map((c, i) => (
                    <div
                        key={i}
                        className="border-border bg-muted/40 hover:border-border flex items-center gap-3 rounded-xl border p-3.5 transition hover:shadow-sm"
                    >
                        <div className="bg-accent text-accent-foreground grid h-9 w-9 shrink-0 place-items-center rounded-[10px]">{c.icon}</div>
                        <div className="min-w-0">
                            <div className="text-xl leading-none font-extrabold tracking-tight tabular-nums">{c.val}</div>
                            <div className="text-muted-foreground mt-1 text-xs font-semibold">{c.lbl}</div>
                        </div>
                    </div>
                ))}
            </div>
            <RecordStamps
                className="mt-auto text-right"
                createdAt={emp.created_at}
                createdBy={emp.created_by_name}
                createdByTh={emp.created_by_name_th}
                updatedAt={emp.updated_at}
                updatedBy={emp.updated_by_name}
                updatedByTh={emp.updated_by_name_th}
            />
        </div>
    );
}

// Cover KPI cell
function Kpi({ val, lbl, warn }: { val: React.ReactNode; lbl: string; warn?: boolean }) {
    return (
        <div className="flex min-w-[46px] flex-col items-center px-2.5">
            <div className={cn('text-[16px] leading-none font-extrabold tracking-tight tabular-nums', warn && 'text-amber-700 dark:text-amber-400')}>
                {val}
            </div>
            <div className="text-muted-foreground mt-1 text-[11px] font-semibold whitespace-nowrap">{lbl}</div>
        </div>
    );
}
