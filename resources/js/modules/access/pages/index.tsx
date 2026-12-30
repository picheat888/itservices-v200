import { translate, useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { AvatarStack } from '@/shared/components/avatar-stack';
import { ClearFiltersButton } from '@/shared/components/clear-filters-button';
import { DataTable, type Column } from '@/shared/components/data-table';
import type { EmptyStateProps } from '@/shared/components/empty-state';
import { FilterPopover } from '@/shared/components/filter-popover';
import { NEW_ROW_CLASS, NewBadge } from '@/shared/components/new-badge';
import { PageTabs, type PageTab } from '@/shared/components/page-tabs';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { TruncText } from '@/shared/components/trunc-text';
import { UserAvatar } from '@/shared/components/user-avatar';
import { useKeyFreshness } from '@/shared/hooks/use-key-freshness';
import { useListParams } from '@/shared/hooks/use-list-params';
import { useNewRows } from '@/shared/hooks/use-new-rows';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { usePageDialogs } from '@/shared/hooks/use-page-dialogs';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useTabFreshness } from '@/shared/hooks/use-tab-freshness';
import { useTableSort } from '@/shared/hooks/use-table-sort';
import { localName } from '@/shared/lib/local-name';
import { formatNumber } from '@/shared/lib/number';
import { readTabParam } from '@/shared/lib/tab-param';
import { sortRows } from '@/shared/lib/table-sort';
import { cn, toRecordId } from '@/shared/lib/utils';
import type { AccessKind, EmailGroup, FileShare, Lang, SocialPlatform, Software } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { useUiStore } from '@/stores/ui';
import { Building2, Folder, Globe, InfinityIcon, KeyRound, Package, Plus, Tag, TriangleAlert, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AccessOverview } from '../components/access-overview';
import { MembersDrawer, type MemberTarget } from '../components/members-drawer';
import { ResourceModal } from '../components/resource-modal';
import { useEmailGroups, useFileShares, useSocialPlatforms, useSoftware } from '../hooks/use-access';
import { seatsUsed, shareSizeKb } from '../lib/registry-sort';

/** The overview tab plus the four resource registries. */
type Tab = 'overview' | AccessKind;

/** Valid tab ids (URL guard) — the active tab is mirrored in the URL `?tab=`. */
const TAB_IDS = ['overview', 'email-groups', 'file-shares', 'social-platforms', 'software'] as const;
const isTab = (v: string | null): v is Tab => v != null && (TAB_IDS as readonly string[]).includes(v);
/** Any of the four access resource shapes — used for the create/edit modal state. */
type AnyResource = EmailGroup | FileShare | SocialPlatform | Software;

/** SearchableSelect sentinel for the "no filter" option. */
const ALL = '__all__';
/** Software licence types, in display order (matches the resource form). */
const LICENSES = ['subscription', 'perpetual', 'open_source', 'free'] as const;

// Columns each registry sorts by (?sort=); without one it keeps the order of its codes
const EMAIL_SORT_KEYS = ['name', 'owner', 'members', 'department'];
const SHARE_SORT_KEYS = ['name', 'size', 'owner', 'department', 'members'];
const SOCIAL_SORT_KEYS = ['name', 'policy', 'members'];
const SOFTWARE_SORT_KEYS = ['name', 'publisher', 'license_type', 'seats', 'members'];

// Empty-state words per tab
const FIRST_EMPTY = {
    'email-groups': { title: 'access_empty_email_groups', hint: 'access_empty_email_groups_hint' },
    'file-shares': { title: 'access_empty_file_shares', hint: 'access_empty_file_shares_hint' },
    'social-platforms': { title: 'access_empty_social', hint: 'access_empty_social_hint' },
    software: { title: 'access_empty_software', hint: 'access_empty_software_hint' },
} as const;
const SEARCH_EMPTY = {
    'email-groups': { title: 'access_empty_email_groups_search', hint: 'access_empty_email_groups_search_hint' },
    'file-shares': { title: 'access_empty_file_shares_search', hint: 'access_empty_file_shares_search_hint' },
    'social-platforms': { title: 'access_empty_social_search', hint: 'access_empty_social_search_hint' },
    software: { title: 'access_empty_software_search', hint: 'access_empty_software_search_hint' },
} as const;

/** Owner cell: small avatar (photo or brand-chip initials) + name. */
function OwnerCell({ owner, photoUrl }: { owner?: string | null; photoUrl?: string | null }) {
    if (!owner) return <span className="text-muted-foreground">—</span>;
    return (
        <div className="flex items-center gap-2 whitespace-nowrap">
            <UserAvatar name={owner} photoUrl={photoUrl} className="h-7 w-7 shrink-0" textClassName="text-[10px]" />
            <TruncText text={owner} className="text-sm" />
        </div>
    );
}

/** Colored icon tile (or a logo image when provided) + name/sub used in the registry name columns. */
function NameCell({
    icon: Icon,
    color,
    name,
    sub,
    logoUrl,
    badge,
}: {
    icon: typeof Users;
    color: string;
    name: string;
    sub?: string | null;
    logoUrl?: string | null;
    /** Shown under the name, e.g. the new-row badge. */
    badge?: React.ReactNode;
}) {
    return (
        <div className="flex items-center gap-3 whitespace-nowrap">
            {logoUrl ? (
                <img src={logoUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
            ) : (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full" style={{ background: `${color}18`, color }}>
                    <Icon className="h-4 w-4" />
                </span>
            )}
            <div className="min-w-0">
                <TruncText text={name} className="font-medium" />
                {sub && <div className="text-muted-foreground truncate text-[11.5px]">{sub}</div>}
                {badge && <div className="mt-0.5 flex">{badge}</div>}
            </div>
        </div>
    );
}

/**
 * Access Directory page. A header (title + context-aware "+ New …"), a KPI row
 * (group/share/social/software counts + total grants), and a single card with a
 * tab row that switches between the four resource registries. Every registry uses
 * the shared DataTable (same look as the other list pages) — search, pagination
 * and loading shimmer come from it. Rows open the member manager drawer.
 */
export default function AccessControlPage() {
    const t = useT();
    const fmtN = useNumberFormat();
    const lang = useUiStore((s) => s.lang);
    // Department / owner in the UI language (stored English name stays the filter key).
    type Located = { department?: string | null; department_th?: string | null; owner?: string | null; owner_th?: string | null };
    const deptLabel = (r: Located, as: Lang = lang) => localName(r.department ? { name: r.department, name_th: r.department_th } : null, as);
    const ownerLabel = (r: Located, as: Lang = lang) => localName(r.owner ? { name: r.owner, name_th: r.owner_th } : null, as);
    const { can } = useAuth();
    // access.module opens the page; Overview and each registry have a view key, and edit also covers owners and members
    const canOverview = can('access.overview');
    const canView: Record<AccessKind, boolean> = {
        'email-groups': can('access.email_view'),
        'file-shares': can('access.file_view'),
        'social-platforms': can('access.social_view'),
        software: can('access.software_view'),
    };
    const canAdd: Record<AccessKind, boolean> = {
        'email-groups': can('access.email_add'),
        'file-shares': can('access.file_add'),
        'social-platforms': can('access.social_add'),
        software: can('access.software_add'),
    };
    const canEdit: Record<AccessKind, boolean> = {
        'email-groups': can('access.email_edit'),
        'file-shares': can('access.file_edit'),
        'social-platforms': can('access.social_edit'),
        software: can('access.software_edit'),
    };
    const canDelete: Record<AccessKind, boolean> = {
        'email-groups': can('access.email_delete'),
        'file-shares': can('access.file_delete'),
        'social-platforms': can('access.social_delete'),
        software: can('access.software_delete'),
    };
    // Active tab lives in ?tab= (the Overview when permitted, else the first registry)
    const [searchParams, setSearchParams] = useSearchParams();
    const [editing, setEditing] = useState<{ kind: AccessKind; row: AnyResource | null } | null>(null);

    // The URL tab when the reader may see it, else the first visible tab
    const visibleKinds = (['email-groups', 'file-shares', 'social-platforms', 'software'] as AccessKind[]).filter((k) => canView[k]);
    const firstTab: Tab = canOverview ? 'overview' : (visibleKinds[0] ?? 'email-groups');
    const urlTab = readTabParam(searchParams.get('tab'));
    const resolvedTab: Tab = isTab(urlTab) ? urlTab : firstTab;
    const tabAllowed = resolvedTab === 'overview' ? canOverview : canView[resolvedTab];
    const tab: Tab = tabAllowed ? resolvedTab : firstTab;
    // The manage drawer (?view=<id>) and the create form (?add=1) come from the URL; only a real record id opens one
    const viewId = toRecordId(searchParams.get('view'));
    // ?add=1 is a presence flag — the create form's kind comes from the active (?tab) registry.
    const adding = searchParams.get('add') != null && tab !== 'overview';

    // Each tab press is its own history entry and closes any drawer, form or issues list; pressing the open tab adds nothing
    const setTab = (next: Tab) => {
        setEditing(null);
        if (next === tab && searchParams.get('view') == null && searchParams.get('add') == null) return;
        setSearchParams((sp) => {
            const p = new URLSearchParams(sp);
            p.delete('view');
            p.delete('add');
            p.delete('issues');
            // Each registry has its own filters; a new tab starts unfiltered on page 1 (rows-per-page stays).
            for (const key of ['page', 'search', 'dept', 'license', 'brand', 'sort']) p.delete(key);
            if (next === 'overview') {
                p.delete('tab');
            } else {
                p.set('tab', next);
            }
            return p;
        });
    };

    // A resource's manage drawer opens as ?tab=<kind>&view=<id> in a new history entry that also closes the overview's issues list
    const dialogs = usePageDialogs();
    const openResource = (kind: AccessKind, id: number) =>
        dialogs.open(kind === tab ? { view: String(id) } : { tab: kind, view: String(id) }, ['issues']);

    // Close the drawer — just drop ?view from the URL (members recomputes to null; no reopen race).
    const closeDrawer = () => dialogs.close(['view']);

    // Open the "add" form for a kind — deep-linked as ?tab=<kind>&add=1 (row stays null = create).
    const openAdd = (kind: AccessKind) => dialogs.open(kind === tab ? { add: '1' } : { tab: kind, add: '1' });

    // Close the create/edit modal — clear the edit state and drop ?add.
    const closeModal = () => {
        setEditing(null);
        if (searchParams.get('add') != null) dialogs.close(['add']);
    };
    // Search, filters, page and rows-per-page live in the URL (?search, dept, license, brand, page, per).
    const list = useListParams();
    const egDept = list.get('dept');
    const fsDept = egDept;
    const swLicense = list.get('license');
    const swPublisher = list.get('brand');
    const setEgDept = (v: string) => list.setFilter('dept', v);
    const setFsDept = setEgDept;
    const setSwLicense = (v: string) => list.setFilter('license', v);
    const setSwPublisher = (v: string) => list.setFilter('brand', v);
    const swFilterCount = (swLicense ? 1 : 0) + (swPublisher ? 1 : 0);
    const clearDept = () => setEgDept('');
    const clearSoftwareFilters = () => list.setParams({ license: null, brand: null, page: null });

    const emailGroups = useEmailGroups(canView['email-groups']);
    const fileShares = useFileShares(canView['file-shares']);
    const social = useSocialPlatforms(canView['social-platforms']);
    const software = useSoftware(canView.software);

    // The overview owns its summary query, so the page watches it by key
    const summaryFresh = useKeyFreshness(['access-summary']);
    const marks = useTabFreshness(tab, {
        overview: [summaryFresh],
        'email-groups': [emailGroups],
        'file-shares': [fileShares],
        'social-platforms': [social],
        software: [software],
    });

    const egRows = useMemo(() => emailGroups.data ?? [], [emailGroups.data]);
    const fsRows = useMemo(() => fileShares.data ?? [], [fileShares.data]);
    const spRows = useMemo(() => social.data ?? [], [social.data]);
    const swRows = useMemo(() => software.data ?? [], [software.data]);
    // A resource the user just added stays on top of its own tab for a minute
    const accessView = list.view('dept', 'license', 'brand', 'sort');
    const newEg = useNewRows({ scope: 'access:email-groups', rows: egRows, rowKey: (g) => g.id, view: accessView });
    const newFs = useNewRows({ scope: 'access:file-shares', rows: fsRows, rowKey: (s) => s.id, view: accessView });
    const newSp = useNewRows({ scope: 'access:social-platforms', rows: spRows, rowKey: (p) => p.id, view: accessView });
    const newSw = useNewRows({ scope: 'access:software', rows: swRows, rowKey: (s) => s.id, view: accessView });
    // The drawer and the edit form read their row from the registry list, so opening one asks for that list again
    const registryQuery = { 'email-groups': emailGroups, 'file-shares': fileShares, 'social-platforms': social, software } as const;
    // The loaded rows of one registry
    const rowsOf = (kind: AccessKind): AnyResource[] =>
        kind === 'email-groups' ? egRows : kind === 'file-shares' ? fsRows : kind === 'social-platforms' ? spRows : swRows;

    // Distinct department filter options (value = stored name, label = UI language, search = both).
    const deptOptions = (rows: Located[]) => {
        const byName = new Map<string, Located>();
        rows.forEach((r) => r.department && byName.set(r.department, r));
        return [...byName.entries()]
            .map(([value, r]) => ({ value, label: deptLabel(r) ?? value, search: `${value} ${r.department_th ?? ''}`.trim() }))
            .sort((a, b) => a.label.localeCompare(b.label));
    };
    // Distinct filter option values, derived from the loaded rows.
    const egDepts = deptOptions(egRows);
    const fsDepts = deptOptions(fsRows);
    const swPublishers = useMemo(() => [...new Set(swRows.map((s) => s.publisher).filter(Boolean) as string[])].sort(), [swRows]);

    // Rows after the client-side filters (the DataTable still applies its own text search on top).
    const egFiltered = useMemo(() => (egDept ? egRows.filter((g) => g.department === egDept) : egRows), [egRows, egDept]);
    const fsFiltered = useMemo(() => (fsDept ? fsRows.filter((s) => s.department === fsDept) : fsRows), [fsRows, fsDept]);
    const swFiltered = useMemo(
        () => swRows.filter((s) => (!swLicense || s.license_type === swLicense) && (!swPublisher || s.publisher === swPublisher)),
        [swRows, swLicense, swPublisher],
    );

    // The rows in the order picked from the headers
    const egSort = useTableSort(list, EMAIL_SORT_KEYS, null);
    const fsSort = useTableSort(list, SHARE_SORT_KEYS, null);
    const spSort = useTableSort(list, SOCIAL_SORT_KEYS, null);
    const swSort = useTableSort(list, SOFTWARE_SORT_KEYS, null);
    const sortedGroups = sortRows(
        egFiltered,
        egSort.table.value,
        { name: (g) => g.name, owner: ownerLabel, members: (g) => g.members_count, department: deptLabel },
        egSort.lang,
    );
    const sortedShares = sortRows(
        fsFiltered,
        fsSort.table.value,
        { name: (s) => s.name, size: shareSizeKb, owner: ownerLabel, department: deptLabel, members: (s) => s.members_count },
        fsSort.lang,
    );
    const sortedPlatforms = sortRows(
        spRows,
        spSort.table.value,
        { name: (p) => p.name, policy: (p) => p.policy, members: (p) => p.members_count },
        spSort.lang,
    );
    const sortedSoftware = sortRows(
        swFiltered,
        swSort.table.value,
        {
            name: (s) => s.name,
            publisher: (s) => s.publisher,
            license_type: (s, as) => translate(as, `access_lic_${s.license_type}`),
            seats: seatsUsed,
            members: (s) => s.members_count,
        },
        swSort.lang,
    );

    // Small label above a filter select (icon + text), matching the Asset filter panel.
    const fieldLabel = (htmlFor: string, icon: ReactNode, label: string) => (
        <label htmlFor={htmlFor} className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
            {icon}
            {label}
        </label>
    );

    // "Filters" popover next to the search box (client-side), one per tab that needs it.
    const emailFilter = (
        <FilterPopover count={egDept ? 1 : 0} onClear={clearDept} resultCount={egFiltered.length}>
            {() => (
                <div>
                    {fieldLabel('eg-dept', <Building2 className="h-3.5 w-3.5" aria-hidden />, t('access_department'))}
                    <SearchableSelect
                        id="eg-dept"
                        active={!!egDept}
                        value={egDept || ALL}
                        onChange={(v) => setEgDept(v === ALL ? '' : v)}
                        options={[
                            { value: ALL, label: t('all'), search: t('all') },
                            ...egDepts.map((d) => ({ value: d.value, label: d.label, search: d.search })),
                        ]}
                    />
                </div>
            )}
        </FilterPopover>
    );
    const fileFilter = (
        <FilterPopover count={fsDept ? 1 : 0} onClear={clearDept} resultCount={fsFiltered.length}>
            {() => (
                <div>
                    {fieldLabel('fs-dept', <Building2 className="h-3.5 w-3.5" aria-hidden />, t('access_department'))}
                    <SearchableSelect
                        id="fs-dept"
                        active={!!fsDept}
                        value={fsDept || ALL}
                        onChange={(v) => setFsDept(v === ALL ? '' : v)}
                        options={[
                            { value: ALL, label: t('all'), search: t('all') },
                            ...fsDepts.map((d) => ({ value: d.value, label: d.label, search: d.search })),
                        ]}
                    />
                </div>
            )}
        </FilterPopover>
    );
    const softwareFilter = (
        <FilterPopover count={swFilterCount} width={420} onClear={clearSoftwareFilters} resultCount={swFiltered.length}>
            {() => (
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        {fieldLabel('sw-license', <KeyRound className="h-3.5 w-3.5" aria-hidden />, t('access_license_type'))}
                        <SearchableSelect
                            id="sw-license"
                            active={!!swLicense}
                            value={swLicense || ALL}
                            onChange={(v) => setSwLicense(v === ALL ? '' : v)}
                            options={[
                                { value: ALL, label: t('all'), search: t('all') },
                                ...LICENSES.map((l) => ({ value: l, label: t(`access_lic_${l}`), search: t(`access_lic_${l}`) })),
                            ]}
                        />
                    </div>
                    <div>
                        {fieldLabel('sw-publisher', <Tag className="h-3.5 w-3.5" aria-hidden />, t('access_publisher'))}
                        <SearchableSelect
                            id="sw-publisher"
                            active={!!swPublisher}
                            value={swPublisher || ALL}
                            onChange={(v) => setSwPublisher(v === ALL ? '' : v)}
                            options={[
                                { value: ALL, label: t('all'), search: t('all') },
                                ...swPublishers.map((p) => ({ value: p, label: p, search: p })),
                            ]}
                        />
                    </div>
                </div>
            )}
        </FilterPopover>
    );

    // Every tab is permission-gated — hide the tab itself (not just its content).
    const tabs: PageTab<Tab>[] = [
        ...(canOverview ? [{ id: 'overview' as Tab, label: t('access_tab_overview'), refresh: marks.overview }] : []),
        ...(canView['email-groups'] ? [{ id: 'email-groups' as Tab, label: t('access_email_groups'), refresh: marks['email-groups'] }] : []),
        ...(canView['file-shares'] ? [{ id: 'file-shares' as Tab, label: t('access_file_shares'), refresh: marks['file-shares'] }] : []),
        ...(canView['social-platforms'] ? [{ id: 'social-platforms' as Tab, label: t('access_social'), refresh: marks['social-platforms'] }] : []),
        ...(canView.software ? [{ id: 'software' as Tab, label: t('access_software'), refresh: marks.software }] : []),
    ];

    const newLabel: Record<AccessKind, string> = {
        'email-groups': t('access_new_group'),
        'file-shares': t('access_new_share'),
        'social-platforms': t('access_new_platform'),
        software: t('access_new_software'),
    };

    // "+ New …" button rendered inside each table's search row (right side), gated per registry.
    const addButton = (kind: AccessKind) =>
        canAdd[kind] ? (
            <Button onClick={() => openAdd(kind)}>
                <Plus className="h-4 w-4" /> {newLabel[kind]}
            </Button>
        ) : undefined;

    // Empty state of a tab: the searched variant when a search or filter is on, else the first-use hint
    const emptyFor = (kind: AccessKind, searched: boolean): EmptyStateProps =>
        searched
            ? { kind: 'search', title: t(SEARCH_EMPTY[kind].title), hint: t(SEARCH_EMPTY[kind].hint) }
            : {
                  kind: 'empty',
                  title: t(FIRST_EMPTY[kind].title),
                  hint: canAdd[kind] ? t(FIRST_EMPTY[kind].hint).replace('{button}', newLabel[kind]) : null,
              };

    // Split size columns: null = unspecified (—), 0 = unlimited, else a grouped value with its unit ("5,000 GB")
    const sizeText = (size?: number | null, unit?: string | null) => {
        if (size == null) return null;
        if (size === 0) return t('access_size_unlimited');
        return `${formatNumber(size, lang, { maxDecimals: 3 })}${unit ? ` ${unit}` : ''}`;
    };

    // Build the drawer's header/meta payload from a registry row (fields differ per kind).
    const buildTarget = (kind: AccessKind, row: AnyResource): MemberTarget => ({ ...buildTargetFields(kind, row), stamps: stampsOf(row) });

    // When and by whom — the four catalogues carry the same four fields.
    const stampsOf = (row: AnyResource): MemberTarget['stamps'] => ({
        createdAt: row.created_at,
        createdBy: row.created_by_name,
        createdByTh: row.created_by_name_th,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by_name,
        updatedByTh: row.updated_by_name_th,
    });

    const buildTargetFields = (kind: AccessKind, row: AnyResource): MemberTarget => {
        if (kind === 'email-groups') {
            const g = row as EmailGroup;
            return {
                kind,
                id: g.id,
                name: g.name,
                detail: g.email,
                owner: ownerLabel(g),
                ownerEmployeeId: g.owner_employee_id,
                code: g.code,
                metaLabel: t('access_department'),
                metaValue: deptLabel(g),
            };
        }
        if (kind === 'file-shares') {
            const s = row as FileShare;
            return {
                kind,
                id: s.id,
                name: s.name,
                detail: s.path,
                owner: ownerLabel(s),
                ownerEmployeeId: s.owner_employee_id,
                code: s.code,
                metaLabel: t('access_size'),
                metaValue: sizeText(s.size, s.size_unit),
            };
        }
        if (kind === 'social-platforms') {
            const p = row as SocialPlatform;
            return {
                kind,
                id: p.id,
                name: p.name,
                detail: p.url,
                color: p.color,
                code: p.code,
                logo: p.logo_url,
                metaLabel: t('access_policy'),
                metaValue: p.policy,
            };
        }
        const s = row as Software;
        return {
            kind,
            id: s.id,
            name: s.name,
            detail: s.publisher,
            code: s.code,
            logo: s.logo_url,
            metaLabel: t('access_license_type'),
            metaValue: t(`access_lic_${s.license_type}`),
            seats: s.seats,
        };
    };

    // The open drawer comes from ?view= and its row in the loaded list; null = closed
    const members = useMemo<MemberTarget | null>(() => {
        if (!viewId || tab === 'overview') {
            return null;
        }
        const lists: Record<AccessKind, AnyResource[]> = {
            'email-groups': egRows,
            'file-shares': fsRows,
            'social-platforms': spRows,
            software: swRows,
        };
        const row = lists[tab].find((r) => r.id === Number(viewId));
        return row ? buildTarget(tab, row) : null;
    }, [viewId, tab, egRows, fsRows, spRows, swRows]); // eslint-disable-line react-hooks/exhaustive-deps

    // What the drawer still shows on its way out, so its footer buttons stay through the exit animation
    const [shownMembers, setShownMembers] = useState<MemberTarget | null>(null);
    useRefetchOnOpen(members !== null, members ? registryQuery[members.kind] : undefined);
    useRefetchOnOpen(editing?.row != null, editing ? registryQuery[editing.kind] : undefined);
    useEffect(() => {
        if (members) setShownMembers(members);
    }, [members]);

    // Row-click / "Manage" handlers just deep-link the resource — the URL drives the drawer.
    const openEmailGroup = (g: EmailGroup) => openResource('email-groups', g.id);
    const openFileShare = (s: FileShare) => openResource('file-shares', s.id);
    const openSocial = (p: SocialPlatform) => openResource('social-platforms', p.id);
    const openSoftware = (s: Software) => openResource('software', s.id);

    // Trailing Manage members column; it stops propagation so the row click does not also fire
    const actionsCol = <T extends AnyResource>(open: (r: T) => void): Column<T> => ({
        key: 'actions',
        header: <span className="sr-only">{t('actions')}</span>,
        width: 'clamp(60px, calc(60px + (100vw - 1180px) * 0.72), 132px)',
        align: 'right',
        render: (r) => (
            <div className="flex items-center justify-end gap-1.5">
                <Button
                    variant="outline"
                    aria-label={t('access_manage_members')}
                    title={t('access_manage_members')}
                    className="px-2 xl:px-3"
                    size="sm"
                    onClick={(e) => {
                        e.stopPropagation();
                        open(r);
                    }}
                >
                    <Users className="h-3.5 w-3.5" /> <span className="hidden xl:inline">{t('access_manage_members')}</span>
                </Button>
            </div>
        ),
    });

    const egColumns: Column<EmailGroup>[] = [
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 150,
            header: t('access_name'),
            minWidth: '14rem',
            render: (g) => <NameCell icon={Users} color="#7c3aed" name={g.name} sub={g.email} badge={newEg.isNew(g) ? <NewBadge /> : undefined} />,
        },
        {
            key: 'owner',
            sortable: 'asc',
            resizeMin: 120,
            header: t('access_owner'),
            width: '200px',
            render: (g) => <OwnerCell owner={ownerLabel(g)} photoUrl={g.owner_photo_url} />,
        },
        {
            key: 'members',
            sortable: 'desc',
            resizeMin: 120,
            header: t('access_members'),
            width: '164px',
            render: (g) => <AvatarStack members={g.members ?? []} total={g.members_count} />,
        },
        {
            key: 'department',
            sortable: 'asc',
            resizeMin: 120,
            header: t('access_department'),
            width: '180px',
            render: (g) => <TruncText text={deptLabel(g)} />,
        },
        actionsCol<EmailGroup>(openEmailGroup),
    ];

    const fsColumns: Column<FileShare>[] = [
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 150,
            header: t('access_name'),
            minWidth: '14rem',
            render: (s) => <NameCell icon={Folder} color="#0d9488" name={s.name} sub={s.path} badge={newFs.isNew(s) ? <NewBadge /> : undefined} />,
        },
        {
            key: 'size',
            sortable: 'desc',
            resizeMin: 90,
            header: t('access_size'),
            width: '110px',
            align: 'right',
            render: (s) => <span className="text-[12.5px] whitespace-nowrap">{sizeText(s.size, s.size_unit) ?? '—'}</span>,
        },
        {
            key: 'owner',
            sortable: 'asc',
            resizeMin: 120,
            header: t('access_owner'),
            width: '200px',
            render: (s) => <OwnerCell owner={ownerLabel(s)} photoUrl={s.owner_photo_url} />,
        },
        {
            key: 'department',
            sortable: 'asc',
            resizeMin: 120,
            header: t('access_department'),
            width: '180px',
            render: (s) => <TruncText text={deptLabel(s)} />,
        },
        {
            key: 'members',
            sortable: 'desc',
            resizeMin: 120,
            header: t('access_members'),
            width: '164px',
            render: (s) => <AvatarStack members={s.members ?? []} total={s.members_count} />,
        },
        actionsCol<FileShare>(openFileShare),
    ];

    // Policy and members widen with the screen up to 1920px, where the name column is 484px
    const spColumns: Column<SocialPlatform>[] = [
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 150,
            header: t('access_name'),
            minWidth: '14rem',
            render: (p) => (
                <NameCell
                    icon={Globe}
                    color={p.color ?? '#6366f1'}
                    name={p.name}
                    sub={p.url}
                    logoUrl={p.logo_url}
                    badge={newSp.isNew(p) ? <NewBadge /> : undefined}
                />
            ),
        },
        {
            key: 'policy',
            sortable: 'asc',
            resizeMin: 110,
            header: t('access_policy'),
            width: 'clamp(200px, calc(200px + (100vw - 1180px) * 0.496), 567px)',
            render: (p) => <TruncText text={p.policy} />,
        },
        {
            key: 'members',
            sortable: 'desc',
            resizeMin: 120,
            header: t('access_members'),
            width: 'clamp(164px, calc(164px + (100vw - 1180px) * 0.284), 374px)',
            render: (p) => <AvatarStack members={p.members ?? []} total={p.members_count} />,
        },
        actionsCol<SocialPlatform>(openSocial),
    ];

    const swColumns: Column<Software>[] = [
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 150,
            header: t('access_name'),
            minWidth: '16rem',
            render: (s) => (
                <NameCell icon={Package} color="#f59e0b" name={s.name} logoUrl={s.logo_url} badge={newSw.isNew(s) ? <NewBadge /> : undefined} />
            ),
        },
        {
            key: 'publisher',
            sortable: 'asc',
            resizeMin: 110,
            header: t('access_publisher'),
            width: '172px',
            render: (s) => <TruncText text={s.publisher} />,
        },
        {
            key: 'license_type',
            sortable: 'asc',
            resizeMin: 110,
            header: t('access_license_type'),
            width: '130px',
            render: (s) => <span className="whitespace-nowrap">{t(`access_lic_${s.license_type}`)}</span>,
        },
        {
            key: 'seats',
            sortable: 'desc',
            resizeMin: 100,
            header: t('access_seats'),
            width: '134px',
            align: 'right',
            render: (s) => {
                const used = seatsUsed(s);
                const over = s.seats != null && used > s.seats;
                return (
                    <span className={cn('inline-flex items-center text-[12.5px] whitespace-nowrap', over && 'text-destructive font-semibold')}>
                        {fmtN(used)}/
                        {s.seats != null ? (
                            fmtN(s.seats)
                        ) : (
                            <span title={t('access_seats_unlimited')} role="img" aria-label={t('access_seats_unlimited')} className="inline-flex">
                                <InfinityIcon className="h-3.5 w-3.5" aria-hidden />
                            </span>
                        )}
                        {over && (
                            <span title={t('access_seats_over')} role="img" aria-label={t('access_seats_over')} className="ml-1 inline-flex">
                                <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
                            </span>
                        )}
                    </span>
                );
            },
        },
        {
            key: 'members',
            sortable: 'desc',
            resizeMin: 120,
            header: t('access_members'),
            width: '164px',
            render: (s) => <AvatarStack members={s.members ?? []} total={s.members_count} />,
        },
        actionsCol<Software>(openSoftware),
    ];

    return (
        <div className="space-y-6">
            {/* Page header */}
            <div className="mb-3 flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold">{t('access_title')}</h1>
                    <p className="text-muted-foreground text-sm">{t('access_sub')}</p>
                </div>
            </div>

            {/* Tab card */}
            <Card className="overflow-clip p-0">
                <PageTabs tabs={tabs} active={tab} onChange={setTab} />

                <div className="p-5">
                    {tab === 'overview' && <AccessOverview onOpenTab={setTab} onOpenResource={openResource} canEdit={canEdit} />}
                    {tab === 'email-groups' && (
                        <DataTable
                            columns={egColumns}
                            rows={sortedGroups}
                            sort={egSort.table}
                            resizeKey="access-email-groups"
                            pinned={newEg.pinned}
                            rowKey={(g) => g.id}
                            rowClassName={(g) => (newEg.isNew(g) ? NEW_ROW_CLASS : undefined)}
                            searchPlaceholder={t('access_email_search')}
                            searchable={(g) =>
                                `${g.name} ${g.email} ${g.department ?? ''} ${g.department_th ?? ''} ${g.owner ?? ''} ${g.owner_th ?? ''} ${g.owner_code ?? ''}`
                            }
                            onRowClick={openEmailGroup}
                            loading={emailGroups.isLoading}
                            filters={
                                <>
                                    {emailFilter}
                                    <ClearFiltersButton active={!!egDept} onClear={clearDept} />
                                </>
                            }
                            paging={list.table.paging}
                            search={list.table.search}
                            actions={addButton('email-groups')}
                            empty={emptyFor('email-groups', list.get('search') !== '' || !!egDept)}
                        />
                    )}
                    {tab === 'file-shares' && (
                        <DataTable
                            columns={fsColumns}
                            rows={sortedShares}
                            sort={fsSort.table}
                            resizeKey="access-file-shares"
                            pinned={newFs.pinned}
                            rowKey={(s) => s.id}
                            rowClassName={(s) => (newFs.isNew(s) ? NEW_ROW_CLASS : undefined)}
                            searchPlaceholder={t('access_share_search')}
                            searchable={(s) =>
                                `${s.name} ${s.path} ${s.department ?? ''} ${s.department_th ?? ''} ${s.owner ?? ''} ${s.owner_th ?? ''} ${s.owner_code ?? ''}`
                            }
                            onRowClick={openFileShare}
                            loading={fileShares.isLoading}
                            filters={
                                <>
                                    {fileFilter}
                                    <ClearFiltersButton active={!!fsDept} onClear={clearDept} />
                                </>
                            }
                            paging={list.table.paging}
                            search={list.table.search}
                            actions={addButton('file-shares')}
                            empty={emptyFor('file-shares', list.get('search') !== '' || !!fsDept)}
                        />
                    )}
                    {tab === 'social-platforms' && (
                        <DataTable
                            columns={spColumns}
                            rows={sortedPlatforms}
                            sort={spSort.table}
                            resizeKey="access-social"
                            pinned={newSp.pinned}
                            rowKey={(p) => p.id}
                            rowClassName={(p) => (newSp.isNew(p) ? NEW_ROW_CLASS : undefined)}
                            searchPlaceholder={t('access_social_search')}
                            searchable={(p) => `${p.name} ${p.url ?? ''} ${p.policy ?? ''}`}
                            onRowClick={openSocial}
                            loading={social.isLoading}
                            paging={list.table.paging}
                            search={list.table.search}
                            actions={addButton('social-platforms')}
                            empty={emptyFor('social-platforms', list.get('search') !== '')}
                        />
                    )}
                    {tab === 'software' && (
                        <DataTable
                            columns={swColumns}
                            rows={sortedSoftware}
                            sort={swSort.table}
                            resizeKey="access-software"
                            pinned={newSw.pinned}
                            rowKey={(s) => s.id}
                            rowClassName={(s) => (newSw.isNew(s) ? NEW_ROW_CLASS : undefined)}
                            searchPlaceholder={t('access_software_search')}
                            searchable={(s) => `${s.name} ${s.publisher ?? ''}`}
                            onRowClick={openSoftware}
                            loading={software.isLoading}
                            filters={
                                <>
                                    {softwareFilter}
                                    <ClearFiltersButton active={swFilterCount > 0} onClear={clearSoftwareFilters} />
                                </>
                            }
                            paging={list.table.paging}
                            search={list.table.search}
                            actions={addButton('software')}
                            empty={emptyFor('software', list.get('search') !== '' || !!swLicense || !!swPublisher)}
                        />
                    )}
                </div>
            </Card>

            <ResourceModal
                open={adding || !!editing}
                kind={editing?.kind ?? (tab !== 'overview' ? tab : 'email-groups')}
                row={editing?.row ?? null}
                fresh={editing?.row ? (rowsOf(editing.kind).find((r) => r.id === editing.row?.id) ?? null) : null}
                onClose={closeModal}
            />
            <MembersDrawer
                target={members}
                canEdit={shownMembers ? canEdit[shownMembers.kind] : false}
                canDelete={shownMembers ? canDelete[shownMembers.kind] : false}
                onClose={closeDrawer}
                onEdit={(tg) => {
                    // Edit opens over the drawer and keeps ?view, so closing it shows the drawer again
                    const rows: Record<AccessKind, AnyResource[]> = {
                        'email-groups': egRows,
                        'file-shares': fsRows,
                        'social-platforms': spRows,
                        software: swRows,
                    };
                    const row = rows[tg.kind]?.find((r) => r.id === tg.id) ?? null;
                    if (row) setEditing({ kind: tg.kind, row });
                }}
            />
        </div>
    );
}
