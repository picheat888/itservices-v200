/**
 * Shared presentation for the assets an employee holds.
 *
 * Both the Employee detail drawer's Assets tab and the Resign modal's outstanding-equipment
 * list draw the same rows, so the status → dot colour + label mapping and the device name live
 * here rather than being copied into each of them.
 */

/** Status → dot colour + i18n label key for the read-only held-assets tables. */
export const HELD_STATUS_META: Record<string, { dot: string; key: string }> = {
    deployed: { dot: 'bg-emerald-500', key: 'emp_v_st_deployed' },
    pending_acceptance: { dot: 'bg-amber-500', key: 'emp_v_st_pending_acceptance' },
    pending_return: { dot: 'bg-amber-500', key: 'emp_v_st_pending_return' },
    ready: { dot: 'bg-emerald-500', key: 'emp_v_st_ready' },
    writeoff: { dot: 'bg-red-500', key: 'emp_v_st_writeoff' },
};

/**
 * The device name in two parts, so a row can draw the brand lighter than the model.
 * A model that already starts with its brand ("HP 125 Mouse") does not repeat it, and an
 * asset without a model goes by its code.
 */
export function heldAssetName(asset: { brand: string | null; model: string | null; asset_code: string }): {
    brand: string | null;
    model: string;
    full: string;
} {
    const { brand } = asset;
    let model = asset.model ?? asset.asset_code;
    if (brand && model.toLowerCase().startsWith(`${brand.toLowerCase()} `)) model = model.slice(brand.length).trim();

    return { brand, model, full: brand ? `${brand} ${model}` : model };
}
