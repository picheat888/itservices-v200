<?php

// The contract list page: sort (closed contracts last), search, type and the expiring / expired tabs.

namespace App\Services\Contract;

use App\Enums\Asset\AssetStatus;
use App\Enums\Contract\ContractType;
use App\Models\Contract\Contract;
use App\Support\ListSort;
use App\Support\SearchTerms;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;

class ContractListService
{
    /** @param  array{sort: mixed, search: mixed, type: mixed, tab: mixed, per_page: int}  $filters */
    public function page(array $filters): LengthAwarePaginator
    {
        $query = Contract::query()
            ->with('vendor')
            ->withCount([
                'assets',
                'assets as open_assets_count' => fn ($assets) => $assets->where('status', '!=', AssetStatus::Writeoff->value),
            ]);

        // Closed contracts stay at the bottom whatever the sort, except when sorting by status itself
        if (! in_array($filters['sort'], ['status_asc', 'status_desc'], true)) {
            $query->orderByRaw('(cancelled_at IS NOT NULL OR expired_at IS NOT NULL)');
        }
        if (! ListSort::apply($query, $filters['sort'], $this->sortColumns())) {
            $query->orderBy('end_date');
        }
        // Tie-breaker so equal dates or values never swap or repeat across pages
        $query->orderBy('id');

        SearchTerms::apply($query, $filters['search'], [
            'code', 'name', 'details',
            SearchTerms::related('vendor', ['name', 'name_th']),
        ]);

        if ($filters['type'] !== null) {
            $query->where('type', $filters['type']);
        }

        if ($filters['tab'] === 'expiring') {
            $query->expiring();
        }

        if ($filters['tab'] === 'expired') {
            $query->expired();
        }

        return $query->paginate($filters['per_page']);
    }

    /** @return array<string, string> */
    private function sortColumns(): array
    {
        $vendorName = ListSort::localName('vendors');

        return [
            'code' => ListSort::text('contracts.code'),
            'name' => ListSort::text('contracts.name'),
            'vendor' => ListSort::text("(SELECT {$vendorName} FROM vendors WHERE vendors.id = contracts.vendor_id)"),
            'type' => ListSort::rank('contracts.type', array_column(ContractType::cases(), 'value')),
            'start' => 'contracts.start_date',
            'end' => 'contracts.end_date',
            'days' => 'contracts.end_date',
            'value' => 'contracts.value',
            'total' => 'contracts.total_value',
            'assets' => 'assets_count',
            'status' => Contract::statusRankSql(),
        ];
    }
}
