<?php

// The create-login dialog asks whether an account can be made for this employee before anything is typed.

namespace Tests\Feature;

use App\Models\Employee\Employee;
use App\Models\Permission\GroupRole;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EmployeeLoginReadinessTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Role::create(['key' => 'super', 'name' => 'Administrator Template', 'is_system' => true]);
        Role::create(['key' => 'staff', 'name' => 'Staff', 'is_system' => false]);
        Role::create(['key' => 'admin', 'name' => 'IT Technician', 'is_system' => false]);
    }

    /** Creates a non-super user and grants it the given permission keys. */
    private function userWith(string ...$permissions): User
    {
        $user = User::factory()->create(['role' => 'staff']);
        $staffRole = Role::where('key', 'staff')->first();
        foreach ($permissions as $permission) {
            RolePermission::create(['role_id' => $staffRole->id, 'permission' => $permission, 'allowed' => true]);
        }

        return $user;
    }

    private function employee(): Employee
    {
        return Employee::create(['first_name' => 'New', 'last_name' => 'Hire']);
    }

    public function test_an_employee_in_their_own_group_can_get_a_login_without_a_default_group(): void
    {
        $itTeam = GroupRole::create(['name' => 'IT Team', 'role' => 'admin']);
        $employee = $this->employee();
        $itTeam->employees()->attach($employee->id);

        $this->actingAs($this->userWith('employees.set_credentials'))
            ->getJson("/api/employees/{$employee->id}/credentials")
            ->assertOk()
            ->assertJsonPath('data.can_create', true);
    }

    public function test_an_employee_in_no_group_can_get_a_login_through_the_default_group(): void
    {
        $default = GroupRole::create(['name' => 'All Staff', 'role' => 'staff']);
        AppSetting::put('default_employee_group_id', (string) $default->id);

        $this->actingAs($this->userWith('employees.set_credentials'))
            ->getJson("/api/employees/{$this->employee()->id}/credentials")
            ->assertOk()
            ->assertJsonPath('data.can_create', true);
    }

    public function test_no_group_and_no_default_group_means_no_login_can_be_made(): void
    {
        $this->actingAs($this->userWith('employees.set_credentials'))
            ->getJson("/api/employees/{$this->employee()->id}/credentials")
            ->assertOk()
            ->assertJsonPath('data.can_create', false);
    }

    public function test_a_stored_super_default_group_counts_as_no_default_like_the_save_does(): void
    {
        $superGroup = GroupRole::create(['name' => 'Administrators', 'role' => 'super']);
        AppSetting::put('default_employee_group_id', (string) $superGroup->id);

        $this->actingAs($this->userWith('employees.set_credentials'))
            ->getJson("/api/employees/{$this->employee()->id}/credentials")
            ->assertOk()
            ->assertJsonPath('data.can_create', false);
    }

    public function test_the_check_needs_the_set_credentials_permission(): void
    {
        $this->actingAs($this->userWith('employees.view'))
            ->getJson("/api/employees/{$this->employee()->id}/credentials")
            ->assertForbidden();
    }
}
