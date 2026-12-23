<?php

// The four Stock lists order by every column their table headers offer, both ways, with empty values last.

namespace Tests\Feature;

use App\Models\Employee\Employee;
use App\Models\Settings\Category;
use App\Models\Settings\Unit;
use App\Models\Settings\WarrantyType;
use App\Models\Stock\StockCount;
use App\Models\Stock\StockItem;
use App\Models\Stock\StockLot;
use App\Models\Stock\StockMovement;
use App\Models\Stock\StockRequest;
use App\Models\User;
use App\Services\Stock\StockNotificationService;
use App\Services\Stock\StockRequestService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StockListSortTest extends TestCase
{
    use RefreshDatabase;

    private User $viewer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->viewer = User::factory()->create(['role' => 'super']);
    }

    /** @return list<mixed> the $field of every row, in the order the list answers */
    private function column(string $url, string $field, string $locale = 'en'): array
    {
        $response = $this->actingAs($this->viewer)->getJson($url, ['X-Locale' => $locale])->assertOk();

        return array_column($response->json('data'), $field);
    }

    /**
     * Checks each key both ways: the filled rows turn round, the empty ones stay last.
     *
     * @param  array<string, array{0: list<string>, 1?: list<string>}>  $orders  key => [ascending labels, labels with no value]
     */
    private function assertOrders(string $endpoint, string $field, array $orders): void
    {
        foreach ($orders as $key => $order) {
            $empty = $order[1] ?? [];
            $this->assertSame([...$order[0], ...$empty], $this->column("{$endpoint}?sort={$key}_asc", $field), "{$key} ascending");
            $this->assertSame([...array_reverse($order[0]), ...$empty], $this->column("{$endpoint}?sort={$key}_desc", $field), "{$key} descending");
        }
    }

    private function personUser(string $name, ?string $thaiFirstName): User
    {
        $employee = Employee::create(['code' => 'E'.fake()->unique()->numerify('####'), 'first_name' => $name, 'last_name' => 'X', 'first_name_th' => $thaiFirstName, 'last_name_th' => $thaiFirstName ? 'ก' : null, 'status' => 'active']);

        return User::factory()->create(['name' => $name, 'employee_id' => $employee->id]);
    }

    private function item(string $sku, string $name, array $extra = []): StockItem
    {
        return StockItem::create(['sku' => $sku, 'name' => $name, 'current_stock' => 5, 'min_stock' => 1, 'max_stock' => 10, 'last_move_at' => now(), ...$extra]);
    }

    private function lot(StockItem $item, int $qty, float $unitCost): void
    {
        StockLot::create(['stock_item_id' => $item->id, 'unit_cost' => $unitCost, 'qty_received' => $qty, 'qty_remaining' => $qty, 'received_at' => now()]);
    }

    /** Four items whose order differs from column to column. */
    private function seedItems(): void
    {
        $cable = Category::create(['name' => 'Cable', 'name_th' => 'ฮ สาย']);
        $toner = Category::create(['name' => 'Toner', 'name_th' => 'ก หมึก']);
        [$box, $piece] = [Unit::create(['name' => 'box']), Unit::create(['name' => 'piece'])];
        [$oneYear, $twoYears] = [WarrantyType::create(['name' => '1 year']), WarrantyType::create(['name' => '2 years'])];

        // B low, D out, A dead, C over
        $this->lot($this->item('SK-3', 'B', ['category_id' => $toner->id, 'unit_id' => $box->id, 'warranty_type_id' => $twoYears->id, 'current_stock' => 2, 'min_stock' => 4, 'last_move_at' => now()->subDays(5)]), 2, 50);
        $this->item('SK-1', 'D', ['current_stock' => 0, 'last_move_at' => null]);
        $this->lot($this->item('SK-4', 'A', ['category_id' => $cable->id, 'unit_id' => $piece->id, 'warranty_type_id' => $oneYear->id, 'current_stock' => 5, 'last_move_at' => now()->subDays(200)]), 5, 10);
        $this->lot($this->item('SK-2', 'C', ['current_stock' => 20, 'last_move_at' => now()]), 20, 7.5);
    }

    public function test_items_order_by_every_column(): void
    {
        $this->seedItems();

        $this->assertOrders('/api/stock-items', 'name', [
            'sku' => [['D', 'C', 'B', 'A']],
            'name' => [['A', 'B', 'C', 'D']],
            'stock' => [['D', 'B', 'A', 'C']],
            'cost' => [['D', 'C', 'A', 'B']],
            'value' => [['D', 'A', 'B', 'C']],
            'status' => [['D', 'B', 'C', 'A']],
            'last_move' => [['A', 'B', 'C'], ['D']],
        ]);
        // C and D have no category, unit or warranty: last both ways, in id order between themselves
        $this->assertOrders('/api/stock-items', 'name', [
            'category' => [['A', 'B'], ['D', 'C']],
            'unit' => [['B', 'A'], ['D', 'C']],
            'warranty' => [['A', 'B'], ['D', 'C']],
        ]);
    }

    public function test_item_status_order_ends_with_dead_then_ok(): void
    {
        $this->item('SK-1', 'ok');
        $this->item('SK-2', 'z dead', ['last_move_at' => now()->subDays(StockItem::DEAD_STOCK_DAYS + 1)]);
        $this->item('SK-3', 'still ok', ['last_move_at' => now()->subDays(StockItem::DEAD_STOCK_DAYS)]);
        $this->item('SK-4', 'never moved', ['last_move_at' => null]);

        $this->assertSame(['dead', 'ok', 'ok', 'ok'], $this->column('/api/stock-items?sort=status_asc', 'status'));
    }

    public function test_category_orders_by_the_name_the_reader_sees(): void
    {
        $this->seedItems();

        $this->assertSame(['A', 'B', 'D', 'C'], $this->column('/api/stock-items?sort=category_asc', 'name'));
        $this->assertSame(['B', 'A', 'D', 'C'], $this->column('/api/stock-items?sort=category_asc', 'name', 'th'));
    }

    public function test_an_unusable_sort_keeps_the_default_order(): void
    {
        $this->seedItems();

        foreach (['', 'sort=bar_asc', 'sort[]=name_desc', 'sort=moved_at_desc', 'all=1'] as $query) {
            $this->assertSame(['A', 'B', 'C', 'D'], $this->column("/api/stock-items?{$query}", 'name'), $query);
        }
    }

    public function test_equal_values_page_without_repeating_or_skipping(): void
    {
        for ($n = 1; $n <= 25; $n++) {
            $this->item("SK-{$n}", "Item {$n}");
        }
        $seen = [];
        foreach ([1, 2, 3] as $page) {
            $seen = [...$seen, ...$this->column("/api/stock-items?per_page=10&page={$page}&sort=category_asc", 'id')];
        }

        $this->assertSame(StockItem::orderBy('id')->pluck('id')->all(), $seen);
    }

    public function test_movements_order_by_every_column(): void
    {
        [$anna, $boris] = [$this->personUser('Anna', 'ฮานะ'), $this->personUser('Boris', 'กมล')];
        [$mouse, $cable] = [$this->item('SK-1', 'Mouse'), $this->item('SK-2', 'Cable')];
        $row = fn (string $doc, array $data) => StockMovement::create(['doc_no' => $doc, 'moved_at' => now(), ...$data]);
        $row('M2', ['type' => 'issue', 'stock_item_id' => $mouse->id, 'qty' => 9, 'unit_cost' => 1, 'from_label' => 'WH-B', 'to_label' => 'Zed', 'reference' => 'R1', 'recorded_by' => 'Boris', 'user_id' => $boris->id, 'moved_at' => now()->subDays(1)]);
        $row('M1', ['type' => 'receive', 'stock_item_id' => $cable->id, 'qty' => 2, 'unit_cost' => 30, 'from_label' => 'Vendor', 'to_label' => 'WH-A', 'reference' => 'R2', 'recorded_by' => 'Anna', 'user_id' => $anna->id, 'moved_at' => now()->subDays(3)]);

        $this->assertOrders('/api/stock-movements', 'doc_no', [
            'doc_no' => [['M1', 'M2']],
            'moved_at' => [['M1', 'M2']],
            'type' => [['M1', 'M2']],
            'item' => [['M1', 'M2']],
            'qty' => [['M1', 'M2']],
            'unit_cost' => [['M2', 'M1']],
            'value' => [['M2', 'M1']],
            'from' => [['M1', 'M2']],
            'to' => [['M1', 'M2']],
            'reference' => [['M2', 'M1']],
            'recorded_by' => [['M1', 'M2']],
        ]);
        $this->assertSame(['M2', 'M1'], $this->column('/api/stock-movements?sort=recorded_by_asc', 'doc_no', 'th'));

        $row('M3', ['type' => 'transfer', 'stock_item_id' => $cable->id, 'qty' => 5, 'moved_at' => now()]);
        foreach (['unit_cost', 'value', 'from', 'to', 'reference', 'recorded_by'] as $key) {
            $this->assertSame('M3', $this->column("/api/stock-movements?sort={$key}_asc", 'doc_no')[2], $key);
            $this->assertSame('M3', $this->column("/api/stock-movements?sort={$key}_desc", 'doc_no')[2], $key);
        }
        foreach (['', '?sort=name_asc', '?sort[]=qty_asc'] as $query) {
            $this->assertSame(['M3', 'M2', 'M1'], $this->column("/api/stock-movements{$query}", 'doc_no'));
        }
    }

    public function test_requests_order_by_every_column(): void
    {
        [$anna, $boris] = [$this->personUser('Anna', 'ฮานะ'), $this->personUser('Boris', 'กมล')];
        $mouse = $this->item('SK-1', 'Mouse', ['unit_id' => Unit::create(['name' => 'box'])->id]);
        $cable = $this->item('SK-2', 'Cable', ['unit_id' => Unit::create(['name' => 'roll'])->id]);
        $row = function (string $reference, int $daysAgo, array $data): void {
            $request = StockRequest::create(['reference' => $reference, 'reason' => 'Need', ...$data]);
            $request->forceFill(['created_at' => now()->subDays($daysAgo)])->save();
        };
        $row('Q1', 4, ['stock_item_id' => $mouse->id, 'user_id' => $boris->id, 'requester_name' => 'Boris', 'qty' => 3, 'status' => 'fulfilled', 'approved_at' => now()->subDays(2), 'fulfilled_at' => now()->subDays(1)]);
        $row('Q2', 9, ['stock_item_id' => $cable->id, 'user_id' => $anna->id, 'requester_name' => 'Anna', 'qty' => 8, 'status' => 'rejected', 'rejected_at' => now()->subDays(6)]);
        $row('Q3', 6, ['stock_item_id' => $cable->id, 'user_id' => $anna->id, 'requester_name' => 'Anna', 'qty' => 5, 'status' => 'pending']);

        $this->assertOrders('/api/stock-requests', 'reference', [
            'reference' => [['Q1', 'Q2', 'Q3']],
            'requested_at' => [['Q2', 'Q3', 'Q1']],
            'qty' => [['Q1', 'Q3', 'Q2']],
            'status' => [['Q3', 'Q1', 'Q2']],
            'decided' => [['Q2', 'Q1'], ['Q3']],
            'fulfilled' => [['Q1'], ['Q3', 'Q2']],
        ]);
        $first = fn (string $sort, string $locale = 'en') => $this->column("/api/stock-requests?sort={$sort}", 'reference', $locale)[0];
        $this->assertSame(['Q1', 'Q3'], [$first('requester_desc'), $first('requester_asc')]);
        $this->assertSame('Q1', $first('requester_asc', 'th'));
        $this->assertSame(['Q3', 'Q1'], [$first('item_asc'), $first('item_desc')]);
        $this->assertSame(['Q1', 'Q3'], [$first('unit_asc'), $first('unit_desc')]);

        foreach (['', '?sort=moved_at_asc', '?sort[]=qty_asc'] as $query) {
            $this->assertSame(['Q3', 'Q1', 'Q2'], $this->column("/api/stock-requests{$query}", 'reference'));
        }
        $this->actingAs($this->viewer)->getJson('/api/stock-requests?sort=qty_desc&status=rejected')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('meta.pending', 1)->assertJsonPath('meta.outstanding', 1);
    }

    public function test_sorting_never_widens_what_a_requester_sees(): void
    {
        $own = $this->personUser('Own', null);
        $this->mock(StockNotificationService::class)->shouldIgnoreMissing();
        $item = $this->item('SK-1', 'Mouse');
        $mine = StockRequest::create(['reference' => 'Q1', 'reason' => 'x', 'stock_item_id' => $item->id, 'user_id' => $own->id, 'requester_name' => 'Own', 'qty' => 1, 'status' => 'pending']);
        StockRequest::create(['reference' => 'Q2', 'reason' => 'x', 'stock_item_id' => $item->id, 'user_id' => $this->viewer->id, 'requester_name' => 'Other', 'qty' => 9, 'status' => 'pending']);

        $this->assertSame([$mine->id], StockRequest::query()->visibleTo($own)->pluck('id')->all());
        $page = app(StockRequestService::class)->page($own, null, null, 10, 'qty_desc');
        $this->assertSame([$mine->id], collect($page['page']->items())->pluck('id')->all());
        $this->assertSame(1, $page['pending']);
    }

    public function test_counts_order_by_every_column(): void
    {
        [$anna, $boris] = [$this->personUser('Anna', 'ฮานะ'), $this->personUser('Boris', 'กมล')];
        Category::create(['name' => 'Cable', 'name_th' => 'ฮ สาย']);
        Category::create(['name' => 'Toner', 'name_th' => 'ก หมึก']);
        $items = [$this->item('SK-1', 'Mouse'), $this->item('SK-2', 'Cable')];
        $row = function (string $reference, int $daysAgo, int $counted, array $data) use ($items): void {
            $count = StockCount::create(['reference' => $reference, ...$data]);
            $count->forceFill(['created_at' => now()->subDays($daysAgo)])->save();
            foreach ($items as $place => $item) {
                $count->lines()->create(['stock_item_id' => $item->id, 'system_qty' => 5, 'counted_qty' => $place < $counted ? 5 : null]);
            }
        };
        $row('C2', 1, 1, ['warehouse' => 'WH-A', 'category' => 'Toner', 'counted_by' => $anna->id, 'status' => 'draft']);
        $row('C1', 5, 2, ['warehouse' => 'WH-B', 'category' => 'Cable', 'counted_by' => $boris->id, 'status' => 'committed']);

        $this->assertOrders('/api/stock-counts', 'reference', [
            'reference' => [['C1', 'C2']],
            'created_at' => [['C1', 'C2']],
            'warehouse' => [['C2', 'C1']],
            'category' => [['C1', 'C2']],
            'counted_by' => [['C2', 'C1']],
            'progress' => [['C2', 'C1']],
            'status' => [['C2', 'C1']],
        ]);
        $this->assertSame(['C2', 'C1'], $this->column('/api/stock-counts?sort=category_asc', 'reference', 'th'));
        $this->assertSame(['C1', 'C2'], $this->column('/api/stock-counts?sort=counted_by_asc', 'reference', 'th'));

        StockCount::create(['reference' => 'C3', 'status' => 'draft']);
        foreach (['warehouse', 'category', 'counted_by', 'progress'] as $key) {
            $this->assertSame('C3', $this->column("/api/stock-counts?sort={$key}_desc", 'reference')[2], $key);
        }
        foreach (['', '?sort=qty_asc', '?sort[]=reference_asc'] as $query) {
            $this->assertSame(['C3', 'C1', 'C2'], $this->column("/api/stock-counts{$query}", 'reference'));
        }
    }
}
