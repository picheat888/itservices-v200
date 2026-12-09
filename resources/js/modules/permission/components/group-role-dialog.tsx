// Add / edit a Role Group: name and role on top, "Add members" beside "Current members", saved through a centred confirm.
import { useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { SaveButton } from '@/shared/components/save-button';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { cn } from '@/shared/lib/utils';
import { SUPER_ROLE } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Lock, PencilLine, Trash2, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GroupMember, GroupRole } from '../api/permissionApi';
import { useDeleteGroup } from '../hooks/use-delete-group';
import { useBaseRoleLabel, useGroupRoleMutations, useGroupRoleOptions, useGroupRoles } from '../hooks/use-permissions';
import { countKey, findRole, groupDeleteBlockKey, isOverCeiling, removeLine, roleLabel } from '../lib/group-rules';
import { CenteredAlert } from './centered-alert';
import { GroupMemberList } from './group-member-list';
import { GroupMemberPicker } from './group-member-picker';
import { LockHint } from './group-pane';
import { RoleBar } from './role-bar';

type SaveStep = 'idle' | 'confirm' | 'saving' | 'done';

export function GroupRoleDialog({
    open,
    group: liveGroup,
    groups,
    defaultGroup,
    onClose,
    onSaved,
}: {
    open: boolean;
    /** null = a new group. */
    group: GroupRole | null;
    groups: GroupRole[];
    defaultGroup: GroupRole | null;
    onClose: () => void;
    onSaved: (saved: { name: string; members: number }) => void;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const { user, isSuper } = useAuth();
    const roles = useGroupRoleOptions();
    const baseRole = useBaseRoleLabel();
    const { create, update, refreshList } = useGroupRoleMutations();
    const deleteGroup = useDeleteGroup(defaultGroup);

    // Name and role in one state, so a refresh of the group rebases them together
    const [fields, setFields] = useState({ name: '', role: '' });
    const { name, role } = fields;
    const setName = (next: string) => setFields((f) => ({ ...f, name: next }));
    const setRole = (next: string) => setFields((f) => ({ ...f, role: next }));
    // What the form opened with, moved along by refreshes of the group
    const [base, setBase] = useState({ name: '', role: '' });
    const rolesQuery = useGroupRoles();
    const refreshRoles = useSelectRefresh(rolesQuery);
    const [added, setAdded] = useState<Map<number, GroupMember>>(new Map());
    const [removed, setRemoved] = useState<Map<number, GroupMember>>(new Map());
    const [tab, setTab] = useState<'pick' | 'members'>('members');
    const [tried, setTried] = useState(false);
    const [saveStep, setSaveStep] = useState<SaveStep>('idle');
    const lock = useSavingLock(saveStep === 'saving', saveStep === 'done');
    const [saveError, setSaveError] = useState<unknown>(null);
    const nameRef = useRef<HTMLInputElement>(null);

    // Keep the last group while the dialog plays its exit animation
    const [shown, setShown] = useState<GroupRole | null>(liveGroup);
    useEffect(() => {
        if (open) setShown(liveGroup);
    }, [open, liveGroup]);
    const group = open ? liveGroup : shown;

    // Fresh state, set while rendering, when the dialog opens or switches group; a refetch of the same group keeps it
    const session = open ? String(group?.id ?? 'new') : null;
    const [seenSession, setSeenSession] = useState<string | null>(null);
    if (session !== seenSession) {
        setSeenSession(session);
        if (session !== null) {
            const values = { name: group?.name ?? '', role: group?.role ?? '' };
            setFields(values);
            setBase(values);
            setAdded(new Map());
            setRemoved(new Map());
            setTab(group ? 'members' : 'pick');
            setTried(false);
            setSaveStep('idle');
            setSaveError(null);
        }
    }

    useFormRebase({ fresh: open && group ? { name: group.name, role: group.role ?? '' } : null, base, setBase, setForm: setFields });

    const myPermissions = new Set(user?.permissions ?? []);
    const readOnly = group !== null && group.role === SUPER_ROLE && !isSuper;
    const roleLocked = readOnly || !!group?.includes_me;
    const chosenRole = role ? findRole(roles, role) : undefined;
    const paneKey = String(group?.id ?? 'new');

    const nameChanged = group !== null && name.trim() !== base.name;
    const roleChanged = group !== null && role !== base.role;
    const changes = added.size + removed.size + (nameChanged ? 1 : 0) + (roleChanged ? 1 : 0);
    const dirty = group === null ? name.trim() !== '' || role !== '' || added.size > 0 : changes > 0;
    const memberCount = (group?.member_count ?? 0) + added.size - removed.size;

    const leavesTo = defaultGroup && defaultGroup.id !== group?.id ? defaultGroup : null;
    const leaveNote = leavesTo ? t('gr_leaves_to').replace('{name}', leavesTo.name) : t('gr_leaves_none').replace('{role}', baseRole);
    // The server refuses every add to a saved group whose role is above the caller
    const savedRole = group ? findRole(roles, group.role) : undefined;
    const groupOverCeiling = savedRole !== undefined && isOverCeiling(savedRole, isSuper, myPermissions);

    const taken = groups.some((g) => g.id !== group?.id && g.name.trim().toLowerCase() === name.trim().toLowerCase());
    const nameError = !name.trim() ? t('gr_err_name') : taken ? t('gr_err_name_taken') : null;
    // A locked role stays as saved, even when that is none
    const roleError = !role && !roleLocked ? t('gr_err_role') : null;

    const guardClose = useDiscardGuard(open && dirty && saveStep === 'idle');
    const close = () => guardClose(onClose);

    // Staging: ticking someone stages them; taking out a staged person just un-stages them
    const toggleStaged = (person: GroupMember) =>
        setAdded((prev) => {
            const next = new Map(prev);
            if (next.has(person.id)) next.delete(person.id);
            else next.set(person.id, person);
            return next;
        });
    const addMany = (people: GroupMember[]) =>
        setAdded((prev) => {
            const next = new Map(prev);
            people.forEach((p) => next.set(p.id, p));
            return next;
        });
    const removeMany = (ids: number[]) =>
        setAdded((prev) => {
            const next = new Map(prev);
            ids.forEach((id) => next.delete(id));
            return next;
        });
    const takeOut = (person: GroupMember) => {
        if (added.has(person.id)) {
            toggleStaged(person);
            return;
        }
        setRemoved((prev) => new Map(prev).set(person.id, person));
    };
    const undoTakeOut = (person: GroupMember) =>
        setRemoved((prev) => {
            const next = new Map(prev);
            next.delete(person.id);
            return next;
        });

    const openSave = () => {
        if (nameError || roleError) {
            setTried(true);
            if (nameError) nameRef.current?.focus();
            else document.getElementById('gr-role')?.focus();
            return;
        }
        setSaveError(null);
        setSaveStep('confirm');
    };

    const runSave = async () => {
        setSaveError(null);
        setSaveStep('saving');
        try {
            if (group) {
                await update.mutateAsync({
                    id: group.id,
                    payload: { name: name.trim(), role: role || null, add_ids: [...added.keys()], remove_ids: [...removed.keys()] },
                });
            } else {
                await create.mutateAsync({ name: name.trim(), role: role || null, employee_ids: [...added.keys()] });
            }
        } catch (err: unknown) {
            setSaveError(err);
            setSaveStep('confirm');
            return;
        }
        // Same beat as the Role Templates save: the check, then the saved notice
        setSaveStep('done');
        const saved = { name: name.trim(), members: memberCount };
        setTimeout(() => {
            setSaveStep('idle');
            onClose();
            onSaved(saved);
            void refreshList();
        }, 850);
    };

    const askDelete = async () => {
        if (group && (await deleteGroup(group))) onClose();
    };

    const movedIn = [...added.values()].filter((p) => p.group_id !== null).length;
    const confirmLines = [
        t('gr_confirm_group').replace('{name}', name.trim()),
        added.size > 0 &&
            (movedIn > 0
                ? t(countKey('gr_confirm_add_moved', added.size)).replace('{n}', fmtN(added.size)).replace('{m}', fmtN(movedIn))
                : t(countKey('gr_confirm_add', added.size)).replace('{n}', fmtN(added.size))),
        removed.size > 0 && removeLine(t, removed.size, fmtN(removed.size), leavesTo?.name ?? null, baseRole),
        roleChanged && chosenRole && t('gr_confirm_role').replace('{role}', roleLabel(chosenRole)),
        nameChanged && group && t('gr_confirm_rename').replace('{name}', group.name),
        group === null && added.size === 0 && t('gr_no_members'),
    ].filter((line): line is string => !!line);

    const fieldLabel = (htmlFor: string, text: string, changed: boolean) => (
        <label htmlFor={htmlFor} className={cn('text-sm font-medium', changed && 'font-semibold text-orange-700 dark:text-orange-400')}>
            {text}
        </label>
    );
    const showNameError = tried && nameError !== null;
    const showRoleError = tried && roleError !== null;
    const roleHelp = roleLocked && !readOnly ? t('perm_refusal_own_access') : !isSuper ? t('gr_role_ceiling') : null;
    const deleteBlockedKey = group ? groupDeleteBlockKey(group, defaultGroup?.id ?? null) : null;
    const deleteBlocked = deleteBlockedKey ? t(deleteBlockedKey) : null;

    return (
        <>
            <Dialog open={open} onOpenChange={(o) => !o && close()}>
                <DialogContent
                    className={focusDialogContentClass}
                    // Focus the dialog itself: a field would raise the iPad keyboard
                    onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        (e.currentTarget as HTMLElement | null)?.focus();
                    }}
                >
                    <FocusDialogHeader
                        icon={Users}
                        eyebrow={group === null ? t('gr_add') : readOnly ? t('gr_view') : t('gr_edit')}
                        title={name.trim() || group?.name || t('gr_new_title')}
                    />

                    {readOnly && (
                        <div className="border-border flex items-center gap-2 border-t bg-amber-50 px-6 py-2.5 text-[13px] text-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
                            <Lock className="h-4 w-4 shrink-0" aria-hidden />
                            {t('gr_admin_protected')}
                        </div>
                    )}

                    {/* Name and role */}
                    <div {...lock} className={cn('border-border grid gap-4 border-t px-6 py-4 md:grid-cols-2', lock.className)}>
                        <div className="grid content-start gap-1.5">
                            {fieldLabel('gr-name', t('gr_name'), nameChanged)}
                            <Input
                                ref={nameRef}
                                id="gr-name"
                                name="group-name"
                                autoComplete="off"
                                value={name}
                                readOnly={readOnly}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={t('gr_name_ph')}
                                aria-invalid={showNameError || undefined}
                                aria-describedby={showNameError ? 'gr-name-error' : undefined}
                                className={cn(showNameError && 'border-destructive')}
                            />
                            {showNameError && (
                                <p id="gr-name-error" className="text-destructive text-xs">
                                    {nameError}
                                </p>
                            )}
                        </div>
                        <div className="grid content-start gap-1.5">
                            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                                {fieldLabel('gr-role', t('gr_role'), roleChanged)}
                                <span id="gr-role-help" className="text-muted-foreground text-xs">
                                    {roleHelp ?? (chosenRole ? t('gr_role_help').replace('{role}', roleLabel(chosenRole)) : t('gr_role_help_none'))}
                                </span>
                            </div>
                            <div className={cn(showRoleError && '[&_[role=combobox]]:border-destructive')}>
                                <SearchableSelect
                                    id="gr-role"
                                    value={role}
                                    onChange={setRole}
                                    disabled={roleLocked}
                                    refresh={refreshRoles}
                                    flagRemoved
                                    aria-invalid={showRoleError || undefined}
                                    aria-describedby={showRoleError ? 'gr-role-help gr-role-error' : 'gr-role-help'}
                                    placeholder={t('select_placeholder')}
                                    options={roles.map((r) => ({
                                        value: r.key,
                                        label: roleLabel(r),
                                        search: roleLabel(r),
                                        icon: <RoleBar color={r.color} />,
                                        disabled: r.key !== role && isOverCeiling(r, isSuper, myPermissions),
                                    }))}
                                />
                            </div>
                            {showRoleError && (
                                <p id="gr-role-error" className="text-destructive text-xs">
                                    {roleError}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Narrow screens show one pane at a time */}
                    {!readOnly && (
                        <div className="border-border flex gap-1 border-t px-4 lg:hidden" role="group" aria-label={t('gr_pane_switch')}>
                            {(['pick', 'members'] as const).map((id) => (
                                <button
                                    key={id}
                                    type="button"
                                    aria-pressed={tab === id}
                                    onClick={() => setTab(id)}
                                    className={cn(
                                        '-mb-px border-b-2 px-3 py-2.5 text-sm font-medium',
                                        tab === id ? 'border-brand text-foreground' : 'text-muted-foreground border-transparent',
                                    )}
                                >
                                    {id === 'pick' ? t('gr_pick_title') : `${t('gr_members_title')} (${fmtN(memberCount)})`}
                                </button>
                            ))}
                        </div>
                    )}

                    <div {...lock} className={cn('border-border grid min-h-0 flex-1 border-t', !readOnly && 'lg:grid-cols-2', lock.className)}>
                        {!readOnly && (
                            <div className={cn('border-border min-h-0 flex-col lg:flex lg:border-r', tab === 'pick' ? 'flex' : 'hidden')}>
                                <GroupMemberPicker
                                    key={paneKey}
                                    groupId={group?.id ?? null}
                                    groupOverCeiling={groupOverCeiling}
                                    added={added}
                                    onToggle={toggleStaged}
                                    onAddMany={addMany}
                                    onRemoveMany={removeMany}
                                />
                            </div>
                        )}
                        <div className={cn('min-h-0 flex-col lg:flex', readOnly || tab === 'members' ? 'flex' : 'hidden')}>
                            <GroupMemberList
                                key={paneKey}
                                groupId={group?.id ?? null}
                                memberCount={memberCount}
                                added={added}
                                removed={removed}
                                onRemove={takeOut}
                                onUndo={undoTakeOut}
                                leaveNote={leaveNote}
                                readOnly={readOnly}
                            />
                        </div>
                    </div>

                    <DialogFooterBar>
                        {group !== null && !readOnly && (
                            <span className="mr-auto flex items-center gap-1">
                                <Button
                                    variant="ghost"
                                    onClick={() => void askDelete()}
                                    disabled={deleteBlocked !== null}
                                    aria-describedby={deleteBlocked ? 'gr-delete-blocked' : undefined}
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                >
                                    <Trash2 className="h-4 w-4" />
                                    {t('gr_delete')}
                                </Button>
                                {deleteBlocked && (
                                    <>
                                        <span id="gr-delete-blocked" className="sr-only">
                                            {deleteBlocked}
                                        </span>
                                        <LockHint text={deleteBlocked} />
                                    </>
                                )}
                            </span>
                        )}
                        {!readOnly && (
                            <span
                                role="status"
                                aria-live="polite"
                                className={cn(
                                    'text-muted-foreground mr-2 flex items-center gap-1.5 text-xs',
                                    changes === 0 && 'invisible',
                                    group === null && 'mr-auto',
                                )}
                            >
                                <span className="h-2 w-2 rounded-full bg-orange-600 dark:bg-orange-400" aria-hidden />
                                {t('perm_ui_unsaved')} <b className="text-foreground font-semibold tabular-nums">{fmtN(changes)}</b>
                            </span>
                        )}
                        <Button variant="outline" onClick={close}>
                            {readOnly ? t('close') : t('cancel')}
                        </Button>
                        {!readOnly && (
                            <Button onClick={openSave} disabled={group !== null && changes === 0}>
                                {t('save')}
                            </Button>
                        )}
                    </DialogFooterBar>
                </DialogContent>
            </Dialog>

            <CenteredAlert
                open={saveStep !== 'idle'}
                icon={PencilLine}
                title={group === null ? t('gr_confirm_create_title') : t('perm_confirm_title')}
                busy={saveStep === 'saving' || saveStep === 'done'}
                error={saveError}
                onClose={() => setSaveStep('idle')}
                actions={
                    <>
                        <Button variant="outline" className="w-full" disabled={saveStep !== 'confirm'} onClick={() => setSaveStep('idle')}>
                            {t('cancel')}
                        </Button>
                        <SaveButton
                            className="w-full font-semibold disabled:opacity-100"
                            loading={saveStep === 'saving'}
                            success={saveStep === 'done'}
                            disabled={saveStep !== 'confirm'}
                            onClick={() => void runSave()}
                        >
                            {t('save')}
                        </SaveButton>
                    </>
                }
            >
                {confirmLines.map((line) => (
                    <span key={line} className="block">
                        {line}
                    </span>
                ))}
            </CenteredAlert>
        </>
    );
}
