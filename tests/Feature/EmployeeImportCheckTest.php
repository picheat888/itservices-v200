<?php

// The employee import check (POST employees/import/preview): matching names to ids, every cell rule, closest names, usernames and whether accounts can be made.

namespace Tests\Feature;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Permission\GroupRole;
use App\Models\User;
use Database\Seeders\EmployeeDepartmentSeeder;
use Database\Seeders\EmployeePositionSeeder;
use Database\Seeders\EmployeeSectionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsEmployeeImports;
use Tests\TestCase;

class EmployeeImportCheckTest extends TestCase
{
    use BuildsEmployeeImports;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->makeOrgChart();
    }

    /**
     * The check as someone who may create accounts, with a default group set.
     *
     * @param  array<string, string>  ...$rows
     */
    private function check(array ...$rows): TestResponse
    {
        if (GroupRole::query()->doesntExist()) {
            $this->makeDefaultGroup();
        }

        return $this->previewOf($this->importer('employees.set_credentials'), ...$rows)->assertOk();
    }

    /** @return list<string> */
    private function issuesAt(TestResponse $response, int $index): array
    {
        return $this->issueKeys($response->json("data.rows.{$index}.issues"));
    }

    public function test_names_match_ids_by_thai_name_tag_code_and_case(): void
    {
        $response = $this->check(
            $this->row(['department' => 'ฝ่ายเทคโนโลยีสารสนเทศ', 'section' => 'support', 'position' => 'staff/officer']),
            $this->row(['first_name' => 'Somsri', 'department' => 'It']),
            $this->row(['first_name' => 'Somsak', 'department' => 'DEP-0003']),
        );

        foreach ([0, 1, 2] as $index) {
            $this->assertSame([], $response->json("data.rows.{$index}.issues"));
            $this->assertSame($this->it->id, $response->json("data.rows.{$index}.values.department_id"));
        }
        $this->assertSame($this->support->id, $response->json('data.rows.0.values.section_id'));
        $this->assertSame($this->staff->id, $response->json('data.rows.0.values.position_id'));
        $this->assertSame('2024-01-15', $response->json('data.rows.0.values.joined_at'));
        $this->assertSame(['total' => 3, 'valid' => 3, 'invalid' => 0], array_intersect_key($response->json('data.meta'), ['total' => 0, 'valid' => 0, 'invalid' => 0]));
    }

    public function test_options_carry_departments_sections_with_their_department_and_positions_with_the_special_flag(): void
    {
        $options = $this->check($this->row())->json('data.options');

        $this->assertContains(['id' => $this->it->id, 'name' => 'Information Technology', 'name_th' => 'ฝ่ายเทคโนโลยีสารสนเทศ'], $options['departments']);
        $this->assertContains(['id' => $this->support->id, 'name' => 'Support', 'name_th' => null, 'department_id' => $this->it->id], $options['sections']);
        $this->assertContains(['id' => $this->vicePresident->id, 'name' => 'Vice President', 'special' => true], $options['positions']);
        $this->assertContains(['id' => $this->staff->id, 'name' => 'Staff/Officer', 'special' => false], $options['positions']);
    }

    public function test_section_must_belong_to_the_department_on_the_same_row(): void
    {
        $response = $this->check($this->row(['department' => 'It', 'section' => 'Quality Control']));

        $this->assertSame(['section_not_in_department:section:Quality Control'], $this->issuesAt($response, 0));
        $this->assertSame('Information Technology', $response->json('data.rows.0.issues.0.department'));
        $this->assertSame(2, $response->json('data.rows.0.line'));
    }

    public function test_values_past_the_form_limits_and_bad_phones_are_reported(): void
    {
        $response = $this->check(
            $this->row(['first_name' => str_repeat('ก', 256), 'employee_code' => str_repeat('E', 11)]),
            $this->row(['first_name' => 'Phone', 'phone' => 'n/a']),
        );

        $issues = collect($response->json('data.rows.0.issues'));
        $this->assertSame(255, $issues->firstWhere('column', 'first_name')['max']);
        $this->assertSame(10, $issues->firstWhere('column', 'employee_code')['max']);
        $this->assertSame(['phone_format:phone:n/a'], $this->issuesAt($response, 1));
    }

    public function test_phone_codes_and_names_are_cleaned_as_the_form_cleans_them(): void
    {
        $response = $this->check(
            $this->row(['phone' => "\u{202A}+66 81 234 5678\u{202C}", 'employee_code' => "IN-5138\u{00A0}", 'first_name' => "\u{200B}Somchai\u{00A0}"]),
            $this->row(['first_name' => 'Dash', 'employee_code' => ' -- ']),
        );

        $this->assertSame([], $response->json('data.rows.0.issues'));
        $this->assertSame('+66 81 234 5678', $response->json('data.rows.0.values.phone'));
        $this->assertSame('IN-5138', $response->json('data.rows.0.values.employee_code'));
        $this->assertSame('Somchai', $response->json('data.rows.0.values.first_name'));
        $this->assertNull($response->json('data.rows.1.values.employee_code'));
    }

    public function test_code_rules(): void
    {
        $response = $this->check(
            $this->row(['first_name' => 'Space', 'employee_code' => 'IN 5138']),
            $this->row(['first_name' => 'Thai', 'employee_code' => 'รหัส01']),
            $this->row(['first_name' => 'Taken', 'employee_code' => 'emp-1005']),
            $this->row(['first_name' => 'One', 'employee_code' => 'EMP-2001']),
            $this->row(['first_name' => 'Two', 'employee_code' => 'emp-2001']),
        );

        $this->assertSame(['code_chars:employee_code:IN 5138'], $this->issuesAt($response, 0));
        $this->assertSame(['code_chars:employee_code:รหัส01'], $this->issuesAt($response, 1));
        $this->assertSame(['exists:employee_code:emp-1005', 'report_to_self:report_to_employee_code:EMP-1005'], $this->issuesAt($response, 2));
        $this->assertSame([], $this->issuesAt($response, 3));
        $this->assertSame(['dup_in_file:employee_code:emp-2001'], $this->issuesAt($response, 4));
    }

    public function test_email_rules(): void
    {
        Employee::create(['code' => 'EMP-1010', 'first_name' => 'Has', 'last_name' => 'Mail', 'email' => 'taken@abcd.co.th', 'status' => EmployeeStatus::Active]);
        User::factory()->create(['email' => 'login@abcd.co.th']);

        $response = $this->check(
            $this->row(['email' => 'not-an-email']),
            $this->row(['email' => 'Taken@abcd.co.th']),
            $this->row(['email' => 'login@abcd.co.th']),
            $this->row(['email' => 'new@abcd.co.th']),
            $this->row(['email' => 'NEW@abcd.co.th']),
        );

        $this->assertSame(['email_invalid:email:not-an-email'], $this->issuesAt($response, 0));
        $this->assertSame(['exists:email:Taken@abcd.co.th'], $this->issuesAt($response, 1));
        $this->assertSame(['email_taken_by_account:email:login@abcd.co.th'], $this->issuesAt($response, 2));
        $this->assertSame([], $this->issuesAt($response, 3));
        $this->assertSame(['dup_in_file:email:NEW@abcd.co.th'], $this->issuesAt($response, 4));
    }

    public function test_unknown_and_ambiguous_names(): void
    {
        Department::create(['code' => 'DEP-0004', 'tag' => 'Sales', 'name' => 'Sales Domestic']);
        Department::create(['code' => 'DEP-0012', 'tag' => 'SLE', 'name' => 'Sales']);

        $response = $this->check(
            $this->row(['position' => 'Chief Happiness Officer']),
            $this->row(['department' => 'Sales', 'section' => '']),
            $this->row(['department' => '', 'section' => 'Support', 'position' => 'Vice President', 'report_to_employee_code' => '']),
        );

        $this->assertSame(['not_found:position:Chief Happiness Officer'], $this->issuesAt($response, 0));
        $this->assertSame(['ambiguous:department:Sales', 'required:section'], $this->issuesAt($response, 1));
        $this->assertSame(['section_needs_department:section:Support'], $this->issuesAt($response, 2));
    }

    public function test_not_found_names_carry_the_closest_id_and_name(): void
    {
        $response = $this->check(
            $this->row(['department' => 'Information Technolgy']),
            $this->row(['position' => 'Staff / Oficer']),
            $this->row(['department' => 'zzzzzzzzzz']),
            $this->row(['department' => 'It', 'section' => 'Suport']),
        );

        $this->assertSame($this->it->id, $response->json('data.rows.0.issues.0.closest'));
        $this->assertSame('Information Technology', $response->json('data.rows.0.issues.0.closest_name'));
        $this->assertSame($this->staff->id, $response->json('data.rows.1.issues.0.closest'));
        $this->assertSame('zzzzzzzzzz', $response->json('data.rows.2.issues.0.value'));
        $this->assertArrayNotHasKey('closest', $response->json('data.rows.2.issues.0'));
        $this->assertSame($this->support->id, $response->json('data.rows.3.issues.0.closest'));
    }

    public function test_a_normal_position_needs_department_section_and_manager_and_a_special_one_does_not(): void
    {
        $response = $this->check(
            $this->row(['department' => '', 'section' => '', 'report_to_employee_code' => '']),
            $this->row(['first_name' => 'Taro', 'position' => 'Vice President', 'department' => '', 'section' => '', 'report_to_employee_code' => '']),
            $this->row(['department' => 'Informaton', 'section' => '']),
        );

        $this->assertSame(['required:department', 'required:section', 'required:report_to_employee_code'], $this->issuesAt($response, 0));
        $this->assertSame([], $response->json('data.rows.1.issues'));
        // A department typed but not found is its own issue, not also a missing one
        $this->assertSame(['not_found:department:Informaton', 'required:section'], $this->issuesAt($response, 2));
    }

    public function test_every_row_needs_a_position(): void
    {
        $response = $this->check(
            $this->row(['position' => '']),
            $this->row(['position' => 'Chief Happiness Officer']),
        );

        $this->assertSame(['required:position'], $this->issuesAt($response, 0));
        // A position typed but not found is its own issue, not also a missing one
        $this->assertSame(['not_found:position:Chief Happiness Officer'], $this->issuesAt($response, 1));
    }

    public function test_report_to_rules(): void
    {
        Employee::create(['code' => 'EMP-1006', 'first_name' => 'Gone', 'last_name' => 'Boss', 'status' => EmployeeStatus::Resigned]);

        $response = $this->check(
            $this->row(['report_to_employee_code' => 'EMP-9999']),
            $this->row(['report_to_employee_code' => 'emp-1006']),
            $this->row(['first_name' => 'Junior', 'report_to_employee_code' => 'EMP-3001']),
            $this->row(['employee_code' => 'EMP-3001', 'first_name' => 'Senior', 'position' => 'Vice President', 'department' => '', 'section' => '', 'report_to_employee_code' => '']),
        );

        $this->assertSame(['report_to_not_found:report_to_employee_code:EMP-9999'], $this->issuesAt($response, 0));
        $this->assertSame(['report_to_resigned:report_to_employee_code:emp-1006'], $this->issuesAt($response, 1));
        $this->assertSame([], $this->issuesAt($response, 2));
        $this->assertSame([], $this->issuesAt($response, 3));
    }

    public function test_report_to_label_names_the_manager(): void
    {
        $response = $this->check(
            $this->row(),
            $this->row(['first_name' => 'Junior', 'report_to_employee_code' => 'emp-3001']),
            $this->row(['employee_code' => 'EMP-3001', 'first_name' => 'Senior', 'last_name' => 'Lead', 'position' => 'Vice President', 'department' => '', 'section' => '', 'report_to_employee_code' => '']),
        );

        $this->assertSame('EMP-1005 Big Boss', $response->json('data.rows.0.report_to_label'));
        $this->assertSame('EMP-3001 Senior Lead', $response->json('data.rows.1.report_to_label'));
        $this->assertNull($response->json('data.rows.2.report_to_label'));
    }

    /** A row that merely reports into a loop is not itself in one, so only the loop's own rows are flagged. */
    public function test_only_the_rows_inside_a_reporting_loop_are_flagged(): void
    {
        $response = $this->check(
            $this->row(['employee_code' => 'EMP-4010', 'first_name' => 'Outside', 'report_to_employee_code' => 'EMP-4011']),
            $this->row(['employee_code' => 'EMP-4011', 'first_name' => 'InLoopA', 'report_to_employee_code' => 'EMP-4012']),
            $this->row(['employee_code' => 'EMP-4012', 'first_name' => 'InLoopB', 'report_to_employee_code' => 'EMP-4011']),
        );

        $this->assertSame([], $this->issuesAt($response, 0));
        $this->assertSame(['report_to_loop:report_to_employee_code:EMP-4012'], $this->issuesAt($response, 1));
        $this->assertSame(['report_to_loop:report_to_employee_code:EMP-4011'], $this->issuesAt($response, 2));
    }

    public function test_dates_read_as_y_m_d_day_first_or_buddhist_year(): void
    {
        $response = $this->check(
            $this->row(['joined_at' => '15/01/2026']),
            $this->row(['joined_at' => '15/01/2569']),
            $this->row(['joined_at' => '31/02/2026']),
            $this->row(['joined_at' => 'last week']),
        );

        $this->assertSame('2026-01-15', $response->json('data.rows.0.values.joined_at'));
        $this->assertSame('2026-01-15', $response->json('data.rows.1.values.joined_at'));
        $this->assertSame(['date_format:joined_at:31/02/2026'], $this->issuesAt($response, 2));
        $this->assertSame(['date_format:joined_at:last week'], $this->issuesAt($response, 3));
    }

    public function test_username_is_trimmed_and_lower_cased(): void
    {
        $response = $this->check($this->row(['username' => ' Somchai_K ']));

        $this->assertSame([], $response->json('data.rows.0.issues'));
        $this->assertSame('somchai_k', $response->json('data.rows.0.values.username'));
    }

    public function test_username_rules(): void
    {
        $response = $this->check(
            $this->row(['username' => '1abc']),
            $this->row(['username' => 'abc-']),
            $this->row(['username' => 'a'.str_repeat('b', 30)]),
            $this->row(['username' => 'somchai.k']),
            $this->row(['username' => 'SOMCHAI.K']),
            $this->row(['username' => 'somchai']),
            $this->row(['username' => 'somchai_kd']),
        );

        $this->assertSame(['username_format:username:1abc'], $this->issuesAt($response, 0));
        $this->assertSame(['username_format:username:abc-'], $this->issuesAt($response, 1));
        $this->assertSame(30, $response->json('data.rows.2.issues.0.max'));
        $this->assertSame('too_long', $response->json('data.rows.2.issues.0.code'));
        $this->assertSame([], $this->issuesAt($response, 3));
        $this->assertSame(['dup_in_file:username:somchai.k'], $this->issuesAt($response, 4));
        $this->assertSame([], $this->issuesAt($response, 5));
        $this->assertSame([], $this->issuesAt($response, 6));
    }

    public function test_username_taken_names_the_owner(): void
    {
        $owner = Employee::create(['code' => 'EMP-0877', 'first_name' => 'Wanida', 'last_name' => 'Chaiyo', 'username' => 'wanida_c', 'status' => EmployeeStatus::Active]);
        User::factory()->create(['username' => 'wanida_c', 'employee_id' => $owner->id]);
        User::factory()->create(['username' => 'service_bot']);
        Employee::create(['code' => 'EMP-0878', 'first_name' => 'Mirror', 'last_name' => 'Only', 'username' => 'mirror_only', 'status' => EmployeeStatus::Active]);

        $response = $this->check(
            $this->row(['username' => 'Wanida_C']),
            $this->row(['username' => 'service_bot']),
            $this->row(['username' => 'mirror_only']),
        );

        $this->assertSame(['username_taken:username:wanida_c'], $this->issuesAt($response, 0));
        $this->assertSame('EMP-0877', $response->json('data.rows.0.issues.0.by'));
        $this->assertSame('-', $response->json('data.rows.1.issues.0.by'));
        $this->assertSame('EMP-0878', $response->json('data.rows.2.issues.0.by'));
    }

    public function test_the_51st_username_is_over_the_limit(): void
    {
        $rows = [];
        for ($i = 1; $i <= 51; $i++) {
            $rows[] = $this->row(['first_name' => "Name{$i}", 'username' => "user{$i}"]);
        }

        $response = $this->check(...$rows);

        $this->assertSame([], $response->json('data.rows.49.issues'));
        $this->assertSame(['accounts_over_limit:username'], $this->issuesAt($response, 50));
        $this->assertSame(50, $response->json('data.rows.50.issues.0.max'));
        $this->assertSame(50, $response->json('data.meta.accounts.max'));
    }

    public function test_accounts_are_allowed_only_with_the_right_and_a_default_group(): void
    {
        $file = [$this->row(['username' => '1bad']), $this->row(['first_name' => 'Somsri', 'username' => 'somsri'])];

        $withoutRight = $this->previewOf($this->importer(), ...$file)->assertOk();
        $this->assertSame('no_permission', $withoutRight->json('data.meta.accounts.refusal'));
        $this->assertSame([], $withoutRight->json('data.rows.0.issues'));

        $withoutGroup = $this->previewOf($this->importer('employees.set_credentials'), ...$file)->assertOk();
        $this->assertSame('no_default_group', $withoutGroup->json('data.meta.accounts.refusal'));
        $this->assertSame([], $withoutGroup->json('data.rows.0.issues'));

        $this->makeDefaultGroup('All Staff');
        $allowed = $this->previewOf($this->importer('employees.set_credentials'), ...$file)->assertOk();
        $this->assertNull($allowed->json('data.meta.accounts.refusal'));
        $this->assertSame('All Staff', $allowed->json('data.meta.accounts.group'));
        $this->assertSame(['username_format:username:1bad'], $this->issuesAt($allowed, 0));
    }

    public function test_the_preview_counts_rows_names_ignored_columns_and_writes_nothing(): void
    {
        $file = $this->xlsxUpload(['พนักงาน' => [
            ['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'แผนก', 'หน่วยงาน', 'ตำแหน่ง', 'รหัสหัวหน้า', 'เงินเดือน'],
            ['Somchai', 'Jaidee', 'It', 'Support', 'Staff/Officer', 'EMP-1005', '45000'],
            [],
            ['Somsri', 'Rakdee', 'It', 'Accounting', 'Staff/Officer', 'EMP-1005', '38000'],
        ]]);

        $response = $this->actingAs($this->importer())->post('/api/employees/import/preview', ['file' => $file], ['Accept' => 'application/json'])->assertOk();

        $response->assertJsonPath('data.meta.total', 2);
        $response->assertJsonPath('data.meta.valid', 1);
        $response->assertJsonPath('data.meta.invalid', 1);
        $response->assertJsonPath('data.meta.ignored_columns', ['เงินเดือน']);
        $this->assertSame([2, 4], array_column($response->json('data.rows'), 'line'));
        $this->assertSame('Somchai', $response->json('data.rows.0.cells.first_name'));
        $this->assertSame(0, Employee::whereIn('first_name', ['Somchai', 'Somsri'])->count());
    }

    /** The real org chart: departments share section names and short tags; the spellings in use resolve to one record each. */
    public function test_the_seeded_org_chart_resolves_the_spellings_people_actually_use(): void
    {
        $this->seed(EmployeeDepartmentSeeder::class);
        $this->seed(EmployeeSectionSeeder::class);
        $this->seed(EmployeePositionSeeder::class);

        $response = $this->check(
            $this->row(['first_name' => 'Aaa', 'department' => 'Purchasing', 'section' => 'Purchasing', 'position' => 'Manager']),
            $this->row(['first_name' => 'Bbb', 'department' => 'ฝ่ายจัดซื้อ', 'section' => 'Purchasing', 'position' => 'Asst. Manager']),
            $this->row(['first_name' => 'Ccc', 'department' => 'PD', 'section' => 'Forklift', 'position' => 'Leader']),
            $this->row(['first_name' => 'Ddd', 'department' => 'Mn', 'section' => 'Maintenance', 'position' => 'Supervisor']),
        );

        $purchasing = Department::where('tag', 'PU')->firstOrFail();
        foreach ([0, 1, 2, 3] as $index) {
            $this->assertSame([], $response->json("data.rows.{$index}.issues"), "row {$index}");
        }
        $this->assertSame($purchasing->id, $response->json('data.rows.0.values.department_id'));
        $this->assertSame($purchasing->id, $response->json('data.rows.1.values.department_id'));
    }

    public function test_the_upload_must_be_an_xlsx_within_5_mb_from_someone_with_the_import_right(): void
    {
        $csv = UploadedFile::fake()->createWithContent('employees.csv', "first_name,last_name\nSomchai,Jaidee\n");
        $this->actingAs($this->importer())->post('/api/employees/import/preview', ['file' => $csv], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('message', 'import_unreadable');

        $big = UploadedFile::fake()->create('employees.xlsx', 5121);
        $this->actingAs($this->importer())->post('/api/employees/import/preview', ['file' => $big], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('message', 'import_too_large');

        $viewer = User::factory()->create(['role' => 'user']);
        $this->actingAs($viewer)->post('/api/employees/import/preview', ['file' => $this->employeeFile($this->row())], ['Accept' => 'application/json'])
            ->assertForbidden();
    }
}
