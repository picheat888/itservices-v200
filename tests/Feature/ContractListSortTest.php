<?php

// The contract list orders by every column its table header offers, both ways, with closed contracts last.

namespace Tests\Feature;

use App\Models\Asset\Asset;
use App\Models\Contract\Contract;
use App\Models\Settings\Vendor;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ContractListSortTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'super']));
    }

    private function contract(string $code, string $name, array $extra = []): Contract
    {
        return Contract::create(['code' => $code, 'name' => $name, 'type' => 'software', 'start_date' => '2026-01-01', 'end_date' => today()->addDays(10), 'value' => 1, 'billing_cycle' => 'yearly', ...$extra]);
    }

    /** @return list<string> the contract names in the order the list answers */
    private function names(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/contracts?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'name');
    }

    /** Three live contracts whose order differs from column to column, and a closed one that would come first or last in each. */
    private function seedContracts(): void
    {
        $acme = Vendor::create(['name' => 'Acme', 'name_th' => 'ฮ แอคมี']);
        $zeta = Vendor::create(['name' => 'Zeta', 'name_th' => 'เก ซีตา']);

        $b = $this->contract('CT-3', 'B', ['vendor_id' => $zeta->id, 'type' => 'service', 'start_date' => '2026-02-01', 'end_date' => today()->addDays(5), 'value' => 300, 'total_value' => 300]);
        $this->contract('CT-1', 'C', ['vendor_id' => $acme->id, 'type' => 'software', 'start_date' => '2026-03-01', 'end_date' => today()->addDays(20), 'value' => 100, 'total_value' => 900]);
        $a = $this->contract('CT-2', 'A', ['type' => 'hardware', 'start_date' => '2026-01-01', 'end_date' => today()->subDays(5), 'value' => 200]);
        $this->contract('CT-0', '0 closed', ['type' => 'other', 'start_date' => '2020-01-01', 'end_date' => today()->subDays(900), 'value' => 9999, 'total_value' => 9999, 'cancelled_at' => now()]);

        foreach ([[$a, 2], [$b, 1]] as [$contract, $count]) {
            for ($i = 0; $i < $count; $i++) {
                Asset::create(['asset_code' => fake()->unique()->numerify('AS-#####'), 'status' => 'ready', 'contract_id' => $contract->id]);
            }
        }
    }

    public function test_every_column_orders_both_ways_with_closed_contracts_last(): void
    {
        $this->seedContracts();
        // key => [ascending names, names with no value]
        $orders = [
            'code' => [['C', 'A', 'B'], []],
            'name' => [['A', 'B', 'C'], []],
            'vendor' => [['C', 'B'], ['A']],
            'type' => [['C', 'A', 'B'], []],
            'start' => [['A', 'B', 'C'], []],
            'end' => [['A', 'B', 'C'], []],
            'days' => [['A', 'B', 'C'], []],
            'value' => [['C', 'A', 'B'], []],
            'total' => [['B', 'C'], ['A']],
            'assets' => [['C', 'B', 'A'], []],
        ];

        foreach ($orders as $key => [$filled, $empty]) {
            $this->assertSame([...$filled, ...$empty, '0 closed'], $this->names("sort={$key}_asc"), "{$key} ascending");
            $this->assertSame([...array_reverse($filled), ...$empty, '0 closed'], $this->names("sort={$key}_desc"), "{$key} descending");
        }
    }

    public function test_status_orders_by_urgency_and_brings_closed_contracts_up_when_reversed(): void
    {
        $this->contract('CT-1', 'cancelled', ['cancelled_at' => now()]);
        $this->contract('CT-2', 'expired', ['expired_at' => now(), 'cancelled_at' => now()]);
        $this->contract('CT-3', 'active');
        $this->contract('CT-4', 'today', ['end_date' => today()]);
        $this->contract('CT-5', 'overdue', ['end_date' => today()->subDay()]);

        $order = ['overdue', 'today', 'active', 'expired', 'cancelled'];
        $this->assertSame($order, $this->names('sort=status_asc'));
        $this->assertSame(array_reverse($order), $this->names('sort=status_desc'));
    }

    public function test_the_vendor_orders_by_the_name_the_reader_sees(): void
    {
        $this->seedContracts();

        $this->assertSame(['C', 'B', 'A', '0 closed'], $this->names('sort=vendor_asc'));
        // The test database has no Thai word order: ฮ comes before เ there
        $this->contract('CT-9', 'D', ['vendor_id' => Vendor::create(['name' => 'Alpha', 'name_th' => 'ก อัลฟา'])->id]);
        $this->assertSame('D', $this->names('sort=vendor_asc', 'th')[0]);
        $this->assertSame('C', $this->names('sort=vendor_asc')[0]);
    }

    public function test_an_unusable_sort_keeps_the_default_order(): void
    {
        $this->seedContracts();
        $default = ['A', 'B', 'C', '0 closed'];

        $this->assertSame($default, $this->names());
        foreach (['created_desc', 'cancelled_at_asc', 'end', 'end_asc;drop', ''] as $sort) {
            $this->assertSame($default, $this->names('sort='.urlencode($sort)), $sort);
        }
        $this->assertSame($default, $this->names('sort[]=end_desc'));
    }

    public function test_equal_values_never_repeat_across_pages(): void
    {
        foreach (range(1, 7) as $i) {
            $this->contract("CT-{$i}", "N{$i}");
        }

        foreach (['value_asc', 'status_desc', 'vendor_asc', 'assets_desc'] as $sort) {
            $seen = [];
            foreach ([1, 2, 3] as $page) {
                $seen = [...$seen, ...$this->names("sort={$sort}&per_page=3&page={$page}")];
            }
            $this->assertCount(7, array_unique($seen), $sort);
        }
    }
}
