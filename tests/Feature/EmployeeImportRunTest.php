<?php

// The employee import itself (POST employees/import): all or nothing, codes minted, group and manager set, and login accounts with one-time passwords.

namespace Tests\Feature;

use App\Enums\Employee\EmployeeStatus;
use App\Models\AuditLog;
use App\Models\Employee\Employee;
use App\Models\Permission\GroupRole;
use App\Models\Settings\AppSetting;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsEmployeeImports;
use Tests\TestCase;

class EmployeeImportRunTest extends TestCase
{
    use BuildsEmployeeImports;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->makeOrgChart();
    }

    /**
     * The rows as the dialog sends them: the checked values with their line.
     *
     * @return list<array<string, mixed>>
     */
    private function payloadFrom(TestResponse $preview): array
    {
        return array_map(fn (array $row): array => ['line' => $row['line']] + $row['values'], $preview->json('data.rows'));
    }

    /** @param  array<string, string>  ...$rows */
    private function import(User $as, array ...$rows): TestResponse
    {
        $payload = $this->payloadFrom($this->previewOf($as, ...$rows)->assertOk());

        return $this->actingAs($as)->postJson('/api/employees/import', ['rows' => $payload]);
    }

    public function test_rows_are_saved_with_their_ids_the_default_group_and_the_manager(): void
    {
        $group = $this->makeDefaultGroup();

        $response = $this->import($this->importer(), $this->row(['department' => 'ฝ่ายเทคโนโลยีสารสนเทศ', 'section' => 'support', 'position' => 'staff/officer']))->assertOk();

        $employee = Employee::where('first_name', 'Somchai')->firstOrFail();
        $this->assertSame($this->it->id, $employee->department_id);
        $this->assertSame($this->support->id, $employee->section_id);
        $this->assertSame($this->staff->id, $employee->position_id);
        $this->assertSame($this->boss->id, $employee->manager_id);
        $this->assertSame('2024-01-15', $employee->joined_at->format('Y-m-d'));
        $this->assertSame(EmployeeStatus::Active, $employee->status);
        $this->assertTrue($group->employees()->whereKey($employee->id)->exists());
        $this->assertSame([$employee->id], $response->json('data.ids'));
        $this->assertSame([], $response->json('data.accounts'));
    }

    public function test_a_manager_listed_further_down_the_file_is_linked(): void
    {
        $this->import($this->importer(),
            $this->row(['first_name' => 'Junior', 'report_to_employee_code' => 'EMP-3001']),
            $this->row(['employee_code' => 'EMP-3001', 'first_name' => 'Senior', 'position' => 'Vice President', 'department' => '', 'section' => '', 'report_to_employee_code' => '']),
        )->assertOk();

        $senior = Employee::where('code', 'EMP-3001')->firstOrFail();
        $this->assertSame($senior->id, Employee::where('first_name', 'Junior')->firstOrFail()->manager_id);
    }

    public function test_imported_employees_record_who_imported_them(): void
    {
        $importer = $this->importer();

        $this->import($importer, $this->row(['first_name' => 'Imported']))->assertOk();

        $employee = Employee::where('first_name', 'Imported')->firstOrFail();
        $this->assertSame($importer->id, $employee->created_by);
        $this->assertSame($importer->id, $employee->updated_by);
    }

    public function test_result_names_the_minted_range_and_typed_codes_are_never_minted_twice(): void
    {
        $taken = 'EMP-'.((int) Employee::max('id') + 1);

        $response = $this->import($this->importer(),
            $this->row(['first_name' => 'Blank']),
            $this->row(['employee_code' => $taken, 'first_name' => 'Explicit']),
            $this->row(['employee_code' => '-', 'first_name' => 'Dash']),
        )->assertOk();

        $this->assertSame($taken, Employee::where('first_name', 'Explicit')->value('code'));
        $minted = [Employee::where('first_name', 'Blank')->value('code'), Employee::where('first_name', 'Dash')->value('code')];
        $this->assertNotContains($taken, $minted);
        $this->assertSame(3, $response->json('data.imported'));
        $this->assertSame(2, $response->json('data.minted'));
        $this->assertSame($minted[0], $response->json('data.first_code'));
        $this->assertSame($minted[1], $response->json('data.last_code'));
        $this->assertCount(3, $response->json('data.ids'));
    }

    /** The generator steps over a code someone typed by hand instead of handing out a second copy. */
    public function test_the_generator_steps_over_a_code_that_already_exists(): void
    {
        Employee::create([
            'code' => 'EMP-'.((int) Employee::max('id') + 2),
            'first_name' => 'Squatter', 'last_name' => 'OnTheNextCode',
            'position_id' => $this->vicePresident->id, 'status' => EmployeeStatus::Active,
        ]);

        $created = Employee::create([
            'first_name' => 'Auto', 'last_name' => 'Numbered',
            'position_id' => $this->vicePresident->id, 'status' => EmployeeStatus::Active,
        ]);

        $this->assertSame(1, Employee::where('code', $created->code)->count());
    }

    public function test_a_bad_row_writes_nothing_and_names_the_row(): void
    {
        $importer = $this->importer();
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row(), $this->row(['first_name' => 'Somsri'])));
        $payload[1]['section_id'] = Employee::max('id') + 999;

        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload]);

        $response->assertStatus(422)->assertJsonPath('message', 'import_rows_invalid');
        $response->assertJsonPath('errors.0.row', 3);
        $this->assertSame(0, Employee::whereIn('first_name', ['Somchai', 'Somsri'])->count());
    }

    public function test_a_section_of_another_department_sent_back_is_refused(): void
    {
        $importer = $this->importer();
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row()));
        $payload[0]['department_id'] = $this->qc->id;

        $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload])
            ->assertStatus(422)->assertJsonPath('errors.0.issues.0.code', 'section_not_in_department');
    }

    public function test_a_row_sent_back_without_a_position_writes_nothing(): void
    {
        $importer = $this->importer();
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row())->assertOk());
        $payload[0]['position_id'] = null;

        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload])->assertStatus(422);

        $this->assertSame('import_rows_invalid', $response->json('message'));
        $this->assertSame(0, Employee::where('first_name', 'Somchai')->count());
    }

    public function test_a_reporting_loop_writes_nothing(): void
    {
        $this->import($this->importer(),
            $this->row(['employee_code' => 'EMP-4001', 'first_name' => 'Aaa', 'report_to_employee_code' => 'EMP-4002']),
            $this->row(['employee_code' => 'EMP-4002', 'first_name' => 'Bbb', 'report_to_employee_code' => 'EMP-4001']),
        )->assertStatus(422);

        $this->assertSame(0, Employee::whereIn('code', ['EMP-4001', 'EMP-4002'])->count());
    }

    public function test_rows_with_a_username_get_a_login_that_must_change_password(): void
    {
        $group = $this->makeDefaultGroup();

        $response = $this->import($this->importer('employees.set_credentials'),
            $this->row(['username' => 'Somchai_K']),
            $this->row(['first_name' => 'Somsri', 'username' => 'somsri.r']),
            $this->row(['first_name' => 'Nobody']),
        )->assertOk();

        $accounts = $response->json('data.accounts');
        $this->assertSame(['somchai_k', 'somsri.r'], array_column($accounts, 'username'));
        $this->assertSame('Somchai Jaidee', $accounts[0]['name']);
        foreach ($accounts as $account) {
            $user = User::where('username', $account['username'])->firstOrFail();
            $this->assertTrue($user->must_change_password);
            $this->assertNull($user->password_changed_at);
            $this->assertTrue(Hash::check($account['password'], $user->password));
            $this->assertSame($group->role_id, $user->role_id);
            $this->assertSame($account['employee_code'], $user->employee->code);
            $this->assertSame($account['username'], $user->employee->username);
            $this->assertMatchesRegularExpression('/^[A-Za-z2-9]/', $account['password']);
        }
        $this->assertNull(Employee::where('first_name', 'Nobody')->firstOrFail()->user);
    }

    public function test_the_response_is_not_cached_and_passwords_stay_out_of_the_audit_log(): void
    {
        $this->makeDefaultGroup();

        $response = $this->import($this->importer('employees.set_credentials'),
            $this->row(['username' => 'somchai_k']),
            $this->row(['first_name' => 'Somsri', 'username' => 'somsri_r']),
        )->assertOk();

        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertSame(1, AuditLog::where('action', 'Imported employees')->count());
        $created = AuditLog::where('action', 'Created user account')->get();
        $this->assertCount(2, $created);
        $this->assertSame(Employee::where('first_name', 'Somchai')->value('id'), $created[0]->subject_id);
        $logged = AuditLog::all()->toJson();
        foreach ($response->json('data.accounts') as $account) {
            $this->assertStringNotContainsString($account['password'], $logged);
        }
    }

    public function test_a_legacy_super_default_group_gets_no_one_and_no_login(): void
    {
        $superGroup = GroupRole::create(['name' => 'Administrators', 'role' => 'super']);
        AppSetting::put('default_employee_group_id', (string) $superGroup->id);
        $importer = $this->importer('employees.set_credentials');

        $preview = $this->previewOf($importer, $this->row(['username' => 'cora_c']))->assertOk();
        $this->assertSame('no_default_group', $preview->json('data.meta.accounts.refusal'));
        $payload = $this->payloadFrom($preview);
        $payload[0]['username'] = 'cora_c';
        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload])->assertOk();

        $this->assertSame(1, $response->json('data.imported'));
        $this->assertSame([], $response->json('data.accounts'));
        $this->assertSame(0, $superGroup->employees()->count());
        $this->assertFalse(User::where('username', 'cora_c')->exists());
    }

    public function test_without_set_credentials_usernames_are_ignored_even_when_sent(): void
    {
        $this->makeDefaultGroup();
        $importer = $this->importer();
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row()));
        $payload[0]['username'] = 'sneaky_admin';

        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload])->assertOk();

        $this->assertSame([], $response->json('data.accounts'));
        $this->assertSame(1, Employee::where('first_name', 'Somchai')->count());
        $this->assertFalse(User::where('username', 'sneaky_admin')->exists());
        $this->assertNull(Employee::where('first_name', 'Somchai')->value('username'));
    }

    public function test_a_username_taken_after_the_check_rolls_everything_back(): void
    {
        $this->makeDefaultGroup();
        $importer = $this->importer('employees.set_credentials');
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row(['first_name' => 'First']), $this->row(['username' => 'somchai_k'])));
        User::factory()->create(['username' => 'somchai_k']);

        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload]);

        $response->assertStatus(422)->assertJsonPath('message', 'import_rows_invalid');
        $response->assertJsonPath('errors.0.row', 3);
        $response->assertJsonPath('errors.0.issues.0.code', 'username_taken');
        $this->assertSame(0, Employee::whereIn('first_name', ['First', 'Somchai'])->count());
        $this->assertSame(1, User::where('username', 'somchai_k')->count());
        $this->assertStringNotContainsString('password', $response->getContent());
    }

    public function test_a_unique_clash_inside_the_transaction_is_import_conflict(): void
    {
        $this->makeDefaultGroup();
        $importer = $this->importer('employees.set_credentials');
        $payload = $this->payloadFrom($this->previewOf($importer, $this->row(['first_name' => 'First']), $this->row(['first_name' => 'Second', 'username' => 'second_s'])));
        Employee::creating(function (Employee $employee): void {
            if ($employee->first_name === 'Second') {
                throw new UniqueConstraintViolationException('sqlite', 'insert into employees', [], new \RuntimeException('UNIQUE constraint failed'));
            }
        });

        $response = $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => $payload]);

        $response->assertStatus(422)->assertJsonPath('message', 'import_conflict');
        $this->assertSame(0, Employee::whereIn('first_name', ['First', 'Second'])->count());
        $this->assertFalse(User::where('username', 'second_s')->exists());
    }

    public function test_51_accounts_are_refused(): void
    {
        $this->makeDefaultGroup();
        $rows = [];
        for ($i = 1; $i <= 51; $i++) {
            $rows[] = $this->row(['first_name' => "Name{$i}", 'username' => "user{$i}"]);
        }

        $response = $this->import($this->importer('employees.set_credentials'), ...$rows);

        $response->assertStatus(422)->assertJsonPath('message', 'import_rows_invalid');
        $response->assertJsonPath('errors.0.issues.0.code', 'accounts_over_limit');
        $this->assertSame(0, User::where('username', 'like', 'user%')->count());
    }

    public function test_the_import_needs_the_import_right_and_well_formed_rows(): void
    {
        $viewer = User::factory()->create(['role' => 'user']);
        $this->actingAs($viewer)->postJson('/api/employees/import', ['rows' => [['line' => 2, 'first_name' => 'A', 'last_name' => 'B']]])->assertForbidden();

        $importer = $this->importer();
        $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => []])->assertStatus(422);
        $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => [
            ['line' => 2, 'first_name' => 'A', 'last_name' => 'B'], ['line' => 2, 'first_name' => 'C', 'last_name' => 'D'],
        ]])->assertStatus(422)->assertJsonValidationErrors('rows.0.line');
        $this->actingAs($importer)->postJson('/api/employees/import', ['rows' => [['line' => 2, 'first_name' => 'A', 'last_name' => 'B', 'joined_at' => '15/01/2026']]])
            ->assertStatus(422)->assertJsonValidationErrors('rows.0.joined_at');
    }
}
