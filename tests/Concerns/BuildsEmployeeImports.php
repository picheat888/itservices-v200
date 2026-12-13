<?php

// Test helpers for the employee import: a small org chart, template rows, .xlsx uploads and users with import rights.

namespace Tests\Concerns;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\GroupRole;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\User;
use App\Support\EmployeeImportColumns;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

trait BuildsEmployeeImports
{
    use MakesXlsxUploads;

    protected Department $it;

    protected Department $qc;

    protected Section $support;

    protected Position $staff;

    protected Position $vicePresident;

    protected Employee $boss;

    protected function makeOrgChart(): void
    {
        $this->it = Department::create(['code' => 'DEP-0003', 'tag' => 'IT', 'name' => 'Information Technology', 'name_th' => 'ฝ่ายเทคโนโลยีสารสนเทศ']);
        $this->qc = Department::create(['code' => 'DEP-0010', 'tag' => 'QC', 'name' => 'Quality Control', 'name_th' => 'ฝ่ายควบคุมคุณภาพ']);
        $this->support = Section::create(['code' => 'SEC-0002', 'department_id' => $this->it->id, 'name' => 'Support']);
        Section::create(['code' => 'SEC-0004', 'department_id' => $this->qc->id, 'name' => 'Quality Control']);
        $this->staff = Position::create(['code' => 'PST-0013', 'title' => 'Staff/Officer', 'allow_special_position' => false]);
        $this->vicePresident = Position::create(['code' => 'PST-0001', 'title' => 'Vice President', 'allow_special_position' => true]);
        $this->boss = Employee::create([
            'code' => 'EMP-1005', 'first_name' => 'Big', 'last_name' => 'Boss',
            'position_id' => $this->vicePresident->id, 'status' => EmployeeStatus::Active,
        ]);
    }

    protected function makeDefaultGroup(string $name = 'All Staff'): GroupRole
    {
        $group = GroupRole::create(['name' => $name, 'role' => 'user']);
        AppSetting::put('default_employee_group_id', (string) $group->id);

        return $group;
    }

    /**
     * One file row by column key; unset keys take a valid IT staff row reporting to EMP-1005.
     *
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    protected function row(array $overrides = []): array
    {
        return array_merge([
            'employee_code' => '', 'first_name' => 'Somchai', 'last_name' => 'Jaidee', 'first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี',
            'username' => '', 'email' => '', 'phone' => '', 'department' => 'It', 'section' => 'Support', 'position' => 'Staff/Officer',
            'joined_at' => '2024-01-15', 'report_to_employee_code' => 'EMP-1005',
        ], $overrides);
    }

    /** @param  array<string, string>  ...$rows */
    protected function employeeFile(array ...$rows): UploadedFile
    {
        $keys = EmployeeImportColumns::keys();
        $sheet = [array_map(fn (string $key) => EmployeeImportColumns::header($key), $keys)];
        foreach ($rows as $row) {
            $sheet[] = array_map(fn (string $key) => (string) ($row[$key] ?? ''), $keys);
        }

        return $this->xlsxUpload([EmployeeImportColumns::DATA_SHEET => $sheet], 'employees.xlsx');
    }

    /** A user on a role of their own, so each importer holds exactly the rights asked for. */
    protected function importer(string ...$extra): User
    {
        $role = Role::create(['key' => 'importer_'.Str::random(8), 'name' => 'Importer']);
        $user = User::factory()->create(['role_id' => $role->id]);
        foreach (['employees.view', 'employees.import', ...$extra] as $permission) {
            RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
        }

        return $user;
    }

    /** @param  array<string, string>  ...$rows */
    protected function previewOf(?User $as, array ...$rows): TestResponse
    {
        return $this->actingAs($as ?? $this->importer())
            ->post('/api/employees/import/preview', ['file' => $this->employeeFile(...$rows)], ['Accept' => 'application/json']);
    }

    /**
     * A row's issues as "code:column" (plus ":value" when one is quoted), for compact asserts.
     *
     * @param  list<array<string, mixed>>  $issues
     * @return list<string>
     */
    protected function issueKeys(array $issues): array
    {
        return array_map(fn (array $i) => implode(':', array_filter([$i['code'], $i['column'] ?? null, $i['value'] ?? null], fn ($v) => $v !== null)), $issues);
    }
}
