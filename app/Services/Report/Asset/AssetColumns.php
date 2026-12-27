<?php

namespace App\Services\Report\Asset;

use App\Models\Asset\Asset;

/**
 * Shared "who holds it" / "which department" column resolvers and asset status wording used
 * by the asset tabular reports (AssetOverviewReport, WarrantyExpiringReport) and the
 * employee "leaver assets" report, so none of them drift on how an asset reads.
 */
trait AssetColumns
{
    private const STATUS_KEYS = [
        'ready' => 'asset_ready', 'pending_acceptance' => 'asset_pending_accept', 'deployed' => 'asset_deployed',
        'common' => 'asset_common', 'pending_return' => 'asset_pending_return', 'writeoff' => 'asset_writeoff',
    ];

    // Thai export labels mirror resources/js/lang/th/asset.ts (same asset_* keys) so the
    // Excel/PDF export never disagrees with the on-screen wording.
    private const STATUS_TH = [
        'ready' => 'พร้อมส่งมอบ', 'pending_acceptance' => 'รอรับมอบ', 'deployed' => 'ใช้งานอยู่',
        'common' => 'ส่วนกลาง', 'pending_return' => 'รอรับคืน', 'writeoff' => 'ตัดจำหน่าย',
    ];

    /**
     * The current holder for display: the employee's name + (code) when an employee holds
     * it, else the free-text shared/common-use label on the asset, else an em dash for a
     * pooled asset with nobody holding it.
     *
     * @return array{name: string, name_th: ?string}
     */
    private function resolveHolder(Asset $asset): array
    {
        $holder = $asset->ownerEmployee;
        if ($holder) {
            return [
                'name' => "{$holder->name} ({$holder->code})",
                'name_th' => $holder->name_th ? "{$holder->name_th} ({$holder->code})" : null,
            ];
        }

        return ['name' => $asset->owner ?: '—', 'name_th' => null];
    }

    /**
     * The holder's department, localized — null when the asset has no employee holder or
     * that employee has no department assigned.
     *
     * @return array{name: string, name_th: ?string}|null
     */
    private function resolveDepartment(Asset $asset): ?array
    {
        $department = $asset->ownerEmployee?->department;

        return $department ? ['name' => $department->name, 'name_th' => $department->name_th, 'code' => $department->code] : null;
    }
}
