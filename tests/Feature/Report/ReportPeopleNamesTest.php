<?php

namespace Tests\Feature\Report;

use App\Models\Access\AccessMembership;
use App\Models\Access\EmailGroup;
use App\Models\Access\Software;
use App\Models\Asset\Asset;
use App\Models\Contract\Contract;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Request\RequestApproval;
use App\Models\Request\ServiceRequest;
use App\Models\Settings\Category;
use App\Models\Settings\Unit;
use App\Models\Stock\StockItem;
use App\Models\Stock\StockMovement;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Services\Report\Contract\ContractRenewalsReport;
use App\Services\Report\Request\ApprovalFacts;
use App\Services\Report\Request\ItPendingRequestReport;
use App\Services\Report\Tabular\ReportColumn;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\GrantsReports;
use Tests\TestCase;

/**
 * Every person named in a report row, card or filter carries both names, so the page can follow the reader's language.
 */
class ReportPeopleNamesTest extends TestCase
{
    use GrantsReports;
    use RefreshDatabase;

    private const THAI = 'กนก ใจดี';

    private Employee $employee;

    private User $user;

    private User $viewer;

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['key' => 'super', 'name' => 'Administrator Template', 'is_system' => true]);
        $this->travelTo('2026-09-25 10:00:00');
        $this->employee = Employee::create(['code' => 'EMP-1', 'first_name' => 'Kanok', 'last_name' => 'Jaidee', 'first_name_th' => 'กนก', 'last_name_th' => 'ใจดี', 'status' => 'active']);
        $this->user = User::factory()->create(['name' => 'Kanok Jaidee', 'employee_id' => $this->employee->id]);
        $this->viewer = $this->viewer();
    }

    protected function tearDown(): void
    {
        Model::preventLazyLoading(false);
        parent::tearDown();
    }

    private function viewer(): User
    {
        $role = Role::create(['key' => 'rep_names', 'name' => 'Report Test', 'is_system' => false]);
        $rights = [...$this->reportRights('tickets', 'requests', 'assets', 'contracts', 'stock', 'employees', 'access'), 'tickets.level_hardware'];
        foreach ($rights as $permission) {
            RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
        }

        return User::factory()->create(['role' => $role->key]);
    }

    /** @return array{name: string, name_th: string} */
    private function names(): array
    {
        return ['name' => 'Kanok Jaidee', 'name_th' => self::THAI];
    }

    /**
     * The report's rows, read with lazy loading refused so a missing eager load fails the test.
     *
     * @return list<array<string, mixed>>
     */
    private function rows(string $report, string $query = ''): array
    {
        Model::preventLazyLoading();
        $rows = $this->actingAs($this->viewer)->getJson("/api/reports/tabular/{$report}/rows{$query}")->assertOk()->json('data');
        Model::preventLazyLoading(false);
        $this->assertGreaterThan(1, count($rows), $report);

        return $rows;
    }

    /** @return array<string, mixed> the option of a filter whose value matches */
    private function option(string $report, string $filter, string|int $value): array
    {
        $filters = collect($this->actingAs($this->viewer)->getJson("/api/reports/tabular/{$report}")->assertOk()->json('data.filters'));

        return collect($filters->firstWhere('name', $filter)['options'])->firstWhere('value', $value);
    }

    /** @param array<string, mixed> $attributes */
    private function request(int $n, array $attributes = []): ServiceRequest
    {
        return ServiceRequest::create([
            'reference' => sprintf('RQ-2026-%04d', $n), 'type' => 'computer', 'origin' => 'direct', 'employee_id' => $this->employee->id,
            'requester_name' => 'Kanok Jaidee', 'title' => "Request {$n}", 'reason' => 'Needed.', 'status' => 'pending', ...$attributes,
        ]);
    }

    public function test_ticket_reports_name_the_assignee_in_both_languages(): void
    {
        foreach (['manual', 'auto_request'] as $source) {
            Ticket::factory()->count(2)->create([
                'requester_id' => $this->employee->id, 'category' => 'hardware', 'status' => 'in_progress', 'source' => $source,
                'assignee_id' => $this->user->id, 'created_at' => '2026-09-10 10:00:00',
            ]);
        }

        foreach (['tickets.backlog', 'tickets.manual_sla', 'tickets.request_sla'] as $report) {
            $this->assertSame($this->names(), $this->rows($report)[0]['assignee'], $report);
            $this->assertSame(self::THAI, $this->option($report, 'assignee', $this->user->id)['label_th'], $report);
        }
    }

    public function test_access_reports_name_who_granted_and_revoked(): void
    {
        $group = EmailGroup::create(['name' => 'Team', 'email' => 'team@x.co']);
        foreach (['EMP-2', 'EMP-3'] as $code) {
            $holder = Employee::create(['code' => $code, 'first_name' => $code, 'last_name' => 'Test', 'status' => 'active']);
            AccessMembership::create([
                'resource_type' => $group->getMorphClass(), 'resource_id' => $group->id, 'employee_id' => $holder->id, 'purpose' => 'Daily work',
                'granted_at' => '2026-09-01 09:00', 'granted_by' => $this->user->id, 'revoked_at' => '2026-09-10 09:00', 'revoked_by' => $this->user->id,
            ]);
        }

        foreach (['access.overview?state=revoked', "access.resource_members?resource=email_group:{$group->id}&state=revoked"] as $address) {
            [$report, $query] = explode('?', $address);
            $row = $this->rows($report, "?{$query}")[0];
            $this->assertSame($this->names(), $row['granted_by'], $report);
            $this->assertSame($this->names(), $row['revoked_by'], $report);
        }
    }

    public function test_the_software_license_report_names_who_granted_the_seat(): void
    {
        $software = Software::create(['name' => 'AutoCAD', 'license_type' => 'subscription', 'seats' => 5]);
        foreach (['EMP-2', 'EMP-3'] as $code) {
            $holder = Employee::create(['code' => $code, 'first_name' => $code, 'last_name' => 'Test', 'status' => 'active']);
            AccessMembership::create([
                'resource_type' => $software->getMorphClass(), 'resource_id' => $software->id, 'employee_id' => $holder->id, 'purpose' => 'Daily work',
                'granted_at' => '2026-09-01 09:00', 'granted_by' => $this->user->id,
            ]);
        }

        $this->assertSame($this->names(), $this->rows('access.software_licenses')[0]['granted_by']);
    }

    public function test_the_write_off_and_open_items_reports_name_people_in_both_languages(): void
    {
        Asset::factory()->count(2)->create(['status' => 'writeoff', 'written_off_at' => '2026-09-10 09:00:00', 'written_off_by' => $this->user->id]);
        $this->assertSame($this->names(), $this->rows('assets.writeoffs')[0]['written_off_by']);

        Asset::factory()->count(2)->create(['status' => 'deployed', 'owner_employee_id' => $this->employee->id]);
        $this->employee->update(['status' => 'resigned', 'last_day' => '2026-09-01']);
        $this->assertSame($this->names(), $this->rows('employees.open_items', '?group=asset')[0]['employee']);
    }

    public function test_the_it_pending_report_names_the_assignee(): void
    {
        foreach ([1, 2] as $n) {
            $ticket = Ticket::factory()->create(['requester_id' => $this->employee->id, 'category' => 'hardware', 'status' => 'in_progress', 'source' => 'auto_request', 'assignee_id' => $this->user->id]);
            $this->request($n, ['status' => 'approved', 'approved_at' => '2026-09-20 09:00:00', 'ticket_id' => $ticket->id]);
        }

        $this->assertSame($this->names(), $this->rows('requests.it_pending')[0]['assignee']);
        $this->assertSame(self::THAI, $this->option('requests.it_pending', 'assignee', $this->user->id)['label_th']);

        $sheet = collect(app(ItPendingRequestReport::class)->exportSections($this->viewer, []))->firstWhere('title', 'ตามผู้รับผิดชอบ');
        $this->assertSame(self::THAI, $sheet['rows'][0][0]);
    }

    public function test_the_new_joiner_sheet_prints_the_thai_name(): void
    {
        $this->employee->update(['joined_at' => '2026-09-20']);
        $this->request(1, ['origin' => 'onboarding']);

        $sheet = collect(app(ItPendingRequestReport::class)->exportSections($this->viewer, []))->firstWhere('title', 'พนักงานใหม่');

        $this->assertSame(self::THAI, $sheet['rows'][0][1]);
    }

    public function test_a_cancelled_contract_names_the_canceller(): void
    {
        $contract = Contract::create(['code' => 'CT-9', 'name' => 'Lease', 'type' => 'hardware', 'start_date' => '2026-01-01', 'end_date' => '2026-12-31']);
        Contract::whereKey($contract->id)->update(['cancelled_at' => '2026-09-10 09:00:00', 'cancelled_by' => $this->user->id]);
        $report = app(ContractRenewalsReport::class);

        $this->assertSame(self::THAI, $report->breakdown($this->viewer, [])['closed']['rows'][0]['by_th']);
        $closed = collect($report->exportSections($this->viewer, []))->first(fn (array $s) => str_starts_with($s['title'], 'สัญญาที่ปิดไปแล้ว'));
        $this->assertSame(self::THAI, $closed['rows'][0][9]);
    }

    public function test_asset_and_contract_reports_name_the_holder_with_their_code(): void
    {
        $contract = Contract::create(['code' => 'CT-1', 'name' => 'Lease', 'type' => 'hardware', 'start_date' => '2026-01-01', 'end_date' => '2026-12-31']);
        $this->actingAs($this->user);
        $held = ['status' => 'deployed', 'owner_employee_id' => $this->employee->id, 'warranty_end' => '2026-10-10'];
        Asset::factory()->count(2)->create($held + ['source' => 'rented', 'contract_id' => $contract->id]);
        Asset::factory()->count(2)->create($held + ['source' => 'purchased']);
        $holder = ['name' => 'Kanok Jaidee (EMP-1)', 'name_th' => self::THAI.' (EMP-1)'];

        foreach (['assets.overview', 'assets.warranty_expiring', 'contracts.rentals'] as $report) {
            $this->assertSame($holder, $this->rows($report)[0]['holder'], $report);
        }
        $this->assertSame($this->names(), $this->rows('assets.overview')[0]['registered_by']);
    }

    public function test_the_stock_movement_report_names_who_recorded_it(): void
    {
        $item = StockItem::create(['sku' => 'SKU-1', 'name' => 'Mouse', 'category_id' => Category::create(['name' => 'Parts'])->id, 'unit_id' => Unit::create(['name' => 'pcs'])->id, 'min_stock' => 0, 'max_stock' => 9]);
        $movement = fn (string $no, array $by) => StockMovement::create(['doc_no' => $no, 'type' => 'receive', 'stock_item_id' => $item->id, 'qty' => 1, 'moved_at' => '2026-09-10', ...$by]);
        $movement('RCV-1', ['recorded_by' => 'Kanok Jaidee', 'user_id' => $this->user->id]);
        $movement('RCV-2', ['recorded_by' => 'Someone Gone']);

        $rows = $this->rows('stock.movements');

        $this->assertSame($this->names(), $rows[0]['recorded_by']);
        $this->assertSame(['name' => 'Someone Gone', 'name_th' => null], $rows[1]['recorded_by']);
    }

    public function test_the_request_reports_name_requester_canceller_and_approver(): void
    {
        $waiting = $this->request(1);
        $cancelled = $this->request(2, ['status' => 'cancelled', 'cancelled_at' => now(), 'cancelled_by_user_id' => $this->user->id, 'cancelled_by_name' => 'Kanok Jaidee']);
        $step = ['position' => 1, 'kind' => 'approval', 'actor_type' => 'chain', 'label' => 'Manager', 'became_current_at' => '2026-09-20 09:00:00', 'approver_employee_id' => $this->employee->id, 'approver_name' => 'Kanok Jaidee'];
        RequestApproval::create($step + ['service_request_id' => $waiting->id, 'status' => 'current']);
        RequestApproval::create($step + ['service_request_id' => $cancelled->id, 'status' => 'waiting']);

        $this->assertSame($this->names(), $this->rows('requests.overview')[0]['requester']);
        $row = $this->rows('requests.approvals')[0];
        $this->assertSame($this->names(), $row['requester']);
        $this->assertSame($this->names(), $row['approver']);

        // The filter keeps the recorded name as its value
        $this->assertSame(['value' => 'Kanok Jaidee', 'label' => 'Kanok Jaidee', 'label_th' => self::THAI], $this->option('requests.approvals', 'approver', 'Kanok Jaidee'));
        $this->assertCount(2, $this->rows('requests.approvals', '?approver=Kanok%20Jaidee'));

        $cards = $this->actingAs($this->viewer)->getJson('/api/reports/requests/approvals/breakdown')->assertOk()->json('data');
        $this->assertSame(self::THAI, $cards['stuck']['upto7'][0]['approver']['name_th']);
        $this->assertSame(self::THAI, $cards['stuck']['upto7'][0]['requester_th']);
        $this->assertSame(self::THAI, $cards['approvers']['rows'][0]['name_th']);
        $this->assertSame(self::THAI, $cards['endings']['rows'][0]['decided_by_th']);
    }

    public function test_a_decider_whose_account_is_gone_never_takes_the_approvers_thai_name(): void
    {
        $person = ApprovalFacts::personOf($this->employee, null, 'Somebody Else', 'Somebody Else');

        $this->assertSame('Somebody Else', $person['name']);
        $this->assertNull($person['name_th']);
    }

    public function test_two_people_with_one_recorded_name_keep_that_name(): void
    {
        $this->assertSame('กนก', ApprovalFacts::sharedThaiName(['กนก', 'กนก']));
        $this->assertNull(ApprovalFacts::sharedThaiName(['กนก', null]));
        $this->assertNull(ApprovalFacts::sharedThaiName(['กนก', 'กนกวรรณ']));
        $this->assertNull(ApprovalFacts::sharedThaiName([null]));
    }

    public function test_the_file_prints_the_thai_name_and_falls_back_to_the_stored_one(): void
    {
        $column = ReportColumn::person('assignee', 'ผู้รับผิดชอบ', fn (Ticket $t) => $t->assignee);
        $ticket = (new Ticket)->setRelation('assignee', $this->user);

        $this->assertSame(self::THAI, $column->exportValue($ticket));
        $this->assertSame('Plain', $column->exportValue($ticket->setRelation('assignee', User::factory()->create(['name' => 'Plain']))));
        $this->assertNull($column->exportValue($ticket->setRelation('assignee', null)));
    }
}
