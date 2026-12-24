<?php

// The employee directory orders by every column its table header offers, both ways, with blanks last.

namespace Tests\Feature;

use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EmployeeListSortTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'super']));
    }

    /** @return list<string> the employee codes in the order the directory answers */
    private function codes(string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/employees?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'code');
    }

    private function employee(string $code, array $extra = []): Employee
    {
        return Employee::create(['code' => $code, 'first_name' => 'Name', 'last_name' => $code, 'status' => 'active', ...$extra]);
    }

    public function test_every_column_orders_both_ways_with_blanks_last(): void
    {
        $sales = Department::create(['code' => 'D1', 'tag' => 'SAL', 'name' => 'Sales']);
        $audit = Department::create(['code' => 'D2', 'tag' => 'AUD', 'name' => 'Audit']);
        $clerk = Position::create(['code' => 'P1', 'title' => 'Clerk']);
        $buyer = Position::create(['code' => 'P2', 'title' => 'Buyer']);

        $a = $this->employee('A', ['first_name' => 'Zoe', 'department_id' => $sales->id, 'position_id' => $buyer->id, 'email' => 'm@x.test', 'joined_at' => '2026-02-01']);
        $this->employee('B', ['first_name' => 'Ann', 'department_id' => $audit->id, 'position_id' => $clerk->id, 'email' => 'b@x.test', 'joined_at' => '2026-03-01']);
        $this->employee('C', ['first_name' => 'Max', 'status' => 'resigned']);
        User::factory()->create(['employee_id' => $a->id]);

        $orders = [
            'code' => [['A', 'B', 'C'], []],
            'name' => [['B', 'C', 'A'], []],
            'position' => [['A', 'B'], ['C']],
            'department' => [['B', 'A'], ['C']],
            'email' => [['B', 'A'], ['C']],
            'joined' => [['A', 'B'], ['C']],
            // No login yet, has a login, left
            'status' => [['B', 'A', 'C'], []],
        ];
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertSame([...$filled, ...$blank], $this->codes("sort={$key}_asc"), "{$key} ascending");
            $this->assertSame([...array_reverse($filled), ...$blank], $this->codes("sort={$key}_desc"), "{$key} descending");
        }
    }

    public function test_names_order_by_what_the_reader_sees(): void
    {
        $this->employee('A', ['first_name' => 'Anan', 'first_name_th' => 'ฮานัน', 'last_name_th' => 'บ']);
        $this->employee('Z', ['first_name' => 'Zeta', 'first_name_th' => 'กานต์', 'last_name_th' => 'ค']);

        $this->assertSame(['A', 'Z'], $this->codes('sort=name_asc'));
        $this->assertSame(['Z', 'A'], $this->codes('sort=name_asc', 'th'));
    }

    public function test_without_a_known_sort_the_directory_order_stays(): void
    {
        $this->employee('left', ['status' => 'resigned', 'joined_at' => '2026-06-01']);
        $this->employee('old', ['joined_at' => '2020-01-01']);
        $this->employee('new', ['joined_at' => '2026-01-01']);

        foreach (['', 'sort=password_asc', 'sort=name', 'sort[]=name_asc'] as $query) {
            $this->assertSame(['new', 'old', 'left'], $this->codes($query), $query);
        }
    }

    public function test_a_picked_column_wins_over_the_best_search_match(): void
    {
        $this->employee('E1', ['first_name' => 'Joanna', 'last_name' => 'Aa']);
        $this->employee('E2', ['first_name' => 'Anna', 'last_name' => 'Bb']);

        $this->assertSame(['E2', 'E1'], $this->codes('search=anna'));
        $this->assertSame(['E1', 'E2'], $this->codes('search=anna&sort=code_asc'));
    }

    public function test_a_sorted_page_never_repeats_or_drops_a_row(): void
    {
        foreach (range(1, 25) as $i) {
            $this->employee(sprintf('E%02d', $i));
        }

        $seen = [...$this->codes('sort=status_asc&per_page=20'), ...$this->codes('sort=status_asc&per_page=20&page=2')];
        $this->assertCount(25, array_unique($seen));
    }
}
