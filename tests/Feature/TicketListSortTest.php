<?php

// The ticket list orders by every column its table header offers, both ways, with blanks last.

namespace Tests\Feature;

use App\Models\Employee\Employee;
use App\Models\Ticket\Ticket;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TicketListSortTest extends TestCase
{
    use RefreshDatabase;

    private User $staff;

    protected function setUp(): void
    {
        parent::setUp();
        $this->staff = User::factory()->create(['role' => 'super', 'name' => 'Mia']);
        $this->actingAs($this->staff);
    }

    /** @return list<string> the subjects in the order the list answers */
    private function subjects(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/tickets?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'subject');
    }

    private function filed(string $subject, array $extra = []): Ticket
    {
        return Ticket::factory()->create([
            'subject' => $subject, 'category' => 'hardware', 'priority' => null, 'status' => 'open', 'assignee_id' => null,
            'responded_at' => null, 'sla_response_due_at' => null, 'sla_resolve_due_at' => null, ...$extra,
        ]);
    }

    public function test_every_column_orders_both_ways_with_blanks_last(): void
    {
        $zoe = Employee::create(['first_name' => 'Zoe', 'last_name' => 'A']);
        $ann = Employee::create(['first_name' => 'Ann', 'last_name' => 'A']);
        $max = Employee::create(['first_name' => 'Max', 'last_name' => 'A']);
        $abe = User::factory()->create(['name' => 'Abe']);
        // B is taken, so its close deadline counts, not the response one it met
        $this->filed('B', ['requester_id' => $zoe->id, 'category' => 'network', 'priority' => 'low', 'status' => 'in_progress', 'assignee_id' => $this->staff->id,
            'responded_at' => '2026-01-01', 'sla_response_due_at' => '2026-01-01', 'sla_resolve_due_at' => '2026-01-09']);
        $this->filed('A', ['requester_id' => $ann->id, 'category' => 'hardware', 'priority' => 'critical', 'status' => 'completed', 'assignee_id' => $abe->id,
            'responded_at' => '2026-01-01', 'sla_resolve_due_at' => '2026-01-02']);
        $this->filed('C', ['requester_id' => $max->id, 'category' => 'other', 'sla_response_due_at' => '2026-01-05', 'sla_resolve_due_at' => '2026-01-20']);

        $orders = [
            'created' => [['B', 'A', 'C'], []],
            'subject' => [['A', 'B', 'C'], []],
            'requester' => [['A', 'C', 'B'], []],
            'category' => [['A', 'B', 'C'], []],
            'priority' => [['B', 'A'], ['C']],
            'status' => [['C', 'B', 'A'], []],
            'sla' => [['C', 'B'], ['A']],
            'assignee' => [['A', 'B'], ['C']],
        ];
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertSame([...$filled, ...$blank], $this->subjects("sort={$key}_asc"), "{$key} ascending");
            $this->assertSame([...array_reverse($filled), ...$blank], $this->subjects("sort={$key}_desc"), "{$key} descending");
        }
        // The list's own order, also for a sort it does not know
        foreach (['', 'sort=password_asc', 'sort=sla_due', 'sort=updated_desc', 'sort[]=subject_asc'] as $query) {
            $this->assertSame(['C', 'A', 'B'], $this->subjects($query), $query);
        }
    }

    public function test_my_jobs_keeps_live_work_on_top_except_when_sorted_by_status(): void
    {
        foreach (['A' => 'completed', 'B' => 'in_progress', 'C' => 'canceled', 'D' => 'in_progress'] as $subject => $status) {
            $this->filed($subject, ['status' => $status, 'assignee_id' => $this->staff->id]);
        }

        $this->assertSame(['D', 'B', 'C', 'A'], $this->subjects('mine=1'));
        $this->assertSame(['B', 'D', 'A', 'C'], $this->subjects('mine=1&sort=subject_asc'));
        $this->assertSame(['D', 'B', 'C', 'A'], $this->subjects('mine=1&sort=subject_desc'));
        $this->assertSame(['D', 'B', 'A', 'C'], $this->subjects('mine=1&sort=status_asc'));
        $this->assertSame(['C', 'A', 'D', 'B'], $this->subjects('mine=1&sort=status_desc'));
    }

    public function test_names_order_by_what_the_reader_sees(): void
    {
        $first = Employee::create(['first_name' => 'Anan', 'last_name' => 'B', 'first_name_th' => 'ฮานัน', 'last_name_th' => 'บ']);
        $second = Employee::create(['first_name' => 'Zeta', 'last_name' => 'C', 'first_name_th' => 'กานต์', 'last_name_th' => 'ค']);
        foreach (['A' => $first, 'Z' => $second] as $subject => $person) {
            $account = User::factory()->create(['name' => $person->name, 'employee_id' => $person->id]);
            $this->filed($subject, ['requester_id' => $person->id, 'assignee_id' => $account->id]);
        }

        foreach (['requester', 'assignee'] as $key) {
            $this->assertSame(['A', 'Z'], $this->subjects("sort={$key}_asc"), $key);
            $this->assertSame(['Z', 'A'], $this->subjects("sort={$key}_asc", 'th'), "{$key} in Thai");
        }
    }

    public function test_a_requester_cannot_order_by_priority_or_sla_either_way(): void
    {
        $me = User::factory()->create(['role' => 'user', 'employee_id' => Employee::create(['first_name' => 'Req', 'last_name' => 'A'])->id]);
        foreach (['A' => ['critical', '2026-01-02'], 'B' => ['low', '2026-01-09'], 'C' => ['high', '2026-01-01']] as $subject => [$priority, $due]) {
            $this->filed($subject, ['requester_id' => $me->employee_id, 'priority' => $priority, 'sla_response_due_at' => $due]);
        }
        $this->actingAs($me);

        foreach (['priority_asc', 'priority_desc', 'sla_asc', 'sla_desc'] as $sort) {
            $this->assertSame(['C', 'B', 'A'], $this->subjects("sort={$sort}"), $sort);
        }
        $this->assertSame(['A', 'B', 'C'], $this->subjects('sort=subject_asc'));
    }

    public function test_a_sorted_page_never_repeats_or_drops_a_row(): void
    {
        foreach (range(1, 25) as $i) {
            $this->filed(sprintf('T%02d', $i));
        }

        $seen = [...$this->subjects('sort=category_asc&per_page=20'), ...$this->subjects('sort=category_asc&per_page=20&page=2')];
        $this->assertCount(25, array_unique($seen));
    }
}
