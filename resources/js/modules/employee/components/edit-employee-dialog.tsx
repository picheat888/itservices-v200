import { useT } from '@/lang';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { Field, FormErrorBanner } from '@/shared/components/field';
import { SaveButton } from '@/shared/components/save-button';
import { SearchableSelect, type SearchOption } from '@/shared/components/searchable-select';
import { SectionLabel } from '@/shared/components/section-label';
import { StatusBadge } from '@/shared/components/status-badge';
import { UserAvatar } from '@/shared/components/user-avatar';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { localName } from '@/shared/lib/local-name';
import { cn, focusFirstError } from '@/shared/lib/utils';
import type { Employee, EmployeeOption } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirmEdit } from '@/shared/ui/confirm-dialog';
import { DateInput } from '@/shared/ui/date-input';
import { Dialog, DialogContent, DialogFooterBar, largeDialogContentClass, LockedFields } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { useUiStore } from '@/stores/ui';
import { AlertTriangle, ArrowRight, Briefcase, Check, SquarePen, Upload, User, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDepartments } from '../hooks/use-departments';
import { useEmployeePicker, useEmployeesByIds } from '../hooks/use-employee-pickers';
import { useEmployeeMutations } from '../hooks/use-employees';
import { usePositions } from '../hooks/use-positions';
import { useSections } from '../hooks/use-sections';
import { EMPLOYEE_CODE_ERROR, employeeCodeProblem, trimEmployeeCode } from '../lib/employee-code';
import { MANAGER_REFUSAL_KEY, managerHasLeft, managerRefusal } from '../lib/manager-refusal';
import { EmployeeCodeInput } from './employee-code-input';
import { PhotoCropDialog } from './photo-crop-dialog';

const empty = {
    firstName: '',
    lastName: '',
    firstNameTh: '',
    lastNameTh: '',
    email: '',
    phone: '',
    code: '',
    departmentId: '',
    sectionId: '',
    positionId: '',
    managerId: '',
    joinedAt: '',
};

// The form's values for an employee
const toForm = (e: Employee) => ({
    firstName: e.first_name ?? '',
    lastName: e.last_name ?? '',
    firstNameTh: e.first_name_th ?? '',
    lastNameTh: e.last_name_th ?? '',
    email: e.email ?? '',
    phone: e.phone ?? '',
    code: e.code ?? '',
    departmentId: e.department_id ? String(e.department_id) : '',
    sectionId: e.section_id ? String(e.section_id) : '',
    positionId: e.position_id ? String(e.position_id) : '',
    managerId: e.manager_id ? String(e.manager_id) : '',
    joinedAt: e.joined_at ?? '',
});

/** Centered "focus dialog" for editing an existing employee's profile and org assignment. */
export function EditEmployeeDialog({
    open,
    onClose,
    onSaved,
    employee,
    fresh = null,
}: {
    open: boolean;
    onClose: () => void;
    /** Called instead of onClose once the edit is saved. */
    onSaved?: () => void;
    employee: Employee | null;
    /** The live copy of `employee`; fields the user has not touched follow it. */
    fresh?: Employee | null;
}) {
    const fmt = useDateFormat();
    const t = useT();
    const confirmEdit = useConfirmEdit();
    const lang = useUiStore((s) => s.lang);
    const departmentsQuery = useDepartments();
    const positionsQuery = usePositions();
    const refreshDepartments = useSelectRefresh(departmentsQuery);
    const refreshPositions = useSelectRefresh(positionsQuery);
    const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
    const positions = useMemo(() => positionsQuery.data ?? [], [positionsQuery.data]);
    const { employees, pickerProps: managerPickerProps } = useEmployeePicker({
        match: 'position',
        status: 'active',
        exclude: employee ? [employee.id] : undefined,
    });
    const { update } = useEmployeeMutations();

    const [form, setForm] = useState(empty);
    // What the form opened with, moved along by refreshes of the employee; the dirty check and the org-change list read it
    const [base, setBase] = useState(empty);
    const sectionsQuery = useSections(form.departmentId ? Number(form.departmentId) : null);
    const refreshSections = useSelectRefresh(sectionsQuery);
    const sections = useMemo(() => sectionsQuery.data ?? [], [sectionsQuery.data]);
    // Name of a chosen section taken out because the department moved elsewhere, kept from the list it was picked from
    const [sectionGone, setSectionGone] = useState<string | null>(null);
    const sectionNames = useRef(new Map<string, string>());
    useEffect(() => {
        for (const s of sections) sectionNames.current.set(String(s.id), localName(s, lang));
    }, [sections, lang]);
    useFormRebase({
        fresh: open && employee && fresh && fresh.id === employee.id ? toForm(fresh) : null,
        base,
        setBase,
        setForm,
        links: [{ child: 'sectionId', parent: 'departmentId', empty: '' }],
        onDrop: (drops) => {
            const drop = drops.find((d) => d.child === 'sectionId');
            if (drop) setSectionGone(sectionNames.current.get(String(drop.value)) ?? null);
        },
    });
    const [photo, setPhoto] = useState<File | null>(null);
    const [cropSrc, setCropSrc] = useState<string | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    // Banner for a save that failed as a whole
    const [formError, setFormError] = useState('');
    const [formErrorCount, setFormErrorCount] = useState(0);
    // Set when the server rejects the chosen manager because it would form a reporting-tree loop.
    const [managerLoop, setManagerLoop] = useState(false);
    // Set when org fields (position/dept/manager) changed — shows inline confirm panel before saving.
    const [orgConfirm, setOrgConfirm] = useState(false);
    // Brief success state after a save — shows "✓ Saved" before the dialog closes.
    const [saved, setSaved] = useState(false);
    const lock = useSavingLock(update.isPending, saved && open);
    const orgHeadingRef = useRef<HTMLDivElement>(null);
    const saveButtonRef = useRef<HTMLButtonElement>(null);

    // Retain the last employee so the header chip and status survive the close animation
    const [shown, setShown] = useState(employee);
    useEffect(() => {
        if (employee) setShown(employee);
    }, [employee]);

    // The org-confirm panel replaces the focused Save button, so focus moves to its heading
    useEffect(() => {
        if (orgConfirm) orgHeadingRef.current?.focus();
    }, [orgConfirm]);

    useEffect(() => {
        if (!open) {
            setManagerLoop(false);
            setOrgConfirm(false);
            return;
        }
        setPhoto(null);
        setCropSrc(null);
        setPhotoError(null);
        setErrors({});
        setFormError('');
        setManagerLoop(false);
        setOrgConfirm(false);
        setSaved(false);
        setSectionGone(null);
        if (employee) {
            const next = toForm(fresh && fresh.id === employee.id ? fresh : employee);
            setForm(next);
            setBase(next);
        } else {
            setForm(empty);
            setBase(empty);
        }
        // Keyed on employee?.id so incidental re-renders keep transient state
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, employee?.id]);

    const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo) : (employee?.photo_url ?? null)), [photo, employee]);
    useEffect(
        () => () => {
            if (photo && photoUrl) URL.revokeObjectURL(photoUrl);
        },
        [photo, photoUrl],
    );

    /** Update one field and drop its validation error — editing counts as fixing it. */
    const set = <K extends keyof typeof empty>(k: K, v: (typeof empty)[K]) => {
        setForm((f) => ({ ...f, [k]: v }));
        setErrors((prev) => {
            if (!(k in prev)) return prev;
            const next = { ...prev };
            delete next[k];
            return next;
        });
    };

    /** The code field flags what the server would refuse as soon as it is typed or pasted. */
    const setCode = (v: string) => {
        set('code', v);
        const problem = employeeCodeProblem(v, base.code);
        if (problem) setErrors((prev) => ({ ...prev, code: t(EMPLOYEE_CODE_ERROR[problem]) }));
    };

    /** When department changes, clear the section so stale options don't persist. */
    const setDepartment = (v: string) => {
        setForm((f) => ({ ...f, departmentId: v, sectionId: '' }));
        setSectionGone(null);
        setErrors((prev) => {
            if (!('departmentId' in prev)) return prev;
            const next = { ...prev };
            delete next.departmentId;
            return next;
        });
    };

    // Manager candidates come from the picker search (the edited employee is excluded server-side).
    const managerOption = (e: EmployeeOption): SearchOption => ({
        value: String(e.id),
        label: localName(e, lang),
        hint: e.position ?? undefined,
        avatar: e.photo_url,
        sub: e.status === 'resigned' ? `${e.code} ${t('emp_manager_left')}` : e.code,
        search: '',
    });
    const managerOptions = employees.map(managerOption);
    const { data: knownManagers = [] } = useEmployeesByIds([form.managerId ? Number(form.managerId) : null, employee?.manager_id]);
    const chosenManager = knownManagers.find((e) => String(e.id) === form.managerId);
    const chosenManagerOption = chosenManager ? managerOption(chosenManager) : undefined;
    const managerLeftError = managerHasLeft(chosenManager, employee?.status) ? t('emp_err_manager_resigned') : undefined;

    /** Human label for a position id, or "(none)" when unset. */
    const positionLabel = (id: string) => positions.find((p) => String(p.id) === id)?.title ?? t('emp_org_change_none');
    /** Human label for a department id (language-aware), or "(none)" when unset. */
    const departmentLabel = (id: string) => {
        const d = departments.find((x) => String(x.id) === id);
        return d ? localName(d, lang) : t('emp_org_change_none');
    };
    /** Human label for a manager id (employee name), or "(none)" when unset. */
    const managerLabel = (id: string) => {
        const m = knownManagers.find((e) => String(e.id) === id);
        return m ? localName(m, lang) : t('emp_org_change_none');
    };

    // Org assignment the form started from (moved along by refreshes), diffed against the form
    const origPositionId = base.positionId;
    const origDepartmentId = base.departmentId;
    const origManagerId = base.managerId;

    // The position/department/manager moves to confirm — computed each render.
    const orgChanges = employee
        ? [
              origPositionId !== form.positionId && {
                  label: t('emp_org_change_position'),
                  from: positionLabel(origPositionId),
                  to: positionLabel(form.positionId),
              },
              origDepartmentId !== form.departmentId && {
                  label: t('emp_org_change_department'),
                  from: departmentLabel(origDepartmentId),
                  to: departmentLabel(form.departmentId),
              },
              origManagerId !== form.managerId && {
                  label: t('emp_org_change_manager'),
                  from: managerLabel(origManagerId),
                  to: managerLabel(form.managerId),
              },
          ].filter(Boolean as unknown as <T>(x: T | false) => x is T)
        : [];

    // Dirty when any field differs from the snapshot, or a new photo was picked.
    const isDirty = useMemo(() => photo != null || JSON.stringify(form) !== JSON.stringify(base), [form, base, photo]);
    const guardClose = useDiscardGuard(open && isDirty && !saved);

    // A "special position" skips both the Department and Report-to requirements.
    const posIsSpecial = positions.find((p) => String(p.id) === form.positionId)?.allow_special_position ?? false;

    /** Validates every field in one pass; both columns are on screen together. */
    const validate = () => {
        const e: Record<string, string> = {};
        if (!form.firstName.trim()) e.firstName = t('emp_err_first');
        if (!form.lastName.trim()) e.lastName = t('emp_err_last');
        // ASCII-only practical pattern — rejects unicode (สมชาย@…), double @, and spaces up front.
        if (form.email && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(form.email)) e.email = t('emp_err_email');
        // Optional; free-form ("ext. 1305") but must carry a number
        if (form.phone.trim() && form.phone.replace(/\D/g, '').length < 3) e.phone = t('emp_err_phone');
        if (!form.departmentId && !posIsSpecial) e.departmentId = t('emp_err_dept');
        if (!form.sectionId && !posIsSpecial) e.sectionId = t('emp_err_section');
        if (!form.positionId) e.positionId = t('emp_err_pos');
        if (!form.managerId && !posIsSpecial) e.managerId = t('emp_err_manager');
        else if (managerLeftError) e.managerId = managerLeftError;
        if (!form.joinedAt) e.joinedAt = t('emp_err_start');
        else if (employee?.last_day && form.joinedAt >= employee.last_day)
            e.joinedAt = t('emp_err_start_after_last_day').replace('{date}', fmt.date(employee.last_day));
        const codeProblem = employeeCodeProblem(form.code, base.code);
        if (codeProblem) e.code = t(EMPLOYEE_CODE_ERROR[codeProblem]);
        setErrors(e);
        if (Object.keys(e).length) focusFirstError(e);
        return Object.keys(e).length === 0;
    };

    /**
     * Save gate. If org fields changed, pause and show the inline confirm panel;
     * otherwise commit the update immediately.
     */
    const submit = async () => {
        if (update.isPending || saved) return;
        setFormError('');
        if (!validate()) return;
        if (orgChanges.length > 0) {
            setOrgConfirm(true);
            return;
        }
        if (employee && isDirty && !(await confirmEdit({ name: localName(employee, lang), sub: employee.code }))) return;
        await persist();
    };

    /** Builds the payload and commits the update mutation. */
    const persist = async () => {
        if (!employee) return;
        const payload = {
            first_name: form.firstName.trim(),
            last_name: form.lastName.trim(),
            first_name_th: form.firstNameTh.trim() || null,
            last_name_th: form.lastNameTh.trim() || null,
            code: trimEmployeeCode(form.code) || undefined,
            department_id: form.departmentId ? Number(form.departmentId) : null,
            section_id: form.sectionId ? Number(form.sectionId) : null,
            position_id: form.positionId ? Number(form.positionId) : null,
            manager_id: form.managerId ? Number(form.managerId) : null,
            email: form.email || null,
            phone: form.phone || null,
            joined_at: form.joinedAt || null,
            photo: photo ?? null,
        };
        try {
            await update.mutateAsync({ id: employee.id, payload });
            setOrgConfirm(false);
            // Show "✓ Saved" briefly, then close.
            setSaved(true);
            window.setTimeout(onSaved ?? onClose, 1200);
        } catch (err) {
            // A manager loop opens its panel; other field errors land under their inputs
            const fieldErrors = (err as { response?: { data?: { errors?: Record<string, string[]> } } })?.response?.data?.errors;
            setOrgConfirm(false);
            const refusal = managerRefusal(fieldErrors?.manager_id?.[0]);
            if (refusal === 'loop') {
                setManagerLoop(true);
                focusFirstError({ managerId: t('emp_manager_loop_title') });
                return;
            }
            setFormError(t('emp_save_failed'));
            setFormErrorCount((n) => n + 1);
            if (fieldErrors) {
                const mapped: Record<string, string> = {};
                for (const [key, msgs] of Object.entries(fieldErrors)) {
                    if (key === 'photo') {
                        setPhotoError(msgs[0] ?? t('emp_save_failed'));
                        continue;
                    }
                    mapped[key.replace(/_(\w)/g, (_m, c: string) => c.toUpperCase())] = msgs[0] ?? '';
                }
                if (refusal) mapped.managerId = t(MANAGER_REFUSAL_KEY[refusal]);
                setErrors((prev) => ({ ...prev, ...mapped }));
                focusFirstError(mapped);
            }
        }
    };

    const onPhoto = (file?: File) => {
        setPhotoError(null);
        if (!file) return;
        if (!['image/png', 'image/jpeg'].includes(file.type)) {
            setPhotoError(t('emp_photo_err_type'));
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            setPhotoError(t('emp_photo_err_size'));
            return;
        }
        setCropSrc(URL.createObjectURL(file));
    };

    const status = shown?.status;

    // ── Shared field blocks ──────────────────────────────────────────────────

    const photoBlock = (
        <div className="flex items-center gap-4">
            <UserAvatar
                name={`${form.firstName} ${form.lastName}`}
                photoUrl={photoUrl}
                className="h-16 w-16"
                textClassName="text-lg"
                fallbackIcon={<User className="h-6 w-6" />}
            />
            <div className="min-w-0">
                <label className="border-input bg-background hover:bg-accent focus-within:ring-brand/40 focus-within:border-brand inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium focus-within:ring-[3px]">
                    <Upload className="h-4 w-4" aria-hidden />
                    {/* "Change" whenever a photo is on screen */}
                    {photoUrl ? t('emp_photo_change') : t('emp_photo')}
                    <input
                        name="photo"
                        type="file"
                        accept="image/png,image/jpeg"
                        className="sr-only"
                        onChange={(e) => {
                            onPhoto(e.target.files?.[0]);
                            e.target.value = '';
                        }}
                    />
                </label>
                {photo && (
                    <button type="button" onClick={() => setPhoto(null)} className="text-destructive ml-2 text-sm hover:underline">
                        {t('cancel')}
                    </button>
                )}
                {photoError ? (
                    <p role="alert" className="text-destructive mt-2 text-xs">
                        {photoError}
                    </p>
                ) : (
                    <p className="text-muted-foreground mt-2 text-xs">{t('emp_photo_help')}</p>
                )}
            </div>
        </div>
    );

    // Autofill off everywhere: this form records another person, not the operator
    const nameFields = (
        <>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Field label={t('emp_first_name')} required name="firstName" error={errors.firstName}>
                    <Input
                        value={form.firstName}
                        onChange={(e) => set('firstName', e.target.value)}
                        placeholder={t('emp_first_name_ph')}
                        autoComplete="off"
                    />
                </Field>
                <Field label={t('emp_last_name')} required name="lastName" error={errors.lastName}>
                    <Input
                        value={form.lastName}
                        onChange={(e) => set('lastName', e.target.value)}
                        placeholder={t('emp_last_name_ph')}
                        autoComplete="off"
                    />
                </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Field label={t('emp_first_name_th')} name="firstNameTh" error={errors.firstNameTh}>
                    <Input
                        value={form.firstNameTh}
                        onChange={(e) => set('firstNameTh', e.target.value)}
                        placeholder={t('emp_first_name_th_ph')}
                        autoComplete="off"
                    />
                </Field>
                <Field label={t('emp_last_name_th')} name="lastNameTh" error={errors.lastNameTh}>
                    <Input
                        value={form.lastNameTh}
                        onChange={(e) => set('lastNameTh', e.target.value)}
                        placeholder={t('emp_last_name_th_ph')}
                        autoComplete="off"
                    />
                </Field>
            </div>
        </>
    );

    const contactFields = (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Field label={t('emp_email')} name="email" error={errors.email}>
                <Input
                    type="email"
                    inputMode="email"
                    value={form.email}
                    onChange={(e) => set('email', e.target.value)}
                    placeholder={t('emp_email_ph')}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                />
            </Field>
            <Field label={t('emp_phone')} name="phone" error={errors.phone}>
                <Input
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={(e) => set('phone', e.target.value)}
                    placeholder={t('emp_phone_ph')}
                    autoComplete="off"
                />
            </Field>
        </div>
    );

    const departmentField = (
        <Field label={t('department')} required={!posIsSpecial} name="departmentId" error={errors.departmentId}>
            <SearchableSelect
                value={form.departmentId}
                refresh={refreshDepartments}
                flagRemoved
                onChange={setDepartment}
                placeholder={t('department_ph')}
                options={departments.map((d) => ({
                    value: String(d.id),
                    label: localName(d, lang),
                    search: `${d.name} ${d.name_th ?? ''}`,
                }))}
            />
        </Field>
    );

    const sectionField = (
        <Field label={t('emp_section')} required={!posIsSpecial} name="sectionId" error={errors.sectionId}>
            <SearchableSelect
                value={form.sectionId}
                refresh={refreshSections}
                note={
                    sectionGone && !form.sectionId
                        ? t('emp_section_gone').replace('{department}', departmentLabel(form.departmentId)).replace('{section}', sectionGone)
                        : null
                }
                onChange={(v) => {
                    set('sectionId', v);
                    setSectionGone(null);
                }}
                placeholder={t('emp_section_ph')}
                options={
                    form.departmentId
                        ? sections.map((s) => ({
                              value: String(s.id),
                              label: localName(s, lang),
                              search: `${s.name} ${s.name_th ?? ''}`,
                          }))
                        : []
                }
                clearable
            />
        </Field>
    );

    const positionField = (
        <Field label={t('position')} required name="positionId" error={errors.positionId}>
            <SearchableSelect
                value={form.positionId}
                refresh={refreshPositions}
                flagRemoved
                onChange={(v) => set('positionId', v)}
                placeholder={t('position_ph')}
                options={positions.map((p) => ({
                    value: String(p.id),
                    label: p.title,
                    search: `${p.title} ${p.code}`,
                }))}
            />
        </Field>
    );

    const managerField = (
        <Field
            label={t('emp_manager')}
            help={t('emp_manager_help')}
            required={!posIsSpecial}
            name="managerId"
            error={errors.managerId ?? managerLeftError}
        >
            <SearchableSelect
                value={form.managerId}
                onChange={(v) => set('managerId', v)}
                placeholder={t('emp_manager_ph')}
                options={managerOptions}
                {...managerPickerProps}
                selectedOption={chosenManagerOption}
                clearable
                maxRows={4}
            />
        </Field>
    );

    const joinedField = (
        <Field label={t('emp_start_date')} required name="joinedAt" error={errors.joinedAt}>
            <DateInput value={form.joinedAt} onChange={(v) => set('joinedAt', v)} />
        </Field>
    );

    const codeField = (
        <Field label={t('emp_employee_id')} help={t('emp_id_help')} name="code" error={errors.code}>
            <EmployeeCodeInput value={form.code} onValueChange={setCode} />
        </Field>
    );

    // Always mounted (imageSrc toggles) so the crop dialog can animate closed.
    const cropDialog = (
        <PhotoCropDialog
            imageSrc={cropSrc}
            onConfirm={(cropped) => {
                setPhoto(cropped);
                if (cropSrc) URL.revokeObjectURL(cropSrc);
                setCropSrc(null);
            }}
            onCancel={() => {
                if (cropSrc) URL.revokeObjectURL(cropSrc);
                setCropSrc(null);
            }}
        />
    );

    return (
        <>
            <Dialog
                open={open}
                onOpenChange={(o) => {
                    if (!o) {
                        guardClose(() => {
                            setOrgConfirm(false);
                            onClose();
                        });
                    }
                }}
            >
                <DialogContent
                    className={largeDialogContentClass}
                    onKeyDown={(e) => {
                        // Enter submits, except on controls with their own Enter handling
                        const tag = (e.target as HTMLElement).tagName;
                        if (e.key !== 'Enter' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT' || tag === 'OPTION') return;
                        e.preventDefault();
                        void submit();
                    }}
                >
                    {/* Nested Radix dialog: portals out and becomes the active layer */}
                    {cropDialog}

                    <FocusDialogHeader
                        icon={SquarePen}
                        eyebrow={t('emp_v_edit_title')}
                        title={`${form.firstName} ${form.lastName}`.trim() || (shown?.name ?? '')}
                        code={shown?.code}
                        srDescription={t('edit_employee')}
                        headerRight={
                            status && (
                                <StatusBadge tone={status === 'resigned' ? 'red' : 'green'} className="shrink-0">
                                    {status === 'resigned' ? t('resigned') : t('active')}
                                </StatusBadge>
                            )
                        }
                    />

                    {/* Org-change confirm panel (inline, not a stacked dialog) */}
                    {orgConfirm && (
                        <>
                            <div className="flex flex-1 flex-col gap-4 overflow-y-auto border-t px-6 py-5">
                                <div className="flex items-start gap-3.5">
                                    <span className="bg-brand/15 text-brand grid h-10 w-10 shrink-0 place-items-center rounded-lg">
                                        <Briefcase className="h-5 w-5" />
                                    </span>
                                    <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                                        <div ref={orgHeadingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
                                            {t('emp_org_change_title')}
                                        </div>
                                        <div className="text-muted-foreground text-sm leading-relaxed">{t('emp_org_change_desc')}</div>
                                    </div>
                                </div>
                                <div className="space-y-2.5">
                                    {orgChanges.map((c) => (
                                        <div key={c.label} className="border-border rounded-lg border p-3">
                                            <div className="text-muted-foreground mb-1.5 text-xs font-semibold tracking-wide uppercase">
                                                {c.label}
                                            </div>
                                            <div className="flex items-center gap-2 text-sm">
                                                <span className="text-muted-foreground min-w-0 flex-1 truncate line-through">{c.from}</span>
                                                <ArrowRight className="text-brand h-4 w-4 shrink-0" />
                                                <span className="text-foreground min-w-0 flex-1 truncate font-medium">{c.to}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <DialogFooterBar>
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        setOrgConfirm(false);
                                        window.setTimeout(() => saveButtonRef.current?.focus(), 0);
                                    }}
                                    disabled={update.isPending}
                                >
                                    {t('cancel')}
                                </Button>
                                <SaveButton onClick={persist} loading={update.isPending}>
                                    <Check className="h-4 w-4" />
                                    {t('emp_org_confirm')}
                                </SaveButton>
                            </DialogFooterBar>
                        </>
                    )}

                    {!orgConfirm && (
                        <>
                            {/* Two columns: left = who the person is, right = where they sit in the org. */}
                            <div
                                className={cn(
                                    'grid flex-1 grid-cols-1 content-start gap-x-10 gap-y-6 overflow-y-auto border-t px-6 py-6 sm:grid-cols-2',
                                    lock.className,
                                )}
                            >
                                <LockedFields lock={lock}>
                                    <FormErrorBanner message={formError} shakeKey={formErrorCount} className="sm:col-span-2" />

                                    {/* Manager-loop alert (inline, not a stacked dialog) */}
                                    {managerLoop && (
                                        <div
                                            role="alert"
                                            className="flex items-start gap-2.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-800 sm:col-span-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                                        >
                                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                            <div className="flex-1">
                                                <div className="text-sm font-semibold">{t('emp_manager_loop_title')}</div>
                                                <div className="mt-0.5 text-xs leading-relaxed">{t('emp_manager_loop_body')}</div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setManagerLoop(false)}
                                                aria-label={t('emp_understood')}
                                                className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded hover:bg-amber-100 dark:hover:bg-amber-900/40"
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    )}

                                    {/* LEFT: personal info */}
                                    <section>
                                        <SectionLabel>{t('emp_personal_info')}</SectionLabel>
                                        <div className="flex flex-col gap-3.5">
                                            {photoBlock}
                                            {/* The code is the person's identifier, so it opens the block. */}
                                            {codeField}
                                            {nameFields}
                                            {contactFields}
                                        </div>
                                    </section>

                                    {/* RIGHT: employment */}
                                    <section>
                                        <SectionLabel>{t('emp_v_employment')}</SectionLabel>
                                        <div className="flex flex-col gap-3.5">
                                            {departmentField}
                                            {sectionField}
                                            {positionField}
                                            {managerField}
                                            {joinedField}
                                        </div>
                                    </section>
                                </LockedFields>
                            </div>

                            {/* ── Footer ── */}
                            <DialogFooterBar className="flex-wrap">
                                <Button variant="outline" onClick={() => guardClose(onClose)}>
                                    {t('cancel')}
                                </Button>
                                <SaveButton
                                    ref={saveButtonRef}
                                    onClick={submit}
                                    loading={update.isPending}
                                    success={saved}
                                    disabled={saved || !isDirty}
                                />
                            </DialogFooterBar>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
