<?php

namespace Tests\Unit;

use App\Support\Permissions;
use Tests\TestCase;

class EmployeePermissionHierarchyTest extends TestCase
{
    public function test_catalog_exposes_the_25_employee_keys(): void
    {
        $expected = [
            'employees.module', 'employees.view_dashboard', 'employees.view',
            'employees.add', 'employees.import', 'employees.edit', 'employees.reset_password',
            'employees.resign', 'employees.cancel_resign', 'employees.set_credentials', 'employees.delete',
            'employees.view_section', 'employees.section_add', 'employees.section_edit', 'employees.section_delete',
            'employees.view_department', 'employees.department_add', 'employees.department_edit', 'employees.department_delete',
            'employees.view_position', 'employees.position_add', 'employees.position_edit', 'employees.position_delete', 'employees.position_special',
            'employees.view_org',
        ];
        foreach ($expected as $key) {
            $this->assertContains($key, Permissions::all(), "missing {$key}");
        }
        $empKeys = array_filter(Permissions::all(), fn ($k) => str_starts_with($k, 'employees.'));
        $this->assertCount(25, $empKeys);
    }

    public function test_normalize_drops_child_when_its_view_is_off(): void
    {
        // section_add's parent view_section is absent -> dropped; add's parent view IS present -> kept
        $in = ['employees.module', 'employees.view', 'employees.add', 'employees.section_add'];
        $out = Permissions::normalizeEmployees($in);
        $this->assertContains('employees.add', $out);
        $this->assertNotContains('employees.section_add', $out);
    }

    public function test_normalize_drops_every_employee_key_when_master_is_off(): void
    {
        $in = ['employees.view', 'employees.add', 'tickets.create'];
        $out = Permissions::normalizeEmployees($in);
        $this->assertSame(['tickets.create'], $out);
    }

    public function test_default_grants_are_employee_hierarchy_consistent(): void
    {
        foreach (Permissions::defaults() as $role => $granted) {
            $normalized = Permissions::normalizeEmployees($granted);
            $before = array_values(array_filter($granted, fn ($k) => str_starts_with($k, 'employees.')));
            $after = array_values(array_filter($normalized, fn ($k) => str_starts_with($k, 'employees.')));
            sort($before);
            sort($after);
            $this->assertSame($before, $after, "employee defaults for {$role} are not hierarchy-consistent");
        }
    }

    public function test_hr_defaults_add_and_edit_units_but_never_delete_them(): void
    {
        $hr = Permissions::defaults()['hr'];
        foreach (['department', 'section', 'position'] as $unit) {
            $this->assertContains("employees.{$unit}_add", $hr);
            $this->assertContains("employees.{$unit}_edit", $hr);
            $this->assertNotContains("employees.{$unit}_delete", $hr);
        }
        $this->assertNotContains('employees.position_special', $hr);
    }

    public function test_admin_and_hr_defaults_include_module_and_view_groups(): void
    {
        foreach (['admin', 'hr'] as $role) {
            $g = Permissions::defaults()[$role];
            $this->assertContains('employees.module', $g, "{$role} missing module");
            $this->assertContains('employees.view_dashboard', $g);
            $this->assertContains('employees.view_org', $g);
        }
        $this->assertNotContains('employees.section_add', Permissions::defaults()['admin']);
    }
}
