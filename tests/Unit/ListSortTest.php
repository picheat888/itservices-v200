<?php

// ListSort takes only a known column and direction from ?sort=; anything else leaves the query alone.

namespace Tests\Unit;

use App\Models\Stock\StockItem;
use App\Support\ListSort;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ListSortTest extends TestCase
{
    private const COLUMNS = ['name' => 'name', 'last_move' => 'last_move_at'];

    public function test_a_known_key_orders_with_empty_values_last(): void
    {
        $query = StockItem::query();

        $this->assertTrue(ListSort::apply($query, 'last_move_desc', self::COLUMNS));
        $this->assertStringEndsWith('order by (last_move_at) IS NULL, last_move_at desc', $query->toSql());
    }

    #[DataProvider('refusedInputs')]
    public function test_anything_else_adds_no_order(mixed $input): void
    {
        $query = StockItem::query();

        $this->assertFalse(ListSort::apply($query, $input, self::COLUMNS));
        $this->assertStringNotContainsString('order by', $query->toSql());
    }

    /** @return array<string, array{mixed}> */
    public static function refusedInputs(): array
    {
        return [
            'nothing' => [null],
            'empty' => [''],
            'no direction' => ['name'],
            'unknown column' => ['foo_asc'],
            'unknown direction' => ['name_up'],
            'array' => [['name_asc']],
            'sql in the direction' => ['name_asc, (select 1)'],
            'trailing newline' => ["name_asc\n"],
        ];
    }
}
