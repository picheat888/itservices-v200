import { useT } from '@/lang';
import { useAssetModels, useBrands, useCategories, useUnits, useWarrantyTypes } from '@/modules/settings';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { Field } from '@/shared/components/field';
import { SaveButton } from '@/shared/components/save-button';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { SerialToggle } from '@/shared/components/serial-toggle';
import { useCloseAfterSave } from '@/shared/hooks/use-close-after-save';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useLocalName } from '@/shared/hooks/use-local-name';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { modelsForBrand } from '@/shared/lib/brand-models';
import { nameSearch } from '@/shared/lib/local-name';
import { digitsOnly } from '@/shared/lib/number';
import { sortByName } from '@/shared/lib/table-sort';
import type { StockItem } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirmEdit } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogBody, DialogFooterBar, FormDialogContent } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { useToastStore } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { Package } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { StockItemPayload } from '../api/stockApi';
import { useStockItemMutations } from '../hooks/use-stock';
import { stockRefusalText } from '../lib/refusal';

const empty: StockItemPayload = {
    sku: '',
    name: '',
    serial: '',
    track_serial: false,
    category_id: null,
    brand_id: null,
    model_id: null,
    unit_id: null,
    min_stock: null,
    max_stock: null,
    warranty_type_id: null,
};

/** Digits only; an empty box stays null instead of becoming 0. */
function toCount(raw: string): number | null {
    const digits = digitsOnly(raw);
    return digits === '' ? null : Number(digits);
}

/** Map an existing item onto the form payload (keys ordered like `empty` for the dirty check). */
function itemToForm(item: StockItem): StockItemPayload {
    return {
        sku: item.sku,
        name: item.name,
        serial: item.serial ?? '',
        track_serial: item.track_serial,
        category_id: item.category_id,
        brand_id: item.brand_id,
        model_id: item.model_id,
        unit_id: item.unit_id,
        min_stock: item.min_stock,
        max_stock: item.max_stock,
        warranty_type_id: item.warranty_type_id,
    };
}

/**
 * StockItemModal — add/edit a stock item. Dropdowns pull from the shared Master
 * Data lookups. The Save button shows a spinner then a checkmark on success.
 */
export function StockItemModal({
    open,
    item,
    fresh = null,
    onClose,
}: {
    open: boolean;
    item?: StockItem | null;
    /** The live copy of `item`; fields the user has not touched follow it. */
    fresh?: StockItem | null;
    onClose: () => void;
}) {
    const t = useT();
    const nameOf = useLocalName();
    const lang = useUiStore((s) => s.lang);
    const confirmEdit = useConfirmEdit();
    const { create, update } = useStockItemMutations();
    const categoriesQuery = useCategories();
    const unitsQuery = useUnits();
    const warrantiesQuery = useWarrantyTypes();
    const brandsQuery = useBrands();
    const modelsQuery = useAssetModels();
    const refreshCategories = useSelectRefresh(categoriesQuery);
    const refreshUnits = useSelectRefresh(unitsQuery);
    const refreshWarranties = useSelectRefresh(warrantiesQuery);
    const refreshBrands = useSelectRefresh(brandsQuery);
    const refreshModels = useSelectRefresh(modelsQuery);
    const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
    const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data]);
    const warranties = useMemo(() => warrantiesQuery.data ?? [], [warrantiesQuery.data]);
    const brands = useMemo(() => brandsQuery.data ?? [], [brandsQuery.data]);
    const models = useMemo(() => modelsQuery.data ?? [], [modelsQuery.data]);
    const [form, setForm] = useState<StockItemPayload>(empty);
    const [base, setBase] = useState<StockItemPayload>(empty);
    // Id of a chosen model taken out because the brand moved elsewhere
    const [modelGone, setModelGone] = useState<number | null>(null);
    // When on, the item name is generated from Brand + Model instead of typed
    const [autoName, setAutoName] = useState(false);
    const [saved, setSaved] = useState(false);
    const saving = create.isPending || update.isPending;
    const closeAfterSave = useCloseAfterSave(open, onClose);

    // Seed once per item the form opens on, from the live copy when it is already here
    const live = item && fresh && fresh.id === item.id ? fresh : null;
    const seeded = useSeedOnce(open ? (item?.id ?? 'new') : null, () => {
        const next = item ? itemToForm(live ?? item) : empty;
        setForm(next);
        setBase(next);
        setAutoName(false);
        setSaved(false);
        setModelGone(null);
        setMinMaxTouched({ min: false, max: false });
    });
    // While auto-name is on the name follows brand and model, never the server
    useFormRebase({
        fresh: live && seeded ? itemToForm(live) : null,
        base,
        setBase,
        setForm,
        skip: autoName ? ['name'] : [],
        links: [{ child: 'model_id', parent: 'brand_id', empty: null }],
        onDrop: (drops) => {
            const drop = drops.find((d) => d.child === 'model_id');
            if (drop) setModelGone(Number(drop.value));
        },
    });

    // Auto item name = "Brand Model", kept in sync while the switch is on
    const brandName = brands.find((b) => b.id === form.brand_id)?.name;
    const modelName = models.find((m) => m.id === form.model_id)?.name;
    const autoItemName = [brandName, modelName].filter(Boolean).join(' ').trim();
    useEffect(() => {
        if (autoName) {
            setForm((f) => ({ ...f, name: autoItemName }));
        }
    }, [autoName, autoItemName]);

    // Save stays disabled until something changes; the same check guards closing
    const isDirty = JSON.stringify(form) !== JSON.stringify(base);
    const guardClose = useDiscardGuard(open && isDirty && !saved);
    const [minMaxTouched, setMinMaxTouched] = useState({ min: false, max: false });
    const minMissing = form.min_stock == null;
    const maxMissing = form.max_stock == null;
    const maxTooLow = form.max_stock != null && form.max_stock < 1;
    const minMaxInvalid = form.min_stock != null && form.max_stock != null && form.max_stock >= 1 && form.max_stock < form.min_stock;
    const maxError = maxMissing
        ? t('stock_max_required')
        : maxTooLow
          ? t('stock_max_at_least_one')
          : minMaxInvalid
            ? t('stock_minmax_invalid')
            : undefined;
    // SKU is auto-generated on create; everything else below is required
    const isValid =
        !!form.name.trim() &&
        form.category_id != null &&
        form.brand_id != null &&
        form.model_id != null &&
        form.warranty_type_id != null &&
        form.min_stock != null &&
        form.max_stock != null &&
        !maxTooLow &&
        !minMaxInvalid;

    const set = <K extends keyof StockItemPayload>(k: K, v: StockItemPayload[K]) => setForm((f) => ({ ...f, [k]: v }));

    // Models are scoped to the chosen brand; with no brand picked, show them all
    const selectedBrand = brands.find((b) => b.id === form.brand_id);
    // Models of the chosen brand only; the model select waits for a brand
    const modelOptions = modelsForBrand(models, selectedBrand?.id ?? null, form.model_id ?? null);

    const submit = async () => {
        if (saving || saved || !form.name.trim() || (item && !form.sku.trim())) return;
        if (item && isDirty && !(await confirmEdit({ name: item.name, sub: item.sku }))) return;
        try {
            if (item) {
                await update.mutateAsync({ id: item.id, payload: form });
            } else {
                await create.mutateAsync(form);
            }
            setSaved(true);
            closeAfterSave();
        } catch (e) {
            useToastStore.getState().push(stockRefusalText(e, t), 'error');
        }
    };

    const dialogTitle = item ? t('stock_edit_item') : t('stock_new_item');

    return (
        <Dialog open={open} onOpenChange={(o) => !o && guardClose(onClose)}>
            <FormDialogContent>
                <FocusDialogHeader icon={Package} eyebrow={t('stock')} title={dialogTitle} code={item?.sku} srDescription={dialogTitle} />
                <DialogBody className="space-y-3" locked={saving} held={saved}>
                    {/* SKU is system-generated; always read-only */}
                    <Field label={t('stock_sku')} required={!!item}>
                        <Input name="sku" value={form.sku} disabled placeholder={t('stock_sku_auto')} />
                    </Field>
                    <Field
                        label={t('stock_item_name')}
                        required
                        action={
                            <span className="text-muted-foreground flex items-center gap-1.5 text-xs" title={t('stock_item_name_auto_hint')}>
                                <span className="font-medium">{t('stock_item_name_auto')}</span>
                                <Switch checked={autoName} onChange={setAutoName} aria-label={t('stock_item_name_auto')} />
                            </span>
                        }
                    >
                        <Input
                            name="item_name"
                            autoComplete="off"
                            value={form.name}
                            onChange={(e) => set('name', e.target.value)}
                            disabled={autoName}
                            placeholder={autoName ? t('stock_item_name_auto_hint') : undefined}
                        />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t('stock_category')} required>
                            <SearchableSelect
                                value={form.category_id != null ? String(form.category_id) : ''}
                                refresh={refreshCategories}
                                flagRemoved
                                onChange={(v) => set('category_id', v ? Number(v) : null)}
                                options={sortByName(categories, nameOf, lang).map((c) => ({
                                    value: String(c.id),
                                    label: nameOf(c),
                                    search: nameSearch(c),
                                }))}
                            />
                        </Field>
                        <Field label={t('stock_unit')}>
                            <SearchableSelect
                                value={form.unit_id != null ? String(form.unit_id) : ''}
                                refresh={refreshUnits}
                                flagRemoved
                                onChange={(v) => set('unit_id', v ? Number(v) : null)}
                                placeholder={t('stock_unit')}
                                options={units.map((u) => ({ value: String(u.id), label: u.name, search: u.name }))}
                            />
                        </Field>
                    </div>
                    <SerialToggle
                        value={form.track_serial ?? false}
                        onChange={(v) => set('track_serial', v)}
                        confirmOnEnable
                        lockedReason={item?.serial_locked ? t('stock_track_serial_locked') : undefined}
                    />
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t('stock_brand')} required>
                            <SearchableSelect
                                value={form.brand_id != null ? String(form.brand_id) : ''}
                                refresh={refreshBrands}
                                flagRemoved
                                onChange={(v) => {
                                    setForm((f) => ({ ...f, brand_id: v ? Number(v) : null, model_id: null }));
                                    setModelGone(null);
                                }}
                                options={brands.map((b) => ({ value: String(b.id), label: b.name, search: b.name }))}
                            />
                        </Field>
                        <Field label={t('stock_model')} required>
                            <SearchableSelect
                                value={form.model_id != null ? String(form.model_id) : ''}
                                refresh={refreshModels}
                                note={
                                    modelGone && form.model_id == null
                                        ? t('stock_model_gone')
                                              .replace('{brand}', brandName ?? '')
                                              .replace('{model}', models.find((m) => m.id === modelGone)?.name ?? '')
                                        : null
                                }
                                onChange={(v) => {
                                    set('model_id', v ? Number(v) : null);
                                    setModelGone(null);
                                }}
                                options={modelOptions.map((m) => ({ value: String(m.id), label: m.name, search: m.name }))}
                                disabled={!selectedBrand}
                                placeholder={selectedBrand ? undefined : t('stock_pick_brand_first')}
                            />
                        </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t('stock_min_stock')} required error={minMaxTouched.min && minMissing ? t('stock_min_required') : undefined}>
                            <Input
                                name="min_stock"
                                inputMode="numeric"
                                autoComplete="off"
                                value={form.min_stock ?? ''}
                                placeholder={t('stock_min_ph')}
                                onBlur={() => setMinMaxTouched((s) => ({ ...s, min: true }))}
                                onChange={(e) => set('min_stock', toCount(e.target.value))}
                            />
                        </Field>
                        <Field label={t('stock_max_stock')} required error={minMaxTouched.max || maxTooLow || minMaxInvalid ? maxError : undefined}>
                            <Input
                                name="max_stock"
                                inputMode="numeric"
                                autoComplete="off"
                                value={form.max_stock ?? ''}
                                placeholder={t('stock_max_ph')}
                                onBlur={() => setMinMaxTouched((s) => ({ ...s, max: true }))}
                                onChange={(e) => set('max_stock', toCount(e.target.value))}
                            />
                        </Field>
                    </div>
                    <Field label={t('stock_warranty')} required>
                        <SearchableSelect
                            value={form.warranty_type_id != null ? String(form.warranty_type_id) : ''}
                            refresh={refreshWarranties}
                            flagRemoved
                            onChange={(v) => set('warranty_type_id', v ? Number(v) : null)}
                            options={warranties.map((w) => ({ value: String(w.id), label: w.name, search: w.name }))}
                        />
                    </Field>
                </DialogBody>
                <DialogFooterBar>
                    <Button variant="outline" onClick={() => guardClose(onClose)} disabled={saving}>
                        {t('cancel')}
                    </Button>
                    <SaveButton loading={saving} success={saved} onClick={submit} disabled={!saved && (!isValid || !isDirty)} />
                </DialogFooterBar>
            </FormDialogContent>
        </Dialog>
    );
}
