import { useT } from '@/lang';
import { assetApi, AssetStatusBadge } from '@/modules/asset';
import { useCurrency, useVendors } from '@/modules/settings';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { EmptyState } from '@/shared/components/empty-state';
import { Field, FormErrorBanner } from '@/shared/components/field';
import { FileDropZone, formatFileSize } from '@/shared/components/file-drop-zone';
import { InfoPopover } from '@/shared/components/info-popover';
import { MoneyInput } from '@/shared/components/money-input';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useDebouncedSearch } from '@/shared/hooks/use-debounced-search';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { FRESH_LIST } from '@/shared/lib/freshness';
import { isServerFailure } from '@/shared/lib/http-errors';
import { localName } from '@/shared/lib/local-name';
import { toMoneyText } from '@/shared/lib/money';
import { reasonWords } from '@/shared/lib/reason-words';
import { searchLabel } from '@/shared/lib/search-words';
import { sortByName } from '@/shared/lib/table-sort';
import { cn, focusFirstError } from '@/shared/lib/utils';
import { type AssetStatus, type BillingCycle, type Contract, type ContractAttachment, type ContractType, type Vendor } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { ChoiceCard } from '@/shared/ui/choice-card';
import { useConfirmEdit } from '@/shared/ui/confirm-dialog';
import { DateInput } from '@/shared/ui/date-input';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass, LockedFields } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { useUiStore } from '@/stores/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Cog, FileText, Info, Laptop, Loader2, Lock, Package, Search, Wifi, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useContractMutations } from '../hooks/use-contracts';
import { contractTotalEstimate } from '../lib/estimate';

const MAX_FILES = 5;
const MAX_SIZE = 25 * 1024 * 1024; // 25MB

const TYPE_META: { value: ContractType; icon: typeof FileText; labelKey: string; subKey: string }[] = [
    { value: 'software', icon: FileText, labelKey: 'contract_type_software', subKey: 'contract_type_software_sub' },
    { value: 'hardware', icon: Laptop, labelKey: 'contract_type_hardware', subKey: 'contract_type_hardware_sub' },
    { value: 'service', icon: Cog, labelKey: 'contract_type_service', subKey: 'contract_type_service_sub' },
    { value: 'connectivity', icon: Wifi, labelKey: 'contract_type_connectivity', subKey: 'contract_type_connectivity_sub' },
    { value: 'other', icon: Package, labelKey: 'contract_type_other', subKey: 'contract_type_other_sub' },
];

const REMINDER_DAYS = [150, 120, 90, 60, 45, 30, 7] as const;
type ReminderKey = 'notify_150' | 'notify_120' | 'notify_90' | 'notify_60' | 'notify_45' | 'notify_30' | 'notify_7';

const LAST_STEP = 5;
/** Required fields owned by each step — used to validate on "Next" and to jump to the first error on Save. */
const STEP_FIELDS: string[][] = [
    [], // 0 · type (always valid — has a default)
    ['code', 'details', 'vendor_id', 'name'], // 1 · contract info
    ['start_date', 'end_date', 'value'], // 2 · term & value
    ['notify'], // 3 · reminders
    [], // 4 · link assets (optional)
    [], // 5 · review
];
/** Maps an error field back to the step that owns it, so Save can jump there. */
const FIELD_STEP: Record<string, number> = {
    code: 1,
    details: 1,
    vendor_id: 1,
    name: 1,
    start_date: 2,
    end_date: 2,
    value: 2,
    total_value: 2,
    notify: 3,
};

type FormState = {
    code: string;
    type: ContractType;
    vendor_id: string;
    details: string;
    name: string;
    start_date: string;
    end_date: string;
    value: string;
    total_value: string;
    billing_cycle: BillingCycle;
    notify_150: boolean;
    notify_120: boolean;
    notify_90: boolean;
    notify_60: boolean;
    notify_45: boolean;
    notify_30: boolean;
    notify_7: boolean;
    notes: string;
    /** Asset links — only ever populated for hardware contracts (the only type that can hold assets). */
    asset_ids: number[];
};

const EMPTY: FormState = {
    code: '',
    type: 'software',
    vendor_id: '',
    details: '',
    name: '',
    start_date: '',
    end_date: '',
    value: '',
    total_value: '',
    billing_cycle: 'yearly',
    notify_150: false,
    notify_120: false,
    notify_90: false,
    notify_60: false,
    notify_45: false,
    notify_30: false,
    notify_7: false,
    notes: '',
    asset_ids: [],
};

// The form's values for a contract
const toForm = (c: Contract): FormState => ({
    code: c.code,
    type: c.type,
    vendor_id: c.vendor_id ? String(c.vendor_id) : '',
    details: c.details ?? '',
    name: c.name,
    start_date: c.start,
    end_date: c.end,
    value: toMoneyText(c.value),
    total_value: toMoneyText(c.total_value),
    billing_cycle: c.billing_cycle,
    notify_150: c.notify_150,
    notify_120: c.notify_120,
    notify_90: c.notify_90,
    notify_60: c.notify_60,
    notify_45: c.notify_45,
    notify_30: c.notify_30,
    notify_7: c.notify_7,
    notes: c.notes ?? '',
    asset_ids: c.linked_assets?.map((a) => a.id) ?? [],
});

/** Multi-step focus dialog that creates or edits a contract: type, details, term and value, reminders, linked assets, review. */
export function ContractFormDrawer({
    open,
    editing,
    fresh = null,
    onClose,
    onCreated,
    onSaved,
}: {
    open: boolean;
    editing: Contract | null;
    /** The live copy of `editing`; fields the user has not touched follow it. */
    fresh?: Contract | null;
    onClose: () => void;
    /** Called after a new contract is successfully saved — receives the created contract. */
    onCreated?: (contract: Contract) => void;
    /** Called instead of onClose once an edit is saved. */
    onSaved?: (contract: Contract) => void;
}) {
    const fmt = useDateFormat();
    const t = useT();
    const fmtN = useNumberFormat();
    const confirmEdit = useConfirmEdit();
    const lang = useUiStore((s) => s.lang);
    const { symbol, format } = useCurrency();
    const { create, update, uploadAttachments, deleteAttachment } = useContractMutations();
    const vendorsQuery = useVendors();
    const refreshVendors = useSelectRefresh(vendorsQuery);
    const vendors = useMemo(() => vendorsQuery.data ?? [], [vendorsQuery.data]);
    const [form, setForm] = useState<FormState>(EMPTY);
    const [base, setBase] = useState<FormState>(EMPTY);
    // Kept through the exit animation so the header doesn't flip to "New contract" while closing
    const [lastEditing, setLastEditing] = useState<Contract | null>(editing);
    useEffect(() => {
        if (open) setLastEditing(editing);
    }, [open, editing]);
    const shownEditing = open ? editing : lastEditing;
    const [step, setStep] = useState(0);

    // Reference total the admin can check against or click to fill; the saved total is what they type
    const totalValueEstimate = contractTotalEstimate(Number(form.value), form.start_date, form.end_date, form.billing_cycle);

    // Attachments: saved files (with pending removals) and picked files not yet uploaded; Save applies both
    const [existing, setExisting] = useState<ContractAttachment[]>([]);
    const [removedIds, setRemovedIds] = useState<number[]>([]);
    const [pending, setPending] = useState<File[]>([]);
    const [fileErr, setFileErr] = useState('');
    // A server error with no field of its own
    const [formError, setFormError] = useState('');
    const [formErrorCount, setFormErrorCount] = useState(0);
    // A new contract saved by an earlier attempt whose files then failed: the retry updates it
    const [savedId, setSavedId] = useState<number | null>(null);
    // Attachment removals already applied, so a retry does not delete them twice
    const removedDone = useRef(new Set<number>());

    const vendorOptions = useMemo(() => {
        // Value is the vendor id; only the label follows the language
        return sortByName(vendors as Vendor[], (v) => localName(v, lang), lang).map((v) => ({
            value: String(v.id),
            label: localName(v, lang),
            search: `${v.name} ${v.name_th ?? ''}`,
        }));
    }, [vendors, lang]);
    const [err, setErr] = useState<Record<string, string>>({});
    const [saveState, setSaveState] = useState<'idle' | 'done'>('idle');

    // Hydrate the form once per contract it opens on, from the live copy when it is already here
    const live = editing && fresh && fresh.id === editing.id ? fresh : null;
    const seeded = useSeedOnce(open ? (editing?.id ?? 'new') : null, () => {
        setErr({});
        setSaveState('idle');
        setStep(0);
        setAssetSearch('');
        setAssetPaging({ query: '', page: 1 });
        setExisting(editing?.attachments ?? []);
        setRemovedIds([]);
        setPending([]);
        setFileErr('');
        setFormError('');
        setSavedId(null);
        removedDone.current = new Set();
        const next = editing ? toForm(live ?? editing) : EMPTY;
        setForm(next);
        setBase(next);
    });
    // Ticked assets stay the user's; the other fields follow the server while untouched
    useFormRebase({ fresh: live && seeded ? toForm(live) : null, base, setBase, setForm, skip: ['asset_ids'] });

    /** Update one field and drop its validation error — editing counts as fixing it.
     *  Error keys match field names, except the notify_* checkboxes which share 'notify'. */
    const upd = <K extends keyof FormState>(k: K, v: FormState[K]) => {
        setForm((f) => ({ ...f, [k]: v }));
        const errKey = k.startsWith('notify_') ? 'notify' : k;
        setErr((prev) => {
            if (!(errKey in prev)) return prev;
            const next = { ...prev };
            delete next[errKey];
            return next;
        });
    };

    // Only hardware contracts can hold assets — the whole "link assets" step keys off this.
    const isHardware = form.type === 'hardware';

    // Linked-assets picker (hardware only), searched and paged on the server; ticks live in form.asset_ids
    const [assetSearch, setAssetSearch] = useState('');
    const assetQueryText = useDebouncedSearch(assetSearch);
    // The page belongs to the search it was turned on, so a new search starts on page 1 in the same request
    const [assetPaging, setAssetPaging] = useState({ query: '', page: 1 });
    const assetPage = assetPaging.query === assetQueryText ? assetPaging.page : 1;
    const setAssetPage = (next: (page: number) => number) => setAssetPaging({ query: assetQueryText, page: next(assetPage) });
    const linkableQuery = useQuery({
        queryKey: ['assets-linkable', editing?.id ?? 'new', assetQueryText, assetPage],
        queryFn: () => assetApi.linkable({ contract_id: editing?.id, search: assetQueryText || undefined, page: assetPage }),
        enabled: open && isHardware,
        placeholderData: keepPreviousData,
        ...FRESH_LIST,
    });
    const { isLoading: assetsLoading } = linkableQuery;
    useRefetchOnOpen(open, linkableQuery);
    const filteredAssets = linkableQuery.data?.data ?? [];
    const assetMeta = linkableQuery.data?.meta;
    const toggleAsset = (id: number) =>
        setForm((f) => ({ ...f, asset_ids: f.asset_ids.includes(id) ? f.asset_ids.filter((x) => x !== id) : [...f.asset_ids, id] }));

    const visibleExisting = existing.filter((a) => !removedIds.includes(a.id));
    const atMax = visibleExisting.length + pending.length >= MAX_FILES;

    // Validate picked files client-side (PDF only, ≤25MB, within the count cap).
    const onPickFiles = (list: FileList | File[] | null) => {
        if (!list) return;
        setFileErr('');
        let slots = MAX_FILES - visibleExisting.length - pending.length;
        const accepted: File[] = [];
        for (const f of Array.from(list)) {
            const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                setFileErr(t('attachment_pdf_only'));
                continue;
            }
            if (f.size > MAX_SIZE) {
                setFileErr(t('attachment_too_big'));
                continue;
            }
            if (slots <= 0) {
                setFileErr(t('attachment_max'));
                break;
            }
            accepted.push(f);
            slots--;
        }
        if (accepted.length) setPending((p) => [...p, ...accepted]);
    };

    /** Collect every validation error across the whole form (used on Save). */
    const buildErrors = (): Record<string, string> => {
        const e: Record<string, string> = {};
        const required = t('contract_err_required');
        if (!form.code.trim()) e.code = required;
        if (!form.vendor_id) e.vendor_id = required;
        if (!form.details.trim()) e.details = required;
        if (!form.name.trim()) e.name = required;
        if (!form.start_date) e.start_date = required;
        if (!form.end_date) e.end_date = required;
        if (!form.value.trim()) e.value = required;
        if (!editing && !form.total_value.trim()) e.total_value = required;
        if (form.start_date && form.end_date && form.end_date < form.start_date) {
            e.end_date = t('contract_err_end_before_start');
        }
        if (!REMINDER_DAYS.some((d) => form[`notify_${d}` as ReminderKey])) {
            e.notify = t('contract_err_notify_required');
        }
        return e;
    };

    // Back is always allowed; forward (also from the stepper) must pass every step in between
    const goToStep = (target: number) => {
        const clamped = Math.max(0, Math.min(target, LAST_STEP));
        if (clamped <= step) {
            setErr({});
            setStep(clamped);
            return;
        }
        const all = buildErrors();
        for (let s = step; s < clamped; s++) {
            const bad = STEP_FIELDS[s].filter((f) => all[f]);
            if (bad.length) {
                const found = Object.fromEntries(bad.map((f) => [f, all[f]]));
                setErr(found);
                setStep(s);
                focusFirstError(found);
                return;
            }
        }
        setErr({});
        setStep(clamped);
    };
    const goNext = () => goToStep(step + 1);
    const goBack = () => goToStep(step - 1);

    const submit = async () => {
        // Full validation on save — jump to the earliest step that still has an error.
        const e = buildErrors();
        if (Object.keys(e).length) {
            setErr(e);
            const firstStep = Math.min(...Object.keys(e).map((f) => FIELD_STEP[f] ?? 1));
            setStep(firstStep);
            focusFirstError(Object.fromEntries(Object.entries(e).filter(([f]) => (FIELD_STEP[f] ?? 1) === firstStep)));
            return;
        }
        setErr({});
        if (editing && isDirty && !(await confirmEdit({ name: editing.name, sub: editing.code }))) return;

        const payload = {
            code: form.code.trim(),
            type: form.type,
            vendor_id: Number(form.vendor_id),
            details: form.details.trim(),
            name: form.name.trim(),
            start_date: form.start_date,
            end_date: form.end_date,
            value: Number(form.value),
            total_value: form.total_value ? Number(form.total_value) : null,
            billing_cycle: form.billing_cycle,
            notify_150: form.notify_150,
            notify_120: form.notify_120,
            notify_90: form.notify_90,
            notify_60: form.notify_60,
            notify_45: form.notify_45,
            notify_30: form.notify_30,
            notify_7: form.notify_7,
            notes: form.notes.trim() || null,
            // Hardware links its selection; every other type clears links (sends []).
            asset_ids: isHardware ? form.asset_ids : [],
        };

        setFormError('');
        let savingFiles = false;
        try {
            // Persist the contract first so a new one has an id to attach files to.
            const targetId = editing?.id ?? savedId;
            const saved = targetId ? await update.mutateAsync({ id: targetId, payload }) : await create.mutateAsync(payload);
            const id = targetId ?? saved.id;
            if (!editing) setSavedId(id);
            savingFiles = true;

            for (const attachmentId of removedIds) {
                if (removedDone.current.has(attachmentId)) continue;
                await deleteAttachment.mutateAsync({ id, attachmentId });
                removedDone.current.add(attachmentId);
            }
            if (pending.length) {
                await uploadAttachments.mutateAsync({ id, files: pending });
                setPending([]);
            }

            setSaveState('done');
            if (!editing) onCreated?.(saved as Contract);
            setTimeout(() => {
                setSaveState('idle');
                if (editing && onSaved) onSaved(saved as Contract);
                else onClose();
            }, 700);
        } catch (e) {
            const data = (e as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
            // Field errors go under their field, on the step that owns it
            const fieldErrors: Record<string, string> = {};
            let fileError = '';
            for (const [key, messages] of Object.entries(data?.errors ?? {})) {
                const field = key.startsWith('notify_') ? 'notify' : key;
                if (key.startsWith('files')) fileError ||= messages[0];
                else if (field in FIELD_STEP) fieldErrors[field] ??= messages[0];
            }
            if (Object.keys(fieldErrors).length) {
                const firstStep = Math.min(...Object.keys(fieldErrors).map((field) => FIELD_STEP[field]));
                setErr(fieldErrors);
                setStep(firstStep);
                focusFirstError(Object.fromEntries(Object.entries(fieldErrors).filter(([field]) => FIELD_STEP[field] === firstStep)));
                return;
            }
            // A 5xx's own text is the server's ("Server Error"): the form keeps its words, the toast carries the reference
            const serverText = isServerFailure(e) ? undefined : data?.message;
            if (fileError || savingFiles) {
                // Attachments live on the contract-info step
                setFileErr(fileError || reasonWords(e, t, 'contract_refusal_') || serverText || t('attachment_upload_failed'));
                setStep(1);
                return;
            }
            setFormError(reasonWords(e, t, 'contract_refusal_') || serverText || t('contract_save_failed'));
            setFormErrorCount((n) => n + 1);
        }
    };

    const saving = create.isPending || update.isPending || uploadAttachments.isPending || deleteAttachment.isPending;
    const lock = useSavingLock(saving, saveState === 'done', { scrollsInside: true });
    // Asset links compare as a set — unticking then re-ticking only reorders them.
    const comparable = (f: FormState) => JSON.stringify({ ...f, asset_ids: [...f.asset_ids].sort((a, b) => a - b) });
    const isDirty = comparable(form) !== comparable(base) || removedIds.length > 0 || pending.length > 0;
    const guardClose = useDiscardGuard(open && isDirty && saveState !== 'done');
    // Mirrors ContractService::assertKeepsRetiredAssets — the server refuses the switch too.
    const typeLocked = editing?.type === 'hardware' && (editing.linked_assets ?? []).some((a) => a.status === 'writeoff');

    // Step labels (lang keys) for the horizontal stepper.
    const steps = [
        'contract_label_type',
        'contract_step_details',
        'contract_section_term',
        'contract_step_reminders',
        'contract_step_link_assets',
        'contract_label_review',
    ];

    const TypeIcon = TYPE_META.find((m) => m.value === form.type)?.icon ?? FileText;
    const selectedNotify = REMINDER_DAYS.filter((d) => form[`notify_${d}` as ReminderKey]);
    const attachmentCount = visibleExisting.length + pending.length;

    return (
        <Dialog open={open} onOpenChange={(o) => !o && guardClose(onClose)}>
            <DialogContent className={focusDialogContentClass}>
                {/* Header */}
                <FocusDialogHeader
                    icon={TypeIcon}
                    eyebrow={shownEditing ? t('contract_form_edit') : t('contract_form_new')}
                    title={shownEditing ? t('contract_form_edit') : t('new_contract')}
                    code={shownEditing ? shownEditing.code : undefined}
                    srDescription={t('contract_register_sub')}
                />

                {/* Horizontal stepper */}
                <div className="border-border/60 flex items-start border-b px-6 pb-4">
                    {steps.map((s, i) => {
                        const active = i === step;
                        const done = i < step;
                        return (
                            <button
                                key={i}
                                type="button"
                                onClick={() => goToStep(i)}
                                aria-current={active ? 'step' : undefined}
                                className="relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center"
                            >
                                {i < steps.length - 1 && (
                                    <span
                                        aria-hidden
                                        className={cn(
                                            'absolute top-[13px] right-[calc(-50%+17px)] left-[calc(50%+17px)] h-0.5 rounded-full',
                                            done ? 'bg-brand' : 'bg-border',
                                        )}
                                    />
                                )}
                                <span
                                    className={cn(
                                        'bg-background z-[1] flex h-[26px] w-[26px] items-center justify-center rounded-full border-[1.5px] text-xs font-bold transition-colors',
                                        active && 'border-brand bg-brand text-brand-foreground',
                                        done && 'border-brand/40 bg-brand/10 text-brand-ink',
                                        !active && !done && 'border-input text-muted-foreground',
                                    )}
                                >
                                    {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                                </span>
                                <span
                                    className={cn(
                                        'text-[11.5px] leading-tight font-semibold transition-colors',
                                        active ? 'text-brand' : done ? 'text-foreground' : 'text-muted-foreground',
                                    )}
                                >
                                    {t(s)}
                                    {done && <span className="sr-only">{t('done')}</span>}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Body — only this scrolls */}
                <div className={cn('flex-1 overflow-y-auto px-6 py-7', lock.className)}>
                    <LockedFields lock={lock}>
                        <FormErrorBanner message={formError} shakeKey={formErrorCount} className="mx-auto mb-4 w-full max-w-[820px]" />
                        <div key={step} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
                            {/* ── Step 1 · Type ───────────────────────────── */}
                            {step === 0 && (
                                <div className="mx-auto w-full max-w-[820px]">
                                    <p className="text-brand mb-1 text-xs font-bold tracking-wide uppercase">
                                        {t('contract_step_n').replace('{n}', '1')}
                                    </p>
                                    <h2 className="text-xl font-extrabold tracking-tight">{t('contract_type')}</h2>
                                    <p className="text-muted-foreground mt-1 mb-6 text-sm">{t('contract_step_type_sub')}</p>
                                    {/* A hardware contract with assets already back (returned or written off) stays hardware */}
                                    {typeLocked && (
                                        <p className="text-muted-foreground -mt-3 mb-4 flex items-center gap-1.5 text-xs">
                                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                            {t('contract_type_locked')}
                                        </p>
                                    )}
                                    <div className="grid grid-cols-5 gap-3">
                                        {TYPE_META.map((tp) => {
                                            const Icon = tp.icon;
                                            const sel = form.type === tp.value;
                                            return (
                                                <ChoiceCard
                                                    key={tp.value}
                                                    selected={sel}
                                                    disabled={typeLocked && tp.value !== 'hardware'}
                                                    onClick={() => {
                                                        upd('type', tp.value);
                                                        // Only hardware contracts can hold assets — drop any selection on other types.
                                                        if (tp.value !== 'hardware') setForm((f) => ({ ...f, asset_ids: [] }));
                                                    }}
                                                    className={cn(
                                                        'flex flex-col items-center gap-2.5 rounded-xl p-5 text-center disabled:cursor-not-allowed disabled:opacity-50',
                                                        sel && 'text-brand-ink',
                                                    )}
                                                >
                                                    <Icon className="h-6 w-6" />
                                                    <span className="text-[13px] leading-tight font-semibold">
                                                        {t(tp.labelKey)}
                                                        <span className="text-muted-foreground mt-0.5 block text-[11px] font-medium">
                                                            {t(tp.subKey)}
                                                        </span>
                                                    </span>
                                                </ChoiceCard>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* ── Step 2 · Contract info (+ attachments) ───── */}
                            {step === 1 && (
                                <div className="mx-auto w-full max-w-[860px] space-y-6">
                                    <StepHead num={2} title={t('contract_step_details_title')} sub={t('contract_step_details_sub')} />

                                    <div className="grid grid-cols-2 gap-6">
                                        {/* Left — contract info */}
                                        <div className="space-y-5">
                                            <Field label={t('contract_code')} help={t('contract_code_hint')} required error={err.code} name="code">
                                                <Input
                                                    value={form.code}
                                                    onChange={(e) => upd('code', e.target.value)}
                                                    placeholder="CT-2026-001"
                                                    autoComplete="off"
                                                    autoCorrect="off"
                                                    autoCapitalize="none"
                                                    spellCheck={false}
                                                />
                                            </Field>

                                            <Field label={t('contract_details')} required error={err.details} name="details">
                                                <Input
                                                    value={form.details}
                                                    onChange={(e) => upd('details', e.target.value)}
                                                    placeholder={t('contract_details_ph')}
                                                    autoComplete="off"
                                                />
                                            </Field>

                                            <Field label={t('contract_vendor')} required error={err.vendor_id} name="vendor_id">
                                                <SearchableSelect
                                                    value={form.vendor_id}
                                                    onChange={(v) => upd('vendor_id', v)}
                                                    options={vendorOptions}
                                                    refresh={refreshVendors}
                                                    flagRemoved
                                                    placeholder={t('contract_vendor_ph')}
                                                />
                                            </Field>

                                            <Field label={t('contract_name')} required error={err.name} name="name">
                                                <Input
                                                    value={form.name}
                                                    onChange={(e) => upd('name', e.target.value)}
                                                    placeholder={t('contract_name_ph')}
                                                    autoComplete="off"
                                                />
                                            </Field>

                                            <Field label={t('contract_notes')}>
                                                <Textarea
                                                    value={form.notes}
                                                    onChange={(e) => upd('notes', e.target.value)}
                                                    rows={3}
                                                    placeholder={t('contract_notes_ph')}
                                                />
                                            </Field>
                                        </div>

                                        {/* Right — attachments */}
                                        <Field label={t('contract_attachments')}>
                                            <div className="space-y-2">
                                                {visibleExisting.map((a) => (
                                                    <div
                                                        key={`e-${a.id}`}
                                                        className="border-border flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                                                    >
                                                        <FileText className="text-muted-foreground h-4 w-4 shrink-0" />
                                                        <a
                                                            href={a.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="hover:text-brand min-w-0 flex-1 truncate hover:underline"
                                                        >
                                                            {a.name}
                                                        </a>
                                                        <span className="text-muted-foreground shrink-0 text-xs">{formatFileSize(a.size)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setRemovedIds((r) => [...r, a.id])}
                                                            aria-label={`${t('delete')} ${a.name}`}
                                                            className="text-muted-foreground hover:bg-accent hover:text-destructive shrink-0 rounded-md p-1"
                                                        >
                                                            <X className="h-4 w-4" />
                                                        </button>
                                                    </div>
                                                ))}

                                                {pending.map((f, i) => (
                                                    <div
                                                        key={`p-${i}`}
                                                        className="border-brand/30 bg-brand/5 flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                                                    >
                                                        <FileText className="text-brand h-4 w-4 shrink-0" />
                                                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                                                        <span className="bg-brand/10 text-brand-ink shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium">
                                                            {t('attachment_new')}
                                                        </span>
                                                        <span className="text-muted-foreground shrink-0 text-xs">{formatFileSize(f.size)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setPending((p) => p.filter((_, j) => j !== i))}
                                                            aria-label={`${t('delete')} ${f.name}`}
                                                            className="text-muted-foreground hover:bg-accent hover:text-destructive shrink-0 rounded-md p-1"
                                                        >
                                                            <X className="h-4 w-4" />
                                                        </button>
                                                    </div>
                                                ))}

                                                {!atMax && (
                                                    <FileDropZone
                                                        accept={['pdf']}
                                                        hint={t('attachment_hint')}
                                                        compact={visibleExisting.length + pending.length > 0}
                                                        onPick={onPickFiles}
                                                    />
                                                )}

                                                {fileErr && (
                                                    <p role="alert" className="text-destructive text-xs">
                                                        {fileErr}
                                                    </p>
                                                )}
                                            </div>
                                        </Field>
                                    </div>
                                </div>
                            )}

                            {/* ── Step 3 · Term & value ───────────────────── */}
                            {step === 2 && (
                                <div className="mx-auto w-full max-w-[560px] space-y-5">
                                    <StepHead num={3} title={t('contract_step_term_title')} sub={t('contract_step_term_sub')} />

                                    <div className="grid grid-cols-2 gap-4">
                                        <Field label={t('contract_start')} required error={err.start_date} name="start_date">
                                            <DateInput value={form.start_date} onChange={(v) => upd('start_date', v)} />
                                        </Field>
                                        <Field label={t('contract_end')} required error={err.end_date} name="end_date">
                                            <DateInput value={form.end_date} onChange={(v) => upd('end_date', v)} />
                                        </Field>
                                    </div>

                                    <div className="grid grid-cols-2 gap-4">
                                        <Field label={`${t('contract_value_per_cycle')} (${symbol})`} required error={err.value} name="value">
                                            <MoneyInput value={form.value} onValueChange={(v) => upd('value', v)} />
                                        </Field>
                                        <Field label={t('contract_billing')}>
                                            <SearchableSelect
                                                value={form.billing_cycle}
                                                onChange={(v) => upd('billing_cycle', v as BillingCycle)}
                                                options={[
                                                    { value: 'monthly', label: t('contract_billing_monthly'), search: t('contract_billing_monthly') },
                                                    {
                                                        value: 'quarterly',
                                                        label: t('contract_billing_quarterly'),
                                                        search: t('contract_billing_quarterly'),
                                                    },
                                                    { value: 'yearly', label: t('contract_billing_yearly'), search: t('contract_billing_yearly') },
                                                ]}
                                            />
                                        </Field>
                                    </div>
                                    <Field
                                        label={`${t('contract_total_value')} (${symbol})`}
                                        required={!editing}
                                        error={err.total_value}
                                        name="total_value"
                                    >
                                        {(control) => (
                                            <>
                                                <MoneyInput {...control} value={form.total_value} onValueChange={(v) => upd('total_value', v)} />
                                                {totalValueEstimate != null && (
                                                    <button
                                                        type="button"
                                                        onClick={() => upd('total_value', toMoneyText(totalValueEstimate))}
                                                        className="text-muted-foreground hover:text-brand mt-1 text-xs transition-colors"
                                                    >
                                                        {t('contract_estimate')} ≈{' '}
                                                        <span className="text-foreground font-semibold">{format(totalValueEstimate)}</span>
                                                        <span className="ml-3 underline-offset-2 hover:underline">{t('contract_estimate_use')}</span>
                                                    </button>
                                                )}
                                            </>
                                        )}
                                    </Field>
                                </div>
                            )}

                            {/* ── Step 4 · Reminders ──────────────────────── */}
                            {step === 3 && (
                                <div className="mx-auto w-full max-w-[560px] space-y-5">
                                    <StepHead num={4} title={t('contract_step_reminders_title')} sub={t('contract_step_reminders_sub')} />
                                    <Field label={t('contract_notify')} required error={err.notify} name="notify">
                                        <div role="group" aria-label={t('contract_notify')} className="flex flex-wrap gap-2">
                                            {REMINDER_DAYS.map((d) => {
                                                const key = `notify_${d}` as ReminderKey;
                                                const on = form[key];
                                                return (
                                                    <button
                                                        type="button"
                                                        key={d}
                                                        onClick={() => upd(key, !on)}
                                                        aria-pressed={on}
                                                        className={cn(
                                                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                                            on
                                                                ? 'border-brand bg-brand/10 text-brand-ink'
                                                                : 'border-border text-muted-foreground hover:bg-accent',
                                                        )}
                                                    >
                                                        {t('contract_days_many').replace('{n}', fmtN(d))}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </Field>
                                </div>
                            )}

                            {/* ── Step 5 · Link assets ────────────────────── */}
                            {step === 4 && (
                                <div className="mx-auto w-full max-w-[560px] space-y-5">
                                    <StepHead num={5} title={t('contract_step_link_assets')} sub={t('contract_step_link_assets_sub')} />

                                    {!isHardware ? (
                                        <div className="border-input bg-muted/40 text-muted-foreground flex items-center justify-center gap-2 rounded-md border border-dashed px-4 py-3 text-sm">
                                            <Info className="h-4 w-4 shrink-0" />
                                            {t('contract_link_assets_hardware_only')}
                                        </div>
                                    ) : (
                                        <Field label={t('contract_link_assets')} help={t('contract_link_assets_sub')}>
                                            <div className="border-border overflow-hidden rounded-md border">
                                                <div className="border-border relative border-b">
                                                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
                                                    <Input
                                                        value={assetSearch}
                                                        onChange={(e) => setAssetSearch(e.target.value)}
                                                        placeholder={t('contract_link_assets_search_ph')}
                                                        aria-label={searchLabel(t('contract_link_assets_search_ph'))}
                                                        autoComplete="off"
                                                        spellCheck={false}
                                                        className="border-0 pl-9 text-ellipsis focus-visible:ring-inset"
                                                    />
                                                </div>
                                                <div className="max-h-72 overflow-auto">
                                                    {assetsLoading ? (
                                                        <div className="text-muted-foreground px-3 py-4 text-center text-sm">
                                                            {t('contract_link_assets_loading')}
                                                        </div>
                                                    ) : filteredAssets.length === 0 ? (
                                                        <EmptyState
                                                            kind={assetSearch.trim() ? 'search' : 'pick'}
                                                            title={t(
                                                                assetSearch.trim()
                                                                    ? 'contract_empty_form_link_assets_search'
                                                                    : 'contract_empty_form_link_assets',
                                                            )}
                                                            hint={t(
                                                                assetSearch.trim()
                                                                    ? 'contract_empty_form_link_assets_search_hint'
                                                                    : 'contract_empty_form_link_assets_hint',
                                                            )}
                                                            className="min-h-0 py-4"
                                                        />
                                                    ) : (
                                                        filteredAssets.map((a) => {
                                                            const checked = form.asset_ids.includes(a.id);
                                                            // A written-off asset on this contract stays linked: the server refuses to unlink it
                                                            const locked = checked && a.status === 'writeoff';
                                                            return (
                                                                <div
                                                                    key={a.id}
                                                                    className="border-border/60 hover:bg-accent/40 flex items-center border-b last:border-0 has-[:disabled]:hover:bg-transparent"
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleAsset(a.id)}
                                                                        role="checkbox"
                                                                        aria-checked={checked}
                                                                        disabled={locked}
                                                                        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60"
                                                                    >
                                                                        <span
                                                                            className={cn(
                                                                                'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                                                                                checked
                                                                                    ? 'border-brand bg-brand text-brand-foreground'
                                                                                    : 'border-input',
                                                                            )}
                                                                        >
                                                                            {checked && <Check className="h-3 w-3" />}
                                                                        </span>
                                                                        <span className="text-xs">{a.asset_code}</span>
                                                                        <span className="min-w-0 flex-1 truncate text-sm">{localName(a, lang)}</span>
                                                                        {locked && (
                                                                            <span className="text-muted-foreground shrink-0 text-xs">
                                                                                {t('contract_link_asset_on_contract')}
                                                                            </span>
                                                                        )}
                                                                        <AssetStatusBadge status={a.status as AssetStatus} t={t} />
                                                                    </button>
                                                                    {/* Beside the row, not around it, so the checkbox keeps its own name and state */}
                                                                    {locked && (
                                                                        <InfoPopover
                                                                            openOnFocus
                                                                            label={t('contract_link_asset_locked')}
                                                                            content={t('contract_link_asset_locked')}
                                                                            className="text-muted-foreground relative mr-3 inline-flex rounded-full before:absolute before:-inset-1.5 before:content-['']"
                                                                        >
                                                                            <Lock className="h-3.5 w-3.5" aria-hidden />
                                                                        </InfoPopover>
                                                                    )}
                                                                </div>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                                <div className="border-border text-muted-foreground flex items-center gap-3 border-t px-3 py-1.5 text-xs">
                                                    <span className="mr-auto">
                                                        {t('contract_link_assets_selected').replace('{n}', fmtN(form.asset_ids.length))}
                                                    </span>
                                                    {/* Same range and arrows as the shared DataTable pager */}
                                                    {assetMeta && assetMeta.last_page > 1 && (
                                                        <>
                                                            <span>
                                                                {fmtN((assetMeta.current_page - 1) * assetMeta.per_page + 1)}–
                                                                {fmtN(Math.min(assetMeta.current_page * assetMeta.per_page, assetMeta.total))}{' '}
                                                                {t('cmn_of')} {fmtN(assetMeta.total)}
                                                            </span>
                                                            <div className="flex items-center gap-1">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setAssetPage((p) => Math.max(1, p - 1))}
                                                                    disabled={assetMeta.current_page <= 1}
                                                                    aria-label={t('page_prev')}
                                                                    className="press-icon touch-hit border-border hover:bg-accent focus-visible:ring-ring relative flex h-7 w-7 items-center justify-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                                                                >
                                                                    <ChevronLeft aria-hidden className="h-4 w-4" />
                                                                </button>
                                                                <span className="text-foreground px-1 font-medium">
                                                                    {fmtN(assetMeta.current_page)} / {fmtN(assetMeta.last_page)}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setAssetPage((p) => Math.min(assetMeta.last_page, p + 1))}
                                                                    disabled={assetMeta.current_page >= assetMeta.last_page}
                                                                    aria-label={t('page_next')}
                                                                    className="press-icon touch-hit border-border hover:bg-accent focus-visible:ring-ring relative flex h-7 w-7 items-center justify-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
                                                                >
                                                                    <ChevronRight aria-hidden className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </Field>
                                    )}
                                </div>
                            )}

                            {/* ── Step 6 · Review ─────────────────────────── */}
                            {step === 5 && (
                                <div className="mx-auto w-full max-w-[640px] space-y-5">
                                    <StepHead num={6} title={t('contract_step_review_title')} sub={t('contract_step_review_sub')} />

                                    <div className="border-border overflow-hidden rounded-xl border">
                                        <div className="border-border/60 grid grid-cols-2 gap-5 border-b px-4 py-3.5">
                                            <div>
                                                <div className="text-muted-foreground mb-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                                                    {t('contract_review_code')}
                                                </div>
                                                <div className="text-sm font-bold">{form.code || '—'}</div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-muted-foreground mb-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                                                    {t('contract_review_name')}
                                                </div>
                                                <div className="text-sm font-semibold">{form.name || form.details || '—'}</div>
                                            </div>
                                        </div>
                                        <ReviewRow k={t('contract_label_type')} v={t(TYPE_META.find((m) => m.value === form.type)!.labelKey)} />
                                        <ReviewRow k={t('contract_vendor')} v={vendorOptions.find((o) => o.value === form.vendor_id)?.label || '—'} />
                                        <ReviewRow
                                            k={t('contract_review_term')}
                                            v={form.start_date && form.end_date ? `${fmt.date(form.start_date)} – ${fmt.date(form.end_date)}` : '—'}
                                        />
                                        <ReviewRow
                                            k={t('contract_value_per_cycle')}
                                            v={`${format(Number(form.value) || 0)} (${t(`contract_billing_${form.billing_cycle}`)})`}
                                        />
                                        {form.total_value && <ReviewRow k={t('contract_total_value')} v={format(Number(form.total_value) || 0)} />}
                                        <ReviewRow
                                            k={t('contract_notify')}
                                            v={selectedNotify.length ? t('contract_days_many').replace('{n}', selectedNotify.join(', ')) : '—'}
                                        />
                                        {isHardware && (
                                            <ReviewRow
                                                k={t('contract_link_assets')}
                                                v={t('contract_review_assets_linked').replace('{n}', fmtN(form.asset_ids.length))}
                                            />
                                        )}
                                        <ReviewRow
                                            k={t('contract_attachments')}
                                            v={t(attachmentCount === 1 ? 'contract_files_one' : 'contract_files_many').replace(
                                                '{n}',
                                                String(attachmentCount),
                                            )}
                                        />
                                    </div>
                                    {fileErr && <p className="text-destructive text-xs">{fileErr}</p>}
                                </div>
                            )}
                        </div>
                    </LockedFields>
                </div>

                {/* Footer — Back / Next / Save */}
                <DialogFooterBar className="justify-start">
                    <Button variant="outline" onClick={step === 0 ? () => guardClose(onClose) : goBack} disabled={saving}>
                        {step === 0 ? (
                            t('cancel')
                        ) : (
                            <>
                                <ChevronLeft className="h-4 w-4" />
                                {t('contract_back')}
                            </>
                        )}
                    </Button>

                    {/* Step dots */}
                    <div className="mx-auto flex gap-1.5">
                        {steps.map((_, i) => (
                            <span
                                key={i}
                                className={cn(
                                    'h-1.5 rounded-full transition-[width,background-color] duration-150 motion-reduce:transition-none',
                                    i === step ? 'bg-brand w-5' : 'bg-border w-1.5',
                                )}
                            />
                        ))}
                    </div>

                    {step < LAST_STEP ? (
                        <Button onClick={goNext}>
                            {t('contract_next')}
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    ) : (
                        <Button onClick={submit} disabled={saving || saveState === 'done'}>
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                            {saving
                                ? t('contract_saving')
                                : saveState === 'done'
                                  ? t('contract_saved')
                                  : editing
                                    ? t('contract_save_changes')
                                    : t('save')}
                        </Button>
                    )}
                </DialogFooterBar>
            </DialogContent>
        </Dialog>
    );
}

/** Per-step heading: small step number, bold title, muted subtitle. `title` / `sub` arrive already translated. */
function StepHead({ num, title, sub }: { num: number; title: string; sub: string }) {
    const t = useT();
    const fmtN = useNumberFormat();
    return (
        <div>
            <p className="text-brand text-xs font-bold tracking-wide uppercase">{t('contract_step_n').replace('{n}', fmtN(num))}</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight">{title}</h2>
            <p className="text-muted-foreground mt-1 text-sm">{sub}</p>
        </div>
    );
}

/** A single label/value row inside the review card (zebra-striped). */
function ReviewRow({ k, v }: { k: string; v: string }) {
    return (
        <div className="odd:bg-muted/30 flex justify-between gap-3 px-4 py-2 text-sm">
            <span className="text-muted-foreground">{k}</span>
            <span className={'text-right font-semibold'}>{v}</span>
        </div>
    );
}
