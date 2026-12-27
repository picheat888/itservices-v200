<?php

// The asset register and the transfer log order by every column their table headers offer, both ways, with blanks last.

namespace Tests\Feature;

use App\Models\Asset\Asset;
use App\Models\Asset\AssetTransfer;
use App\Models\Contract\Contract;
use App\Models\Employee\Employee;
use App\Models\Settings\AssetModel;
use App\Models\Settings\Brand;
use App\Models\Settings\Category;
use App\Models\Settings\Location;
use App\Models\Settings\Vendor;
use App\Models\Stock\Warehouse;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AssetListSortTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'super']));
    }

    /** @return list<string> the asset codes in the order the register answers */
    private function codes(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/assets?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'asset_code');
    }

    /** @return list<string> the asset codes in the order the transfer log answers */
    private function moves(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/assets/transfers?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'asset_tag');
    }

    private function asset(string $code, array $extra = []): Asset
    {
        return Asset::create(['asset_code' => $code, 'status' => 'ready', 'source' => 'purchased', ...$extra]);
    }

    private function move(string $tag, array $extra = []): AssetTransfer
    {
        $move = new AssetTransfer(['asset_id' => $this->asset("{$tag}-asset")->id, 'asset_tag' => $tag, 'asset_model' => 'M', 'kind' => 'handover', 'to_owner' => 'Pool', ...$extra]);
        $move->created_at = $extra['created_at'] ?? now();
        $move->save();

        return $move;
    }

    /** Asserts a key both ways: `$filled` ascending, then the rows with no value in the list's own order. */
    private function assertBothWays(callable $list, string $key, array $filled, array $blank): void
    {
        $this->assertSame([...$filled, ...$blank], $list("sort={$key}_asc"), "{$key} ascending");
        $this->assertSame([...array_reverse($filled), ...$blank], $list("sort={$key}_desc"), "{$key} descending");
    }

    public function test_every_column_of_the_register_orders_both_ways_with_blanks_last(): void
    {
        $dell = Brand::create(['name' => 'Dell']);
        $acer = Brand::create(['name' => 'Acer']);
        $laptop = Category::create(['name' => 'Laptop']);
        $screen = Category::create(['name' => 'Screen']);
        $north = Warehouse::create(['name' => 'North']);
        $attic = Location::create(['name' => 'Attic']);
        $acme = Vendor::create(['name' => 'Acme']);
        $zeta = Vendor::create(['name' => 'Zeta']);
        $holder = Employee::create(['first_name' => 'Anan', 'last_name' => 'B']);
        $lease = Contract::create(['code' => 'CT-1', 'name' => 'Lease', 'type' => 'hardware', 'vendor_id' => $zeta->id, 'start_date' => '2026-01-01', 'end_date' => '2027-06-01', 'value' => 9999, 'billing_cycle' => 'monthly']);
        $modelOf = fn (Brand $brand, string $name) => AssetModel::create(['name' => $name, 'brand_id' => $brand->id, 'category_id' => $laptop->id])->id;

        // Its warehouse is hidden behind its location, since it is in use
        $a = $this->asset('A', ['brand_id' => $dell->id, 'model_id' => $modelOf($dell, 'A1'), 'category_id' => $screen->id, 'serial' => 'S2', 'status' => 'deployed', 'owner_employee_id' => $holder->id, 'owner' => 'ZZZ', 'location_id' => $attic->id, 'warehouse_id' => $north->id, 'warranty_lifetime' => true, 'purchase_date' => '2026-02-01', 'vendor_id' => $acme->id, 'value' => 500]);
        $b = $this->asset('B', ['brand_id' => $acer->id, 'model_id' => $modelOf($acer, 'Z9'), 'category_id' => $laptop->id, 'serial' => 'S1', 'status' => 'common', 'owner' => 'Meeting room', 'warehouse_id' => $north->id, 'warranty_end' => '2027-01-01', 'purchase_date' => '2026-01-01', 'value' => 100]);
        // Rented: the lease's end and lessor count, its price does not
        $c = $this->asset('C', ['source' => 'rented', 'contract_id' => $lease->id, 'vendor_id' => $acme->id, 'warranty_end' => '2020-01-01', 'value' => 50]);
        foreach ([[$a, '2026-03-01'], [$a, '2026-05-01'], [$b, '2026-04-01'], [$c, '2026-06-01']] as [$asset, $date]) {
            $move = new AssetTransfer(['asset_id' => $asset->id, 'asset_tag' => $asset->asset_code, 'asset_model' => 'M', 'kind' => 'handover', 'to_owner' => 'x']);
            $move->created_at = $date;
            $move->save();
        }

        $orders = [
            'code' => [['A', 'B', 'C'], []],
            'model' => [['B', 'A'], ['C']],
            'type' => [['B', 'A'], ['C']],
            'serial' => [['B', 'A'], ['C']],
            'holder' => [['A', 'B'], ['C']],
            'place' => [['A', 'B'], ['C']],
            'status' => [['C', 'A', 'B'], []],
            'cover' => [['B', 'C', 'A'], []],
            'purchased' => [['B', 'A'], ['C']],
            // C is back in the pool, so its old hand-over is not shown
            'handed_over' => [['B', 'A'], ['C']],
            'supplier' => [['A', 'C'], ['B']],
            'value' => [['B', 'A'], ['C']],
        ];
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertBothWays($this->codes(...), $key, $filled, $blank);
        }
    }

    public function test_a_written_off_asset_orders_as_a_blank_place_and_keeps_its_warehouse(): void
    {
        $north = Warehouse::create(['name' => 'North']);
        $attic = Warehouse::create(['name' => 'Attic']);
        $this->asset('N', ['warehouse_id' => $north->id]);
        $this->asset('A', ['warehouse_id' => $attic->id]);
        $gone = $this->asset('GONE', ['status' => 'writeoff', 'warehouse_id' => $attic->id]);

        $this->assertBothWays($this->codes(...), 'place', ['A', 'N'], ['GONE']);
        $this->assertSame($attic->id, $gone->fresh()->warehouse_id);
    }

    public function test_the_warehouse_filter_leaves_out_written_off_assets(): void
    {
        $attic = Warehouse::create(['name' => 'Attic']);
        $this->asset('A', ['warehouse_id' => $attic->id]);
        $this->asset('BACK', ['status' => 'pending_return', 'warehouse_id' => $attic->id]);
        $this->asset('GONE', ['status' => 'writeoff', 'warehouse_id' => $attic->id]);

        $this->assertSame(['BACK', 'A'], $this->codes('warehouse=Attic'));
        $this->assertSame([], $this->codes('warehouse=Attic&status=writeoff'));
        $this->assertSame(['GONE'], $this->codes('status=writeoff'));
        $this->assertSame(['GONE', 'BACK', 'A'], $this->codes());
    }

    public function test_status_follows_the_workflow_with_assets_returned_to_the_lessor_last(): void
    {
        $order = ['ready', 'pending_acceptance', 'deployed', 'common', 'pending_return', 'writeoff'];
        $this->asset('returned', ['status' => 'writeoff', 'source' => 'rented', 'returned_to_vendor_at' => now()]);
        foreach (array_reverse($order) as $status) {
            $this->asset($status, ['status' => $status]);
        }

        $this->assertBothWays($this->codes(...), 'status', [...$order, 'returned'], []);
    }

    public function test_names_order_by_what_the_reader_sees(): void
    {
        $first = Employee::create(['first_name' => 'Anan', 'last_name' => 'B', 'first_name_th' => 'ฮานัน', 'last_name_th' => 'บ']);
        $second = Employee::create(['first_name' => 'Zeta', 'last_name' => 'C', 'first_name_th' => 'กานต์', 'last_name_th' => 'ค']);
        $this->asset('A', ['status' => 'deployed', 'owner_employee_id' => $first->id]);
        $this->asset('Z', ['status' => 'deployed', 'owner_employee_id' => $second->id]);

        $this->assertSame(['A', 'Z'], $this->codes('sort=holder_asc'));
        $this->assertSame(['Z', 'A'], $this->codes('sort=holder_asc', 'th'));
    }

    public function test_a_sorted_page_never_repeats_or_drops_a_row(): void
    {
        foreach (range(1, 25) as $i) {
            $this->asset(sprintf('A%02d', $i));
        }

        $seen = [...$this->codes('sort=status_asc&per_page=20'), ...$this->codes('sort=status_asc&per_page=20&page=2')];
        $this->assertCount(25, array_unique($seen));
    }

    public function test_sorting_keeps_the_filters_and_the_search(): void
    {
        $this->asset('KEEP-1', ['status' => 'common', 'serial' => 'B']);
        $this->asset('KEEP-2', ['status' => 'common', 'serial' => 'A']);
        $this->asset('KEEP-3', ['serial' => 'C']);
        $this->asset('OTHER', ['status' => 'common', 'serial' => 'D']);

        $this->assertSame(['KEEP-2', 'KEEP-1'], $this->codes('search=KEEP&status=common&sort=serial_asc'));
    }

    public function test_every_column_of_the_transfer_log_orders_both_ways(): void
    {
        $anan = Employee::create(['first_name' => 'Anan', 'last_name' => 'B', 'first_name_th' => 'ฮานัน', 'last_name_th' => 'บ']);
        $this->move('T3', ['created_at' => '2026-01-01', 'kind' => 'handover', 'from_owner' => 'Store', 'to_owner' => $anan->code, 'performed_by' => 'Nid']);
        $this->move('T1', ['created_at' => '2026-03-01', 'kind' => 'recall', 'from_owner' => $anan->code, 'to_owner' => 'Store', 'performed_by' => 'Bee']);
        $this->move('T2', ['created_at' => '2026-02-01', 'kind' => 'return', 'to_owner' => 'Pool']);
        $this->move('T0', ['kind' => 'relocate']);

        $orders = [
            'date' => [['T3', 'T2', 'T1'], []],
            'asset' => [['T1', 'T2', 'T3'], []],
            'event' => [['T3', 'T2', 'T1'], []],
            'from' => [['T1', 'T3'], ['T2']],
            'to' => [['T3', 'T2', 'T1'], []],
            'by' => [['T1', 'T3'], ['T2']],
        ];
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertBothWays($this->moves(...), $key, $filled, $blank);
        }
        // In Thai the employee's Thai name counts: ฮ comes after every English label
        $this->assertSame('T3', $this->moves('sort=to_desc', 'th')[0]);
    }

    public function test_an_unusable_sort_keeps_newest_first(): void
    {
        foreach (['A', 'B', 'C'] as $i => $code) {
            $this->move($code, ['created_at' => sprintf('2026-01-%02d', $i + 1)]);
        }
        foreach (['', 'sort=reason_asc', 'sort=tag_asc', 'sort=code', 'sort='.urlencode('code_asc;drop'), 'sort[]=code_asc'] as $query) {
            $this->assertSame(['C-asset', 'B-asset', 'A-asset'], $this->codes($query), $query);
            $this->assertSame(['C', 'B', 'A'], $this->moves($query), $query);
        }
    }
}
