<?php

namespace Tests\Feature;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Asset\Asset;
use App\Models\Asset\AssetTransfer;
use App\Models\Contract\Contract;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\Settings\AssetModel;
use App\Models\Settings\Brand;
use App\Models\Settings\Category;
use App\Models\Settings\Location;
use App\Models\Settings\Vendor;
use App\Models\Settings\WriteoffReason;
use App\Models\Stock\Warehouse;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Services\Asset\AssetService;
use Database\Seeders\WriteoffReasonSeeder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AssetApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // The standard write-off reasons (a fresh install gets them from DatabaseSeeder).
        $this->seed(WriteoffReasonSeeder::class);
    }

    private function super(): User
    {
        return User::factory()->create(['role' => 'super']);
    }

    /** Create an asset model (Master Data) and return its id — asset POSTs now send model_id. */
    private function modelId(string $name = 'Test Model'): int
    {
        return AssetModel::create(['name' => $name])->id;
    }

    /**
     * Resolve a category (Master Data) by name and return its id — asset POSTs send category_id.
     * Uses firstOrCreate (idempotent, like AssetFactory) so it never collides on categories.name
     * with a category the factory already created for the same test.
     */
    private function categoryId(string $name = 'Laptop'): int
    {
        return Category::firstOrCreate(['name' => $name])->id;
    }

    /** Create a vendor (Master Data) and return its id — purchased asset POSTs now send vendor_id. */
    private function vendorId(string $name = 'Acme Vendor'): int
    {
        return Vendor::create(['name' => $name])->id;
    }

    /** A reason from the standard list the migration starts with. */
    private function writeoffReasonId(): int
    {
        return (int) WriteoffReason::where('name', 'หมดอายุการใช้งาน / ล้าสมัย')->value('id');
    }

    public function test_guests_cannot_list_assets(): void
    {
        $this->getJson('/api/assets')->assertUnauthorized();
    }

    public function test_super_can_register_and_list_an_asset(): void
    {
        $this->actingAs($this->super());

        $payload = [
            'category_id' => $this->categoryId('laptop'),
            'source' => 'purchased',
            'model_id' => $this->modelId('Dell Latitude 5440'),
            'vendor_id' => $this->vendorId(),
            'owner' => 'EMP-1042',
            'value' => 32100,
            'purchase_date' => '2025-01-10',
            'warranty_end' => '2028-01-10',
        ];

        $this->postJson('/api/assets', $payload)
            ->assertCreated()
            ->assertJsonPath('data.model', 'Dell Latitude 5440')
            ->assertJsonPath('data.value_display', '฿32,100.00')
            ->assertJsonPath('data.value_cycle', null)
            ->assertJsonPath('data.status', 'ready')
            // "Registered" reflects when the row was created in this system (created_at).
            ->assertJsonPath('data.registered_date', now()->toDateString());

        $this->getJson('/api/assets')->assertOk()->assertJsonCount(1, 'data');
    }

    /** UAT AST-01-04: a model moved to another brand while the form was open is refused as model_moved; an edit that keeps brand and model as they are still saves. */
    public function test_a_model_of_another_brand_is_refused_unless_the_asset_already_had_it(): void
    {
        $this->actingAs($this->super());
        $brandA = Brand::create(['name' => 'UAT Brand A']);
        $brandB = Brand::create(['name' => 'UAT Brand B']);
        $model = AssetModel::create(['name' => 'Moving Model', 'brand_id' => $brandA->id]);
        $payload = [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'brand_id' => $brandA->id, 'model_id' => $model->id,
            'vendor_id' => $this->vendorId(), 'value' => 1000, 'purchase_date' => '2026-01-10', 'warranty_end' => '2027-01-10',
        ];
        $id = $this->postJson('/api/assets', $payload)->assertCreated()->json('data.id');

        // Someone moves the model to brand B meanwhile
        $model->update(['brand_id' => $brandB->id]);

        $this->postJson('/api/assets', $payload)->assertStatus(422)->assertJsonPath('errors.model_id', ['model_moved']);
        // Editing other fields of the asset that already holds that pair keeps working
        $this->putJson("/api/assets/{$id}", ['serial' => 'SN-KEPT'] + $payload)->assertOk();
        // Choosing the pair anew on an edit is refused like a new one
        $other = AssetModel::create(['name' => 'Other Model', 'brand_id' => $brandA->id]);
        $this->putJson("/api/assets/{$id}", ['model_id' => $other->id] + $payload)->assertOk();
        $this->putJson("/api/assets/{$id}", ['model_id' => $model->id] + $payload)->assertStatus(422)->assertJsonPath('errors.model_id', ['model_moved']);
        // The model under its new brand is fine
        $this->postJson('/api/assets', ['brand_id' => $brandB->id] + $payload)->assertCreated();
    }

    public function test_asset_code_is_auto_generated_when_blank(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('X'), 'vendor_id' => $this->vendorId(), 'value' => 100,
        ])->assertCreated()
            ->assertJsonPath('data.asset_code', fn ($assetCode) => is_string($assetCode) && str_starts_with($assetCode, 'INK-IT-'));
    }

    /** An import holding the next codes in its transaction: the register's insert clashes once and takes a fresh code. */
    public function test_a_generated_code_taken_meanwhile_is_generated_again_once(): void
    {
        $this->actingAs($this->super());
        $taken = Asset::factory()->create(['asset_code' => 'INK-IT-TAKEN-1']);
        $attempts = 0;
        Asset::creating(function (Asset $asset) use (&$attempts, $taken): void {
            if (++$attempts === 1) {
                $asset->asset_code = $taken->asset_code;
            }
        });

        $code = $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('X'), 'vendor_id' => $this->vendorId(), 'value' => 100,
        ])->assertCreated()->json('data.asset_code');

        $this->assertSame(2, $attempts);
        $this->assertNotSame($taken->asset_code, $code);
        $this->assertStringStartsWith('INK-IT-', $code);
        $this->assertSame(2, Asset::count());
    }

    public function test_a_code_clash_is_retried_only_once_and_never_for_a_typed_code(): void
    {
        $taken = Asset::factory()->create(['asset_code' => 'INK-IT-TAKEN-1']);
        $attempts = 0;
        Asset::creating(function (Asset $asset) use (&$attempts, $taken): void {
            $attempts++;
            $asset->asset_code = $taken->asset_code;
        });
        $data = ['category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('X'), 'vendor_id' => $this->vendorId(), 'value' => 100];
        $service = app(AssetService::class);

        foreach ([[$data, 2], [$data + ['asset_code' => 'MY-CODE-1'], 1]] as [$payload, $expected]) {
            $attempts = 0;
            try {
                $service->register($payload);
                $this->fail('Expected the clash to be thrown.');
            } catch (UniqueConstraintViolationException) {
                $this->assertSame($expected, $attempts);
            }
        }
        $this->assertSame(1, Asset::count());
    }

    public function test_tag_is_at_most_ten_characters(): void
    {
        $this->actingAs($this->super());
        $payload = ['category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('X'), 'vendor_id' => $this->vendorId(), 'value' => 100];

        $refused = $this->postJson('/api/assets', [...$payload, 'tag' => 'PC-ACC-0123'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('tag');

        // The message names the field as the form labels it, not the department "ตัวย่อ"
        $this->assertStringContainsString('Tag', $refused->json('errors.tag.0'));
        $this->assertStringNotContainsString('ตัวย่อ', $refused->json('errors.tag.0'));

        // Thai counts characters, not bytes
        $this->postJson('/api/assets', [...$payload, 'tag' => 'เครื่องสมชาย'])->assertUnprocessable();
        $this->postJson('/api/assets', [...$payload, 'tag' => 'เครื่องพี่'])
            ->assertCreated()
            ->assertJsonPath('data.tag', 'เครื่องพี่');
    }

    public function test_rented_asset_derives_value_and_dates_from_contract(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31',
            'value' => 8500, 'billing_cycle' => 'monthly',
        ]);

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('network'), 'source' => 'rented', 'model_id' => $this->modelId('Cisco 9300'), 'contract_id' => $contract->id,
        ])->assertCreated()
            ->assertJsonPath('data.value_display', '฿8,500.00')
            ->assertJsonPath('data.value_cycle', 'monthly')
            ->assertJsonPath('data.supplier', 'SVOA')
            ->assertJsonPath('data.lease_start', '2026-01-01')
            ->assertJsonPath('data.lease_end', '2027-12-31')
            ->assertJsonPath('data.contract_id', $contract->id)
            ->assertJsonPath('data.asset_code', fn ($assetCode) => str_starts_with($assetCode, 'INK-IT-'));
    }

    public function test_a_closed_contract_takes_no_new_assets_but_an_asset_already_on_it_keeps_it(): void
    {
        $this->actingAs($this->super());
        $lease = fn (string $name) => Contract::create([
            'vendor_id' => $this->vendorId($name), 'name' => $name, 'type' => 'hardware',
            'start_date' => '2025-01-01', 'end_date' => '2027-12-31', 'value' => 100, 'billing_cycle' => 'monthly',
        ]);
        $open = $lease('Open lease');
        $cancelled = $lease('Cancelled lease');
        $cancelled->update(['cancelled_at' => now(), 'cancel_reason' => 'Ended early']);

        $options = collect($this->getJson('/api/assets/contract-options')->assertOk()->json('data'))->keyBy('id');
        $this->assertFalse($options[$open->id]['closed']);
        $this->assertTrue($options[$cancelled->id]['closed']);

        $rented = ['category_id' => $this->categoryId('network'), 'source' => 'rented', 'model_id' => $this->modelId('Cisco 9300')];
        $this->postJson('/api/assets', [...$rented, 'contract_id' => $cancelled->id])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['contract_id' => 'contract_closed']);

        $kept = Asset::factory()->create(['status' => 'ready', 'source' => 'rented', 'contract_id' => $cancelled->id, 'value' => 0, 'vendor_id' => null]);
        $this->putJson("/api/assets/{$kept->id}", [...$rented, 'contract_id' => $cancelled->id])->assertOk();
    }

    public function test_rented_asset_does_not_snapshot_lease_fields_on_its_own_row(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31',
            'value' => 8500, 'billing_cycle' => 'monthly',
        ]);

        // Even when a client sends a fee / vendor, they must not be persisted onto the
        // rented asset — the contract is the single source of truth.
        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('network'), 'source' => 'rented',
            'model_id' => $this->modelId('Cisco 9300'), 'contract_id' => $contract->id,
            'value' => 999, 'vendor_id' => $this->vendorId('Sneaky'),
        ])->assertCreated();

        $this->assertDatabaseHas('assets', [
            'source' => 'rented',
            'contract_id' => $contract->id,
            'value' => 0,
            'vendor_id' => null,
        ]);
    }

    public function test_summary_total_value_counts_a_rented_fee_from_the_contract(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create([
            'vendor_id' => $this->vendorId('Lease Co'), 'name' => 'Rack lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31',
            'value' => 1000, 'billing_cycle' => 'monthly',
        ]);
        // Asset stores no fee of its own; annualValue must read 1000/mo ×12 from the contract.
        Asset::factory()->create([
            'source' => 'rented', 'contract_id' => $contract->id,
            'value' => 0, 'vendor_id' => null,
        ]);

        $this->getJson('/api/assets/summary')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('total_value', 12000);
    }

    /**
     * The contract's fee is per ITS billing cycle. A yearly or quarterly lease used to read
     * "/mo" on the asset and count twelve times over in the overview's total.
     */
    public function test_a_rented_asset_follows_its_contracts_billing_cycle(): void
    {
        $this->actingAs($this->super());
        $lease = fn (string $cycle, int $value) => Contract::create([
            'vendor_id' => $this->vendorId("Lease {$cycle}"), 'name' => "Lease {$cycle}", 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => $value, 'billing_cycle' => $cycle,
        ]);
        $yearly = Asset::factory()->create(['source' => 'rented', 'contract_id' => $lease('yearly', 24000)->id, 'value' => 0, 'vendor_id' => null]);
        $quarterly = Asset::factory()->create(['source' => 'rented', 'contract_id' => $lease('quarterly', 3000)->id, 'value' => 0, 'vendor_id' => null]);

        $this->getJson("/api/assets/{$yearly->id}")->assertOk()->assertJsonPath('data.value_display', '฿24,000.00')->assertJsonPath('data.value_cycle', 'yearly');
        $this->getJson("/api/assets/{$quarterly->id}")->assertOk()->assertJsonPath('data.value_display', '฿3,000.00')->assertJsonPath('data.value_cycle', 'quarterly');
        // 24,000 once a year + 3,000 four times a year.
        $this->getJson('/api/assets/summary')->assertOk()->assertJsonPath('total_value', 36000);
    }

    public function test_summary_top_purchased_ranks_bought_assets_by_price_without_rentals_or_writeoffs(): void
    {
        $this->actingAs($this->super());
        $lease = Contract::create([
            'vendor_id' => $this->vendorId('Lease Co'), 'name' => 'Big lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 900000, 'billing_cycle' => 'monthly',
        ]);
        Asset::factory()->create(['source' => 'rented', 'contract_id' => $lease->id, 'value' => 0, 'vendor_id' => null]);
        $cheap = Asset::factory()->create(['source' => 'purchased', 'value' => 1000, 'status' => 'ready']);
        $dear = Asset::factory()->create(['source' => 'purchased', 'value' => 50000, 'status' => 'deployed']);
        Asset::factory()->create(['source' => 'purchased', 'value' => 99000, 'status' => 'writeoff']);
        foreach (range(1, 4) as $i) {
            Asset::factory()->create(['source' => 'purchased', 'value' => 2000 + $i, 'status' => 'ready']);
        }

        $codes = collect($this->getJson('/api/assets/summary')->assertOk()->json('top_purchased'))->pluck('asset_code');

        $this->assertCount(5, $codes);
        $this->assertSame($dear->asset_code, $codes->first());
        $this->assertNotContains($cheap->asset_code, $codes);
    }

    public function test_summary_top_rented_ranks_open_contracts_by_yearly_rent(): void
    {
        $this->actingAs($this->super());
        $lease = fn (string $name, int $value, string $cycle, array $extra = []) => Contract::create([
            'vendor_id' => $this->vendorId("{$name} Co"), 'name' => $name, 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => $value, 'billing_cycle' => $cycle,
            ...$extra,
        ]);
        $rent = fn (Contract $contract, string $status = 'deployed') => Asset::factory()->create([
            'source' => 'rented', 'contract_id' => $contract->id, 'value' => 0, 'vendor_id' => null, 'status' => $status,
        ]);

        // 90,000 a quarter (360,000 a year) outranks 10,000 a month (120,000 a year)
        $monthly = $lease('Monthly', 10000, 'monthly');
        $quarterly = $lease('Quarterly', 90000, 'quarterly');
        $rent($monthly);
        $rent($monthly);
        $rent($monthly, 'writeoff');
        $firstQuarterly = $rent($quarterly);
        $rent($lease('Cancelled', 500000, 'monthly', ['cancelled_at' => now()]));
        $rent($lease('Expired', 500000, 'monthly', ['expired_at' => now()]));
        $rent($lease('Returned', 500000, 'monthly'), 'writeoff');

        $rows = $this->getJson('/api/assets/summary')->assertOk()->json('top_rented');

        $this->assertSame(['Quarterly Co', 'Monthly Co'], array_column($rows, 'vendor'));
        // The vendor's Thai name rides along for the Thai screen (null when none)
        $this->assertSame([null, null], array_column($rows, 'vendor_th'));
        $this->assertSame([$quarterly->code, $monthly->code], array_column($rows, 'code'));
        $this->assertSame([1, 2], array_column($rows, 'assets_count'));
        $this->assertSame(['quarterly', 'monthly'], array_column($rows, 'billing_cycle'));
        $this->assertSame('฿90,000.00', $rows[0]['value_display']);
        $this->assertSame($firstQuarterly->id, $rows[0]['asset_id']);
    }

    /**
     * The dashboard's "By type" card draws one stacked bar per type, so every type row carries
     * its own Ready / in-use / write-off split. The two pending states count as in use — the
     * asset has left the pool — and the three buckets must add up to the row's total.
     */
    public function test_summary_splits_each_type_by_ready_in_use_and_writeoff(): void
    {
        $this->actingAs($this->super());

        $laptop = $this->categoryId('Laptop');
        $printer = $this->categoryId('Printer');

        Asset::factory()->count(2)->create(['category_id' => $laptop, 'status' => 'ready']);
        Asset::factory()->create(['category_id' => $laptop, 'status' => 'deployed']);
        Asset::factory()->create(['category_id' => $laptop, 'status' => 'common']);
        Asset::factory()->create(['category_id' => $laptop, 'status' => 'pending_acceptance']);
        Asset::factory()->create(['category_id' => $laptop, 'status' => 'pending_return']);
        Asset::factory()->create(['category_id' => $laptop, 'status' => 'writeoff']);
        Asset::factory()->create(['category_id' => $printer, 'status' => 'ready']);

        $rows = collect($this->getJson('/api/assets/summary')->assertOk()->json('by_type'))
            ->keyBy('type');

        $this->assertSame(
            ['type' => 'Laptop', 'count' => 7, 'ready' => 2, 'used' => 4, 'writeoff' => 1],
            $rows['Laptop']
        );
        $this->assertSame(
            ['type' => 'Printer', 'count' => 1, 'ready' => 1, 'used' => 0, 'writeoff' => 0],
            $rows['Printer']
        );
    }

    public function test_rented_asset_does_not_require_a_contract(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'type' => 'network', 'source' => 'rented', 'model' => 'Cisco 9300',
        ])->assertStatus(422)->assertJsonMissingValidationErrors('contract_id');
    }

    public function test_lifetime_warranty_clears_the_end_date(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('printer'), 'source' => 'purchased', 'model_id' => $this->modelId('Brother HL'), 'vendor_id' => $this->vendorId(), 'value' => 5000,
            'warranty_end' => '2030-01-01', 'warranty_lifetime' => true,
        ])->assertCreated()
            ->assertJsonPath('data.warranty_lifetime', true)
            ->assertJsonPath('data.warranty_end', null);
    }

    public function test_value_display_uses_the_configured_currency_symbol(): void
    {
        AppSetting::put('currency', 'USD');
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('MacBook Pro'), 'vendor_id' => $this->vendorId(), 'value' => 32100,
        ])->assertCreated()
            ->assertJsonPath('data.value_display', '$32,100.00');
    }

    public function test_purchase_price_keeps_two_decimals_and_rejects_more(): void
    {
        $this->actingAs($this->super());
        $payload = [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('MacBook Pro'), 'vendor_id' => $this->vendorId(),
        ];

        $this->postJson('/api/assets', $payload + ['value' => 32100.5])->assertCreated()
            ->assertJsonPath('data.value_display', '฿32,100.50');
        $this->postJson('/api/assets', $payload + ['value' => '32100.555'])->assertStatus(422)->assertJsonValidationErrors('value');
        $this->postJson('/api/assets', $payload + ['value' => '99999999999999'])->assertStatus(422)->assertJsonValidationErrors('value');
    }

    public function test_model_is_required(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', ['type' => 'laptop', 'source' => 'purchased', 'value' => 1])
            ->assertStatus(422)->assertJsonValidationErrors('model_id');
    }

    public function test_renaming_a_brand_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        // Names outside AssetFactory's random brand set to avoid a unique-name clash.
        $brand = Brand::create(['name' => 'Zeta Corp']);
        $asset = Asset::factory()->create(['brand_id' => $brand->id]);

        $brand->update(['name' => 'Zeta Industries']);

        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.brand', 'Zeta Industries');
    }

    public function test_renaming_a_model_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        $model = AssetModel::create(['name' => 'Old Model']);
        $asset = Asset::factory()->create(['model_id' => $model->id]);

        $model->update(['name' => 'New Model']);

        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.model', 'New Model');
    }

    public function test_brand_in_use_by_an_asset_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $brand = Brand::create(['name' => 'In Use']);
        Asset::factory()->create(['brand_id' => $brand->id]);

        $this->deleteJson("/api/brands/{$brand->id}")->assertStatus(409);
        $this->assertDatabaseHas('brands', ['id' => $brand->id]);
    }

    public function test_asset_model_in_use_by_an_asset_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $model = AssetModel::create(['name' => 'In Use Model']);
        Asset::factory()->create(['model_id' => $model->id]);

        $this->deleteJson("/api/asset-models/{$model->id}")->assertStatus(409);
        $this->assertDatabaseHas('asset_models', ['id' => $model->id]);
    }

    public function test_renaming_a_category_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        // Name outside AssetFactory's random type set to avoid a duplicate-name clash.
        $category = Category::create(['name' => 'Widgets']);
        $asset = Asset::factory()->create(['category_id' => $category->id]);

        $category->update(['name' => 'Gadgets']);

        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.type', 'Gadgets');
    }

    public function test_category_in_use_by_an_asset_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $category = Category::create(['name' => 'In Use Category']);
        Asset::factory()->create(['category_id' => $category->id]);

        $this->deleteJson("/api/categories/{$category->id}")->assertStatus(409);
        $this->assertDatabaseHas('categories', ['id' => $category->id]);
    }

    /**
     * Regression: the categoryId() test helper must be idempotent. AssetFactory creates
     * its category via Category::firstOrCreate over a random set that includes 'laptop';
     * when the helper later asks for the same name it must reuse that row, not INSERT a
     * duplicate (which threw UniqueConstraintViolationException on categories.name and made
     * the suite flaky depending on the factory's random roll / test order).
     */
    public function test_category_helper_is_idempotent_with_a_preexisting_category(): void
    {
        // Simulate the factory having already created the 'laptop' category.
        Category::firstOrCreate(['name' => 'laptop']);

        $id = $this->categoryId('laptop');

        $this->assertIsInt($id);
        $this->assertSame(1, Category::where('name', 'laptop')->count());
    }

    public function test_renaming_a_vendor_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'Old Supplier']);
        $asset = Asset::factory()->create(['vendor_id' => $vendor->id]);

        $vendor->update(['name' => 'New Supplier']);

        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.supplier', 'New Supplier');
    }

    public function test_vendor_in_use_by_an_asset_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'In Use Supplier']);
        Asset::factory()->create(['vendor_id' => $vendor->id]);

        $this->deleteJson("/api/vendors/{$vendor->id}")->assertStatus(409);
        $this->assertDatabaseHas('vendors', ['id' => $vendor->id]);
    }

    public function test_renaming_a_warehouse_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        $warehouse = Warehouse::create(['name' => 'Old Store']);
        $asset = Asset::factory()->create(['warehouse_id' => $warehouse->id]);

        $warehouse->update(['name' => 'New Store']);

        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.warehouse', 'New Store');
    }

    public function test_warehouse_in_use_by_an_asset_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $warehouse = Warehouse::create(['name' => 'In Use Store']);
        Asset::factory()->create(['warehouse_id' => $warehouse->id]);

        $this->deleteJson("/api/warehouses/{$warehouse->id}")->assertStatus(409);
        $this->assertDatabaseHas('warehouses', ['id' => $warehouse->id]);
    }

    public function test_user_without_permission_cannot_register(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $this->postJson('/api/assets', [
            'type' => 'laptop', 'source' => 'purchased', 'model' => 'X', 'value' => 1,
        ])->assertForbidden();
    }

    public function test_transfer_employee_mode_sets_fk_and_pends_acceptance(): void
    {
        $employee = Employee::create(['code' => 'EMP-4001', 'first_name' => 'New', 'last_name' => 'Hire']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => 'Pool — IT', 'owner_employee_id' => null]);
        $location = Location::create(['name' => 'HQ Floor 3']);

        $this->postJson("/api/assets/{$asset->id}/transfer", [
            'mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id, 'reason' => 'New hire',
        ])
            ->assertOk()
            ->assertJsonPath('data.status', 'pending_acceptance')
            ->assertJsonPath('data.owner', 'EMP-4001')
            ->assertJsonPath('data.owner_employee_id', $employee->id)
            ->assertJsonPath('data.location', 'HQ Floor 3');
    }

    public function test_transfer_to_employee_clears_the_warehouse(): void
    {
        $employee = Employee::create(['code' => 'EMP-7700', 'first_name' => 'Ware', 'last_name' => 'House']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create([
            'status' => 'ready', 'owner' => null, 'owner_employee_id' => null,
            'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id,
        ]);
        $location = Location::create(['name' => 'HQ Floor 3']);

        // Deploying to an employee moves the asset out of the pool: it's now at a
        // usage location, so the warehouse must be cleared.
        $this->postJson("/api/assets/{$asset->id}/transfer", [
            'mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id,
        ])
            ->assertOk()
            ->assertJsonPath('data.owner', 'EMP-7700')
            ->assertJsonPath('data.location', 'HQ Floor 3')
            ->assertJsonPath('data.warehouse', null);
    }

    public function test_receiving_to_pool_clears_the_usage_location(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-7701', 'first_name' => 'Back', 'last_name' => 'Pool']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create([
            'status' => 'pending_return', 'owner' => 'EMP-7701', 'owner_employee_id' => $employee->id,
            'location_id' => Location::create(['name' => 'HQ Floor 3'])->id,
        ]);

        // Back in a warehouse → it is no longer deployed at a usage location.
        $this->postJson("/api/assets/{$asset->id}/receive", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.warehouse', 'Central IT')
            ->assertJsonPath('data.location', null);
    }

    public function test_transfer_shared_mode_deploys_without_an_employee(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null]);
        $location = Location::create(['name' => 'Server Room']);

        // Shared / common-use goes to the distinct `common` status (not `deployed`).
        $this->postJson("/api/assets/{$asset->id}/transfer", [
            'mode' => 'shared', 'owner_label' => 'Rack 2', 'location_id' => $location->id,
        ])
            ->assertOk()
            ->assertJsonPath('data.status', 'common')
            ->assertJsonPath('data.owner', 'Rack 2')
            ->assertJsonPath('data.owner_employee_id', null);
    }

    public function test_transfer_employee_mode_requires_owner_employee_id(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready']);
        $location = Location::create(['name' => 'HQ']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'location_id' => $location->id])
            ->assertStatus(422)->assertJsonValidationErrors('owner_employee_id');
    }

    public function test_transfer_shared_mode_requires_owner_label(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready']);
        $location = Location::create(['name' => 'HQ']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'shared', 'location_id' => $location->id])
            ->assertStatus(422)->assertJsonValidationErrors('owner_label');
    }

    public function test_a_resigned_employee_cannot_receive_an_asset(): void
    {
        // Resigned with the last day still ahead: they can sign in, but their kit is already being recalled.
        $leaver = Employee::create(['code' => 'EMP-2010', 'first_name' => 'On', 'last_name' => 'Notice', 'status' => EmployeeStatus::Resigned, 'last_day' => now()->addWeek()->toDateString()]);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => 'Pool — IT', 'owner_employee_id' => null]);
        $location = Location::create(['name' => 'HQ Floor 3']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $leaver->id, 'location_id' => $location->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.owner_employee_id.0', 'recipient_resigned');
        $this->assertSame('ready', $asset->fresh()->status->value);
    }

    public function test_a_bulk_hand_over_to_a_resigned_employee_moves_nothing(): void
    {
        $leaver = Employee::create(['code' => 'EMP-2011', 'first_name' => 'Gone', 'last_name' => 'Away', 'status' => EmployeeStatus::Resigned]);
        $this->actingAs($this->super());
        $assets = Asset::factory()->count(2)->create(['status' => 'ready', 'owner' => 'Pool — IT', 'owner_employee_id' => null]);
        $location = Location::create(['name' => 'HQ Floor 3']);

        $this->postJson('/api/assets/bulk-transfer', ['ids' => $assets->pluck('id')->all(), 'mode' => 'employee', 'owner_employee_id' => $leaver->id, 'location_id' => $location->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.owner_employee_id.0', 'recipient_resigned');
        $this->assertSame(2, Asset::whereIn('id', $assets->pluck('id'))->where('status', 'ready')->count());
    }

    public function test_transfer_moves_asset_to_pending_acceptance(): void
    {
        $employee = Employee::create(['code' => 'EMP-2000', 'first_name' => 'Trans', 'last_name' => 'Fer']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => 'Pool — IT', 'owner_employee_id' => null]);
        $location = Location::create(['name' => 'HQ Floor 3']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id, 'reason' => 'New hire'])
            ->assertOk()
            ->assertJsonPath('data.status', 'pending_acceptance')
            ->assertJsonPath('data.owner', 'EMP-2000')
            ->assertJsonPath('data.location', 'HQ Floor 3')
            ->assertJsonPath('data.location_id', $location->id);
    }

    public function test_transfer_requires_a_location(): void
    {
        $employee = Employee::create(['code' => 'EMP-2000', 'first_name' => 'Trans', 'last_name' => 'Fer']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null, 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id]);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $employee->id])
            ->assertStatus(422)->assertJsonValidationErrors('location_id');
    }

    public function test_my_assets_returns_only_the_users_own_assets(): void
    {
        $employee = Employee::create(['code' => 'EMP-7001', 'first_name' => 'Me', 'last_name' => 'User']);
        $other = Employee::create(['code' => 'EMP-9999', 'first_name' => 'Not', 'last_name' => 'Me']);
        $user = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        Asset::factory()->create(['owner' => 'EMP-7001', 'owner_employee_id' => $employee->id]);
        Asset::factory()->create(['owner' => 'EMP-7001', 'owner_employee_id' => $employee->id]);
        Asset::factory()->create(['owner' => 'EMP-9999', 'owner_employee_id' => $other->id]);

        $this->actingAs($user);
        $this->getJson('/api/assets/mine')->assertOk()->assertJsonCount(2, 'data');
    }

    /** A linked employee needs no permission at all to see what they hold. */
    public function test_my_assets_needs_no_permission_for_a_linked_employee(): void
    {
        $employee = Employee::create(['code' => 'EMP-7002', 'first_name' => 'No', 'last_name' => 'Perm']);
        $user = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        Asset::factory()->create(['owner' => 'EMP-7002', 'owner_employee_id' => $employee->id]);

        $this->assertSame(0, RolePermission::where('role_id', $user->role_id)->count());
        $this->actingAs($user);
        $this->getJson('/api/assets/mine')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_my_assets_is_empty_for_an_account_with_no_employee(): void
    {
        $user = User::factory()->create(['role' => 'user', 'employee_id' => null]);
        Asset::factory()->create(['owner' => 'EMP-7003']);

        $this->actingAs($user);
        $this->getJson('/api/assets/mine')->assertOk()->assertExactJson(['data' => []]);
    }

    public function test_mine_carries_the_hand_over_time_of_a_pending_asset(): void
    {
        $employee = Employee::create(['code' => 'EMP-7101', 'first_name' => 'Me', 'last_name' => 'User']);
        $user = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        $pending = Asset::factory()->create(['status' => 'pending_acceptance', 'owner' => 'EMP-7101', 'owner_employee_id' => $employee->id]);
        $legacy = Asset::factory()->create(['status' => 'pending_acceptance', 'owner' => 'EMP-7101', 'owner_employee_id' => $employee->id]);
        AssetTransfer::forceCreate(['asset_id' => $pending->id, 'asset_tag' => $pending->asset_code, 'asset_model' => 'M', 'kind' => 'relocate', 'from_owner' => 'A', 'to_owner' => 'B', 'created_at' => '2026-10-01 09:00:00']);
        AssetTransfer::forceCreate(['asset_id' => $pending->id, 'asset_tag' => $pending->asset_code, 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7101', 'created_at' => '2026-10-15 14:30:00']);

        $this->actingAs($user);
        $rows = collect($this->getJson('/api/assets/mine')->assertOk()->json('data'))->keyBy('id');

        $this->assertSame('2026-10-15 14:30', $rows[$pending->id]['handed_over_at']);
        $this->assertNull($rows[$legacy->id]['handed_over_at']);
    }

    public function test_the_asset_list_carries_the_latest_hand_over_time(): void
    {
        $this->actingAs($this->super());
        $deployed = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-7201']);
        $neverHanded = Asset::factory()->create();
        AssetTransfer::forceCreate(['asset_id' => $deployed->id, 'asset_tag' => $deployed->asset_code, 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7200', 'created_at' => '2026-09-01 10:00:00']);
        AssetTransfer::forceCreate(['asset_id' => $deployed->id, 'asset_tag' => $deployed->asset_code, 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7201', 'created_at' => '2026-10-13 09:15:00']);
        AssetTransfer::forceCreate(['asset_id' => $deployed->id, 'asset_tag' => $deployed->asset_code, 'asset_model' => 'M', 'kind' => 'relocate', 'from_owner' => 'A', 'to_owner' => 'B', 'created_at' => '2026-10-20 16:00:00']);

        // Handed over once, since recalled into the pool: the old hand-over no longer applies.
        $backInPool = Asset::factory()->create(['status' => 'ready']);
        AssetTransfer::forceCreate(['asset_id' => $backInPool->id, 'asset_tag' => $backInPool->asset_code, 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7202', 'created_at' => '2026-03-01 10:00:00']);

        $rows = collect($this->getJson('/api/assets?per_page=100')->assertOk()->json('data'))->keyBy('id');

        $this->assertSame('2026-10-13 09:15', $rows[$deployed->id]['handed_over_at']);
        $this->assertNull($rows[$neverHanded->id]['handed_over_at']);
        $this->assertNull($rows[$backInPool->id]['handed_over_at']);
    }

    public function test_only_the_recipient_employee_can_accept_a_handover(): void
    {
        $employee = Employee::create(['code' => 'EMP-9001', 'first_name' => 'Rec', 'last_name' => 'Ipient']);
        $recipient = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        $asset = Asset::factory()->create(['status' => 'pending_acceptance', 'owner' => 'EMP-9001', 'owner_employee_id' => $employee->id]);

        // IT / anyone who is not the recipient cannot accept on their behalf.
        $this->actingAs($this->super());
        $this->postJson("/api/assets/{$asset->id}/accept")->assertForbidden();

        // The recipient can accept — the asset deploys and gets a possession date.
        $this->actingAs($recipient);
        $this->postJson("/api/assets/{$asset->id}/accept")
            ->assertOk()
            ->assertJsonPath('data.status', 'deployed')
            ->assertJsonPath('data.owned_since', fn ($d) => is_string($d) && $d !== '');
    }

    /**
     * The single-asset actions guard the same states the screen and the bulk actions do —
     * the API used to accept them from any state.
     */
    public function test_receive_only_takes_an_asset_that_is_pending_return(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-7702', 'first_name' => 'Still', 'last_name' => 'Using']);
        foreach (['deployed', 'writeoff', 'ready', 'pending_acceptance', 'common'] as $status) {
            $asset = Asset::factory()->create(['status' => $status, 'owner_employee_id' => $status === 'deployed' ? $employee->id : null, 'owner' => null]);

            $this->postJson("/api/assets/{$asset->id}/receive", ['warehouse' => 'Central IT'])->assertUnprocessable();
            $this->assertSame($status, $asset->fresh()->status->value, $status);
        }
    }

    public function test_accept_only_confirms_a_pending_handover(): void
    {
        $employee = Employee::create(['code' => 'EMP-9002', 'first_name' => 'Rec', 'last_name' => 'Ipient']);
        $holder = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        // Returning it is under way — the holder cannot flip it back to in use.
        $asset = Asset::factory()->create(['status' => 'pending_return', 'owner' => null, 'owner_employee_id' => $employee->id]);

        $this->actingAs($holder)->postJson("/api/assets/{$asset->id}/accept")->assertUnprocessable()->assertJsonPath('message', 'accept_not_pending');

        $this->assertSame('pending_return', $asset->fresh()->status->value);
    }

    public function test_transfer_only_hands_over_a_ready_asset(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-9003', 'first_name' => 'New', 'last_name' => 'Holder']);
        $location = Location::create(['name' => 'HQ']);
        foreach (['writeoff', 'pending_return', 'pending_acceptance'] as $status) {
            $asset = Asset::factory()->create(['status' => $status, 'owner' => null, 'owner_employee_id' => null]);

            $this->postJson("/api/assets/{$asset->id}/transfer", [
                'mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id,
            ])->assertUnprocessable();
            $this->assertSame($status, $asset->fresh()->status->value, $status);
        }
    }

    public function test_editing_an_asset_cannot_change_its_status_or_holder(): void
    {
        $this->actingAs($this->super());
        Employee::create(['code' => 'EMP-9004', 'first_name' => 'Would', 'last_name' => 'Be']);
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null]);

        $this->putJson("/api/assets/{$asset->id}", [
            'category_id' => $asset->category_id, 'model_id' => $asset->model_id, 'source' => 'purchased',
            'vendor_id' => $this->vendorId(), 'value' => 100,
            'status' => 'deployed', 'owner' => 'EMP-9004',
        ])->assertOk();

        $fresh = $asset->fresh();
        $this->assertSame('ready', $fresh->status->value);
        $this->assertNull($fresh->owner_employee_id);
        $this->assertNull($fresh->owner);
    }

    public function test_transfer_notifies_the_recipient_employee(): void
    {
        $employee = Employee::create(['code' => 'EMP-8001', 'first_name' => 'New', 'last_name' => 'Owner']);
        $recipient = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null, 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id]);
        $location = Location::create(['name' => 'HQ']);

        $this->actingAs($this->super());
        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id])->assertOk();

        $this->assertSame(1, $recipient->fresh()->notifications()->count());
        $this->assertSame('asset_assigned', $recipient->notifications()->first()->data['type']);
    }

    public function test_cannot_transfer_a_deployed_asset(): void
    {
        $employee = Employee::create(['code' => 'EMP-2000', 'first_name' => 'Trans', 'last_name' => 'Fer']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-1042']);
        $location = Location::create(['name' => 'HQ']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id])
            ->assertStatus(422);
    }

    public function test_holder_can_request_return_of_their_asset(): void
    {
        $employee = Employee::create(['code' => 'EMP-6001', 'first_name' => 'Hold', 'last_name' => 'Er']);
        $holder = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        RolePermission::create(['role_id' => $holder->role_id, 'permission' => 'profile.return_assets', 'allowed' => true]);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-6001', 'owner_employee_id' => $employee->id]);

        // Anyone who is not the holder cannot request its return.
        $this->actingAs($this->super());
        $this->postJson("/api/assets/{$asset->id}/request-return")->assertForbidden();

        // The holder can — it goes to pending return (still theirs until IT receives it).
        $this->actingAs($holder);
        $this->postJson("/api/assets/{$asset->id}/request-return")
            ->assertOk()
            ->assertJsonPath('data.status', 'pending_return')
            ->assertJsonPath('data.owner', 'EMP-6001');
    }

    /** Requesting a return is gated by profile.return_assets — the holder without it is forbidden. */
    public function test_request_return_requires_the_return_permission(): void
    {
        $employee = Employee::create(['code' => 'EMP-6002', 'first_name' => 'No', 'last_name' => 'Perm']);
        $holder = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        // The retired key opens nothing.
        RolePermission::create(['role_id' => $holder->role_id, 'permission' => 'assets.return', 'allowed' => true]);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-6002', 'owner_employee_id' => $employee->id]);

        $this->actingAs($holder);
        $this->postJson("/api/assets/{$asset->id}/request-return")->assertForbidden();
        $this->assertSame('deployed', $asset->fresh()->status->value);
    }

    public function test_return_request_notifies_it_receivers(): void
    {
        $it = $this->super(); // super holds assets.transfer → an IT receiver
        $employee = Employee::create(['code' => 'EMP-6100', 'first_name' => 'H', 'last_name' => 'R']);
        $holder = User::factory()->create(['role' => 'user', 'employee_id' => $employee->id]);
        RolePermission::create(['role_id' => $holder->role_id, 'permission' => 'profile.return_assets', 'allowed' => true]);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-6100', 'owner_employee_id' => $employee->id]);

        $this->actingAs($holder);
        $this->postJson("/api/assets/{$asset->id}/request-return")->assertOk();

        $this->assertSame(1, $it->fresh()->notifications()->count());
        $this->assertSame('asset_return_requested', $it->notifications()->first()->data['type']);
    }

    public function test_mark_received_returns_asset_to_pool(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-1500', 'first_name' => 'Ret', 'last_name' => 'Urn']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'pending_return', 'owner' => 'EMP-1500', 'owner_employee_id' => $employee->id]);

        $this->postJson("/api/assets/{$asset->id}/receive", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner', null)
            ->assertJsonPath('data.owner_employee_id', null)
            ->assertJsonPath('data.owned_since', null);
    }

    public function test_mark_received_stores_asset_in_chosen_warehouse(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'pending_return', 'owner' => 'EMP-1500', 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Branch A'])->id]);

        $this->postJson("/api/assets/{$asset->id}/receive", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner', null)
            ->assertJsonPath('data.warehouse', 'Central IT');
    }

    public function test_mark_received_requires_a_destination_warehouse(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'pending_return', 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Branch A'])->id]);

        $this->postJson("/api/assets/{$asset->id}/receive")
            ->assertStatus(422)->assertJsonValidationErrors('warehouse');
    }

    public function test_asset_can_be_created_and_filtered_by_warehouse(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased', 'model_id' => $this->modelId('Dell 5440'), 'vendor_id' => $this->vendorId(), 'value' => 100, 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id,
        ])->assertCreated()->assertJsonPath('data.warehouse', 'Central IT');

        Asset::factory()->create(['warehouse_id' => Warehouse::firstOrCreate(['name' => 'Branch A'])->id]);

        $this->getJson('/api/assets?warehouse=Central IT')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.warehouse', 'Central IT');
    }

    public function test_summary_needs_the_dashboard_permission(): void
    {
        $userWith = function (array $permissions): User {
            $role = Role::create(['key' => 'r_'.uniqid(), 'name' => 'Role '.uniqid(), 'is_system' => false]);
            foreach ($permissions as $permission) {
                RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
            }

            return User::factory()->create(['role' => $role->key]);
        };

        $this->actingAs($userWith(['assets.module', 'assets.view']))->getJson('/api/assets/summary')->assertForbidden();
        $this->actingAs($userWith(['assets.module', 'assets.view_dashboard']))->getJson('/api/assets/summary')->assertOk();
    }

    public function test_summary_reports_status_counts(): void
    {
        $this->actingAs($this->super());
        Asset::factory()->create(['status' => 'deployed', 'value' => 40000]);
        Asset::factory()->create(['status' => 'ready', 'value' => 20000]);
        Asset::factory()->create(['status' => 'pending_return', 'value' => 10000]);

        $this->getJson('/api/assets/summary')
            ->assertOk()
            ->assertJsonPath('total', 3)
            ->assertJsonPath('deployed', 1)
            ->assertJsonPath('ready', 1)
            ->assertJsonPath('pending_return', 1);
    }

    public function test_bulk_writeoff_updates_many_assets(): void
    {
        $this->actingAs($this->super());
        $a = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $b = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk', ['ids' => [$a->id, $b->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])
            ->assertOk()
            ->assertJsonPath('updated', 2);

        $this->assertSame('writeoff', $a->fresh()->status->value);
    }

    /** A write-off is dated (assets.written_off_at), for the write-off report; cancelling it clears the date. */
    public function test_a_writeoff_is_dated_and_a_cancel_clears_the_date(): void
    {
        $this->travelTo('2026-10-04 14:30:00');
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $this->assertNull($asset->written_off_at);

        $this->postJson('/api/assets/bulk', ['ids' => [$asset->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])->assertOk();
        $this->assertSame('2026-10-04 14:30:00', $asset->fresh()->written_off_at->toDateTimeString());
        $this->getJson("/api/assets/{$asset->id}")->assertOk()->assertJsonPath('data.written_off_at', '2026-10-04 14:30');

        $this->travelTo('2026-10-05 09:00:00');
        $this->postJson("/api/assets/{$asset->id}/cancel-writeoff")->assertOk();
        $this->assertNull($asset->fresh()->written_off_at);

        // Any save that makes it written off dates it too (created written off).
        $this->assertSame('2026-10-05 09:00:00', Asset::factory()->create(['status' => 'writeoff'])->written_off_at->toDateTimeString());
    }

    /** Why is picked from Settings → Assets (for the write-off report); the note only adds the details. */
    public function test_bulk_writeoff_requires_a_reason_from_the_list_but_not_a_note(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk', ['ids' => [$asset->id], 'op' => 'writeoff', 'reason' => 'EOL'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('writeoff_reason_id');
        $this->postJson('/api/assets/bulk', ['ids' => [$asset->id], 'op' => 'writeoff', 'writeoff_reason_id' => 999999])
            ->assertStatus(422)
            ->assertJsonValidationErrors('writeoff_reason_id');
        $this->assertSame('ready', $asset->fresh()->status->value);

        $reason = WriteoffReason::where('name', 'ขายซาก')->sole();
        $this->postJson('/api/assets/bulk', ['ids' => [$asset->id], 'op' => 'writeoff', 'writeoff_reason_id' => $reason->id])->assertOk();
        $this->getJson("/api/assets/{$asset->id}")->assertOk()
            ->assertJsonPath('data.writeoff_reason_id', $reason->id)
            ->assertJsonPath('data.writeoff_reason', 'ขายซาก')
            ->assertJsonPath('data.last_reason', null);

        // Cancelling the write-off clears the reason with it.
        $this->postJson("/api/assets/{$asset->id}/cancel-writeoff")->assertOk();
        $this->assertNull($asset->fresh()->writeoff_reason_id);
    }

    public function test_bulk_writeoff_keeps_the_note_on_the_asset(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk', ['ids' => [$asset->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'ขายซากให้ร้านรับซื้อ 500 บาท'])
            ->assertOk();

        $this->getJson("/api/assets/{$asset->id}")
            ->assertOk()
            ->assertJsonPath('data.status', 'writeoff')
            ->assertJsonPath('data.last_reason', 'ขายซากให้ร้านรับซื้อ 500 บาท');
    }

    public function test_bulk_writeoff_blocked_while_an_asset_is_employee_held(): void
    {
        $employee = Employee::create(['code' => 'EMP-5001', 'first_name' => 'Hol', 'last_name' => 'Der']);
        $this->actingAs($this->super());
        $held = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-5001', 'owner_employee_id' => $employee->id]);
        $free = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk', ['ids' => [$held->id, $free->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])
            ->assertStatus(422);

        // No partial write-off — the whole batch is rejected.
        $this->assertSame('deployed', $held->fresh()->status->value);
        $this->assertSame('ready', $free->fresh()->status->value);
    }

    public function test_single_writeoff_blocked_while_employee_held(): void
    {
        $employee = Employee::create(['code' => 'EMP-5002', 'first_name' => 'Hol', 'last_name' => 'Der']);
        $this->actingAs($this->super());
        $held = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-5002', 'owner_employee_id' => $employee->id]);

        $this->postJson('/api/assets/bulk', ['ids' => [$held->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])
            ->assertStatus(422)->assertJsonPath('message', 'writeoff_not_ready')->assertJsonPath('codes', $held->asset_code);

        $this->assertSame('deployed', $held->fresh()->status->value);
    }

    public function test_writeoff_requires_ready_status(): void
    {
        $this->actingAs($this->super());
        $common = Asset::factory()->create(['status' => 'common', 'owner' => 'Rack 2', 'owner_employee_id' => null]);
        $ready = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        // A Common (shared) asset must be recalled to Ready first — the whole batch is rejected.
        $this->postJson('/api/assets/bulk', ['ids' => [$common->id, $ready->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])
            ->assertStatus(422);
        $this->assertSame('common', $common->fresh()->status->value);
        $this->assertSame('ready', $ready->fresh()->status->value);

        // A Ready asset writes off fine.
        $this->postJson('/api/assets/bulk', ['ids' => [$ready->id], 'op' => 'writeoff', 'writeoff_reason_id' => $this->writeoffReasonId(), 'reason' => 'EOL'])
            ->assertOk()->assertJsonPath('updated', 1);
        $this->assertSame('writeoff', $ready->fresh()->status->value);
    }

    public function test_super_can_force_recall_an_employee_held_asset(): void
    {
        $this->actingAs($this->super());
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-FR1', 'first_name' => 'Held', 'last_name' => 'One']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-FR1', 'owner_employee_id' => $employee->id]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner_employee_id', null);
    }

    public function test_force_recall_permission_recalls_an_employee_held_asset(): void
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.force_recall', 'allowed' => true]);
        $this->actingAs($user);

        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-FR3', 'first_name' => 'Held', 'last_name' => 'Three']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-FR3', 'owner_employee_id' => $employee->id]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner_employee_id', null);
    }

    public function test_transfer_is_recorded_in_the_transfer_log(): void
    {
        $employee = Employee::create(['code' => 'EMP-2000', 'first_name' => 'Trans', 'last_name' => 'Fer']);
        $this->actingAs($this->super());
        // Pooled asset (no owner) stored in a warehouse.
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null, 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id]);
        $location = Location::create(['name' => 'HQ']);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id, 'reason' => 'New hire'])->assertOk();

        // The custody trail stamps the origin warehouse as the "from" when it leaves the pool.
        $this->getJson('/api/assets/transfers')
            ->assertOk()
            ->assertJsonPath('data.0.to_owner', 'EMP-2000')
            ->assertJsonPath('data.0.from_owner', 'Central IT')
            ->assertJsonPath('data.0.reason', 'New hire')
            // What the move was, said outright — the log no longer leaves it to the reason text.
            ->assertJsonPath('data.0.kind', 'handover')
            // The code is unreadable on screen, so the name travels with it; the warehouse
            // origin is not a person and gets none.
            ->assertJsonPath('data.0.to_name', 'Trans Fer')
            ->assertJsonPath('data.0.from_name', null)
            // The row can open the asset it belongs to.
            ->assertJsonPath('data.0.asset_id', $asset->id);
    }

    public function test_transfer_log_pages_and_searches_every_move_by_thai_name(): void
    {
        $this->actingAs($this->super());
        Employee::create(['code' => 'EMP-TH1', 'first_name' => 'Somchai', 'last_name' => 'Jaidee', 'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี']);
        $asset = Asset::factory()->create(['status' => 'deployed']);
        $oldest = AssetTransfer::create(['asset_id' => $asset->id, 'asset_tag' => 'OLD-1', 'asset_model' => 'X', 'from_owner' => 'Main store', 'to_owner' => 'EMP-TH1', 'kind' => 'handover']);
        $oldest->forceFill(['created_at' => now()->subYear()])->save();
        for ($i = 0; $i < 120; $i++) {
            AssetTransfer::create(['asset_id' => $asset->id, 'asset_tag' => "NEW-{$i}", 'asset_model' => 'X', 'from_owner' => 'Main store', 'to_owner' => 'Shared', 'kind' => 'handover']);
        }

        $page = $this->getJson('/api/assets/transfers?per_page=20')->assertOk();
        $this->assertCount(20, $page->json('data'));
        $this->assertSame(121, $page->json('meta.total'));

        // Older than any 100-row window, found by the Thai name in any word order
        $found = $this->getJson('/api/assets/transfers?search='.urlencode('ใจดี สมชาย'))->assertOk();
        $this->assertSame([$oldest->id], array_column($found->json('data'), 'id'));
        $this->assertSame('สมชาย ใจดี', $found->json('data.0.to_name_th'));
    }

    public function test_a_move_keeps_who_did_it_and_names_them_in_thai(): void
    {
        $performer = Employee::create(['code' => 'EMP-P1', 'first_name' => 'Somsri', 'last_name' => 'Admin', 'first_name_th' => 'สมศรี', 'last_name_th' => 'ดูแลระบบ']);
        $user = User::factory()->create(['role' => 'super', 'name' => 'Somsri Admin', 'employee_id' => $performer->id]);
        $receiver = Employee::create(['code' => 'EMP-P2', 'first_name' => 'New', 'last_name' => 'Hire', 'first_name_th' => 'พนักงาน', 'last_name_th' => 'ใหม่']);
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null, 'warehouse_id' => Warehouse::firstOrCreate(['name' => 'Central IT'])->id]);
        $this->actingAs($user);

        $this->postJson("/api/assets/{$asset->id}/transfer", ['mode' => 'employee', 'owner_employee_id' => $receiver->id, 'location_id' => Location::create(['name' => 'HQ'])->id])->assertOk();

        $this->assertDatabaseHas('asset_transfers', ['asset_id' => $asset->id, 'performed_by' => 'Somsri Admin', 'performed_by_user_id' => $user->id]);
        $this->getJson('/api/assets/transfers')->assertJsonPath('data.0.performed_by_th', 'สมศรี ดูแลระบบ');
        $this->getJson("/api/assets/{$asset->id}")->assertJsonPath('data.transfers.0.performed_by_th', 'สมศรี ดูแลระบบ')
            ->assertJsonPath('data.transfers.0.to_name_th', 'พนักงาน ใหม่');
        // The performer's Thai name finds the move too
        $this->assertCount(1, $this->getJson('/api/assets/transfers?search='.urlencode('สมศรี'))->json('data'));
    }

    public function test_show_includes_transfer_history_and_related_tickets(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-2000']);

        AssetTransfer::create([
            'asset_id' => $asset->id,
            'asset_tag' => $asset->asset_code,
            'asset_model' => $asset->model?->name,
            'from_owner' => 'Pool — IT',
            'to_owner' => 'EMP-2000',
            'reason' => 'New hire',
            'performed_by' => 'IT Admin',
        ]);

        $handler = User::factory()->create(['name' => 'Somchai IT', 'role' => 'admin']);
        Ticket::factory()->create([
            'related_asset_id' => $asset->id,
            'subject' => 'Screen flickering',
            'priority' => 'high',
            'status' => 'in_progress',
            'assignee_id' => $handler->id,
        ]);

        $this->getJson("/api/assets/{$asset->id}")
            ->assertOk()
            ->assertJsonPath('data.transfers.0.to_owner', 'EMP-2000')
            ->assertJsonPath('data.transfers.0.from_owner', 'Pool — IT')
            ->assertJsonPath('data.transfers.0.reason', 'New hire')
            ->assertJsonPath('data.tickets.0.subject', 'Screen flickering')
            ->assertJsonPath('data.tickets.0.priority', 'high')
            ->assertJsonPath('data.tickets.0.status', 'in_progress')
            ->assertJsonPath('data.tickets.0.assignee_name', 'Somchai IT');
    }

    public function test_asset_list_omits_transfer_and_ticket_details(): void
    {
        $this->actingAs($this->super());
        Asset::factory()->create();

        $this->getJson('/api/assets')
            ->assertOk()
            ->assertJsonMissingPath('data.0.transfers')
            ->assertJsonMissingPath('data.0.tickets');
    }

    public function test_renaming_a_location_propagates_to_assets(): void
    {
        $this->actingAs($this->super());
        $location = Location::create(['name' => 'Old Wing']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-1', 'location_id' => $location->id]);

        $location->update(['name' => 'New Wing']);

        $this->getJson("/api/assets/{$asset->id}")
            ->assertOk()
            ->assertJsonPath('data.location', 'New Wing');
    }

    public function test_location_in_use_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $location = Location::create(['name' => 'In Use']);
        Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-1', 'location_id' => $location->id]);

        $this->deleteJson("/api/locations/{$location->id}")->assertStatus(409);
        $this->assertDatabaseHas('locations', ['id' => $location->id]);
    }

    public function test_migration_backfills_owner_employee_id_from_owner_code(): void
    {
        // Simulate legacy data: an asset whose owner string is an employee code but whose
        // FK was never populated. Insert directly so the model's transfer flow doesn't set it.
        $employee = Employee::create(['code' => 'EMP-3300', 'first_name' => 'Legacy', 'last_name' => 'Owner']);
        $asset = Asset::factory()->create(['owner' => 'EMP-3300']);
        Asset::whereKey($asset->id)->update(['owner_employee_id' => null]);

        // Re-run the exact backfill the migration performs (SQLite-safe correlated subquery).
        DB::statement(
            'UPDATE assets SET owner_employee_id = (SELECT id FROM employees WHERE employees.code = assets.owner) '
            .'WHERE owner_employee_id IS NULL AND owner IS NOT NULL'
        );

        $this->assertSame($employee->id, $asset->fresh()->owner_employee_id);
    }

    public function test_held_by_employee_reflects_the_fk(): void
    {
        $held = Asset::factory()->create(['owner_employee_id' => Employee::create(['code' => 'EMP-3301', 'first_name' => 'A', 'last_name' => 'B'])->id]);
        $pool = Asset::factory()->create(['owner_employee_id' => null]);

        $this->assertTrue($held->heldByEmployee());
        $this->assertFalse($pool->heldByEmployee());
    }

    public function test_resource_exposes_owner_employee_id_and_owner_name(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-3302', 'first_name' => 'Han', 'last_name' => 'Solo']);
        $asset = Asset::factory()->create(['owner' => 'EMP-3302', 'owner_employee_id' => $employee->id]);

        $this->getJson("/api/assets/{$asset->id}")
            ->assertOk()
            ->assertJsonPath('data.owner_employee_id', $employee->id)
            ->assertJsonPath('data.owner_name', 'Han Solo');
    }

    public function test_registering_ignores_status_and_owner(): void
    {
        $this->actingAs($this->super());
        Employee::create(['code' => 'EMP-4242', 'first_name' => 'Reg', 'last_name' => 'Owner']);

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('laptop'), 'source' => 'purchased',
            'model_id' => $this->modelId('Dell 7420'), 'vendor_id' => $this->vendorId(), 'value' => 100,
            'status' => 'deployed', 'owner' => 'EMP-4242',
        ])->assertCreated()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner_employee_id', null);
    }

    public function test_registering_ignores_a_shared_label_owner(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('printer'), 'source' => 'purchased',
            'model_id' => $this->modelId('Brother X'), 'vendor_id' => $this->vendorId(), 'value' => 100,
            'owner' => 'Rack 2',
        ])->assertCreated()
            ->assertJsonPath('data.owner', null)
            ->assertJsonPath('data.owner_employee_id', null);
    }

    public function test_receive_refuses_an_unknown_warehouse(): void
    {
        $this->actingAs($this->super());
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $asset = Asset::factory()->create(['status' => 'pending_return']);

        $this->postJson("/api/assets/{$asset->id}/receive", ['warehouse' => 'Nowhere Store'])
            ->assertUnprocessable()->assertJsonValidationErrors('warehouse');
        $this->postJson('/api/assets/bulk-receive', ['ids' => [$asset->id], 'warehouse' => 'Nowhere Store'])
            ->assertUnprocessable()->assertJsonValidationErrors('warehouse');
        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Nowhere Store'])
            ->assertUnprocessable()->assertJsonValidationErrors('warehouse');
        $this->postJson('/api/assets/bulk-recall', ['ids' => [$asset->id], 'warehouse' => 'Nowhere Store'])
            ->assertUnprocessable()->assertJsonValidationErrors('warehouse');
        $this->assertDatabaseMissing('warehouses', ['name' => 'Nowhere Store']);
    }

    public function test_my_assets_and_accept_follow_the_fk_not_the_owner_string(): void
    {
        // FK points at the caller's employee, but the owner string points elsewhere —
        // the consumer paths must trust the FK, not the display string.
        $me = Employee::create(['code' => 'EMP-FK-1', 'first_name' => 'Fk', 'last_name' => 'Me']);
        $user = User::factory()->create(['role' => 'user', 'employee_id' => $me->id]);
        $asset = Asset::factory()->create(['status' => 'pending_acceptance', 'owner' => 'EMP-STALE-STRING', 'owner_employee_id' => $me->id]);

        $this->actingAs($user);
        $this->getJson('/api/assets/mine')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson("/api/assets/{$asset->id}/accept")
            ->assertOk()
            ->assertJsonPath('data.status', 'deployed');
    }

    /**
     * The linked-contract "peek" endpoint is gated by assets.view — NOT contracts.view — so a
     * user who can view assets can read the contract of an asset they can already see, without
     * any contract-module permission.
     */
    public function test_asset_viewer_can_peek_linked_contract_without_contract_permission(): void
    {
        $viewer = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $viewer->role_id, 'permission' => 'assets.view', 'allowed' => true]);

        $contract = Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31',
            'value' => 8500, 'billing_cycle' => 'monthly',
        ]);
        $asset = Asset::factory()->create(['source' => 'rented', 'contract_id' => $contract->id]);

        $this->actingAs($viewer);
        $this->getJson("/api/assets/{$asset->id}/contract")
            ->assertOk()
            ->assertJsonPath('data.id', $contract->id)
            ->assertJsonPath('data.name', 'Network lease');
    }

    /** Without assets.view the peek endpoint is forbidden. */
    public function test_peek_linked_contract_requires_assets_view(): void
    {
        $contract = Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31',
            'value' => 8500, 'billing_cycle' => 'monthly',
        ]);
        $asset = Asset::factory()->create(['source' => 'rented', 'contract_id' => $contract->id]);

        $this->actingAs(User::factory()->create(['role' => 'user']));
        $this->getJson("/api/assets/{$asset->id}/contract")->assertForbidden();
    }

    /** An asset with no linked contract returns 404 from the peek endpoint. */
    public function test_peek_linked_contract_returns_404_when_asset_has_no_contract(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['source' => 'purchased', 'contract_id' => null]);

        $this->getJson("/api/assets/{$asset->id}/contract")->assertNotFound();
    }

    /**
     * Recall pulls a not-yet-accepted hand-over back into the pool: pending_acceptance → ready,
     * clearing the intended holder and stamping the chosen warehouse.
     */
    public function test_recall_pulls_a_pending_acceptance_asset_back_into_the_pool(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-RCL-1', 'first_name' => 'Wrong', 'last_name' => 'Person']);
        $asset = Asset::factory()->create([
            'status' => 'pending_acceptance',
            'owner' => null,
            'owner_employee_id' => $employee->id,
            'warehouse_id' => null,
        ]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner_employee_id', null);

        $this->assertDatabaseHas('assets', [
            'id' => $asset->id,
            'status' => 'ready',
            'owner_employee_id' => null,
            'location_id' => null,
        ]);
    }

    /** Recall is gated by assets.transfer. */
    public function test_recall_requires_assets_transfer_permission(): void
    {
        $employee = Employee::create(['code' => 'EMP-RCL-2', 'first_name' => 'Wrong', 'last_name' => 'Person']);
        $asset = Asset::factory()->create(['status' => 'pending_acceptance', 'owner_employee_id' => $employee->id]);

        $this->actingAs(User::factory()->create(['role' => 'user']));
        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])->assertForbidden();
    }

    /** Only a pending hand-over can be recalled — a ready asset is rejected. */
    public function test_recall_rejects_an_asset_that_is_not_pending_acceptance(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])->assertStatus(422)->assertJsonPath('message', 'recall_already_ready');
    }

    /** A shared / common-use asset (deployed, no employee holder) can be recalled back into the pool. */
    public function test_recall_pulls_a_shared_deployed_asset_back_into_the_pool(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $this->actingAs($this->super());
        $asset = Asset::factory()->create([
            'status' => 'deployed',
            'owner' => 'Rack 2 — HR shared printer',
            'owner_employee_id' => null,
        ]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.owner', null);
    }

    /** Ordinary recall (assets.transfer) rejects an employee-held deployed asset — it returns via
     *  the holder's Request-return flow. Only a force recall (assets.force_recall) overrides this. */
    public function test_recall_rejects_an_employee_held_deployed_asset(): void
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.transfer', 'allowed' => true]);
        $this->actingAs($user);
        $employee = Employee::create(['code' => 'EMP-RCL-3', 'first_name' => 'Holder', 'last_name' => 'Person']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => null, 'owner_employee_id' => $employee->id]);

        $this->postJson("/api/assets/{$asset->id}/recall", ['warehouse' => 'Central IT'])->assertStatus(422)->assertJsonPath('message', 'recall_not_allowed');
    }

    /**
     * The rented-asset form's contract picker is gated by assets.register/edit — NOT
     * contracts.view — so an asset admin without any Contract-module access can still see
     * the contract list to link a rented asset.
     */
    public function test_asset_registrar_can_list_contract_options_without_contract_permission(): void
    {
        $registrar = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $registrar->role_id, 'permission' => 'assets.register', 'allowed' => true]);

        Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 8500, 'billing_cycle' => 'monthly',
        ]);

        $this->actingAs($registrar);
        $this->getJson('/api/assets/contract-options')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.vendor', 'SVOA');
    }

    /** Contract options require an asset-management permission (register or edit). */
    public function test_contract_options_forbidden_without_register_or_edit(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));
        $this->getJson('/api/assets/contract-options')->assertForbidden();
    }

    /** Only hardware contracts can hold assets, so the picker offers only those. */
    public function test_contract_options_returns_only_hardware_contracts(): void
    {
        $this->actingAs($this->super());
        Contract::create([
            'vendor_id' => $this->vendorId('HW'), 'name' => 'Laptop lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 5000, 'billing_cycle' => 'monthly',
        ]);
        Contract::create([
            'vendor_id' => $this->vendorId('SW'), 'name' => 'Office 365', 'type' => 'software',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 5000, 'billing_cycle' => 'yearly',
        ]);

        $this->getJson('/api/assets/contract-options')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.vendor', 'HW');
    }

    /** A rented asset cannot be linked to a non-hardware contract. */
    public function test_rented_asset_rejects_a_non_hardware_contract(): void
    {
        $this->actingAs($this->super());
        $software = Contract::create([
            'vendor_id' => $this->vendorId('SW'), 'name' => 'Office 365', 'type' => 'software',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 5000, 'billing_cycle' => 'yearly',
        ]);

        $this->postJson('/api/assets', [
            'category_id' => $this->categoryId('network'), 'source' => 'rented',
            'model_id' => $this->modelId('Cisco 9300'), 'contract_id' => $software->id,
        ])->assertStatus(422)->assertJsonValidationErrors('contract_id');
    }

    /**
     * A deployed asset has left the pool (no warehouse), so editing it must succeed without a
     * warehouse — the form no longer forces one for non-pool assets, and the server allows null.
     */
    public function test_editing_a_deployed_asset_saves_without_a_warehouse(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create([
            'status' => 'deployed',
            'source' => 'purchased',
            'warehouse_id' => null,
            'owner' => 'Rack A',
            'owner_employee_id' => null,
        ]);

        $this->putJson("/api/assets/{$asset->id}", [
            'category_id' => $this->categoryId('laptop'),
            'model_id' => $this->modelId('X1 Carbon'),
            'source' => 'purchased',
            'value' => 1000,
            'vendor_id' => $this->vendorId('Acme'),
            'purchase_date' => '2026-01-01',
            'warranty_lifetime' => true,
            'tag' => 'edited-tag',
            // no warehouse_id — a deployed asset isn't in a warehouse
        ])->assertOk();

        $this->assertDatabaseHas('assets', ['id' => $asset->id, 'tag' => 'edited-tag', 'warehouse_id' => null]);
    }

    public function test_bulk_transfer_assigns_ready_assets_to_one_employee(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-BT1', 'first_name' => 'Bulk', 'last_name' => 'Target']);
        $location = Location::create(['name' => 'HQ']);
        $a = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $b = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk-transfer', [
            'ids' => [$a->id, $b->id], 'mode' => 'employee', 'owner_employee_id' => $employee->id, 'location_id' => $location->id,
        ])->assertOk()->assertJsonPath('updated', 2);

        $this->assertSame('pending_acceptance', $a->fresh()->status->value);
        $this->assertSame($employee->id, $b->fresh()->owner_employee_id);
    }

    public function test_bulk_transfer_refuses_common_assets_until_they_are_back_in_store(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-CT1', 'first_name' => 'C', 'last_name' => 'T']);
        $location = Location::create(['name' => 'HQ']);
        $common = Asset::factory()->create(['status' => 'common', 'owner' => 'Rack 1', 'owner_employee_id' => null]);
        $ready = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        foreach ([['mode' => 'employee', 'owner_employee_id' => $employee->id], ['mode' => 'shared', 'owner_label' => 'Rack 2']] as $owner) {
            $this->postJson('/api/assets/bulk-transfer', ['ids' => [$ready->id, $common->id], 'location_id' => $location->id, ...$owner])
                ->assertStatus(422)->assertJsonPath('message', 'transfer_not_transferable');
        }

        $this->assertSame('common', $common->fresh()->status->value);
        $this->assertSame('Rack 1', $common->fresh()->owner);
        $this->assertSame('ready', $ready->fresh()->status->value);
    }

    public function test_bulk_transfer_shared_mode_marks_assets_common(): void
    {
        $this->actingAs($this->super());
        $location = Location::create(['name' => 'HQ']);
        $a = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $b = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk-transfer', [
            'ids' => [$a->id, $b->id], 'mode' => 'shared', 'owner_label' => 'Meeting Room', 'location_id' => $location->id,
        ])->assertOk()->assertJsonPath('updated', 2);

        $this->assertSame('common', $a->fresh()->status->value);
        $this->assertSame('Meeting Room', $b->fresh()->owner);
    }

    public function test_bulk_transfer_rejects_employee_held_assets(): void
    {
        $this->actingAs($this->super());
        $target = Employee::create(['code' => 'EMP-BT2', 'first_name' => 'B', 'last_name' => 'T']);
        $holder = Employee::create(['code' => 'EMP-BT3', 'first_name' => 'H', 'last_name' => 'D']);
        $location = Location::create(['name' => 'HQ']);
        $ready = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $held = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-BT3', 'owner_employee_id' => $holder->id]);

        $this->postJson('/api/assets/bulk-transfer', [
            'ids' => [$ready->id, $held->id], 'mode' => 'employee', 'owner_employee_id' => $target->id, 'location_id' => $location->id,
        ])->assertStatus(422);
        $this->assertSame('ready', $ready->fresh()->status->value);
    }

    public function test_bulk_recall_returns_common_assets_to_the_pool(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $this->actingAs($this->super());
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $a = Asset::factory()->create(['status' => 'common', 'owner' => 'Rack 1', 'owner_employee_id' => null]);
        $b = Asset::factory()->create(['status' => 'common', 'owner' => 'Rack 2', 'owner_employee_id' => null]);

        $this->postJson('/api/assets/bulk-recall', ['ids' => [$a->id, $b->id], 'warehouse' => 'Central IT'])
            ->assertOk()->assertJsonPath('updated', 2);
        $this->assertSame('ready', $a->fresh()->status->value);
    }

    public function test_bulk_recall_cancels_pending_acceptance_hand_overs(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        // Cancel a batch of not-yet-accepted hand-overs — normal recall, only needs assets.transfer.
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.transfer', 'allowed' => true]);
        $this->actingAs($user);
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-PA1', 'first_name' => 'P', 'last_name' => 'A']);
        $a = Asset::factory()->create(['status' => 'pending_acceptance', 'owner' => 'EMP-PA1', 'owner_employee_id' => $employee->id]);

        $this->postJson('/api/assets/bulk-recall', ['ids' => [$a->id], 'warehouse' => 'Central IT'])
            ->assertOk()->assertJsonPath('updated', 1);
        $this->assertSame('ready', $a->fresh()->status->value);
    }

    public function test_bulk_recall_of_employee_held_needs_force_permission(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-BR1', 'first_name' => 'H', 'last_name' => 'E']);

        // A transfer-only user cannot bulk-recall an employee-held asset.
        $u1 = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $u1->role_id, 'permission' => 'assets.transfer', 'allowed' => true]);
        $a = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-BR1', 'owner_employee_id' => $employee->id]);
        $this->actingAs($u1)->postJson('/api/assets/bulk-recall', ['ids' => [$a->id], 'warehouse' => 'Central IT'])->assertStatus(422)->assertJsonPath('message', 'recall_some_blocked');

        // assets.force_recall unlocks it.
        $u2 = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $u2->role_id, 'permission' => 'assets.force_recall', 'allowed' => true]);
        $b = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-BR1', 'owner_employee_id' => $employee->id]);
        $this->actingAs($u2)->postJson('/api/assets/bulk-recall', ['ids' => [$b->id], 'warehouse' => 'Central IT'])->assertOk();
        $this->assertSame('ready', $b->fresh()->status->value);
    }

    public function test_bulk_receive_returns_pending_return_assets(): void
    {
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $this->actingAs($this->super());
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $employee = Employee::create(['code' => 'EMP-BRC', 'first_name' => 'P', 'last_name' => 'R']);
        $a = Asset::factory()->create(['status' => 'pending_return', 'owner' => 'EMP-BRC', 'owner_employee_id' => $employee->id]);

        $this->postJson('/api/assets/bulk-receive', ['ids' => [$a->id], 'warehouse' => 'Central IT'])
            ->assertOk()->assertJsonPath('updated', 1);
        $this->assertSame('ready', $a->fresh()->status->value);
    }

    public function test_bulk_receive_rejects_non_pending_return(): void
    {
        $this->actingAs($this->super());
        Warehouse::firstOrCreate(['name' => 'Central IT']);
        $ready = Asset::factory()->create(['status' => 'ready', 'owner_employee_id' => null]);
        $this->postJson('/api/assets/bulk-receive', ['ids' => [$ready->id], 'warehouse' => 'Central IT'])->assertStatus(422)->assertJsonPath('message', 'receive_not_pending');
    }

    public function test_written_off_asset_cannot_be_edited(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'writeoff']);

        $this->putJson("/api/assets/{$asset->id}", [
            'category_id' => $this->categoryId('laptop'),
            'model_id' => $this->modelId('X'),
            'source' => 'purchased',
            'value' => 1000,
            'vendor_id' => $this->vendorId(),
            'tag' => 'nope',
        ])->assertStatus(422);
    }

    public function test_cancel_writeoff_restores_asset_to_ready(): void
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.cancel_writeoff', 'allowed' => true]);
        $this->actingAs($user);
        $asset = Asset::factory()->create(['status' => 'writeoff']);

        $this->postJson("/api/assets/{$asset->id}/cancel-writeoff")
            ->assertOk()
            ->assertJsonPath('data.status', 'ready');
        $this->assertSame('ready', $asset->fresh()->status->value);
    }

    public function test_cancel_writeoff_requires_permission(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));
        $asset = Asset::factory()->create(['status' => 'writeoff']);

        $this->postJson("/api/assets/{$asset->id}/cancel-writeoff")->assertForbidden();
        $this->assertSame('writeoff', $asset->fresh()->status->value);
    }

    /** Hard delete is gated by assets.delete — a bare user (or one with only assets.retire) is forbidden. */
    public function test_delete_requires_the_delete_permission(): void
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.retire', 'allowed' => true]);
        $this->actingAs($user);
        $asset = Asset::factory()->create(['status' => 'ready', 'contract_id' => null]);

        $this->deleteJson("/api/assets/{$asset->id}")->assertForbidden();
        $this->assertDatabaseHas('assets', ['id' => $asset->id]);
    }

    /** With assets.delete a Ready, contract-free asset is permanently removed. */
    public function test_delete_removes_a_ready_asset_with_the_permission(): void
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'assets.delete', 'allowed' => true]);
        $this->actingAs($user);
        $asset = Asset::factory()->create(['status' => 'ready', 'source' => 'purchased', 'contract_id' => null]);

        $this->deleteJson("/api/assets/{$asset->id}")->assertOk();
        $this->assertDatabaseMissing('assets', ['id' => $asset->id]);
    }

    /** Only a Ready-to-deploy asset can be deleted — a deployed one is rejected (422) and kept. */
    public function test_delete_blocked_when_asset_is_not_ready(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-DEL-1', 'first_name' => 'De', 'last_name' => 'Ployed']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner' => 'EMP-DEL-1', 'owner_employee_id' => $employee->id, 'contract_id' => null]);

        $this->deleteJson("/api/assets/{$asset->id}")->assertStatus(422)->assertJsonPath('message', 'delete_not_ready');
        $this->assertDatabaseHas('assets', ['id' => $asset->id]);
    }

    /** A contract-linked (rented) asset cannot be deleted even when Ready — it must be unlinked first. */
    public function test_delete_blocked_when_asset_is_linked_to_a_contract(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create([
            'vendor_id' => $this->vendorId('SVOA'), 'name' => 'Network lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 8500, 'billing_cycle' => 'monthly',
        ]);
        $asset = Asset::factory()->create(['status' => 'ready', 'source' => 'rented', 'contract_id' => $contract->id]);

        $this->deleteJson("/api/assets/{$asset->id}")->assertStatus(422)->assertJsonPath('message', 'delete_on_contract');
        $this->assertDatabaseHas('assets', ['id' => $asset->id]);
    }

    /**
     * A device handed out and later returned is Ready again and contract-free, so it passed
     * both checks above — and its custody trail used to cascade away with it. The refusal,
     * and the restrictOnDelete FK behind it, is what keeps that history.
     */
    public function test_delete_blocked_when_a_ticket_refers_to_the_asset(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'source' => 'purchased', 'contract_id' => null]);
        $tickets = Ticket::factory()->count(2)->create(['related_asset_id' => $asset->id]);

        $this->deleteJson("/api/assets/{$asset->id}")
            ->assertStatus(422)
            ->assertJsonPath('message', 'has_tickets')
            ->assertJsonPath('tickets_count', 2);

        $this->assertDatabaseHas('assets', ['id' => $asset->id]);
        $this->assertSame([$asset->id, $asset->id], $tickets->map(fn (Ticket $t) => $t->fresh()->related_asset_id)->all());
    }

    public function test_delete_blocked_when_asset_has_a_custody_trail(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create(['status' => 'ready', 'source' => 'purchased', 'contract_id' => null]);
        $transfer = AssetTransfer::create([
            'asset_id' => $asset->id,
            'asset_tag' => $asset->asset_code,
            'asset_model' => 'ThinkPad',
            'kind' => 'handover',
            'to_owner' => 'EMP-0001',
        ]);

        $this->deleteJson("/api/assets/{$asset->id}")
            ->assertStatus(422)
            ->assertJsonPath('message', 'has_history')
            ->assertJsonPath('transfers_count', 1);

        $this->assertDatabaseHas('assets', ['id' => $asset->id]);
        $this->assertDatabaseHas('asset_transfers', ['id' => $transfer->id]);
    }

    /** @return list<int> */
    private function searchIds(string $search): array
    {
        $rows = $this->getJson('/api/assets?per_page=100&search='.urlencode($search))->assertOk()->json('data');

        return array_column($rows, 'id');
    }

    public function test_inventory_search_finds_brand_holder_department_location_and_contract(): void
    {
        $this->actingAs($this->super());
        $dell = Brand::firstOrCreate(['name' => 'Dell']);
        $finance = Department::create(['code' => 'DEP-FN', 'tag' => 'FN', 'name' => 'Finance', 'name_th' => 'การเงิน']);
        $holder = Employee::create(['code' => 'EMP-H1', 'first_name' => 'Holder', 'last_name' => 'One', 'department_id' => $finance->id]);
        $contract = Contract::create([
            'code' => 'CT-2026-077', 'vendor_id' => $this->vendorId('SearchVendor'), 'name' => 'Lease', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-12-31', 'value' => 100, 'billing_cycle' => 'monthly',
        ]);
        $byBrand = Asset::factory()->create(['brand_id' => Brand::firstOrCreate(['name' => 'Lenovo'])->id, 'owner' => null]);
        $byDepartment = Asset::factory()->create(['brand_id' => $dell->id, 'owner' => null, 'owner_employee_id' => $holder->id]);
        $byLocation = Asset::factory()->create(['brand_id' => $dell->id, 'owner' => null, 'location_id' => Location::create(['name' => 'อาคาร 2'])->id]);
        $byContract = Asset::factory()->create(['brand_id' => $dell->id, 'owner' => null, 'contract_id' => $contract->id]);
        Asset::factory()->create(['brand_id' => $dell->id, 'owner' => null]);

        $this->assertSame([$byBrand->id], $this->searchIds('Lenovo'));
        $this->assertSame([$byDepartment->id], $this->searchIds('การเงิน'));
        $this->assertSame([$byDepartment->id], $this->searchIds('Finance Holder'));
        $this->assertSame([$byDepartment->id], $this->searchIds('EMP-H1'));
        $this->assertSame([$byLocation->id], $this->searchIds('อาคาร 2'));
        $this->assertSame([$byContract->id], $this->searchIds('CT-2026-077'));
    }
}
