<?php

// GET /api/employees/org-chart/mine: who the profile's Organization tab lists, the fields it sends and who may call it.

namespace Tests\Feature;

use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The profile drawer's Organization tab: the signed-in person's manager line up to the top and
 * everyone in their department, with no permission at all and no way to ask for someone else's.
 */
class MyOrgChartTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, Employee> */
    private array $people = [];

    private Department $production;

    /**
     * top (no department)
     * └ vp (FACT)
     *   ├ mgr (PD) ─┬ me (PD) ─ myReport (PD)
     *   │           └ peer (PD)
     *   ├ boss2 (FACT) ─┬ pdUnderBoss2 (PD)
     *   │               └ factOnly (FACT)
     *   └ qc (QC)
     */
    protected function setUp(): void
    {
        parent::setUp();

        $this->production = Department::create(['name' => 'Production', 'name_th' => 'ผลิต']);
        $factory = Department::create(['name' => 'Factory', 'name_th' => 'โรงงาน']);
        $quality = Department::create(['name' => 'Quality', 'name_th' => 'ควบคุมคุณภาพ']);

        $this->add('top', null, null);
        $this->add('vp', 'top', $factory);
        $this->add('mgr', 'vp', $this->production);
        $this->add('me', 'mgr', $this->production);
        $this->add('myReport', 'me', $this->production);
        $this->add('peer', 'mgr', $this->production);
        $this->add('boss2', 'vp', $factory);
        $this->add('pdUnderBoss2', 'boss2', $this->production);
        $this->add('factOnly', 'boss2', $factory);
        $this->add('qc', 'vp', $quality);
    }

    private function add(string $key, ?string $manager, ?Department $department): Employee
    {
        return $this->people[$key] = Employee::create([
            'first_name' => ucfirst($key),
            'last_name' => 'Test',
            'status' => 'active',
            'manager_id' => $manager ? $this->people[$manager]->id : null,
            'department_id' => $department?->id,
            'email' => strtolower($key).'@example.com',
            'phone' => '081-555-0100',
        ]);
    }

    private function signInAs(string $key): User
    {
        $user = User::factory()->create(['employee_id' => $this->people[$key]->id]);
        $this->actingAs($user);

        return $user;
    }

    /** @param  list<string>  $keys */
    private function idsOf(array $keys): array
    {
        $ids = array_map(fn (string $key) => $this->people[$key]->id, $keys);
        sort($ids);

        return $ids;
    }

    /** @return list<int> */
    private function idsIn(array $rows): array
    {
        $ids = array_column($rows, 'id');
        sort($ids);

        return $ids;
    }

    /** @return array<int, array<string, mixed>> */
    private function rowsById(array $rows): array
    {
        return array_column($rows, null, 'id');
    }

    public function test_a_guest_is_refused(): void
    {
        $this->getJson('/api/employees/org-chart/mine')->assertUnauthorized();
    }

    public function test_an_unlinked_account_gets_an_empty_list(): void
    {
        $this->actingAs(User::factory()->create(['employee_id' => null]));

        $this->getJson('/api/employees/org-chart/mine')
            ->assertOk()
            ->assertJsonPath('data', [])
            ->assertJsonPath('meta.department', null)
            ->assertJsonPath('meta.department_th', null);
    }

    public function test_a_staff_member_without_any_permission_sees_their_line_and_department(): void
    {
        $this->signInAs('me');

        $response = $this->getJson('/api/employees/org-chart/mine')->assertOk();

        $this->assertSame(
            $this->idsOf(['top', 'vp', 'mgr', 'me', 'myReport', 'peer', 'boss2', 'pdUnderBoss2']),
            $this->idsIn($response->json('data')),
        );
        $response->assertJsonPath('meta.department', 'Production')->assertJsonPath('meta.department_th', 'ผลิต');
    }

    public function test_counts_are_company_wide(): void
    {
        $this->signInAs('me');

        $rows = $this->rowsById($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $this->assertSame([3, 8], [$rows[$this->people['vp']->id]['reports_direct'], $rows[$this->people['vp']->id]['reports_total']]);
        $this->assertSame([2, 2], [$rows[$this->people['boss2']->id]['reports_direct'], $rows[$this->people['boss2']->id]['reports_total']]);
        $this->assertSame([1, 1], [$rows[$this->people['me']->id]['reports_direct'], $rows[$this->people['me']->id]['reports_total']]);
    }

    public function test_only_the_agreed_fields_are_sent(): void
    {
        $this->signInAs('me');

        $keys = array_keys($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data.0'));
        sort($keys);

        $this->assertSame(
            ['department', 'department_code', 'department_th', 'id', 'manager_id', 'name', 'name_th', 'photo_url', 'reports_direct', 'reports_total', 'resigned', 'section', 'section_th', 'title'],
            $keys,
        );
    }

    public function test_an_id_in_the_query_changes_nothing(): void
    {
        $this->signInAs('me');

        $plain = $this->idsIn($this->getJson('/api/employees/org-chart/mine')->json('data'));
        $asked = $this->idsIn($this->getJson('/api/employees/org-chart/mine?employee_id='.$this->people['qc']->id)->json('data'));

        $this->assertSame($plain, $asked);
    }

    public function test_a_resigned_manager_with_people_still_under_them_stays_in_the_line_marked(): void
    {
        $this->people['mgr']->update(['status' => 'resigned']);
        $this->signInAs('me');

        $rows = $this->rowsById($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $mgr = $rows[$this->people['mgr']->id];
        $this->assertTrue($mgr['resigned']);
        $this->assertSame($this->people['vp']->id, $mgr['manager_id']);
        $this->assertSame($this->people['mgr']->id, $rows[$this->people['me']->id]['manager_id']);
        $this->assertArrayHasKey($this->people['peer']->id, $rows);
        $this->assertFalse($rows[$this->people['me']->id]['resigned']);
    }

    /** The line above a resigned manager is reached through them alone: no one else in the department sits under vp. */
    public function test_the_line_climbs_past_a_resigned_manager_to_the_top(): void
    {
        $this->people['mgr']->update(['status' => 'resigned']);
        $this->people['pdUnderBoss2']->update(['department_id' => null]);
        $this->signInAs('me');

        $ids = $this->idsIn($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $this->assertSame($this->idsOf(['top', 'vp', 'mgr', 'me', 'myReport', 'peer']), $ids);
    }

    public function test_a_resigned_person_with_nobody_working_under_them_is_left_out(): void
    {
        $gone = $this->add('gone', 'me', $this->production);
        $gone->update(['status' => 'resigned']);
        $goneToo = $this->add('goneToo', 'gone', $this->production);
        $goneToo->update(['status' => 'resigned']);
        $this->signInAs('me');

        $rows = $this->rowsById($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $this->assertArrayNotHasKey($gone->id, $rows);
        $this->assertArrayNotHasKey($goneToo->id, $rows);
        $this->assertSame([1, 1], [$rows[$this->people['me']->id]['reports_direct'], $rows[$this->people['me']->id]['reports_total']]);
    }

    /** The counts match the cards shown, so a listed resigned manager counts like anyone else. */
    public function test_counts_take_in_a_listed_resigned_manager(): void
    {
        $this->people['mgr']->update(['status' => 'resigned']);
        $this->signInAs('me');

        $rows = $this->rowsById($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $this->assertSame([3, 8], [$rows[$this->people['vp']->id]['reports_direct'], $rows[$this->people['vp']->id]['reports_total']]);
        $this->assertSame([2, 3], [$rows[$this->people['mgr']->id]['reports_direct'], $rows[$this->people['mgr']->id]['reports_total']]);
    }

    public function test_a_manager_cycle_ends(): void
    {
        $this->people['top']->update(['manager_id' => $this->people['vp']->id]);
        $this->signInAs('me');

        $ids = $this->idsIn($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'));

        $this->assertContains($this->people['top']->id, $ids);
        $this->assertContains($this->people['vp']->id, $ids);
    }

    public function test_without_a_department_the_viewer_sees_their_line_and_everyone_below(): void
    {
        $this->people['vp']->update(['department_id' => null]);
        $this->signInAs('vp');

        $response = $this->getJson('/api/employees/org-chart/mine')->assertOk();

        $this->assertSame(
            $this->idsOf(['top', 'vp', 'mgr', 'me', 'myReport', 'peer', 'boss2', 'pdUnderBoss2', 'factOnly', 'qc']),
            $this->idsIn($response->json('data')),
        );
        $response->assertJsonPath('meta.department', null);
    }

    /** boss2 (Factory) manages pdUnderBoss2 (Production): their own team shows whatever department it sits in. */
    public function test_a_manager_sees_everyone_below_them_in_any_department(): void
    {
        $this->signInAs('boss2');

        $this->assertSame(
            $this->idsOf(['top', 'vp', 'boss2', 'factOnly', 'pdUnderBoss2']),
            $this->idsIn($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data')),
        );
    }

    /** Same order as the full org chart, so a team's first six cards match the employee view's. */
    public function test_people_come_sorted_by_name(): void
    {
        $this->signInAs('me');

        $names = array_column($this->getJson('/api/employees/org-chart/mine')->assertOk()->json('data'), 'name');
        $sorted = $names;
        sort($sorted, SORT_STRING);

        $this->assertSame($sorted, $names);
    }

    public function test_queries_do_not_grow_with_the_department(): void
    {
        $this->signInAs('me');

        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->getJson('/api/employees/org-chart/mine')->assertOk();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        // The first request also loads the settings and the account's employee once; count from the second
        $count();
        $before = $count();
        for ($i = 0; $i < 40; $i++) {
            $this->add("extra{$i}", 'peer', $this->production);
        }

        $this->assertSame($before, $count());
    }
}
