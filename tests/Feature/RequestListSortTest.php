<?php

// The request list orders by every column its table header offers, both ways, with blanks last.

namespace Tests\Feature;

use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Request\RequestApproval;
use App\Models\Request\ServiceRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RequestListSortTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'super']));
    }

    /** @return list<string> the references in the order the list answers */
    private function references(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/service-requests?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'reference');
    }

    private function filed(string $reference, string $createdAt = '2026-01-01', array $extra = []): ServiceRequest
    {
        $request = new ServiceRequest([
            'reference' => $reference, 'type' => 'computer', 'origin' => 'direct', 'requester_name' => 'Same',
            'title' => 'Request', 'reason' => 'Needed for work.', 'status' => 'completed', ...$extra,
        ]);
        $request->created_at = $createdAt;
        $request->save();

        return $request;
    }

    private function waitingOn(ServiceRequest $request, ?Employee $approver, string $label = 'Supervisor'): void
    {
        RequestApproval::create([
            'service_request_id' => $request->id, 'position' => 1, 'actor_type' => 'chain', 'kind' => 'approval', 'label' => $label,
            'approver_employee_id' => $approver?->id, 'approver_name' => $approver?->name, 'status' => 'current',
        ]);
    }

    public function test_every_column_orders_both_ways_with_blanks_last(): void
    {
        $zoe = Employee::create(['first_name' => 'Zoe', 'last_name' => 'A']);
        $ann = Employee::create(['first_name' => 'Ann', 'last_name' => 'A']);
        $a = $this->filed('A', '2026-01-02', ['type' => 'software', 'requester_name' => 'Max', 'department_name' => 'Sales', 'status' => 'pending']);
        $b = $this->filed('B', '2026-01-03', ['type' => 'cctv', 'requester_name' => 'Zed', 'department_name' => 'Audit', 'status' => 'pending']);
        $c = $this->filed('C', '2026-01-01', ['type' => 'email', 'requester_name' => 'Ann', 'status' => 'approved']);
        $this->waitingOn($a, $zoe);
        $this->waitingOn($b, null, 'Manager');
        // Approved: its open step belongs to IT, and the cell shows no approver
        $this->waitingOn($c, $ann);

        $orders = [
            'reference' => [['A', 'B', 'C'], []],
            'title' => [['B', 'C', 'A'], []],
            'requester' => [['C', 'A', 'B'], []],
            'department' => [['B', 'A'], ['C']],
            'submitted' => [['C', 'A', 'B'], []],
            'waiting' => [['B', 'A'], ['C']],
        ];
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertSame([...$filled, ...$blank], $this->references("sort={$key}_asc"), "{$key} ascending");
            $this->assertSame([...array_reverse($filled), ...$blank], $this->references("sort={$key}_desc"), "{$key} descending");
        }
    }

    public function test_status_follows_the_workflow_newest_first_within_each(): void
    {
        foreach (['cancelled', 'rejected', 'completed', 'approved', 'pending'] as $status) {
            $this->filed("{$status}-old", '2026-01-01', ['status' => $status]);
            $this->filed("{$status}-new", '2026-01-02', ['status' => $status]);
        }
        $byStatus = fn (array $statuses) => collect($statuses)->flatMap(fn ($s) => ["{$s}-new", "{$s}-old"])->all();
        $order = ['pending', 'approved', 'completed', 'rejected', 'cancelled'];

        $this->assertSame($byStatus($order), $this->references('sort=status_asc'));
        $this->assertSame($byStatus(array_reverse($order)), $this->references('sort=status_desc'));
        // The list's own order, also for a sort it does not know
        foreach (['', 'sort=password_asc', 'sort=status', 'sort[]=status_desc'] as $query) {
            $this->assertSame($byStatus($order), $this->references($query), $query);
        }
    }

    public function test_the_overview_orders_still_work(): void
    {
        $this->filed('old', '2026-01-01', ['last_activity_at' => '2026-03-01']);
        $this->filed('new', '2026-01-02', ['last_activity_at' => '2026-02-01']);

        $this->assertSame(['old', 'new'], $this->references('sort=oldest'));
        $this->assertSame(['old', 'new'], $this->references('sort=activity'));
        $this->assertSame(['new', 'old'], $this->references());
    }

    public function test_names_order_by_what_the_reader_sees(): void
    {
        $audit = Department::create(['code' => 'D1', 'tag' => 'AUD', 'name' => 'Audit', 'name_th' => 'ฮาร์ดแวร์']);
        $sales = Department::create(['code' => 'D2', 'tag' => 'SAL', 'name' => 'Sales', 'name_th' => 'การขาย']);
        $first = Employee::create(['first_name' => 'Anan', 'last_name' => 'B', 'first_name_th' => 'ฮานัน', 'last_name_th' => 'บ', 'department_id' => $audit->id]);
        $second = Employee::create(['first_name' => 'Zeta', 'last_name' => 'C', 'first_name_th' => 'กานต์', 'last_name_th' => 'ค', 'department_id' => $sales->id]);
        foreach ([['A', $first, 'Audit', 'email'], ['Z', $second, 'Sales', 'recovery']] as [$reference, $person, $department, $type]) {
            $this->waitingOn($this->filed($reference, extra: ['type' => $type, 'status' => 'pending', 'employee_id' => $person->id, 'requester_name' => $person->name, 'department_name' => $department]), $person);
        }

        foreach (['requester', 'department', 'waiting', 'title'] as $key) {
            // Titles: Data recovery before Email account; กู้คืนข้อมูล before บัญชีอีเมล
            $this->assertSame($key === 'title' ? ['Z', 'A'] : ['A', 'Z'], $this->references("sort={$key}_asc"), $key);
            $this->assertSame(['Z', 'A'], $this->references("sort={$key}_asc", 'th'), "{$key} in Thai");
        }
    }

    public function test_a_sorted_page_never_repeats_or_drops_a_row(): void
    {
        foreach (range(1, 25) as $i) {
            $this->filed(sprintf('R%02d', $i));
        }

        $seen = [...$this->references('sort=title_asc&per_page=20'), ...$this->references('sort=title_asc&per_page=20&page=2')];
        $this->assertCount(25, array_unique($seen));
    }
}
