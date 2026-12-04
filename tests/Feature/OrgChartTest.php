<?php

namespace Tests\Feature;

use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\RolePermission;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OrgChartTest extends TestCase
{
    use RefreshDatabase;

    private function super(): User
    {
        return User::factory()->create(['role' => 'super']);
    }

    public function test_returns_active_employees_with_report_counts(): void
    {
        $this->actingAs($this->super());
        $pos = Position::create(['title' => 'Director']);
        $boss = Employee::create(['first_name' => 'Boss', 'position_id' => $pos->id]);
        Employee::create(['first_name' => 'Staff', 'last_name' => 'A', 'manager_id' => $boss->id]);
        Employee::create(['first_name' => 'Staff', 'last_name' => 'B', 'manager_id' => $boss->id]);

        $res = $this->getJson('/api/employees/org-chart')->assertOk();

        $res->assertJsonCount(3, 'data');
        $boss_row = collect($res->json('data'))->firstWhere('name', 'Boss');
        $this->assertSame(2, $boss_row['reports_count']);
        $this->assertSame('Director', $boss_row['title']);
    }

    public function test_leaf_employee_has_null_position_department_and_zero_reports(): void
    {
        $this->actingAs($this->super());
        Employee::create(['first_name' => 'Lone', 'last_name' => 'Worker']); // no position, no department, no reports

        $row = $this->getJson('/api/employees/org-chart')->assertOk()->json('data.0');

        $this->assertSame('Lone Worker', $row['name']);
        $this->assertNull($row['title']);
        $this->assertNull($row['section']);
        $this->assertNull($row['department']);
        $this->assertSame(0, $row['reports_count']);
    }

    public function test_node_carries_thai_twins_for_section_and_department(): void
    {
        $this->actingAs($this->super());
        $dept = Department::create(['name' => 'Information Technology', 'name_th' => 'เทคโนโลยีสารสนเทศ', 'tag' => 'IT']);
        $section = Section::create(['name' => 'Infrastructure', 'department_id' => $dept->id]);
        Employee::create(['first_name' => 'Nara', 'department_id' => $dept->id, 'section_id' => $section->id]);

        $row = $this->getJson('/api/employees/org-chart')->assertOk()->json('data.0');

        $this->assertSame('เทคโนโลยีสารสนเทศ', $row['department_th']);
        $this->assertNull($row['section_th']);
    }

    public function test_node_carries_position_section_and_department_names(): void
    {
        $this->actingAs($this->super());
        $dept = Department::create(['name' => 'Information Technology', 'tag' => 'IT']);
        $section = Section::create(['name' => 'Infrastructure', 'department_id' => $dept->id]);
        $pos = Position::create(['title' => 'System Engineer']);
        Employee::create([
            'first_name' => 'Nara',
            'last_name' => 'S',
            'position_id' => $pos->id,
            'section_id' => $section->id,
            'department_id' => $dept->id,
        ]);

        $row = $this->getJson('/api/employees/org-chart')->assertOk()->json('data.0');

        $this->assertSame('System Engineer', $row['title']);
        $this->assertSame('Infrastructure', $row['section']);
        $this->assertSame('Information Technology', $row['department']);
        $this->assertSame('IT', $row['department_code']);
    }

    public function test_excludes_resigned_employees(): void
    {
        $this->actingAs($this->super());
        Employee::create(['first_name' => 'Active', 'last_name' => 'One']);
        Employee::create(['first_name' => 'Gone', 'status' => 'resigned']);

        $this->getJson('/api/employees/org-chart')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Active One');
    }

    public function test_a_resigned_manager_with_people_still_under_them_is_listed_and_marked(): void
    {
        $this->actingAs($this->super());
        $top = Employee::create(['first_name' => 'Top']);
        $gone = Employee::create(['first_name' => 'Gone', 'manager_id' => $top->id, 'status' => 'resigned']);
        $staff = Employee::create(['first_name' => 'Staff', 'manager_id' => $gone->id]);

        $rows = collect($this->getJson('/api/employees/org-chart')->assertOk()->json('data'))->keyBy('id');

        $this->assertSame([$top->id, $gone->id, $staff->id], $rows->keys()->sort()->values()->all());
        $this->assertTrue($rows[$gone->id]['resigned']);
        $this->assertFalse($rows[$staff->id]['resigned']);
        $this->assertSame($gone->id, $rows[$staff->id]['manager_id']);
        $this->assertSame(1, $rows[$top->id]['reports_count']);
        $this->assertSame(1, $rows[$gone->id]['reports_count']);
    }

    public function test_resigned_managers_stacked_above_someone_working_are_all_listed(): void
    {
        $this->actingAs($this->super());
        $first = Employee::create(['first_name' => 'First', 'status' => 'resigned']);
        $second = Employee::create(['first_name' => 'Second', 'manager_id' => $first->id, 'status' => 'resigned']);
        $staff = Employee::create(['first_name' => 'Staff', 'manager_id' => $second->id]);

        $ids = collect($this->getJson('/api/employees/org-chart')->assertOk()->json('data'))->pluck('id')->sort()->values()->all();

        $this->assertSame([$first->id, $second->id, $staff->id], $ids);
    }

    /** The branch count matches the cards under the person: listed resigned managers in, the rest of the resigned out. */
    public function test_a_resigned_person_whose_team_has_all_left_is_left_out_and_not_counted(): void
    {
        $this->actingAs($this->super());
        $boss = Employee::create(['first_name' => 'Boss']);
        Employee::create(['first_name' => 'Staff', 'manager_id' => $boss->id]);
        $gone = Employee::create(['first_name' => 'Gone', 'manager_id' => $boss->id, 'status' => 'resigned']);
        Employee::create(['first_name' => 'Under', 'manager_id' => $gone->id]);
        $empty = Employee::create(['first_name' => 'Empty', 'manager_id' => $boss->id, 'status' => 'resigned']);
        Employee::create(['first_name' => 'Left', 'manager_id' => $empty->id, 'status' => 'resigned']);

        $rows = collect($this->getJson('/api/employees/org-chart')->assertOk()->json('data'))->keyBy('id');

        $this->assertCount(4, $rows);
        $this->assertArrayNotHasKey($empty->id, $rows);
        $this->assertSame(2, $rows[$boss->id]['reports_count']);
    }

    public function test_a_manager_cycle_through_a_resigned_person_ends(): void
    {
        $this->actingAs($this->super());
        $staff = Employee::create(['first_name' => 'Staff']);
        $gone = Employee::create(['first_name' => 'Gone', 'manager_id' => $staff->id, 'status' => 'resigned']);
        $staff->update(['manager_id' => $gone->id]);

        $this->getJson('/api/employees/org-chart')->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_requires_authentication(): void
    {
        $this->getJson('/api/employees/org-chart')->assertUnauthorized();
    }

    public function test_requires_employees_view_permission(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));
        $this->getJson('/api/employees/org-chart')->assertForbidden();
    }

    /** Boss: two working reports, a resigned report who still has someone under them (a card) and one who has nobody (no card). */
    private function bossWithMixedReports(): Employee
    {
        $boss = Employee::create(['first_name' => 'Boss']);
        Employee::create(['first_name' => 'Staff', 'last_name' => 'A', 'manager_id' => $boss->id]);
        Employee::create(['first_name' => 'Staff', 'last_name' => 'B', 'manager_id' => $boss->id]);
        $goneWithTeam = Employee::create(['first_name' => 'Gone', 'last_name' => 'Team', 'manager_id' => $boss->id, 'status' => 'resigned']);
        Employee::create(['first_name' => 'Under', 'manager_id' => $goneWithTeam->id]);
        Employee::create(['first_name' => 'Gone', 'last_name' => 'Alone', 'manager_id' => $boss->id, 'status' => 'resigned']);

        return $boss;
    }

    public function test_one_employee_carries_the_direct_reports_the_org_chart_lists_for_a_viewer_without_the_org_chart(): void
    {
        $viewer = User::factory()->create(['role' => 'user']);
        foreach (['employees.module', 'employees.view'] as $permission) {
            RolePermission::firstOrCreate(['role_id' => $viewer->role_id, 'permission' => $permission], ['allowed' => true]);
        }
        $boss = $this->bossWithMixedReports();

        $this->actingAs($viewer);
        $this->getJson('/api/employees/org-chart')->assertForbidden();
        $this->getJson("/api/employees/{$boss->id}")->assertOk()->assertJsonPath('data.direct_reports_count', 3);
        $this->assertArrayNotHasKey('direct_reports_count', $this->getJson('/api/employees')->json('data.0'));
    }

    /** The employee view's figure and the org chart's branch count come from one rule, so they cannot drift apart. */
    public function test_the_employee_view_count_matches_the_org_chart_count(): void
    {
        $this->actingAs($this->super());
        $boss = $this->bossWithMixedReports();

        $chart = collect($this->getJson('/api/employees/org-chart')->assertOk()->json('data'))->keyBy('id');
        $view = $this->getJson("/api/employees/{$boss->id}")->assertOk()->json('data.direct_reports_count');

        $this->assertSame($chart[$boss->id]['reports_count'], $view);
    }
}
