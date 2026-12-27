<?php

namespace App\Services\Report\Tabular;

use App\Models\Contract\Contract;
use App\Models\Employee\Department;
use App\Models\Employee\Section;
use App\Models\Settings\Category;
use App\Models\Settings\Vendor;
use App\Models\Settings\WriteoffReason;
use App\Models\Stock\Warehouse;
use App\Models\User;

/**
 * Option lists shared by tabular report filters (master data + day windows), so every
 * report offers the same departments / categories / vendors / warehouses in the same order.
 */
final class Options
{
    /**
     * @param  list<int>  $days
     * @return list<array{value: int, label_key: string}>
     */
    public static function dayWindows(array $days = [30, 60, 90, 180]): array
    {
        return array_map(fn (int $d) => ['value' => $d, 'label_key' => "rep_opt_{$d}d"], $days);
    }

    /**
     * @return list<array{value: int, label: string, label_th: ?string}>
     */
    public static function departments(): array
    {
        return Department::query()->orderBy('name')->get(['id', 'name', 'name_th'])
            ->map(fn (Department $d) => ['value' => $d->id, 'label' => $d->name, 'label_th' => $d->name_th])->all();
    }

    /**
     * Sections, each with its department's name as `hint` / `hint_th` for the picker's second line —
     * two departments may name a section alike.
     *
     * @return list<array{value: int, label: string, label_th: ?string, hint: ?string, hint_th: ?string}>
     */
    public static function sections(): array
    {
        return Section::query()->with('department:id,name,name_th')->orderBy('name')->get(['id', 'department_id', 'name', 'name_th'])
            ->map(fn (Section $s) => [
                'value' => $s->id, 'label' => $s->name, 'label_th' => $s->name_th,
                'hint' => $s->department?->name, 'hint_th' => $s->department?->name_th,
            ])->all();
    }

    /**
     * @return list<array{value: int, label: string, label_th: ?string}>
     */
    public static function categories(): array
    {
        return Category::query()->orderBy('name')->get(['id', 'name', 'name_th'])
            ->map(fn (Category $c) => ['value' => $c->id, 'label' => $c->name, 'label_th' => $c->name_th])->all();
    }

    /**
     * @return list<array{value: int, label: string, label_th: ?string}>
     */
    public static function vendors(): array
    {
        return Vendor::query()->orderBy('name')->get(['id', 'name', 'name_th'])
            ->map(fn (Vendor $v) => ['value' => $v->id, 'label' => $v->name, 'label_th' => $v->name_th])->all();
    }

    /**
     * The users with these ids, by name.
     *
     * @param  iterable<int>  $ids
     * @return list<array{value: int, label: string, label_th: ?string}>
     */
    public static function users(iterable $ids): array
    {
        return User::query()->with('employee:id,first_name_th,last_name_th')->whereIn('id', $ids)->orderBy('name')->get(['id', 'name', 'employee_id'])
            ->map(fn (User $u) => ['value' => $u->id, 'label' => $u->name, 'label_th' => $u->name_th])->all();
    }

    /**
     * Write-off reasons (Settings → Assets), in the order the settings list them.
     *
     * @return list<array{value: int, label: string, label_th: null}>
     */
    public static function writeoffReasons(): array
    {
        return WriteoffReason::query()->orderBy('id')->get(['id', 'name'])
            ->map(fn (WriteoffReason $r) => ['value' => $r->id, 'label' => $r->name, 'label_th' => null])->all();
    }

    /**
     * Contracts that have assets attached (any status), by code — the contracts an asset report can
     * be narrowed to. The contract's name rides along as `hint` for the picker's second line.
     *
     * @return list<array{value: int, label: string, label_th: null, hint: ?string}>
     */
    public static function assetContracts(): array
    {
        return Contract::query()->whereHas('assets')->orderBy('code')->get(['id', 'code', 'name'])
            ->map(fn (Contract $c) => ['value' => $c->id, 'label' => (string) $c->code, 'label_th' => null, 'hint' => $c->name])->all();
    }

    /**
     * @return list<array{value: int, label: string, label_th: null}>
     */
    public static function warehouses(): array
    {
        return Warehouse::query()->orderBy('name')->get(['id', 'name'])
            ->map(fn (Warehouse $w) => ['value' => $w->id, 'label' => $w->name, 'label_th' => null])->all();
    }

    /**
     * @param  array<string, string>  $labelKeys  value → i18n key
     * @return list<array{value: string, label_key: string}>
     */
    public static function fromLabels(array $labelKeys): array
    {
        return array_map(fn (string $value) => ['value' => $value, 'label_key' => $labelKeys[$value]], array_keys($labelKeys));
    }
}
