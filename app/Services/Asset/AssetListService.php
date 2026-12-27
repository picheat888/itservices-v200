<?php

// Asset lists: the register, the transfer log, the contract form's asset picker and contract options, the recipient check, the Common labels, and "mine".

namespace App\Services\Asset;

use App\Enums\Asset\AssetStatus;
use App\Enums\Asset\AssetTransferKind;
use App\Enums\Contract\ContractType;
use App\Enums\Employee\EmployeeStatus;
use App\Models\Asset\Asset;
use App\Models\Asset\AssetTransfer;
use App\Models\Contract\Contract;
use App\Models\Employee\Employee;
use App\Models\User;
use App\Support\ListSort;
use App\Support\SearchTerms;
use App\Support\SystemTime;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Collection;

class AssetListService
{
    /** What an asset row renders with. */
    private const ROW_RELATIONS = ['contract.vendor', 'location', 'brand', 'model', 'category', 'vendor', 'warehouse', 'ownerEmployee.position', 'ownerEmployee.department', 'latestHandover'];

    /**
     * The register, newest first unless a column is picked, searched and filtered by type / source / status / warehouse (type and warehouse by name).
     * The warehouse filter finds what is in it now, so a written-off asset is left out though its warehouse stays on record.
     *
     * @param  array{search: mixed, type: ?string, source: ?string, status: ?string, warehouse: ?string, sort?: mixed, per_page: int}  $filters
     */
    public function page(array $filters): LengthAwarePaginator
    {
        $query = Asset::query()->with(self::ROW_RELATIONS);
        ListSort::apply($query, $filters['sort'] ?? null, $this->sortColumns());
        $query->latest('id');

        SearchTerms::apply($query, $filters['search'], [
            'asset_code', 'tag', 'serial',
            SearchTerms::related('model', ['name']),
            // Owner is a shared label on the asset, or the holding employee
            'owner',
            SearchTerms::related('brand', ['name']),
            SearchTerms::related('location', ['name']),
            SearchTerms::related('contract', ['code']),
            SearchTerms::related('ownerEmployee', ['code', ...SearchTerms::personName(), SearchTerms::related('department', ['name', 'name_th'])]),
        ]);
        if ($filters['type'] !== null) {
            $query->whereHas('category', fn ($c) => $c->where('name', $filters['type']));
        }
        if ($filters['source'] !== null) {
            $query->where('source', $filters['source']);
        }
        if (is_string($filters['status'] ?? null)) {
            if ($filters['status'] === 'awaiting_contract') {
                $query->rentedUnlinked();
            } else {
                $query->where('status', $filters['status']);
            }
        }
        if ($filters['warehouse'] !== null) {
            $query->whereHas('warehouse', fn ($w) => $w->where('name', $filters['warehouse']))
                ->where('status', '!=', AssetStatus::Writeoff);
        }

        return $query->paginate($filters['per_page']);
    }

    /**
     * What each column of the register orders by: the text or date its cell shows.
     *
     * @return array<string, string>
     */
    private function sortColumns(): array
    {
        $employee = ListSort::employeeName();
        $category = ListSort::localName('categories');
        $vendor = ListSort::localName('vendors');
        $brand = '(SELECT brands.name FROM brands WHERE brands.id = assets.brand_id)';
        $model = '(SELECT asset_models.name FROM asset_models WHERE asset_models.id = assets.model_id)';
        $warehouse = '(SELECT warehouses.name FROM warehouses WHERE warehouses.id = assets.warehouse_id)';
        $location = '(SELECT locations.name FROM locations WHERE locations.id = assets.location_id)';
        $contractVendor = '(SELECT contracts.vendor_id FROM contracts WHERE contracts.id = assets.contract_id)';
        $statusRank = ListSort::rank('assets.status', array_column(AssetStatus::cases(), 'value'));
        $returnedRank = count(AssetStatus::cases());

        return [
            'code' => ListSort::text('assets.asset_code'),
            'model' => ListSort::text(ListSort::joined($brand, $model)),
            'type' => ListSort::text("(SELECT {$category} FROM categories WHERE categories.id = assets.category_id)"),
            'serial' => ListSort::text('assets.serial'),
            'holder' => ListSort::text("COALESCE((SELECT {$employee} FROM employees WHERE employees.id = assets.owner_employee_id), assets.owner)"),
            'place' => ListSort::text("CASE WHEN assets.status = 'writeoff' THEN NULL WHEN assets.status IN ('ready', 'pending_return') THEN {$warehouse} ELSE COALESCE({$location}, {$warehouse}) END"),
            'status' => "CASE WHEN assets.returned_to_vendor_at IS NOT NULL THEN {$returnedRank} ELSE {$statusRank} END",
            // A lifetime warranty outlasts every date
            'cover' => "CASE WHEN assets.source = 'rented' THEN (SELECT contracts.end_date FROM contracts WHERE contracts.id = assets.contract_id)"
                ." WHEN assets.warranty_lifetime = 1 THEN '9999-12-31' ELSE assets.warranty_end END",
            'purchased' => 'assets.purchase_date',
            'handed_over' => "CASE WHEN assets.status IN ('ready', 'writeoff') THEN NULL ELSE (SELECT MAX(asset_transfers.created_at) FROM asset_transfers"
                ." WHERE asset_transfers.asset_id = assets.id AND asset_transfers.kind = 'handover') END",
            'supplier' => ListSort::text("(SELECT {$vendor} FROM vendors WHERE vendors.id = CASE WHEN assets.source = 'rented' THEN {$contractVendor} ELSE assets.vendor_id END)"),
            // A rented asset shows no price of its own
            'value' => "CASE WHEN assets.source = 'rented' THEN NULL ELSE assets.value END",
        ];
    }

    /**
     * The contract form's picker: free assets that are not written off, plus those on this contract (listed first).
     *
     * @return array{page: LengthAwarePaginator, rows: list<array<string, mixed>>}
     */
    public function linkable(?int $contractId, mixed $search): array
    {
        $query = Asset::query()
            ->with(['brand', 'model', 'category'])
            ->where(fn ($q) => $q->where(fn ($free) => $free->whereNull('contract_id')->where('status', '!=', AssetStatus::Writeoff))
                ->when($contractId, fn ($w) => $w->orWhere('contract_id', $contractId)));
        SearchTerms::apply($query, $search, [
            'asset_code',
            SearchTerms::related('brand', ['name']),
            SearchTerms::related('model', ['name']),
            SearchTerms::related('category', ['name', 'name_th']),
        ]);
        if ($contractId) {
            $query->orderByRaw('CASE WHEN contract_id = ? THEN 0 ELSE 1 END', [$contractId]);
        }
        $page = $query->orderBy('asset_code')->paginate(20);

        return [
            'page' => $page,
            'rows' => collect($page->items())->map(function (Asset $a) use ($contractId): array {
                $model = trim(($a->brand?->name ?? '').' '.($a->model?->name ?? ''));

                return [
                    'id' => $a->id,
                    'asset_code' => $a->asset_code,
                    // An asset with no brand or model is named by its type
                    'name' => $model ?: $a->category?->name,
                    'name_th' => $model ? null : $a->category?->name_th,
                    'type' => $a->category?->name,
                    'status' => $a->status->value,
                    'on_contract' => $contractId !== null && (int) $a->contract_id === $contractId,
                ];
            })->all(),
        ];
    }

    /**
     * Hardware contracts for the asset form (only they may hold assets); closed ones are offered only as the current contract.
     *
     * @return Collection<int, array<string, mixed>>
     */
    public function contractOptions(): Collection
    {
        return Contract::query()
            ->where('type', ContractType::Hardware)
            ->with('vendor')
            ->orderBy('code')
            ->get()
            ->map(fn (Contract $c) => [
                'id' => $c->id,
                'code' => $c->code,
                'vendor' => $c->vendor?->name,
                'vendor_th' => $c->vendor?->name_th,
                'details' => $c->details,
                'end_date' => $c->end_date?->toDateString(),
                'closed' => $c->cancelled_at !== null || $c->expired_at !== null,
            ]);
    }

    /**
     * Active employees who cannot accept a hand-over (no linked account), as id => 'no_account'.
     *
     * @return Collection<int, string>
     */
    public function recipientReadiness(): Collection
    {
        return Employee::where('status', EmployeeStatus::Active->value)
            ->whereNotIn('id', User::whereNotNull('employee_id')->select('employee_id'))
            ->pluck('id')
            ->mapWithKeys(fn (int $id) => [$id => 'no_account']);
    }

    /**
     * The labels Common assets carry now, by name, with how many carry each.
     *
     * @return Collection<int, array{label: string, assets_count: int}>
     */
    public function commonLabels(): Collection
    {
        return Asset::query()
            ->where('status', AssetStatus::Common)
            ->whereNotNull('owner')
            ->where('owner', '!=', '')
            ->groupBy('owner')
            ->orderBy('owner')
            ->selectRaw('owner as label, count(*) as assets_count')
            ->toBase()
            ->get()
            ->map(fn (object $row) => ['label' => $row->label, 'assets_count' => (int) $row->assets_count]);
    }

    /**
     * The assets the user's linked employee holds, newest first; none when the account has no employee.
     *
     * @return EloquentCollection<int, Asset>
     */
    public function mine(?User $user): EloquentCollection
    {
        $employee = $user?->linkedEmployee();
        if ($employee === null) {
            return new EloquentCollection;
        }

        return Asset::query()
            ->with(self::ROW_RELATIONS)
            ->where('owner_employee_id', $employee->id)
            ->latest('id')
            ->get();
    }

    /**
     * Ownership changes across all assets, newest first unless a column is picked (location corrections stay on each asset's own history).
     *
     * @return array{page: LengthAwarePaginator, rows: Collection<int, array<string, mixed>>}
     */
    public function transfers(mixed $search, int $perPage, mixed $sort = null): array
    {
        $query = AssetTransfer::with('performer.employee:id,first_name_th,last_name_th')->whereNot('kind', AssetTransferKind::Relocate)
            ->searchFor($search);
        if (! ListSort::apply($query, $sort, $this->transferSortColumns())) {
            $query->latest();
        }
        $page = $query->latest('id')->paginate($perPage);
        $rows = collect($page->items());
        $names = AssetTransfer::employeeNamesFor($rows);
        $namesTh = AssetTransfer::employeeThaiNamesFor($rows);

        return [
            'page' => $page,
            'rows' => $rows->map(fn (AssetTransfer $tr) => [
                'id' => $tr->id,
                // To the minute: several moves of one asset can share a day
                'date' => SystemTime::dateTime($tr->created_at),
                // The asset as it was named then, plus the id to open the record now
                'asset_id' => $tr->asset_id,
                'asset_tag' => $tr->asset_tag,
                'asset_model' => $tr->asset_model,
                'kind' => $tr->kind?->value,
                'from_owner' => $tr->from_owner,
                'to_owner' => $tr->to_owner,
                // Set only when that end was an employee
                'from_name' => $names[$tr->from_owner] ?? null,
                'to_name' => $names[$tr->to_owner] ?? null,
                'from_name_th' => $namesTh[$tr->from_owner] ?? null,
                'to_name_th' => $namesTh[$tr->to_owner] ?? null,
                'reason' => $tr->reason,
                'performed_by' => $tr->performed_by,
                'performed_by_th' => $tr->performer?->name_th,
            ]),
        ];
    }

    /**
     * What each column of the transfer log orders by; an end that is an employee code orders by that person's name.
     *
     * @return array<string, string>
     */
    private function transferSortColumns(): array
    {
        $employee = ListSort::employeeName();
        $end = fn (string $column) => ListSort::text("COALESCE((SELECT {$employee} FROM employees WHERE employees.code = {$column}), {$column})");

        return [
            'date' => 'asset_transfers.created_at',
            'asset' => ListSort::text('asset_transfers.asset_tag'),
            'event' => ListSort::rank('asset_transfers.kind', array_column(AssetTransferKind::cases(), 'value')),
            'from' => $end('asset_transfers.from_owner'),
            'to' => $end('asset_transfers.to_owner'),
            'by' => ListSort::text(ListSort::personName('asset_transfers.performed_by', 'asset_transfers.performed_by_user_id')),
        ];
    }
}
