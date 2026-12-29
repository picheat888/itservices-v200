import { translate, useT } from '@/lang';
import { useDepartments, useEmployeePicker, useEmployeesByIds } from '@/modules/employee';
import { DataTable, type Column } from '@/shared/components/data-table';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { RecordStamps } from '@/shared/components/record-stamps';
import { SaveButton } from '@/shared/components/save-button';
import { SearchableSelect, type SearchOption } from '@/shared/components/searchable-select';
import { SectionLabel } from '@/shared/components/section-label';
import { StatusBadge } from '@/shared/components/status-badge';
import { UserAvatar } from '@/shared/components/user-avatar';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { normalizeSearch } from '@/shared/hooks/use-debounced-search';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useLocalName, useLocalPair } from '@/shared/hooks/use-local-name';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { refusalReason, refusalText } from '@/shared/lib/api-errors';
import { localName } from '@/shared/lib/local-name';
import { matchesAllWords } from '@/shared/lib/search-words';
import { cn } from '@/shared/lib/utils';
import type { AccessKind, AccessMember, EmployeeOption, Lang } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass, focusDialogOnOpen } from '@/shared/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { useToastStore, type ToastIcon } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { Folder, Globe, Package, Pencil, Plus, SquarePen, Trash2, TriangleAlert, User, UserMinus, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAccessMutations, useResourceMembers, useSetEmailGroupOwner, useSetFileShareOwner } from '../hooks/use-access';
import { AccessBadge } from './access-badge';

/** The resource a member dialog is bound to, with enough detail for the header. */
export type MemberTarget = {
    kind: AccessKind;
    id: number;
    name: string;
    /** Sub line under the title (email / path / url). */
    detail?: string | null;
    /** Resource owner display name (email groups & file shares). */
    owner?: string | null;
    /** Current owner's employee id — lets the email-group owner picker prefill. */
    ownerEmployeeId?: number | null;
    /** Department label (email groups) or size label (file shares). */
    metaLabel?: string | null;
    metaValue?: string | null;
    /** Resource code (MG-/FS-/SM-/SW-) shown as a chip. */
    code?: string | null;
    /** Accent color (social platforms use the platform color). */
    color?: string | null;
    /** Uploaded logo URL (social platforms / software) — shown round in the header. */
    logo?: string | null;
    /** Software seat count (null = unlimited); adding stops once it is reached. */
    seats?: number | null;
    /** When and by whom the resource was added / last changed. */
    stamps?: {
        createdAt?: string | null;
        createdBy?: string | null;
        createdByTh?: string | null;
        updatedAt?: string | null;
        updatedBy?: string | null;
        updatedByTh?: string | null;
    };
};

// Access levels offered per kind; only file shares grade access. Email-group owner
// lives on the group (setOwner); social/software members carry no level.
const LEVELS: Record<AccessKind, string[]> = {
    'email-groups': [],
    'file-shares': ['Write', 'Read'],
    'social-platforms': [],
    software: [],
};

// Small status dot per level, matching AccessBadge's color coding.
const LEVEL_DOT: Record<string, string> = {
    Read: 'bg-muted-foreground/50',
    Write: 'bg-blue-500',
};

// Dictionary key per stored level, "Write" grants read+write.
const LEVEL_LABEL: Record<string, string> = {
    Read: 'emp_v_level_read',
    Write: 'emp_v_level_read_write',
};

// Per-kind icon tile accent (matches the registry tables / design tokens).
const KIND_META: Record<AccessKind, { icon: typeof Users; color: string; eyebrow: string }> = {
    'email-groups': { icon: Users, color: '#7c3aed', eyebrow: 'access_email_groups' },
    'file-shares': { icon: Folder, color: '#0d9488', eyebrow: 'access_file_shares' },
    'social-platforms': { icon: Globe, color: '#6366f1', eyebrow: 'access_social' },
    software: { icon: Package, color: '#f59e0b', eyebrow: 'access_software' },
};

// One shared empty list, so the memos below keep their input while loading
const NO_MEMBERS: AccessMember[] = [];

/** What the server's employee search looks in: name (also typed without the space), code and department, in both languages. */
const employeeSearch = (e: EmployeeOption) => {
    const names = [e.name, e.name_th].filter(Boolean).join(' ');
    return [names, names.replace(/\s+/g, ''), e.code, e.department, e.department_th].filter(Boolean).join(' ');
};

/** Centered dialog for a resource's people: owner tier, member table and an edit/delete footer. */
export function MembersDrawer({
    target,
    canEdit,
    canDelete,
    onClose,
    onEdit,
}: {
    target: MemberTarget | null;
    /** The registry's edit key — covers the edit form, owner changes, and member add/revoke. */
    canEdit: boolean;
    /** The registry's delete key — the footer "Delete" action only. */
    canDelete: boolean;
    onClose: () => void;
    /** Open the resource's edit form (the footer "Edit" action). */
    onEdit?: (target: MemberTarget) => void;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const nameOf = useLocalName();
    const pairOf = useLocalPair();
    const fmt = useDateFormat();
    const lang = useUiStore((s) => s.lang);
    const confirm = useConfirm();
    // Keep the last permission flags while the dialog animates closed
    const [heldPerms, setHeldPerms] = useState({ canEdit, canDelete });
    useEffect(() => {
        if (target) setHeldPerms({ canEdit, canDelete });
    }, [target, canEdit, canDelete]);
    const mayEdit = target ? canEdit : heldPerms.canEdit;
    const mayDelete = target ? canDelete : heldPerms.canDelete;
    const toast = (msg: string, icon?: ToastIcon) => useToastStore.getState().push(msg, 'success', undefined, icon);
    // Keep the last target so the body stays drawn during the close animation
    const [shown, setShown] = useState<MemberTarget | null>(target);
    useEffect(() => {
        if (target) setShown(target);
    }, [target]);
    const tgt = target ?? shown;

    const kind = tgt?.kind ?? 'email-groups';
    const membersQuery = useResourceMembers(kind, tgt?.id ?? null, target != null);
    const { isLoading } = membersQuery;
    const members = membersQuery.data?.members ?? NO_MEMBERS;
    const lastChange = membersQuery.data?.lastChange;
    const lastChangeBy = pairOf(lastChange?.by_name, lastChange?.by_name_th);
    useRefetchOnOpen(target != null, membersQuery);
    const { data: departments = [] } = useDepartments();
    const { addMember, revokeMember, remove } = useAccessMutations(kind);
    // Owner tier exists for email groups (required approver) and file shares (required owner).
    const setEmailOwner = useSetEmailGroupOwner();
    const setFileShareOwner = useSetFileShareOwner();
    const setOwnerMut = kind === 'file-shares' ? setFileShareOwner : setEmailOwner;
    const [empId, setEmpId] = useState('');
    const [level, setLevel] = useState('');
    const [owner, setOwner] = useState({ ownerId: '' });
    const ownerId = owner.ownerId;
    const setOwnerId = (id: string) => setOwner({ ownerId: id });
    const [editingOwner, setEditingOwner] = useState(false);
    // The owner as the server last said; an owner edit in progress keeps the user's pick through refreshes
    const [ownerBase, setOwnerBase] = useState({ ownerId: '' });
    const liveOwner = target ? { ownerId: target.ownerEmployeeId ? String(target.ownerEmployeeId) : '' } : null;

    // Every opening starts with an empty add-member picker and the owner in display mode.
    useSeedOnce(target ? `${target.kind}:${target.id}` : null, () => {
        setMemberQuery('');
        sorted.table.onChange(null);
        setEmpId('');
        setLevel('');
        setEditingOwner(false);
        setOwner(liveOwner ?? { ownerId: '' });
        setOwnerBase(liveOwner ?? { ownerId: '' });
    });
    useFormRebase({ fresh: liveOwner, base: ownerBase, setBase: setOwnerBase, setForm: setOwner });

    const savedOwnerId = ownerBase.ownerId;
    const isDirty = empId !== '' || (editingOwner && ownerId !== savedOwnerId);
    const guardClose = useDiscardGuard(!!target && isDirty);
    const ownerLock = useSavingLock(setOwnerMut.isPending);
    const addLock = useSavingLock(addMember.isPending);

    // Commit the owner change explicitly (Save), then drop back to display mode.
    const saveOwner = async () => {
        if (!tgt) return;
        await setOwnerMut.mutateAsync({ id: tgt.id, ownerEmployeeId: ownerId ? Number(ownerId) : null });
        setEditingOwner(false);
        toast(t('access_owner_updated'), 'users');
    };

    // Removing a member is destructive — confirm (with their name) before revoking.
    const askRemove = (m: AccessMember) =>
        confirm({
            variant: 'danger',
            icon: UserMinus,
            title: t('access_revoke_confirm_title'),
            description: t('access_revoke_confirm_desc'),
            confirmText: t('access_revoke'),
            busyText: t('cd_working'),
            doneText: t('access_member_removed'),
            entity: { name: memberName(m) ?? '—' },
            action: async () => {
                if (!tgt) return;
                await revokeMember.mutateAsync({ id: tgt.id, membershipId: m.id });
                // Red with a trash icon reads as a delete; it still expires like any confirmation
                useToastStore.getState().push(t('access_member_removed'), 'error', undefined, 'trash', { duration: 4000, polite: true });
            },
        });

    // Wait for the confirm to close before closing the drawer: closing both dialogs at once breaks the next delete
    const askDeleteResource = async () => {
        if (!tgt) return;
        const ok = await confirm({
            variant: 'danger',
            entity: { name: tgt.name },
            action: () => remove.mutateAsync(tgt.id),
        });
        if (ok) {
            // Red for "deleted", but it succeeded — same 4s life as any confirmation.
            useToastStore.getState().push(t('access_resource_deleted'), 'error', undefined, 'trash', { duration: 4000, polite: true });
            onClose();
        }
    };

    const deptTag = useMemo(() => new Map(departments.map((d) => [d.id, d.tag])), [departments]);

    // Members and the owner cannot be picked in the add-member picker, so nobody is added twice
    const takenIds = useMemo(() => {
        const ids = new Set(members.map((m) => m.employee_id));
        if (tgt?.ownerEmployeeId) ids.add(tgt.ownerEmployeeId);
        return ids;
    }, [members, tgt?.ownerEmployeeId]);
    // employee_id -> employee for the members and owner on screen, so a row can show its photo + department tag.
    const { data: knownEmployees = [] } = useEmployeesByIds([
        ...members.map((m) => m.employee_id),
        tgt?.ownerEmployeeId,
        ownerId ? Number(ownerId) : null,
        empId ? Number(empId) : null,
    ]);
    const empById = useMemo(() => new Map(knownEmployees.map((e) => [e.id, e])), [knownEmployees]);
    // Resigned members/owners get a red badge — their access is likely stale.
    const isResigned = (employeeId: number | null | undefined) => employeeId != null && empById.get(employeeId)?.status === 'resigned';
    const { employees: addEmployees, pickerProps: addPickerProps, term: addTerm } = useEmployeePicker({ exclude: [...takenIds] });
    const { employees: ownerEmployees, pickerProps: ownerPickerProps } = useEmployeePicker();
    // Newest grant first ("YYYY-MM-DD HH:mm" sorts as text), then id
    const sortedMembers = useMemo(
        () =>
            [...members].sort((a, b) => {
                const byTime = (b.granted_at ?? '').localeCompare(a.granted_at ?? '');
                return byTime !== 0 ? byTime : b.id - a.id;
            }),
        [members],
    );
    const empOption = (e: EmployeeOption): SearchOption => ({
        value: String(e.id),
        label: nameOf(e),
        sub: e.code,
        tag: e.department_id != null ? (deptTag.get(e.department_id) ?? undefined) : undefined,
        search: '',
    });
    // Shown only while searching, below the people who can be added
    const takenMatches = normalizeSearch(addTerm)
        ? knownEmployees.filter((e) => takenIds.has(e.id) && matchesAllWords(employeeSearch(e), addTerm))
        : [];
    const addOpts: SearchOption[] = [
        // The last page stays up while the next loads, so it can still hold someone just added
        ...addEmployees.filter((e) => !takenIds.has(e.id)).map(empOption),
        ...takenMatches.map((e) => ({
            ...empOption(e),
            hint: t(e.id === tgt?.ownerEmployeeId ? 'access_is_owner' : 'access_is_member'),
            disabled: true,
        })),
    ];
    const ownerOpts = ownerEmployees.map(empOption);
    const addChosen = empById.get(Number(empId));
    const ownerChosen = empById.get(Number(ownerId));

    const [memberQuery, setMemberQuery] = useState('');
    const levels = LEVELS[kind];
    const meta = KIND_META[kind];
    const Icon = meta.icon;
    const isSocial = kind === 'social-platforms';
    const isEmail = kind === 'email-groups';
    const isFileShare = kind === 'file-shares';
    const tileColor = isSocial && tgt?.color ? tgt.color : meta.color;
    const seatsFull = kind === 'software' && tgt?.seats != null && !isLoading && members.length >= tgt.seats;
    // Display name of the currently-selected owner (resolved from the picked id).
    const ownerEmp = ownerId ? empById.get(Number(ownerId)) : undefined;
    const ownerName = ownerId ? (ownerEmp ? nameOf(ownerEmp) : (tgt?.owner ?? null)) : null;
    // Member name in the UI language (employee record when loaded).
    const memberName = (m: AccessMember, as: Lang = lang) => {
        const emp = empById.get(m.employee_id);
        return emp ? localName(emp, as) : m.employee;
    };

    const add = async () => {
        if (!empId || !tgt) return;
        try {
            await addMember.mutateAsync({
                id: tgt.id,
                payload: {
                    employee_id: Number(empId),
                    access_level: levels.length ? level || levels[levels.length - 1] : null,
                },
            });
        } catch (err) {
            if (!refusalReason(err)) throw err;
            useToastStore.getState().push(refusalText(err, t, 'access_add_err_'), 'error');
            return;
        }
        setEmpId('');
        setLevel('');
        toast(t('access_member_added'), 'users');
    };

    // Department tag of a member (resolved from the employee record)
    const deptOf = (m: AccessMember) => {
        const emp = empById.get(m.employee_id);
        return emp?.department_id != null ? deptTag.get(emp.department_id) : undefined;
    };
    const sorted = useRowSort(sortedMembers, {
        member: memberName,
        dept: deptOf,
        level: (m, as) => {
            const label = LEVEL_LABEL[m.access_level ?? ''];
            return label ? translate(as, label) : m.access_level;
        },
    });

    const deptChip = (m: AccessMember) => {
        const dept = deptOf(m);
        return dept ? (
            <span className="bg-accent text-muted-foreground inline-block rounded px-1.5 py-0.5 text-[10px] font-medium">{dept}</span>
        ) : (
            <span className="text-muted-foreground">—</span>
        );
    };

    const columns: Column<AccessMember>[] = [
        {
            key: 'member',
            sortable: 'asc',
            resizeMin: 170,
            minWidth: '14rem',
            header: t('access_name'),
            render: (m) => {
                const emp = empById.get(m.employee_id);
                return (
                    <div className="flex items-center gap-2.5">
                        <UserAvatar
                            name={memberName(m)}
                            photoUrl={m.photo_url ?? emp?.photo_url}
                            className="h-7 w-7 shrink-0"
                            textClassName="text-[10px]"
                        />
                        <span className="truncate text-sm font-medium">{memberName(m) ?? '—'}</span>
                        {emp?.status === 'resigned' && <StatusBadge tone="red">{t('resigned')}</StatusBadge>}
                        {emp?.code && <span className="text-muted-foreground shrink-0 text-[11px]">{emp.code}</span>}
                    </div>
                );
            },
        },
        { key: 'dept', sortable: 'asc', resizeMin: 110, width: '150px', header: t('access_department'), render: deptChip },
        ...(kind === 'file-shares'
            ? [
                  {
                      key: 'level',
                      sortable: 'asc' as const,
                      resizeMin: 110,
                      width: '170px',
                      header: t('access_access_level'),
                      render: (m: AccessMember) => <AccessBadge level={m.access_level} />,
                  },
              ]
            : []),
        ...(mayEdit
            ? [
                  {
                      key: 'actions',
                      header: '',
                      width: '64px',
                      align: 'right' as const,
                      render: (m: AccessMember) => (
                          <div className="flex justify-end">
                              <button
                                  type="button"
                                  title={t('access_revoke')}
                                  aria-label={`${t('access_revoke')} ${memberName(m) ?? ''}`.trim()}
                                  className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-brand/40 grid h-8 w-8 place-items-center rounded-md transition-colors focus-visible:ring-[3px] focus-visible:outline-hidden"
                                  onClick={() => askRemove(m)}
                              >
                                  <Trash2 className="h-4 w-4" />
                              </button>
                          </div>
                      ),
                  },
              ]
            : []),
    ];

    // Bilingual member search (name + department both have TH/EN variants).
    const memberSearch = (m: AccessMember) => {
        const emp = empById.get(m.employee_id);
        return `${m.employee ?? ''} ${emp?.name ?? ''} ${emp?.name_th ?? ''} ${emp?.code ?? ''} ${emp?.department ?? ''} ${emp?.department_th ?? ''} ${m.granted_by ?? ''}`;
    };

    return (
        <Dialog open={!!target} onOpenChange={(o) => !o && guardClose(onClose)}>
            <DialogContent className={focusDialogContentClass} onOpenAutoFocus={focusDialogOnOpen}>
                {tgt && (
                    <>
                        {/* Header — shared focus-dialog header (same as contract View/Edit) */}
                        <FocusDialogHeader
                            icon={Icon}
                            accent={tileColor}
                            image={tgt.logo ?? undefined}
                            tileSize="lg"
                            eyebrow={t(meta.eyebrow)}
                            title={tgt.name}
                            code={tgt.code ?? undefined}
                            srDescription={tgt.name}
                            headerRight={tgt.stamps && <RecordStamps withTime className="text-right" {...tgt.stamps} />}
                            subtitle={
                                tgt.detail || (tgt.metaValue && kind !== 'email-groups') ? (
                                    <>
                                        {tgt.detail && <span className="text-muted-foreground text-xs">{tgt.detail}</span>}
                                        {tgt.metaValue && kind !== 'email-groups' && (
                                            <span className="bg-accent text-muted-foreground rounded px-1.5 py-0.5 text-[10.5px] font-semibold">
                                                {tgt.metaValue}
                                            </span>
                                        )}
                                    </>
                                ) : undefined
                            }
                        />

                        {/* Owner tier — required for both: email groups (approver) + file shares (owner). Not clearable; save is blocked until one is picked. */}
                        {(isEmail || isFileShare) && (
                            <div className="border-border border-t px-6 py-4">
                                <SectionLabel>{isEmail ? t('access_owner_approver') : t('access_owner')}</SectionLabel>
                                <p className="text-muted-foreground -mt-1 mb-2.5 text-xs">{t('access_owner_hint')}</p>
                                {mayEdit ? (
                                    editingOwner ? (
                                        <div className="flex items-center gap-2">
                                            <div {...ownerLock} className={cn('flex-1', ownerLock.className)}>
                                                <SearchableSelect
                                                    value={ownerId}
                                                    onChange={setOwnerId}
                                                    options={ownerOpts}
                                                    {...ownerPickerProps}
                                                    selectedOption={ownerChosen && empOption(ownerChosen)}
                                                    placeholder={t('access_pick_employee')}
                                                    clearable={false}
                                                />
                                            </div>
                                            <SaveButton
                                                loading={setOwnerMut.isPending}
                                                disabled={!ownerId}
                                                onClick={saveOwner}
                                                className="shrink-0"
                                            />
                                        </div>
                                    ) : (
                                        <div className="border-border bg-background flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
                                            <User className="text-muted-foreground h-4 w-4 shrink-0" />
                                            <span className={cn('truncate', !ownerName && 'text-muted-foreground')}>{ownerName ?? '—'}</span>
                                            {isResigned(tgt.ownerEmployeeId) && <StatusBadge tone="red">{t('resigned')}</StatusBadge>}
                                            <span className="flex-1" />
                                            <button
                                                type="button"
                                                title={t('edit')}
                                                aria-label={t('edit')}
                                                onClick={() => setEditingOwner(true)}
                                                className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-brand/40 -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-md transition-colors focus-visible:ring-[3px] focus-visible:outline-hidden"
                                            >
                                                <Pencil className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    )
                                ) : (
                                    <div className="flex items-center gap-2 text-sm font-semibold">
                                        <User className="text-muted-foreground h-3.5 w-3.5" />
                                        {ownerName ?? '—'}
                                        {isResigned(tgt.ownerEmployeeId) && <StatusBadge tone="red">{t('resigned')}</StatusBadge>}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Members — fills the rest of the dialog */}
                        <div className="border-border flex min-h-0 flex-1 flex-col overflow-hidden border-t px-6 py-4">
                            <div className="flex items-start justify-between gap-4">
                                <SectionLabel className="shrink-0">
                                    {t('access_members')} ({fmtN(members.length)})
                                </SectionLabel>
                                {lastChange && (
                                    <div className="text-muted-foreground min-w-0 text-right text-[10.5px] leading-5">
                                        {t('access_members_updated')} {fmt.dateTime(lastChange.at)}
                                        {lastChangeBy && ` ${t('record_by')} ${lastChangeBy}`}
                                    </div>
                                )}
                            </div>
                            <div className="flex min-h-0 flex-1 flex-col">
                                <DataTable
                                    columns={columns}
                                    rows={sorted.rows}
                                    sort={sorted.table}
                                    resizeKey={`access-${kind}-members`}
                                    rowKey={(m) => m.id}
                                    searchPlaceholder={t('access_members_search')}
                                    searchable={memberSearch}
                                    fillHeight
                                    rowHeight={49}
                                    loading={isLoading}
                                    search={{ value: memberQuery, onChange: setMemberQuery }}
                                    empty={
                                        memberQuery.trim() !== ''
                                            ? {
                                                  kind: 'search',
                                                  title: t('access_empty_members_drawer_search'),
                                                  hint: t('access_empty_members_drawer_search_hint'),
                                              }
                                            : {
                                                  kind: 'empty',
                                                  title: t('access_empty_members_drawer'),
                                                  hint: mayEdit ? t('access_empty_members_drawer_hint') : null,
                                              }
                                    }
                                    actions={
                                        mayEdit && seatsFull ? (
                                            <p className="flex items-center gap-1.5 text-sm font-medium text-amber-600 dark:text-amber-400">
                                                <TriangleAlert className="h-4 w-4 shrink-0" />
                                                {t('access_seats_full')
                                                    .replace('{used}', fmtN(members.length))
                                                    .replace('{seats}', fmtN(tgt.seats ?? 0))}
                                            </p>
                                        ) : mayEdit ? (
                                            <div className="flex min-w-0 grow basis-[34rem] items-center gap-2">
                                                <label htmlFor="add-member-employee" className="text-muted-foreground shrink-0 text-sm font-medium">
                                                    {t('access_add_member')}
                                                </label>
                                                <div {...addLock} className={cn('flex min-w-0 flex-1 items-center gap-2', addLock.className)}>
                                                    <div className="min-w-0 flex-1">
                                                        <SearchableSelect
                                                            id="add-member-employee"
                                                            value={empId}
                                                            onChange={setEmpId}
                                                            options={addOpts}
                                                            {...addPickerProps}
                                                            selectedOption={addChosen && empOption(addChosen)}
                                                            placeholder={t('access_pick_employee')}
                                                            clearable
                                                        />
                                                    </div>
                                                    {levels.length > 0 && (
                                                        <Select value={level || levels[levels.length - 1]} onValueChange={setLevel}>
                                                            <SelectTrigger className="h-9 w-40 shrink-0" aria-label={t('access_access_level')}>
                                                                <SelectValue />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {levels.map((l) => (
                                                                    <SelectItem key={l} value={l}>
                                                                        <span className="flex items-center gap-1.5">
                                                                            <span className={cn('h-1.5 w-1.5 rounded-full', LEVEL_DOT[l])} />
                                                                            {LEVEL_LABEL[l] ? t(LEVEL_LABEL[l]) : l}
                                                                        </span>
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    )}
                                                </div>
                                                <SaveButton
                                                    size="sm"
                                                    className="h-9 shrink-0"
                                                    disabled={!empId}
                                                    loading={addMember.isPending}
                                                    onClick={add}
                                                >
                                                    <Plus className="h-4 w-4" /> {t('access_add')}
                                                </SaveButton>
                                            </div>
                                        ) : undefined
                                    }
                                />
                            </div>
                        </div>

                        {/* Footer: delete the resource (left), edit its details (right); hidden without either right */}
                        {(mayEdit || mayDelete) && (
                            <DialogFooterBar className="justify-start">
                                {mayDelete && (
                                    <>
                                        <Button
                                            variant="ghost"
                                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            onClick={askDeleteResource}
                                            disabled={isLoading || members.length > 0}
                                        >
                                            <Trash2 className="h-4 w-4" /> {t('delete')}
                                        </Button>
                                        {/* Backend blocks deleting a resource that still has members — explain why it's disabled. */}
                                        {members.length > 0 && (
                                            <span className="text-muted-foreground text-xs">{t('access_delete_has_members')}</span>
                                        )}
                                    </>
                                )}
                                {mayEdit && onEdit && (
                                    <Button variant="outline" className="ml-auto" onClick={() => tgt && onEdit(tgt)}>
                                        <SquarePen className="h-4 w-4" /> {t('edit')}
                                    </Button>
                                )}
                            </DialogFooterBar>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
