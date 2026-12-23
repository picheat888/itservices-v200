<?php

// The stock count list page: newest session first, or the order picked in the table header.

namespace App\Services\Stock;

use App\Enums\Stock\StockCountStatus;
use App\Models\Stock\StockCount;
use App\Support\ListSort;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;

class StockCountListService
{
    public function page(mixed $sort, int $perPage): LengthAwarePaginator
    {
        $query = StockCount::with('countedBy.employee')
            ->withCount([
                'lines',
                'lines as counted_lines_count' => fn ($q) => $q->whereNotNull('counted_qty'),
                'lines as differing_lines_count' => fn ($q) => $q->whereNotNull('counted_qty')->whereColumn('counted_qty', '!=', 'system_qty'),
            ]);

        ListSort::apply($query, $sort, $this->sortColumns());

        return $query->latest('id')->paginate($perPage);
    }

    /** @return array<string, string> */
    private function sortColumns(): array
    {
        $categoryName = ListSort::localName('categories');
        $counterName = '(SELECT users.name FROM users WHERE users.id = stock_counts.counted_by)';

        return [
            'reference' => ListSort::text('stock_counts.reference'),
            'created_at' => 'stock_counts.created_at',
            'warehouse' => ListSort::text('stock_counts.warehouse'),
            // The session stores the category's main name; one renamed since keeps the stored text
            'category' => ListSort::text("COALESCE((SELECT {$categoryName} FROM categories WHERE categories.name = stock_counts.category LIMIT 1), stock_counts.category)"),
            'counted_by' => ListSort::text(ListSort::personName($counterName, 'stock_counts.counted_by')),
            'progress' => 'counted_lines_count * 1.0 / NULLIF(lines_count, 0)',
            'status' => ListSort::rank('stock_counts.status', array_column(StockCountStatus::cases(), 'value')),
        ];
    }
}
