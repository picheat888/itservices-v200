<?php

namespace Tests\Feature;

use App\Models\Asset\Asset;
use App\Models\Contract\Contract;
use App\Models\Contract\ContractBellLog;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AssetModel;
use App\Models\Settings\Brand;
use App\Models\Settings\Category;
use App\Models\Settings\Vendor;
use App\Models\User;
use App\Notifications\ContractExpiryNotification;
use App\Services\Contract\ContractService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ContractApiTest extends TestCase
{
    use RefreshDatabase;

    private function super(): User
    {
        return User::factory()->create(['role' => 'super']);
    }

    /** Create a vendor (Master Data) and return its id — contract POSTs now send vendor_id. */
    private function vendorId(string $name = 'Acme Vendor'): int
    {
        return Vendor::create(['name' => $name])->id;
    }

    public function test_guests_cannot_list_contracts(): void
    {
        $this->getJson('/api/contracts')->assertUnauthorized();
    }

    public function test_super_can_create_and_list_a_contract(): void
    {
        $this->actingAs($this->super());

        $vendor = Vendor::create(['name' => 'Microsoft Thailand']);
        $payload = [
            'code' => 'CT-TEST-001',
            'vendor_id' => $vendor->id,
            'name' => 'Microsoft 365 — 320 seats',
            'details' => 'Microsoft 365 Enterprise Agreement',
            'type' => 'software',
            'start_date' => '2025-01-01',
            'end_date' => '2026-12-31',
            'value' => 2140000,
            'total_value' => 4280000,
            'billing_cycle' => 'yearly',
        ];

        $this->postJson('/api/contracts', $payload)
            ->assertCreated()
            ->assertJsonPath('data.vendor', 'Microsoft Thailand')
            ->assertJsonPath('data.value_display', '฿2,140,000.00')
            ->assertJsonPath('data.billing_cycle', 'yearly')
            ->assertJsonPath('data.duration_months', 24)
            ->assertJsonPath('data.duration_days', 0)
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.cancelled_at', null)
            ->assertJsonStructure(['data' => ['created_at', 'updated_at']]);

        $this->assertDatabaseHas('contracts', ['vendor_id' => $vendor->id]);
        $this->getJson('/api/contracts')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_contract_payload_includes_linked_assets(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create([
            'code' => 'CT-LINK-1', 'vendor' => 'Dell', 'name' => 'Server support', 'type' => 'hardware',
            'start_date' => '2025-01-01', 'end_date' => '2027-01-01', 'value' => 100000, 'billing_cycle' => 'yearly',
        ]);
        $dell = Brand::create(['name' => 'Dell']);
        $r750 = AssetModel::create(['name' => 'PowerEdge R750', 'brand_id' => $dell->id]);
        Asset::create([
            'asset_code' => 'INB-SV-01', 'type' => 'server', 'brand_id' => $dell->id, 'model_id' => $r750->id,
            'status' => 'deployed', 'owner' => 'Rack 2', 'contract_id' => $contract->id,
        ]);
        // An unlinked asset must NOT appear under this contract.
        Asset::create(['asset_code' => 'INB-LT-01', 'type' => 'laptop', 'status' => 'ready']);

        $this->getJson("/api/contracts/{$contract->id}")
            ->assertOk()
            ->assertJsonCount(1, 'data.linked_assets')
            ->assertJsonPath('data.linked_assets.0.asset_code', 'INB-SV-01')
            ->assertJsonPath('data.linked_assets.0.name', 'Dell PowerEdge R750')
            ->assertJsonPath('data.linked_assets.0.status', 'deployed');
    }

    public function test_linked_assets_name_their_category_and_holder(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create([
            'code' => 'CT-LINK-2', 'vendor' => 'Dell', 'name' => 'Laptop lease', 'type' => 'hardware',
            'start_date' => '2025-01-01', 'end_date' => '2027-01-01', 'value' => 100000, 'billing_cycle' => 'yearly',
        ]);
        $laptop = Category::create(['name' => 'Laptop', 'name_th' => 'แล็ปท็อป']);
        $holder = Employee::create(['code' => 'EMP-8101', 'first_name' => 'Somchai', 'last_name' => 'Jaidee', 'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี']);
        $held = Asset::create(['asset_code' => 'INB-LT-02', 'category_id' => $laptop->id, 'status' => 'deployed', 'owner_employee_id' => $holder->id, 'contract_id' => $contract->id]);
        $shared = Asset::create(['asset_code' => 'INB-LT-03', 'category_id' => $laptop->id, 'status' => 'common', 'owner' => 'Meeting room 2', 'contract_id' => $contract->id]);

        $rows = collect($this->getJson("/api/contracts/{$contract->id}")->assertOk()->json('data.linked_assets'))->keyBy('id');

        $this->assertSame(['Laptop', 'แล็ปท็อป'], [$rows[$held->id]['type'], $rows[$held->id]['type_th']]);
        $this->assertSame(['Somchai Jaidee', 'สมชาย ใจดี'], [$rows[$held->id]['owner'], $rows[$held->id]['owner_th']]);
        $this->assertSame(['Meeting room 2', null], [$rows[$shared->id]['owner'], $rows[$shared->id]['owner_th']]);
    }

    /** The list shows no assets or attachments, only how many assets are linked. */
    public function test_the_list_leaves_out_assets_and_attachments(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create([
            'code' => 'CT-LEAN-1', 'vendor' => 'Dell', 'name' => 'Server support', 'type' => 'hardware',
            'start_date' => '2025-01-01', 'end_date' => '2027-01-01', 'value' => 100000, 'billing_cycle' => 'yearly',
        ]);
        Asset::create(['asset_code' => 'INB-SV-02', 'type' => 'server', 'status' => 'deployed', 'contract_id' => $contract->id]);

        $this->getJson('/api/contracts')
            ->assertOk()
            ->assertJsonPath('data.0.code', 'CT-LEAN-1')
            ->assertJsonPath('data.0.linked_assets', [])
            ->assertJsonPath('data.0.attachments', [])
            // The column counts them instead
            ->assertJsonPath('data.0.assets_count', 1);
    }

    /** The row menu warns before cancel / expire from the list, so the list counts the assets not yet written off. */
    public function test_the_list_counts_linked_assets_not_yet_written_off(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create([
            'code' => 'CT-OPEN-1', 'vendor' => 'Dell', 'name' => 'Leased laptops', 'type' => 'hardware',
            'start_date' => '2025-01-01', 'end_date' => '2027-01-01', 'value' => 100000, 'billing_cycle' => 'yearly',
        ]);
        Asset::create(['asset_code' => 'INB-LT-11', 'type' => 'laptop', 'status' => 'deployed', 'contract_id' => $contract->id]);
        Asset::create(['asset_code' => 'INB-LT-12', 'type' => 'laptop', 'status' => 'ready', 'contract_id' => $contract->id]);
        Asset::create(['asset_code' => 'INB-LT-13', 'type' => 'laptop', 'status' => 'writeoff', 'contract_id' => $contract->id]);

        $this->getJson('/api/contracts')
            ->assertOk()
            ->assertJsonPath('data.0.assets_count', 3)
            ->assertJsonPath('data.0.open_assets_count', 2);
    }

    /** The timeline axis runs from two months back to nine months ahead; nothing outside it may be sent. */
    public function test_summary_timeline_holds_only_contracts_ending_inside_the_axis(): void
    {
        $this->travelTo('2026-10-15 09:00:00');
        $this->actingAs($this->super());

        $make = fn (string $code, string $end) => Contract::create([
            'code' => $code, 'vendor' => 'A', 'name' => $code, 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => $end, 'value' => 1000, 'billing_cycle' => 'yearly',
        ]);
        $make('BEFORE', '2026-07-31');
        $make('FIRST', '2026-08-01');
        $make('LAST', '2027-07-31');
        $make('AFTER', '2027-08-01');

        $codes = collect($this->getJson('/api/contracts/summary')->assertOk()->json('timeline'))->pluck('code')->sort()->values()->all();

        $this->assertSame(['FIRST', 'LAST'], $codes);
    }

    /** @param list<string> $permissions */
    private function userWith(array $permissions): User
    {
        $role = Role::create(['key' => 'r_'.uniqid(), 'name' => 'Role '.uniqid(), 'is_system' => false]);
        foreach ($permissions as $permission) {
            RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
        }

        return User::factory()->create(['role' => $role->key]);
    }

    public function test_summary_without_the_dashboard_permission_holds_only_the_alert_counts(): void
    {
        Contract::create(['vendor' => 'B', 'name' => 'Expiring', 'type' => 'service', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(20), 'value' => 10000, 'billing_cycle' => 'monthly', 'notify_30' => true]);
        Contract::create(['vendor' => 'C', 'name' => 'Overdue', 'type' => 'connectivity', 'start_date' => now()->subYears(2), 'end_date' => now()->subDays(5), 'value' => 50000, 'billing_cycle' => 'yearly']);

        $alertsOnly = $this->actingAs($this->userWith(['contracts.module', 'contracts.view']))
            ->getJson('/api/contracts/summary')
            ->assertOk()
            ->json();
        $this->assertSame(['expiring' => 1, 'overdue' => 1], $alertsOnly);

        $this->actingAs($this->userWith(['contracts.module', 'contracts.view', 'contracts.view_dashboard']))
            ->getJson('/api/contracts/summary')
            ->assertOk()
            ->assertJsonPath('total', 2)
            ->assertJsonPath('expiring', 1)
            ->assertJsonPath('overdue', 1)
            ->assertJsonStructure(['total', 'active', 'expiring', 'overdue', 'expired', 'cancelled', 'annual_value', 'top_vendors', 'timeline', 'action_queue']);

        $this->actingAs($this->userWith(['contracts.module', 'contracts.view_dashboard']))
            ->getJson('/api/contracts/summary')
            ->assertForbidden();
    }

    public function test_summary_reports_status_counts(): void
    {
        $this->actingAs($this->super());

        Contract::create(['vendor' => 'A', 'name' => 'Active', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addYears(1), 'value' => 100000, 'billing_cycle' => 'yearly', 'notify_60' => true]);
        Contract::create(['vendor' => 'B', 'name' => 'Expiring', 'type' => 'service', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(20), 'value' => 10000, 'billing_cycle' => 'monthly', 'notify_30' => true]);
        // Past its end date with no admin action taken — this is "overdue" under the
        // new semantics, not "expired" (which is now reserved for the permanent,
        // admin-set `expired_at` action).
        Contract::create(['vendor' => 'C', 'name' => 'Overdue', 'type' => 'connectivity', 'start_date' => now()->subYears(2), 'end_date' => now()->subDays(5), 'value' => 50000, 'billing_cycle' => 'yearly']);
        // Explicitly marked expired by an admin — permanent, counted separately.
        $expired = Contract::create(['vendor' => 'D', 'name' => 'Closed out', 'type' => 'software', 'start_date' => now()->subYears(3), 'end_date' => now()->subYears(2), 'value' => 20000, 'billing_cycle' => 'yearly']);
        $expired->update(['expired_at' => now()]);

        $this->getJson('/api/contracts/summary')
            ->assertOk()
            ->assertJsonPath('total', 4)
            ->assertJsonPath('active', 1)
            ->assertJsonPath('expiring', 1)
            ->assertJsonPath('overdue', 1)
            ->assertJsonPath('expired', 1);
    }

    public function test_top_vendors_count_only_running_contracts_like_the_annual_value(): void
    {
        $this->actingAs($this->super());
        $contract = fn (string $vendor, int $value) => Contract::create([
            'vendor_id' => $this->vendorId($vendor), 'name' => $vendor, 'type' => 'software',
            'start_date' => now()->subYear(), 'end_date' => now()->addYear(), 'value' => $value, 'billing_cycle' => 'yearly',
        ]);
        $contract('Running', 100000);
        $contract('Cancelled', 900000)->update(['cancelled_at' => now(), 'cancel_reason' => 'x']);
        $contract('Expired', 800000)->update(['expired_at' => now()]);

        $summary = $this->getJson('/api/contracts/summary')->assertOk();

        $this->assertSame(['Running'], collect($summary->json('top_vendors'))->pluck('vendor')->all());
        $this->assertEquals(100000, $summary->json('top_vendors.0.amount'));
    }

    public function test_a_contract_is_valid_through_its_end_date_and_overdue_from_the_next_day(): void
    {
        $this->actingAs($this->super());
        $endingToday = Contract::create([
            'vendor_id' => $this->vendorId('Today'), 'name' => 'Ends today', 'type' => 'software',
            'start_date' => now()->subYear(), 'end_date' => today(), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);
        $endedYesterday = Contract::create([
            'vendor_id' => $this->vendorId('Yesterday'), 'name' => 'Ended yesterday', 'type' => 'software',
            'start_date' => now()->subYear(), 'end_date' => today()->subDay(), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);

        $this->assertSame('active', $endingToday->status);
        $this->assertTrue($endingToday->isInReminder(), 'the end date is in the reminder window even with no reminders on');
        $this->assertFalse($endingToday->isOverdue());
        $this->assertTrue($endedYesterday->isOverdue());
        $this->getJson('/api/contracts/summary')->assertJsonPath('expiring', 1)->assertJsonPath('overdue', 1);
        $this->assertSame([$endingToday->id], array_column($this->getJson('/api/contracts?tab=expiring')->json('data'), 'id'));
        $this->assertSame([$endedYesterday->id], array_column($this->getJson('/api/contracts?tab=expired')->json('data'), 'id'));

        // The bell on the end date has its own wording, not "overdue by 0 days"
        $keyFor = fn (int $days) => (fn () => $this->notificationKey())->call(new ContractExpiryNotification($endingToday, $days));
        $this->assertSame(['notif_contract_expired', 'notif_contract_due_today', 'notif_contract_expiring'], [$keyFor(-1), $keyFor(0), $keyFor(7)]);

        // On the end date it can still be cancelled, not yet expired
        $this->postJson("/api/contracts/{$endingToday->id}/expire")->assertUnprocessable();
        $this->postJson("/api/contracts/{$endingToday->id}/cancel", ['reason' => 'Not renewing'])->assertOk();
        $this->postJson("/api/contracts/{$endedYesterday->id}/expire")->assertOk();
    }

    public function test_the_link_picker_hides_write_offs_except_this_contracts_and_pages_on_the_server(): void
    {
        $contract = Contract::create([
            'vendor_id' => $this->vendorId('Lease'), 'name' => 'Lease', 'type' => 'hardware',
            'start_date' => now()->subYear(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'monthly',
        ]);
        $keptWriteoff = Asset::factory()->create(['asset_code' => 'Z-KEPT', 'status' => 'writeoff', 'contract_id' => $contract->id]);
        $freeWriteoff = Asset::factory()->create(['asset_code' => 'A-GONE', 'status' => 'writeoff', 'contract_id' => null]);
        foreach (range(1, 22) as $i) {
            Asset::factory()->create(['asset_code' => sprintf('B-%02d', $i), 'status' => 'ready', 'contract_id' => null]);
        }

        $this->actingAs($this->userWith(['assets.view']))->getJson('/api/assets/linkable')->assertForbidden();

        $this->actingAs($this->userWith(['contracts.edit']));
        $first = $this->getJson("/api/assets/linkable?contract_id={$contract->id}")->assertOk();
        $this->assertSame(['total' => 23, 'per_page' => 20, 'current_page' => 1, 'last_page' => 2], $first->json('meta'));
        $this->assertSame([$keptWriteoff->id, true], [$first->json('data.0.id'), $first->json('data.0.on_contract')]);
        $this->assertNotContains($freeWriteoff->id, array_column($first->json('data'), 'id'));
        $this->assertCount(3, $this->getJson("/api/assets/linkable?contract_id={$contract->id}&page=2")->json('data'));
        $this->assertSame(['B-07'], array_column($this->getJson('/api/assets/linkable?search=B-07')->json('data'), 'asset_code'));
    }

    public function test_the_link_picker_finds_an_asset_by_its_type_in_both_languages(): void
    {
        $monitor = Category::create(['name' => 'Monitor', 'name_th' => 'จอภาพ']);
        $plain = Asset::factory()->create(['asset_code' => 'M-01', 'status' => 'ready', 'contract_id' => null, 'category_id' => $monitor->id, 'brand_id' => null, 'model_id' => null]);
        Asset::factory()->create(['asset_code' => 'X-01', 'status' => 'ready', 'contract_id' => null]);
        $this->actingAs($this->userWith(['contracts.edit']));

        foreach (['จอภาพ', 'monitor'] as $word) {
            $rows = $this->getJson('/api/assets/linkable?search='.urlencode($word))->assertOk()->json('data');
            $this->assertSame([[$plain->id, 'Monitor', 'จอภาพ']], array_map(fn (array $r) => [$r['id'], $r['name'], $r['name_th']], $rows), $word);
        }
    }

    public function test_cancel_and_expire_refusals_are_codes_the_dialog_words(): void
    {
        $this->actingAs($this->super());
        $make = fn (string $name, int $days, string $type = 'software') => Contract::create([
            'vendor_id' => $this->vendorId($name), 'name' => $name, 'type' => $type,
            'start_date' => now()->subYear(), 'end_date' => today()->addDays($days), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);
        $overdue = $make('Overdue', -3);
        $running = $make('Running', 30);
        $withAsset = $make('With asset', 30, 'hardware');
        Asset::factory()->create(['contract_id' => $withAsset->id, 'status' => 'deployed']);

        $this->postJson("/api/contracts/{$overdue->id}/cancel", ['reason' => 'x'])->assertUnprocessable()->assertJsonPath('message', 'term_ended');
        $this->postJson("/api/contracts/{$running->id}/expire")->assertUnprocessable()->assertJsonPath('message', 'term_running');
        $this->postJson("/api/contracts/{$withAsset->id}/cancel", ['reason' => 'x'])
            ->assertUnprocessable()
            ->assertJsonPath('message', 'assets_pending')
            ->assertJsonPath('pending', 1);
    }

    public function test_the_action_queue_puts_overdue_contracts_first_then_by_days_left(): void
    {
        $this->actingAs($this->super());
        $make = fn (string $name, int $days) => Contract::create([
            'vendor_id' => $this->vendorId($name), 'name' => $name, 'type' => 'software', 'notify_30' => true,
            'start_date' => now()->subYear(), 'end_date' => today()->addDays($days), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);
        $make('In 28 days', 28);
        $make('Today', 0);
        $make('Overdue 2', -2);
        $make('Overdue 9', -9);
        $make('In 7 days', 7);

        $queue = $this->getJson('/api/contracts/summary')->assertOk()->json('action_queue');

        $this->assertSame(['Overdue 9', 'Overdue 2', 'Today', 'In 7 days', 'In 28 days'], array_column($queue, 'name'));
        $this->assertSame([-9, -2, 0, 7, 28], array_column($queue, 'days'));
    }

    public function test_cancelling_or_deleting_a_contract_takes_its_expiry_bells_back(): void
    {
        $admin = $this->super();
        $this->actingAs($admin);
        $contract = fn (string $name) => Contract::create([
            'vendor_id' => $this->vendorId($name), 'name' => $name, 'type' => 'software',
            'start_date' => now()->subYear(), 'end_date' => now()->addDays(20), 'value' => 1, 'billing_cycle' => 'yearly', 'notify_30' => true,
        ]);
        $cancelled = $contract('To cancel');
        $deleted = $contract('To delete');
        $kept = $contract('Kept');
        foreach ([$cancelled, $deleted, $kept] as $c) {
            $admin->notify(new ContractExpiryNotification($c, 20));
        }
        $bellsFor = fn (Contract $c) => $admin->notifications()->get()->filter(fn ($n) => ($n->data['contract_id'] ?? null) === $c->id)->count();

        $this->postJson("/api/contracts/{$cancelled->id}/cancel", ['reason' => 'No longer needed'])->assertOk();
        $this->deleteJson("/api/contracts/{$deleted->id}")->assertOk();

        $this->assertSame(0, $bellsFor($cancelled));
        $this->assertSame(0, $bellsFor($deleted));
        $this->assertSame(1, $bellsFor($kept));
    }

    public function test_expiring_tab_returns_contracts_in_their_reminder_window(): void
    {
        $this->actingAs($this->super());

        // Far out relative to its 60-day reminder — not yet in window.
        Contract::create(['vendor' => 'Far', 'name' => 'Far', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly', 'notify_60' => true]);
        // Inside its 30-day reminder window.
        Contract::create(['vendor_id' => $this->vendorId('Soon'), 'name' => 'Soon', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addDays(30), 'value' => 1, 'billing_cycle' => 'yearly', 'notify_30' => true]);

        $this->getJson('/api/contracts?tab=expiring')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.vendor', 'Soon');
    }

    public function test_expired_tab_returns_only_live_past_due_contracts(): void
    {
        $this->actingAs($this->super());

        // Past its end date and still live — should appear.
        Contract::create(['vendor_id' => $this->vendorId('Past'), 'name' => 'Past', 'type' => 'software', 'start_date' => now()->subYears(2), 'end_date' => now()->subDays(5), 'value' => 1, 'billing_cycle' => 'yearly']);
        // Still active — must not appear.
        Contract::create(['vendor' => 'Active', 'name' => 'Active', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);
        // Past its end date but cancelled — excluded from the expired tab.
        $cancelled = Contract::create(['vendor' => 'Gone', 'name' => 'Gone', 'type' => 'software', 'start_date' => now()->subYears(2), 'end_date' => now()->subDays(10), 'value' => 1, 'billing_cycle' => 'yearly']);
        $cancelled->update(['cancelled_at' => now()]);

        $this->getJson('/api/contracts?tab=expired')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.vendor', 'Past');
    }

    public function test_long_lead_reminder_threshold_enters_window(): void
    {
        $this->actingAs($this->super());

        // 120 days out with the 120-day reminder enabled — should be "in reminder".
        $early = Contract::create(['vendor_id' => $this->vendorId('Early'), 'name' => 'Early', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addDays(118), 'value' => 1, 'billing_cycle' => 'yearly', 'notify_120' => true]);
        // Same horizon but only a 60-day reminder enabled — still far out.
        Contract::create(['vendor' => 'Quiet', 'name' => 'Quiet', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addDays(118), 'value' => 1, 'billing_cycle' => 'yearly', 'notify_60' => true]);

        $this->getJson("/api/contracts/{$early->id}")
            ->assertOk()
            ->assertJsonPath('data.in_reminder', true)
            ->assertJsonPath('data.reminder_days', 120);

        $this->getJson('/api/contracts?tab=expiring')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.vendor', 'Early');
    }

    public function test_links_and_unlinks_assets_via_asset_ids(): void
    {
        $this->actingAs($this->super());
        $a1 = Asset::factory()->create(['status' => 'ready']);
        $a2 = Asset::factory()->create(['status' => 'ready']);

        $base = [
            'code' => 'CT-LINK-1', 'vendor_id' => $this->vendorId('V'), 'name' => 'N', 'details' => 'T', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01', 'value' => 1000, 'total_value' => 1000, 'billing_cycle' => 'yearly',
        ];

        // Create linking both assets.
        $id = $this->postJson('/api/contracts', [...$base, 'asset_ids' => [$a1->id, $a2->id]])
            ->assertStatus(201)
            ->json('data.id');
        $this->assertSame($id, $a1->fresh()->contract_id);
        $this->assertSame($id, $a2->fresh()->contract_id);

        // Update keeping only a1 — a2 gets detached.
        $this->putJson("/api/contracts/{$id}", [...$base, 'asset_ids' => [$a1->id]])->assertOk();
        $this->assertSame($id, $a1->fresh()->contract_id);
        $this->assertNull($a2->fresh()->contract_id);
    }

    public function test_a_free_written_off_asset_is_never_linked(): void
    {
        $this->actingAs($this->super());
        $ready = Asset::factory()->create(['status' => 'ready']);
        $gone = Asset::factory()->create(['status' => 'writeoff', 'contract_id' => null]);

        $id = $this->postJson('/api/contracts', [
            'code' => 'CT-LINK-WO', 'vendor_id' => $this->vendorId('V'), 'name' => 'N', 'details' => 'T', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01', 'value' => 1000, 'total_value' => 1000, 'billing_cycle' => 'yearly',
            'asset_ids' => [$ready->id, $gone->id],
        ])->assertStatus(201)->json('data.id');

        $this->assertSame($id, $ready->fresh()->contract_id);
        $this->assertNull($gone->fresh()->contract_id);
    }

    public function test_linking_never_steals_assets_from_another_contract(): void
    {
        $this->actingAs($this->super());
        $other = Contract::create([
            'code' => 'CT-OTHER', 'vendor' => 'V', 'name' => 'N', 'type' => 'hardware',
            'start_date' => now()->subYear(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);
        $owned = Asset::factory()->create(['contract_id' => $other->id]);

        $this->postJson('/api/contracts', [
            'code' => 'CT-LINK-2', 'vendor_id' => $this->vendorId('V2'), 'name' => 'N', 'details' => 'T', 'type' => 'hardware',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01', 'value' => 1000, 'total_value' => 1000, 'billing_cycle' => 'yearly',
            'asset_ids' => [$owned->id],
        ])->assertStatus(201);

        // The asset stays with its original contract.
        $this->assertSame($other->id, $owned->fresh()->contract_id);
    }

    public function test_only_hardware_contracts_may_link_assets(): void
    {
        $this->actingAs($this->super());
        $asset = Asset::factory()->create();

        $base = [
            'vendor_id' => $this->vendorId('V'), 'name' => 'N', 'details' => 'T',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01', 'value' => 1000, 'total_value' => 1000, 'billing_cycle' => 'yearly',
        ];

        // A software contract carrying asset_ids is rejected.
        $this->postJson('/api/contracts', [...$base, 'code' => 'CT-SW-1', 'type' => 'software', 'asset_ids' => [$asset->id]])
            ->assertStatus(422)->assertJsonValidationErrors('asset_ids');

        // An empty asset_ids on a non-hardware contract is fine (nothing to link).
        $this->postJson('/api/contracts', [...$base, 'code' => 'CT-SW-2', 'type' => 'software', 'asset_ids' => []])
            ->assertStatus(201);
        $this->assertNull($asset->fresh()->contract_id);
    }

    public function test_switching_a_hardware_contract_to_another_type_detaches_its_assets(): void
    {
        $this->actingAs($this->super());
        // In service: one already written off would keep the contract hardware (AssetReturnToVendorTest).
        $asset = Asset::factory()->create(['status' => 'ready', 'owner' => null, 'owner_employee_id' => null]);

        $base = [
            'code' => 'CT-HW-1', 'vendor_id' => $this->vendorId('V'), 'name' => 'N', 'details' => 'T',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01', 'value' => 1000, 'total_value' => 1000, 'billing_cycle' => 'yearly',
        ];

        $id = $this->postJson('/api/contracts', [...$base, 'type' => 'hardware', 'asset_ids' => [$asset->id]])
            ->assertStatus(201)->json('data.id');
        $this->assertSame($id, $asset->fresh()->contract_id);

        // Changing the type away from hardware force-detaches every linked asset.
        $this->putJson("/api/contracts/{$id}", [...$base, 'type' => 'service', 'asset_ids' => []])->assertOk();
        $this->assertNull($asset->fresh()->contract_id);
    }

    public function test_contract_code_is_required(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/contracts', [
            'vendor' => 'X', 'name' => 'Y', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01',
            'value' => 1000, 'billing_cycle' => 'yearly',
        ])->assertStatus(422)->assertJsonValidationErrors('code');
    }

    public function test_contract_details_is_required(): void
    {
        $this->actingAs($this->super());

        $this->postJson('/api/contracts', [
            'code' => 'CT-TEST-002', 'vendor' => 'X', 'name' => 'Y', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01',
            'value' => 1000, 'billing_cycle' => 'yearly',
        ])->assertStatus(422)->assertJsonValidationErrors('details');
    }

    public function test_user_without_permission_cannot_create_contract(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $this->postJson('/api/contracts', [
            'vendor' => 'X', 'name' => 'Y', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01',
            'value' => 1000, 'billing_cycle' => 'yearly',
        ])->assertForbidden();
    }

    public function test_cancel_then_reactivate_restores_the_contract(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        // Cancel.
        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'No longer needed'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');
        $this->assertNotNull($contract->fresh()->cancelled_at);

        // A cancelled contract is excluded from the active count.
        $this->getJson('/api/contracts/summary')
            ->assertOk()
            ->assertJsonPath('active', 0)
            ->assertJsonPath('cancelled', 1);

        // Reactivate (separate endpoint) reopens it.
        $this->postJson("/api/contracts/{$contract->id}/reactivate")
            ->assertOk()
            ->assertJsonPath('data.status', 'active');
        $this->assertNull($contract->fresh()->cancelled_at);
    }

    public function test_reactivate_reopens_an_expired_contract(): void
    {
        $this->actingAs($this->super());

        // Ended term, then admin-closed (expired) — reactivate clears expired_at.
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYears(2), 'end_date' => now()->subDay(), 'value' => 1, 'billing_cycle' => 'yearly']);
        $contract->update(['expired_at' => now()]);

        $this->postJson("/api/contracts/{$contract->id}/reactivate")
            ->assertOk()
            ->assertJsonPath('data.status', 'overdue'); // term still ended, but reopened
        $this->assertNull($contract->fresh()->expired_at);
    }

    public function test_reactivating_an_open_contract_is_refused_with_a_code(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/reactivate")
            ->assertStatus(422)
            ->assertJsonPath('message', 'not_closed');
    }

    public function test_a_delete_logs_the_contract_and_clears_its_alert_ledgers(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'Mistake', 'code' => 'CT-DEL-1', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);
        ContractBellLog::create(['contract_id' => $contract->id, 'bell_date' => today()]);

        $this->deleteJson("/api/contracts/{$contract->id}")->assertOk();

        $this->assertDatabaseMissing('contracts', ['id' => $contract->id]);
        $this->assertDatabaseMissing('contract_bell_logs', ['contract_id' => $contract->id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'Deleted contract', 'target' => 'Mistake (CT-DEL-1)']);
    }

    public function test_a_renewal_is_read_against_the_saved_end_date(): void
    {
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addMonth(), 'value' => 1, 'billing_cycle' => 'yearly']);
        ContractBellLog::create(['contract_id' => $contract->id, 'bell_date' => today()]);

        // A model that already carries the new date unsaved still counts as renewed
        $contract->end_date = now()->addYear();
        app(ContractService::class)->update($contract, ['end_date' => now()->addYear()->toDateString()]);

        $this->assertDatabaseMissing('contract_bell_logs', ['contract_id' => $contract->id]);
    }

    public function test_user_without_permission_cannot_reactivate_contract(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);
        $contract->update(['cancelled_at' => now()]);

        $this->postJson("/api/contracts/{$contract->id}/reactivate")->assertForbidden();
        $this->assertNotNull($contract->fresh()->cancelled_at);
    }

    public function test_user_without_permission_cannot_cancel_contract(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/cancel")->assertForbidden();
    }

    public function test_hardware_contract_cannot_be_cancelled_while_a_linked_asset_is_not_written_off(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create(['vendor' => 'Dell', 'name' => 'Leased laptops', 'type' => 'hardware', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);
        Asset::create(['asset_code' => 'RNT-LT-01', 'type' => 'laptop', 'brand' => 'Dell', 'model' => 'Latitude', 'status' => 'deployed', 'source' => 'rented', 'contract_id' => $contract->id]);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Ending lease'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('contract');

        $this->assertNull($contract->fresh()->cancelled_at);
    }

    public function test_super_can_delete_a_freshly_created_active_contract(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create(['vendor' => 'A', 'name' => 'Added by mistake', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->deleteJson("/api/contracts/{$contract->id}")->assertOk();
        $this->assertDatabaseMissing('contracts', ['id' => $contract->id]);
    }

    public function test_cannot_delete_a_contract_with_linked_assets(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create(['vendor' => 'Dell', 'name' => 'Leased laptops', 'type' => 'hardware', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);
        Asset::create(['asset_code' => 'RNT-LT-09', 'type' => 'laptop', 'status' => 'deployed', 'source' => 'rented', 'contract_id' => $contract->id]);

        $this->deleteJson("/api/contracts/{$contract->id}")->assertStatus(422)->assertJsonPath('message', 'assets_linked');
        $this->assertDatabaseHas('contracts', ['id' => $contract->id]);
    }

    public function test_cannot_delete_an_overdue_or_cancelled_contract(): void
    {
        $this->actingAs($this->super());

        // Overdue — past its end date but never closed out; lifecycle-managed via Expire.
        $overdue = Contract::create(['vendor' => 'B', 'name' => 'Overdue', 'type' => 'software', 'start_date' => now()->subYears(2), 'end_date' => now()->subDay(), 'value' => 1, 'billing_cycle' => 'yearly']);
        $this->deleteJson("/api/contracts/{$overdue->id}")->assertStatus(422)->assertJsonPath('message', 'not_deletable');
        $this->assertDatabaseHas('contracts', ['id' => $overdue->id]);

        // Cancelled — not deletable either.
        $cancelled = Contract::create(['vendor' => 'C', 'name' => 'Cancelled', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);
        $cancelled->update(['cancelled_at' => now()]);
        $this->deleteJson("/api/contracts/{$cancelled->id}")->assertStatus(422)->assertJsonPath('message', 'not_deletable');
        $this->assertDatabaseHas('contracts', ['id' => $cancelled->id]);
    }

    public function test_user_without_permission_cannot_delete_contract(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->deleteJson("/api/contracts/{$contract->id}")->assertForbidden();
        $this->assertDatabaseHas('contracts', ['id' => $contract->id]);
    }

    public function test_hardware_contract_cancels_once_every_linked_asset_is_written_off(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create(['vendor' => 'Dell', 'name' => 'Leased laptops', 'type' => 'hardware', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);
        Asset::create(['asset_code' => 'RNT-LT-02', 'type' => 'laptop', 'brand' => 'Dell', 'model' => 'Latitude', 'status' => 'writeoff', 'source' => 'rented', 'contract_id' => $contract->id]);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Ending lease'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $this->assertNotNull($contract->fresh()->cancelled_at);
    }

    public function test_non_hardware_contract_is_blocked_from_cancel_until_linked_asset_is_written_off(): void
    {
        $this->actingAs($this->super());

        // The write-off guard used to be hardware-only; it now applies to every
        // contract type, so a non-hardware contract with a live linked asset is
        // blocked from cancellation too.
        $contract = Contract::create(['vendor' => 'X', 'name' => 'Service plan', 'type' => 'service', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);
        $asset = Asset::create(['asset_code' => 'INB-SV-09', 'type' => 'server', 'brand' => 'Dell', 'model' => 'R750', 'status' => 'deployed', 'contract_id' => $contract->id]);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Service ended'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('contract');
        $this->assertNull($contract->fresh()->cancelled_at);

        // Once the linked asset is written off, cancellation proceeds normally.
        $asset->update(['status' => 'writeoff']);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Service ended'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');
    }

    /**
     * Notes entered in the Edit form persist through the update endpoint.
     * Verifies that the `notes` field is accepted by StoreContractRequest,
     * written by ContractService::update, and returned in the response.
     */
    public function test_contract_notes_round_trip_through_update(): void
    {
        $this->actingAs($this->super());

        $contract = Contract::create([
            'code' => 'CT-NOTES-01', 'vendor_id' => $this->vendorId('TestVendor'), 'name' => 'Notes test contract',
            'details' => 'Notes Round-trip', 'type' => 'software',
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01',
            'value' => 50000, 'billing_cycle' => 'yearly', 'notes' => null,
        ]);

        $payload = [
            'code' => $contract->code, 'vendor_id' => $contract->vendor_id, 'name' => $contract->name,
            'details' => $contract->details, 'type' => $contract->type,
            'start_date' => '2026-01-01', 'end_date' => '2027-01-01',
            'value' => $contract->value, 'billing_cycle' => $contract->billing_cycle,
            'notes' => 'Renewed with vendor on 2026-06-30.',
        ];

        $this->putJson("/api/contracts/{$contract->id}", $payload)
            ->assertOk();

        $this->assertDatabaseHas('contracts', [
            'id' => $contract->id,
            'notes' => 'Renewed with vendor on 2026-06-30.',
        ]);
    }

    public function test_renaming_a_vendor_propagates_to_contracts(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'Old Vendor']);
        Contract::create([
            'code' => 'CT-VEN-1', 'vendor_id' => $vendor->id, 'name' => 'N', 'type' => 'software',
            'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);

        $vendor->update(['name' => 'New Vendor']);

        $this->getJson('/api/contracts')
            ->assertOk()
            ->assertJsonPath('data.0.vendor', 'New Vendor');
    }

    public function test_vendor_in_use_by_a_contract_cannot_be_deleted(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'In Use Vendor']);
        Contract::create([
            'code' => 'CT-VEN-2', 'vendor_id' => $vendor->id, 'name' => 'N', 'type' => 'software',
            'start_date' => now(), 'end_date' => now()->addYear(), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);

        $this->deleteJson("/api/vendors/{$vendor->id}")->assertStatus(409);
        $this->assertDatabaseHas('vendors', ['id' => $vendor->id]);
    }

    public function test_contract_json_has_expired_at_and_no_auto_renew(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'ACME Co']);
        $c = Contract::create([
            'vendor_id' => $vendor->id, 'name' => 'X', 'details' => 'X', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2027-01-01', 'value' => 100, 'billing_cycle' => 'yearly',
        ]);

        $this->getJson("/api/contracts/{$c->id}")
            ->assertOk()
            ->assertJsonPath('data.expired_at', null)
            ->assertJsonMissingPath('data.auto_renew');
    }

    public function test_cancel_requires_a_reason(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/cancel")
            ->assertStatus(422)->assertJsonValidationErrors('reason');
        $this->assertNull($contract->fresh()->cancelled_at);
    }

    public function test_cancel_with_a_reason_stores_it(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Vendor no longer used'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.cancel_reason', 'Vendor no longer used');
        $this->assertSame('Vendor no longer used', $contract->fresh()->cancel_reason);
    }

    public function test_cancel_rejects_a_whitespace_only_reason(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        // TrimStrings + ConvertEmptyStringsToNull turn "   " into null → required fails.
        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => '   '])
            ->assertStatus(422)->assertJsonValidationErrors('reason');
        $this->assertNull($contract->fresh()->cancelled_at);
    }

    public function test_reactivate_clears_the_reason_and_needs_none(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);
        $contract->update(['cancelled_at' => now(), 'cancel_reason' => 'Old reason']);

        // Reactivation uses its own endpoint (no reason) and clears the stored one.
        $this->postJson("/api/contracts/{$contract->id}/reactivate")
            ->assertOk()
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.cancel_reason', null);
        $this->assertNull($contract->fresh()->cancelled_at);
        $this->assertNull($contract->fresh()->cancel_reason);
    }

    public function test_total_value_is_required_on_create_and_stored(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'TV Co']);

        // Required on create — missing total_value fails validation.
        $this->postJson('/api/contracts', [
            'code' => 'CT-TV-0', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 100000, 'billing_cycle' => 'monthly',
        ])->assertStatus(422)->assertJsonValidationErrors('total_value');

        // Provided → stored and formatted for display.
        $this->postJson('/api/contracts', [
            'code' => 'CT-TV-1', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 100000, 'total_value' => 1250000, 'billing_cycle' => 'monthly',
        ])->assertCreated()->assertJsonPath('data.total_value_display', '฿1,250,000.00');
        $this->assertDatabaseHas('contracts', ['code' => 'CT-TV-1', 'total_value' => 1250000]);
    }

    public function test_total_value_is_optional_on_update(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create([
            'code' => 'CT-TV-UPD', 'vendor_id' => $this->vendorId('UpdV'), 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 100000, 'billing_cycle' => 'monthly',
        ]);

        // Editing a legacy contract without a total_value is not blocked.
        $this->putJson("/api/contracts/{$contract->id}", [
            'code' => $contract->code, 'vendor_id' => $contract->vendor_id, 'name' => 'N2', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 100000, 'billing_cycle' => 'monthly',
        ])->assertOk()->assertJsonPath('data.name', 'N2');
    }

    public function test_a_closed_contract_cannot_be_edited(): void
    {
        $this->actingAs($this->super());
        $payload = fn (Contract $c) => [
            'code' => $c->code, 'vendor_id' => $c->vendor_id, 'name' => 'Renamed', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 100000, 'billing_cycle' => 'monthly',
        ];
        $vendorId = $this->vendorId('ClosedV');
        $make = fn (string $code, string $end) => Contract::create([
            'code' => $code, 'vendor_id' => $vendorId, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => $end, 'value' => 100000, 'billing_cycle' => 'monthly',
        ]);

        $cancelled = $make('CT-CL-1', now()->addYear()->toDateString());
        $this->postJson("/api/contracts/{$cancelled->id}/cancel", ['reason' => 'Done'])->assertOk();
        $this->putJson("/api/contracts/{$cancelled->id}", $payload($cancelled))
            ->assertUnprocessable()->assertJsonValidationErrors('contract');
        $this->assertSame('N', $cancelled->fresh()->name);

        $expired = $make('CT-CL-2', now()->subDay()->toDateString());
        $expired->update(['expired_at' => now()]);
        $this->putJson("/api/contracts/{$expired->id}", $payload($expired))
            ->assertUnprocessable()->assertJsonValidationErrors('contract');

        // Overdue (term ended, not closed by an admin) stays editable.
        $overdue = $make('CT-CL-3', now()->subDay()->toDateString());
        $this->putJson("/api/contracts/{$overdue->id}", $payload($overdue))->assertOk();
    }

    public function test_value_and_total_accept_two_decimals(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'Dec Co']);

        $this->postJson('/api/contracts', [
            'code' => 'CT-DEC-1', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => 1234.56, 'total_value' => 14814.72, 'billing_cycle' => 'monthly',
        ])->assertCreated()
            ->assertJsonPath('data.value_display', '฿1,234.56')
            ->assertJsonPath('data.total_value_display', '฿14,814.72');
        $this->assertDatabaseHas('contracts', ['code' => 'CT-DEC-1', 'value' => 1234.56, 'total_value' => 14814.72]);
    }

    public function test_value_and_total_reject_more_than_two_decimals(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'Dec3 Co']);

        $this->postJson('/api/contracts', [
            'code' => 'CT-DEC-3', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-01-01', 'value' => '1234.567', 'total_value' => '99999999999999', 'billing_cycle' => 'monthly',
        ])->assertStatus(422)->assertJsonValidationErrors(['value', 'total_value']);
    }

    public function test_duration_reports_months_and_leftover_days(): void
    {
        $this->actingAs($this->super());
        $vendor = Vendor::create(['name' => 'Dur Co']);

        // A single-day contract (start = end, inclusive) reads as 0 months / 1 day.
        $this->postJson('/api/contracts', [
            'code' => 'CT-DUR-1', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2025-01-01', 'value' => 1, 'total_value' => 1, 'billing_cycle' => 'monthly',
        ])->assertCreated()
            ->assertJsonPath('data.duration_months', 0)
            ->assertJsonPath('data.duration_days', 1);

        // 1 Jan 2025 – 15 Jul 2026 (inclusive) → 18 months, 15 days.
        $this->postJson('/api/contracts', [
            'code' => 'CT-DUR-2', 'vendor_id' => $vendor->id, 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => '2025-01-01', 'end_date' => '2026-07-15', 'value' => 1, 'total_value' => 1, 'billing_cycle' => 'monthly',
        ])->assertCreated()
            ->assertJsonPath('data.duration_months', 18)
            ->assertJsonPath('data.duration_days', 15);
    }

    public function test_cannot_cancel_a_contract_whose_term_has_ended(): void
    {
        $this->actingAs($this->super());
        $overdue = Contract::create([
            'vendor_id' => $this->vendorId('OD'), 'name' => 'N', 'details' => 'D', 'type' => 'software',
            'start_date' => now()->subYears(2), 'end_date' => now()->subDays(5), 'value' => 1, 'billing_cycle' => 'yearly',
        ]);

        // Overdue (term ended) → cancel is rejected; only Expire is valid.
        $this->postJson("/api/contracts/{$overdue->id}/cancel", ['reason' => 'Too late'])
            ->assertStatus(422)->assertJsonValidationErrors('contract');
        $this->assertNull($overdue->fresh()->cancelled_at);
    }

    /** The Overview tile adds every live contract's yearly amount, not its per-cycle value. */
    public function test_summary_annual_value_is_each_live_contract_per_year(): void
    {
        $this->actingAs($this->super());
        Contract::create(['vendor' => 'A', 'name' => 'Monthly', 'type' => 'service', 'start_date' => now()->subYear(), 'end_date' => now()->addYears(2), 'value' => 10000, 'billing_cycle' => 'monthly']);
        Contract::create(['vendor' => 'B', 'name' => 'Quarterly', 'type' => 'service', 'start_date' => now()->subYear(), 'end_date' => now()->addYears(2), 'value' => 20000, 'billing_cycle' => 'quarterly']);

        $this->getJson('/api/contracts/summary')->assertOk()->assertJsonPath('annual_value', '฿200,000.00');
    }

    /** A second cancel (double click, stale tab) must not overwrite who cancelled it and why. */
    public function test_cancelling_a_cancelled_contract_is_rejected(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'First reason'])->assertOk();
        $this->postJson("/api/contracts/{$contract->id}/cancel", ['reason' => 'Second reason'])
            ->assertStatus(422)->assertJsonValidationErrors('contract');

        $this->assertSame('First reason', $contract->fresh()->cancel_reason);
    }

    public function test_reactivating_an_active_contract_is_rejected(): void
    {
        $this->actingAs($this->super());
        $contract = Contract::create(['vendor' => 'A', 'name' => 'N', 'type' => 'software', 'start_date' => now()->subYear(), 'end_date' => now()->addDays(90), 'value' => 1, 'billing_cycle' => 'yearly']);

        $this->postJson("/api/contracts/{$contract->id}/reactivate")
            ->assertStatus(422)->assertJsonValidationErrors('contract');
    }
}
