import { useT } from '@/lang';
import { useAssetModels, useBrands, useCategories, useCurrency, useVendors, useWarehouses } from '@/modules/settings';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { Field, FormErrorBanner } from '@/shared/components/field';
import { MoneyInput } from '@/shared/components/money-input';
import { SaveButton } from '@/shared/components/save-button';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormError } from '@/shared/hooks/use-form-error';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { fieldError, serverMessage } from '@/shared/lib/api-errors';
import { modelsForBrand } from '@/shared/lib/brand-models';
import { localName, localPair, nameSearch } from '@/shared/lib/local-name';
import { toMoneyText } from '@/shared/lib/money';
import { sortByName } from '@/shared/lib/table-sort';
import { cn } from '@/shared/lib/utils';
import type { Asset, AssetSource } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { ChoiceCard } from '@/shared/ui/choice-card';
import { useConfirmEdit } from '@/shared/ui/confirm-dialog';
import { DateInput } from '@/shared/ui/date-input';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass, LockedFields } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import { useUiStore } from '@/stores/ui';
import { Check, FileText, Infinity as InfinityIcon, PackagePlus, ShoppingBag, Tag } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { AssetPayload } from '../api/assetApi';
import { useAssetContractOptions, useAssetMutations } from '../hooks/use-assets';
import { contractRequired } from '../lib/awaiting-contract';

type FormState = {
    category_id: string;
    source: AssetSource;
    model_id: string;
    brand_id: string;
    serial: string;
    tag: string;
    warehouse_id: string;
    value: string;
    vendor_id: string;
    purchase_date: string;
    warranty_end: string;
    warranty_lifetime: boolean;
    contract_id: string;
    notes: string;
};

const EMPTY: FormState = {
    category_id: '',
    source: 'purchased',
    model_id: '',
    brand_id: '',
    serial: '',
    tag: '',
    warehouse_id: '',
    value: '',
    vendor_id: '',
    purchase_date: '',
    warranty_end: '',
    warranty_lifetime: false,
    contract_id: '',
    notes: '',
};

/**
 * The form copy of a saved asset. A rented asset's fee and lessor are its contract's, so they
 * never seed the purchase fields: switching it to "purchased" starts them empty and the user
 * enters the real price, vendor, purchase date and warranty.
 */
const toForm = (a: Asset): FormState => {
    const bought = a.source !== 'rented';

    return {
        category_id: a.category_id ? String(a.category_id) : '',
        source: a.source,
        model_id: a.model_id ? String(a.model_id) : '',
        brand_id: a.brand_id ? String(a.brand_id) : '',
        serial: a.serial ?? '',
        tag: a.tag ?? '',
        warehouse_id: a.warehouse_id ? String(a.warehouse_id) : '',
        value: bought ? toMoneyText(a.value) : '',
        vendor_id: bought && a.vendor_id ? String(a.vendor_id) : '',
        purchase_date: bought ? (a.purchase_date ?? '') : '',
        warranty_end: bought ? (a.warranty_end ?? '') : '',
        warranty_lifetime: bought ? (a.warranty_lifetime ?? false) : false,
        contract_id: a.contract_id ? String(a.contract_id) : '',
        notes: a.notes ?? '',
    };
};

/** Small uppercase section heading (mirrors the View Details dialog). */
function SectionLabel({ children }: { children: React.ReactNode }) {
    return <div className="text-muted-foreground mb-2 text-sm font-bold tracking-wide uppercase">{children}</div>;
}

/**
 * Centered focus dialog for registering a new asset or editing an existing one.
 * Registration only records the asset (it enters the pool as Ready) — ownership is
 * assigned later through Transfer. Rented assets derive fee / vendor / lease period
 * from their linked contract, so only the contract is picked here.
 */
export function AssetFormDrawer({
    open,
    editing,
    fresh = null,
    onClose,
    onSaved,
}: {
    open: boolean;
    editing: Asset | null;
    /** The live copy of `editing`; fields the user has not touched follow it. */
    fresh?: Asset | null;
    onClose: () => void;
    /** Called instead of onClose once an edit is saved. */
    onSaved?: () => void;
}) {
    const t = useT();
    const purchaseDateId = useId();
    const warrantyEndId = useId();
    const confirmEdit = useConfirmEdit();
    const lang = useUiStore((s) => s.lang);
    const { symbol } = useCurrency();
    const { create, update } = useAssetMutations();
    const warehousesQuery = useWarehouses();
    const brandsQuery = useBrands();
    const modelsQuery = useAssetModels();
    const categoriesQuery = useCategories();
    const vendorsQuery = useVendors();
    const refreshWarehouses = useSelectRefresh(warehousesQuery);
    const refreshBrands = useSelectRefresh(brandsQuery);
    const refreshModels = useSelectRefresh(modelsQuery);
    const refreshCategories = useSelectRefresh(categoriesQuery);
    const refreshVendors = useSelectRefresh(vendorsQuery);
    const warehouses = useMemo(() => warehousesQuery.data ?? [], [warehousesQuery.data]);
    const brands = useMemo(() => brandsQuery.data ?? [], [brandsQuery.data]);
    const models = useMemo(() => modelsQuery.data ?? [], [modelsQuery.data]);
    const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
    const vendors = useMemo(() => vendorsQuery.data ?? [], [vendorsQuery.data]);
    const warehouseOptions = useMemo(() => warehouses.map((w) => ({ value: String(w.id), label: w.name, search: w.name })), [warehouses]);
    const brandOptions = useMemo(() => brands.map((b) => ({ value: String(b.id), label: b.name, search: b.name })), [brands]);
    const vendorOptions = useMemo(
        () =>
            sortByName(vendors, (v) => localName(v, lang), lang).map((v) => ({
                value: String(v.id),
                label: localName(v, lang),
                search: nameSearch(v),
            })),
        [vendors, lang],
    );
    const [form, setForm] = useState<FormState>(EMPTY);
    const [initial, setInitial] = useState<FormState>(EMPTY);
    const [err, setErr] = useState<Record<string, string>>({});
    const [saveState, setSaveState] = useState<'idle' | 'done'>('idle');
    const formError = useFormError();
    const clearFormError = formError.clear;

    // Seed once per asset the form opens on, from the live copy when it is already here
    const live = editing && fresh && fresh.id === editing.id ? fresh : null;
    useSeedOnce(open ? (editing?.id ?? 'new') : null, () => {
        setErr({});
        clearFormError();
        setSaveState('idle');
        setModelGone(null);
        const next = editing ? toForm(live ?? editing) : EMPTY;
        setForm(next);
        setInitial(next);
    });
    // A chosen model taken out because a brand changed elsewhere, and the brand the note names
    const [modelGone, setModelGone] = useState<{ id: string; brandId: string } | null>(null);
    useFormRebase({
        fresh: live ? toForm(live) : null,
        base: initial,
        setBase: setInitial,
        setForm,
        links: [{ child: 'model_id', parent: 'brand_id', empty: '' }],
        onDrop: (drops) => {
            const drop = drops.find((d) => d.child === 'model_id');
            if (drop) setModelGone({ id: String(drop.value), brandId: String(drop.parentValue) });
        },
    });
    // Registering: a reloaded model list that puts the chosen model under another brand drops it and says so
    useEffect(() => {
        if (editing || !form.model_id || !form.brand_id) return;
        const chosen = models.find((m) => String(m.id) === form.model_id);
        if (chosen?.brand_id != null && String(chosen.brand_id) !== form.brand_id) {
            setForm((f) => ({ ...f, model_id: '' }));
            setModelGone({ id: String(chosen.id), brandId: String(chosen.brand_id) });
        }
        // Only a reloaded list starts the check, not each pick
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [models]);

    /** Form field → validation-error key (they don't always share a name). */
    const ERR_KEY: Partial<Record<keyof FormState, string>> = {
        category_id: 'type',
        brand_id: 'brand',
        model_id: 'model',
        serial: 'serial',
        warehouse_id: 'warehouse',
        contract_id: 'contract_id',
        value: 'value',
        vendor_id: 'supplier',
        purchase_date: 'purchase_date',
        warranty_end: 'warranty_end',
        // Turning "lifetime" on satisfies the warranty-end requirement.
        warranty_lifetime: 'warranty_end',
        tag: 'tag',
    };

    /** Update one field and drop its validation error — editing counts as fixing it. */
    const upd = <K extends keyof FormState>(k: K, v: FormState[K]) => {
        setForm((f) => ({ ...f, [k]: v }));
        const errKey = ERR_KEY[k];
        if (errKey) {
            setErr((prev) => {
                if (!(errKey in prev)) return prev;
                const next = { ...prev };
                delete next[errKey];
                return next;
            });
        }
    };
    const rented = form.source === 'rented';
    const isDirty = JSON.stringify(form) !== JSON.stringify(initial);
    const guardClose = useDiscardGuard(open && isDirty && saveState !== 'done');
    // A warehouse applies only while the asset is in the pool (registering, or editing a Ready asset)
    const warehouseApplies = !editing || editing.status === 'ready';

    // Asset type, brand and model are all picked from the shared Master Data lists.
    const typeOptions = useMemo(
        () =>
            sortByName(categories, (c) => localName(c, lang), lang).map((c) => ({
                value: String(c.id),
                label: localName(c, lang),
                search: `${c.name} ${c.name_th ?? ''}`,
            })),
        [categories, lang],
    );
    // Models of the chosen brand only; the model select waits for a brand
    const selectedBrand = brands.find((b) => b.id === Number(form.brand_id));
    const modelOptions = useMemo(
        () =>
            modelsForBrand(models, selectedBrand?.id ?? null, form.model_id ? Number(form.model_id) : null).map((m) => ({
                value: String(m.id),
                label: m.name,
                search: m.name,
            })),
        [models, selectedBrand, form.model_id],
    );

    // A dropped model's note names its brand: the model's own (reloaded list), else the brand list's
    const goneModel = modelGone ? models.find((m) => String(m.id) === modelGone.id) : undefined;
    const goneBrandName = modelGone
        ? ((goneModel?.brand_id != null && String(goneModel.brand_id) === modelGone.brandId ? goneModel.brand?.name : undefined) ??
          brands.find((b) => String(b.id) === modelGone.brandId)?.name ??
          selectedBrand?.name ??
          '')
        : '';

    // Rental contracts to link; the asset's own endpoint works without contracts.view
    const contractsQuery = useAssetContractOptions(open);
    const refreshContracts = useSelectRefresh(contractsQuery);
    const contracts = useMemo(() => contractsQuery.data ?? [], [contractsQuery.data]);
    // A closed contract stays only as the one this asset is already on
    const keptContractId = editing?.contract_id ?? null;
    const contractOptions = useMemo(
        () =>
            contracts
                .filter((c) => !c.closed || c.id === keptContractId)
                .map((c) => ({
                    value: String(c.id),
                    label: `${c.code} - ${localPair(c.vendor, c.vendor_th, lang) ?? ''}`,
                    search: `${c.code} ${c.vendor ?? ''} ${c.vendor_th ?? ''} ${c.details ?? ''}`,
                })),
        [contracts, lang, keptContractId],
    );

    const submit = async () => {
        const e: Record<string, string> = {};
        const required = t('asset_err_required');
        // Everything is required except Notes.
        if (!form.category_id) e.type = required;
        if (!form.brand_id) e.brand = required;
        if (!form.model_id) e.model = required;
        if (!form.serial.trim()) e.serial = required;
        if (warehouseApplies && !form.warehouse_id) e.warehouse = required;
        if (rented) {
            if (contractRequired(editing, rented) && !form.contract_id) e.contract_id = required;
        } else {
            if (!form.value.trim()) e.value = required;
            if (!form.vendor_id) e.supplier = required;
            if (!form.purchase_date) e.purchase_date = required;
            if (!form.warranty_lifetime && !form.warranty_end) e.warranty_end = required;
        }
        setErr(e);
        if (Object.keys(e).length) return;
        if (editing && isDirty && !(await confirmEdit({ name: editing.model, sub: editing.asset_code }))) return;

        // Shared fields; acquisition fields differ by source (rented ones are derived server-side).
        const payload: AssetPayload = {
            category_id: Number(form.category_id),
            source: form.source,
            model_id: Number(form.model_id),
            brand_id: form.brand_id ? Number(form.brand_id) : null,
            serial: form.serial.trim() || null,
            tag: form.tag.trim() || null,
            warehouse_id: form.warehouse_id ? Number(form.warehouse_id) : null,
            notes: form.notes.trim() || null,
            ...(rented
                ? { contract_id: form.contract_id ? Number(form.contract_id) : null }
                : {
                      value: Number(form.value),
                      vendor_id: form.vendor_id ? Number(form.vendor_id) : null,
                      purchase_date: form.purchase_date || null,
                      warranty_end: form.warranty_lifetime ? null : form.warranty_end || null,
                      warranty_lifetime: form.warranty_lifetime,
                      contract_id: null,
                  }),
        };

        formError.clear();
        try {
            if (editing) await update.mutateAsync({ id: editing.id, payload });
            else await create.mutateAsync(payload);
            setSaveState('done');
            setTimeout(() => {
                setSaveState('idle');
                if (editing && onSaved) onSaved();
                else onClose();
            }, 600);
        } catch (error) {
            // The chosen model moved to another brand meanwhile (the server checks): drop it and name where it went
            if (fieldError(error, 'model_id') === 'model_moved') {
                const moved = ((await modelsQuery.refetch()).data ?? models).find((m) => String(m.id) === form.model_id);
                setForm((f) => ({ ...f, model_id: '' }));
                setModelGone({ id: form.model_id, brandId: moved?.brand_id != null ? String(moved.brand_id) : form.brand_id });
                return;
            }
            // Each server validation message goes under its own field
            const fieldErrors: Record<string, string> = {};
            for (const [field, errKey] of Object.entries(ERR_KEY)) {
                const raw = fieldError(error, field);
                const message = raw === 'contract_keep' ? t('asset_refusal_contract_keep') : raw;
                if (message && !fieldErrors[errKey]) fieldErrors[errKey] = message;
            }
            if (Object.keys(fieldErrors).length) setErr(fieldErrors);
            else formError.show(serverMessage(error, t, 'asset_refusal_') ?? t('asset_could_not_save'));
        }
    };

    const saving = create.isPending || update.isPending;
    const lock = useSavingLock(saving, saveState === 'done');

    return (
        <Dialog open={open} onOpenChange={(o) => !o && guardClose(onClose)}>
            {/* Fixed height: switching purchased and rented swaps fields without the dialog jumping */}
            <DialogContent className={focusDialogContentClass}>
                {/* Header */}
                <FocusDialogHeader
                    icon={PackagePlus}
                    eyebrow={t('asset_label')}
                    title={editing ? t('edit_asset') : t('register_asset')}
                    code={editing?.asset_code}
                    srDescription={t('assets_sub')}
                />

                {/* Body */}
                <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-4', lock.className)}>
                    <LockedFields lock={lock} className="space-y-4">
                        <FormErrorBanner message={formError.message} shakeKey={formError.shakeKey} />

                        {/* Asset nature — purchased vs rented */}
                        <div>
                            <SectionLabel>{t('asset_nature')}</SectionLabel>
                            <div className="grid grid-cols-2 gap-3">
                                {(['purchased', 'rented'] as AssetSource[]).map((s) => {
                                    const on = form.source === s;
                                    return (
                                        <ChoiceCard
                                            key={s}
                                            selected={on}
                                            onClick={() => upd('source', s)}
                                            className="flex items-start gap-3 rounded-xl p-3 text-left"
                                        >
                                            <span
                                                className={cn(
                                                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                                                    on ? 'bg-brand/10 text-brand' : 'bg-accent text-muted-foreground',
                                                )}
                                            >
                                                {s === 'rented' ? <FileText className="h-4 w-4" /> : <ShoppingBag className="h-4 w-4" />}
                                            </span>
                                            <span className="min-w-0">
                                                <span className={cn('block text-sm font-bold', on ? 'text-brand' : 'text-foreground')}>
                                                    {s === 'rented' ? t('asset_lease') : t('asset_purchase')}
                                                </span>
                                                <span className="text-muted-foreground mt-0.5 block text-[11px]">
                                                    {s === 'rented' ? t('asset_source_rented_sub') : t('asset_source_purchased_sub')}
                                                </span>
                                            </span>
                                        </ChoiceCard>
                                    );
                                })}
                            </div>
                        </div>

                        {/* General — identity + acquisition, all general asset info */}
                        <div>
                            <SectionLabel>{t('asset_general')}</SectionLabel>
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    <Field label={t('asset_type')} required error={err.type} name="type">
                                        <SearchableSelect
                                            value={form.category_id}
                                            onChange={(v) => upd('category_id', v)}
                                            options={typeOptions}
                                            refresh={refreshCategories}
                                            flagRemoved
                                            placeholder={t('asset_select_type')}
                                        />
                                    </Field>
                                    <Field label={t('asset_brand')} required error={err.brand} name="brand">
                                        <SearchableSelect
                                            value={form.brand_id}
                                            refresh={refreshBrands}
                                            flagRemoved
                                            onChange={(v) => {
                                                // Picking a brand resets the model (models are brand-scoped).
                                                setForm((f) => ({ ...f, brand_id: v, model_id: '' }));
                                                setModelGone(null);
                                                setErr((prev) => {
                                                    if (!('brand' in prev)) return prev;
                                                    const next = { ...prev };
                                                    delete next.brand;
                                                    return next;
                                                });
                                            }}
                                            options={brandOptions}
                                            placeholder={t('asset_select_brand')}
                                        />
                                    </Field>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <Field label={t('asset_model')} required error={err.model} name="model">
                                        <SearchableSelect
                                            value={form.model_id}
                                            note={
                                                modelGone && !form.model_id
                                                    ? t('asset_model_gone')
                                                          .replace('{brand}', goneBrandName)
                                                          .replace('{model}', goneModel?.name ?? '')
                                                    : null
                                            }
                                            onChange={(v) => {
                                                upd('model_id', v);
                                                setModelGone(null);
                                            }}
                                            options={modelOptions}
                                            refresh={refreshModels}
                                            disabled={!selectedBrand}
                                            placeholder={selectedBrand ? t('asset_select_model') : t('asset_pick_brand_first')}
                                        />
                                    </Field>
                                    <Field label={t('asset_serial')} required error={err.serial} name="serial">
                                        <Input
                                            value={form.serial}
                                            onChange={(e) => upd('serial', e.target.value)}
                                            placeholder="SN-XXXXXXXX"
                                            autoComplete="off"
                                            autoCorrect="off"
                                            autoCapitalize="none"
                                            spellCheck={false}
                                        />
                                    </Field>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    {warehouseApplies ? (
                                        <Field label={t('asset_warehouse')} required error={err.warehouse} name="warehouse">
                                            <SearchableSelect
                                                value={form.warehouse_id}
                                                onChange={(v) => upd('warehouse_id', v)}
                                                options={warehouseOptions}
                                                refresh={refreshWarehouses}
                                                flagRemoved
                                                placeholder={t('asset_select_warehouse')}
                                                clearable
                                            />
                                        </Field>
                                    ) : (
                                        // Deployed / pending asset: it's out of the pool, so warehouse doesn't apply here.
                                        <Field label={t('asset_warehouse')}>
                                            <div className="border-input bg-muted/40 text-muted-foreground flex h-10 items-center rounded-md border px-3 text-sm">
                                                {t('asset_warehouse_na')}
                                            </div>
                                        </Field>
                                    )}
                                    <Field label={t('asset_nickname')} icon={Tag} help={t('asset_nickname_help')} error={err.tag} name="tag">
                                        <Input
                                            value={form.tag}
                                            maxLength={10}
                                            onChange={(e) => upd('tag', e.target.value)}
                                            placeholder={t('asset_nickname_ph')}
                                            autoComplete="off"
                                        />
                                    </Field>
                                </div>

                                {/* Acquisition fields (no separate heading — general asset info) */}
                                {rented ? (
                                    <div className="space-y-3">
                                        <Field
                                            label={t('asset_linked_contract')}
                                            required={contractRequired(editing, rented)}
                                            error={err.contract_id}
                                            name="contract_id"
                                        >
                                            <SearchableSelect
                                                value={form.contract_id}
                                                onChange={(v) => upd('contract_id', v)}
                                                options={contractOptions}
                                                refresh={refreshContracts}
                                                placeholder={t('asset_select_lease_contract')}
                                            />
                                        </Field>
                                        <p className="text-muted-foreground text-xs leading-relaxed">{t('asset_rented_from_contract')}</p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="grid grid-cols-2 gap-4">
                                            <Field label={`${t('asset_purchase_price')} (${symbol})`} required error={err.value} name="value">
                                                <MoneyInput value={form.value} onValueChange={(v) => upd('value', v)} />
                                            </Field>
                                            <Field label={t('asset_supplier')} required error={err.supplier} name="supplier">
                                                <SearchableSelect
                                                    value={form.vendor_id}
                                                    onChange={(v) => upd('vendor_id', v)}
                                                    options={vendorOptions}
                                                    refresh={refreshVendors}
                                                    flagRemoved
                                                    placeholder={t('asset_select_supplier')}
                                                />
                                            </Field>
                                        </div>
                                        {/* Purchase date + warranty end: both label rows are h-5 so the inputs line up */}
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-1.5" data-field="purchase_date">
                                                <div className="flex h-5 items-center">
                                                    <Label htmlFor={purchaseDateId}>
                                                        {t('asset_purchase_date')}
                                                        <span className="text-destructive ml-0.5">*</span>
                                                    </Label>
                                                </div>
                                                <DateInput
                                                    id={purchaseDateId}
                                                    value={form.purchase_date}
                                                    onChange={(v) => upd('purchase_date', v)}
                                                    aria-invalid={!!err.purchase_date}
                                                    aria-describedby={err.purchase_date ? `${purchaseDateId}-err` : undefined}
                                                />
                                                {err.purchase_date && (
                                                    <p id={`${purchaseDateId}-err`} className="text-destructive text-xs">
                                                        {err.purchase_date}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="space-y-1.5" data-field="warranty_end">
                                                <div className="flex h-5 items-center justify-between">
                                                    <Label htmlFor={warrantyEndId}>
                                                        {t('asset_warranty_end')}
                                                        {!form.warranty_lifetime && <span className="text-destructive ml-0.5">*</span>}
                                                    </Label>
                                                    {/* Label + switch are siblings (not a button-in-button, which is invalid HTML). */}
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => upd('warranty_lifetime', !form.warranty_lifetime)}
                                                            className={cn(
                                                                'text-[11px] font-semibold',
                                                                form.warranty_lifetime ? 'text-brand' : 'text-muted-foreground',
                                                            )}
                                                        >
                                                            {t('asset_lifetime')}
                                                        </button>
                                                        <Switch
                                                            checked={form.warranty_lifetime}
                                                            onChange={(v) => upd('warranty_lifetime', v)}
                                                            aria-label={t('asset_warranty_lifetime')}
                                                        />
                                                    </div>
                                                </div>
                                                {form.warranty_lifetime ? (
                                                    <div className="flex h-10 items-center gap-2 rounded-md border border-dashed border-amber-500/40 bg-amber-500/10 px-3 text-sm font-medium text-amber-700 dark:text-amber-400">
                                                        <InfinityIcon className="h-4 w-4" />
                                                        {t('asset_warranty_lifetime')}
                                                    </div>
                                                ) : (
                                                    <DateInput
                                                        id={warrantyEndId}
                                                        value={form.warranty_end}
                                                        onChange={(v) => upd('warranty_end', v)}
                                                        aria-invalid={!!err.warranty_end}
                                                        aria-describedby={err.warranty_end ? `${warrantyEndId}-err` : undefined}
                                                    />
                                                )}
                                                {err.warranty_end && (
                                                    <p id={`${warrantyEndId}-err`} className="text-destructive text-xs">
                                                        {err.warranty_end}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Notes */}
                        <div>
                            <SectionLabel>{t('asset_notes')}</SectionLabel>
                            <Textarea value={form.notes} onChange={(e) => upd('notes', e.target.value)} rows={2} aria-label={t('asset_notes')} />
                        </div>
                    </LockedFields>
                </div>

                {/* Footer */}
                <DialogFooterBar className="justify-start">
                    <span className="text-muted-foreground mr-auto text-xs">
                        <span className="text-destructive">*</span> {t('asset_err_required')}
                    </span>
                    <Button variant="outline" onClick={() => guardClose(onClose)}>
                        {t('cancel')}
                    </Button>
                    <SaveButton onClick={submit} loading={saving} disabled={saveState === 'done' || (!!editing && !isDirty)}>
                        <Check className="h-4 w-4" />
                        {saveState === 'done' ? t('asset_saved') : editing ? t('save') : t('register')}
                    </SaveButton>
                </DialogFooterBar>
            </DialogContent>
        </Dialog>
    );
}
