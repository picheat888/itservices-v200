<?php

namespace Tests\Feature;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Asset\Asset;
use App\Models\Asset\AssetTransfer;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\RolePermission;
use App\Models\Ticket\Ticket;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class EmployeeApiTest extends TestCase
{
    use RefreshDatabase;

    private function super(): User
    {
        return User::factory()->create(['role' => 'super']);
    }

    public function test_adding_an_employee_bells_everyone_who_can_provision_a_login_including_the_adder(): void
    {
        $adder = $this->super();
        $otherAdmin = $this->super();

        $this->actingAs($adder)->postJson('/api/employees', [
            'first_name' => 'Needs', 'last_name' => 'Account', 'joined_at' => '2026-09-01',
        ])->assertCreated();

        // The bell is a to-do, not an announcement: the person who added the employee is
        // usually the one who provisions the account — and often the only holder of the
        // permission, in which case excluding them sent it to nobody at all.
        foreach ([$adder, $otherAdmin] as $recipient) {
            $bells = $recipient->notifications()->get()
                ->filter(fn ($n) => ($n->data['subtype'] ?? null) === 'credentials_required');
            $this->assertCount(1, $bells, "no credentials bell for user {$recipient->id}");
            $this->assertSame('Needs Account', $bells->first()->data['employee_name']);
        }
    }

    public function test_changing_a_code_moves_the_asset_transfer_trail_along_and_keeps_its_times(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Code', 'last_name' => 'Move', 'code' => 'EMP-7001']);
        $asset = Asset::factory()->create();
        $in = AssetTransfer::forceCreate(['asset_id' => $asset->id, 'asset_tag' => 'T', 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7001', 'created_at' => '2026-09-01 10:00:00', 'updated_at' => '2026-09-01 10:00:00']);
        $out = AssetTransfer::forceCreate(['asset_id' => $asset->id, 'asset_tag' => 'T', 'asset_model' => 'M', 'kind' => 'recall', 'from_owner' => 'EMP-7001', 'to_owner' => 'WH-01', 'created_at' => '2026-09-02 10:00:00', 'updated_at' => '2026-09-02 10:00:00']);
        $other = AssetTransfer::forceCreate(['asset_id' => $asset->id, 'asset_tag' => 'T', 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'EMP-7002', 'created_at' => '2026-09-03 10:00:00']);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Code', 'last_name' => 'Move', 'code' => 'EMP-7100'])->assertOk();

        $this->assertSame('EMP-7100', $in->fresh()->to_owner);
        $this->assertSame('EMP-7100', $out->fresh()->from_owner);
        $this->assertSame('EMP-7002', $other->fresh()->to_owner);
        $this->assertSame('2026-09-01 10:00:00', $in->fresh()->updated_at->format('Y-m-d H:i:s'));

        // A code the trail already uses for a warehouse (or anyone else) is refused, so their rows are not taken over
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Code', 'last_name' => 'Move', 'code' => 'WH-01'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->postJson('/api/employees', ['first_name' => 'New', 'last_name' => 'Hire', 'joined_at' => '2026-10-01', 'code' => 'EMP-7002'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->assertSame('WH-01', $in->fresh()->from_owner);

        // Leaving the code out keeps it; an empty code is a field error, not a database failure
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Code', 'last_name' => 'Kept'])->assertOk();
        $this->assertSame('EMP-7100', $e->fresh()->code);
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Code', 'last_name' => 'Cleared', 'code' => null])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->assertSame('EMP-7100', $e->fresh()->code);
        $this->assertSame('Kept', $e->fresh()->last_name);
    }

    public function test_an_employee_code_holds_ten_characters_at_most(): void
    {
        $this->actingAs($this->super());
        $hire = ['first_name' => 'Ten', 'last_name' => 'Chars', 'joined_at' => '2026-10-01'];

        $this->postJson('/api/employees', [...$hire, 'code' => 'ABCDEFGHIJK'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->postJson('/api/employees', [...$hire, 'code' => 'ABCDEFGHIJ'])->assertCreated();

        $e = Employee::where('code', 'ABCDEFGHIJ')->firstOrFail();
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Ten', 'last_name' => 'Chars', 'code' => 'ABCDEFGHIJ1'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->assertSame('ABCDEFGHIJ', $e->fresh()->code);
    }

    public function test_an_employee_code_takes_english_letters_digits_and_hyphens_only(): void
    {
        $this->actingAs($this->super());
        $hire = ['first_name' => 'Code', 'last_name' => 'Chars', 'joined_at' => '2026-10-01'];

        foreach (['IN 5138', 'IN_5138', 'IN.5138', 'A/B', 'รหัส01', '-', '--'] as $code) {
            $this->postJson('/api/employees', [...$hire, 'code' => $code])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('code');
        }
        $this->postJson('/api/employees', [...$hire, 'code' => 'In-5138'])->assertCreated();

        $e = Employee::where('code', 'In-5138')->firstOrFail();
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Code', 'last_name' => 'Chars', 'code' => 'IN#5138'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->assertSame('In-5138', $e->fresh()->code);
    }

    public function test_the_code_pattern_refuses_a_trailing_line_break(): void
    {
        $this->assertSame(1, preg_match(Employee::CODE_PATTERN, 'IN-5138'));
        $this->assertSame(0, preg_match(Employee::CODE_PATTERN, "IN-5138\n"));
    }

    public function test_a_stored_code_outside_the_rules_saves_back_unchanged(): void
    {
        $this->actingAs($this->super());
        $minted = Employee::create(['first_name' => 'Long', 'last_name' => 'Minted', 'code' => 'EMP-1000000']);
        $legacy = Employee::create(['first_name' => 'Old', 'last_name' => 'Import', 'code' => 'IN 5138']);

        $this->putJson("/api/employees/{$minted->id}", ['first_name' => 'Long', 'last_name' => 'Kept', 'code' => 'EMP-1000000'])->assertOk();
        $this->putJson("/api/employees/{$legacy->id}", ['first_name' => 'Old', 'last_name' => 'Kept', 'code' => 'IN 5138'])->assertOk();
        $this->assertSame('Kept', $minted->fresh()->last_name);
        $this->assertSame('Kept', $legacy->fresh()->last_name);

        // A changed code meets the rules again
        $this->putJson("/api/employees/{$minted->id}", ['first_name' => 'Long', 'last_name' => 'Kept', 'code' => 'EMP-1000001'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->putJson("/api/employees/{$legacy->id}", ['first_name' => 'Old', 'last_name' => 'Kept', 'code' => 'in 5138'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
    }

    public function test_changing_only_the_case_of_a_code_is_not_blocked_by_its_own_transfer_trail(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Case', 'last_name' => 'Only', 'code' => 'In-5138']);
        // SQLite compares case-sensitively, so the row carries the new case to stand in for MariaDB's case-blind match
        AssetTransfer::forceCreate(['asset_id' => Asset::factory()->create()->id, 'asset_tag' => 'T', 'asset_model' => 'M', 'kind' => 'handover', 'from_owner' => 'WH-01', 'to_owner' => 'IN-5138']);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Case', 'last_name' => 'Only', 'code' => 'IN-5138'])->assertOk();
        $this->assertSame('IN-5138', $e->fresh()->code);
    }

    public function test_a_code_sent_as_a_list_is_a_field_error(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'List', 'last_name' => 'Code', 'code' => 'EMP-7300']);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'List', 'last_name' => 'Code', 'code' => ['EMP-7301']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->postJson('/api/employees', ['first_name' => 'List', 'last_name' => 'Hire', 'joined_at' => '2026-10-01', 'code' => ['EMP-7302']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('code');
        $this->assertSame('EMP-7300', $e->fresh()->code);
    }

    public function test_editing_employee_email_mirrors_onto_linked_account(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Mail', 'last_name' => 'Sync', 'email' => 'old@abcd.co.th']);
        $account = User::factory()->create(['email' => 'old@abcd.co.th', 'employee_id' => $e->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Mail', 'last_name' => 'Sync', 'email' => 'new@abcd.co.th'])
            ->assertOk();

        $this->assertSame('new@abcd.co.th', $account->fresh()->email);
    }

    public function test_employee_email_cannot_collide_with_another_account(): void
    {
        $this->actingAs($this->super());
        User::factory()->create(['email' => 'taken@abcd.co.th']);
        $e = Employee::create(['first_name' => 'Mail', 'last_name' => 'Clash', 'email' => 'old@abcd.co.th']);
        $account = User::factory()->create(['email' => 'old@abcd.co.th', 'employee_id' => $e->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Mail', 'last_name' => 'Clash', 'email' => 'taken@abcd.co.th'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');

        // Nothing changed on either side.
        $this->assertSame('old@abcd.co.th', $e->fresh()->email);
        $this->assertSame('old@abcd.co.th', $account->fresh()->email);
    }

    public function test_employee_email_cannot_duplicate_another_employee(): void
    {
        $this->actingAs($this->super());
        Employee::create(['first_name' => 'First', 'last_name' => 'Owner', 'email' => 'dup@abcd.co.th']);

        $this->postJson('/api/employees', ['first_name' => 'Second', 'last_name' => 'Copy', 'email' => 'dup@abcd.co.th'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');
    }

    /**
     * The form rule above is the readable refusal; this is the net under it. Two saves that
     * passed validation a moment apart — or any path that never saw the form at all — could
     * land two employees on one address, and every "who holds this mailbox" answer after
     * that would be a coin toss.
     */
    public function test_the_database_itself_refuses_a_duplicate_email(): void
    {
        Employee::create(['first_name' => 'First', 'last_name' => 'Owner', 'email' => 'net@abcd.co.th']);

        $this->expectException(QueryException::class);
        Employee::create(['first_name' => 'Second', 'last_name' => 'Copy', 'email' => 'net@abcd.co.th']);
    }

    /**
     * Blank is not an address. It reaches the column as NULL — which a unique index lets
     * repeat — so the constraint costs nothing to the many employees with no company mailbox.
     */
    public function test_employees_without_an_email_do_not_collide(): void
    {
        $blank = Employee::create(['first_name' => 'No', 'last_name' => 'Mail', 'email' => '']);
        $missing = Employee::create(['first_name' => 'Also', 'last_name' => 'None']);
        $spaces = Employee::create(['first_name' => 'Third', 'last_name' => 'None', 'email' => '   ']);

        $this->assertNull($blank->fresh()->email);
        $this->assertNull($missing->fresh()->email);
        $this->assertNull($spaces->fresh()->email);
    }

    public function test_employee_email_rejects_unicode_local_part(): void
    {
        $this->actingAs($this->super());

        // The RFC default would accept a Thai local part — email:filter must not.
        $this->postJson('/api/employees', ['first_name' => 'Uni', 'last_name' => 'Code', 'email' => 'สมชาย@abcd.co.th'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');
    }

    public function test_employee_can_keep_their_own_account_email(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Same', 'last_name' => 'Mail', 'email' => 'mine@abcd.co.th']);
        User::factory()->create(['email' => 'mine@abcd.co.th', 'employee_id' => $e->id]);

        // Re-saving with the unchanged email must not trip the collision rules.
        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Same', 'last_name' => 'Mail', 'email' => 'mine@abcd.co.th'])
            ->assertOk();
    }

    public function test_clearing_an_employees_email_clears_their_login_email_too(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Gone', 'last_name' => 'Mail', 'email' => 'old@abcd.co.th']);
        $user = User::factory()->create(['email' => 'old@abcd.co.th', 'employee_id' => $e->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Gone', 'last_name' => 'Mail', 'email' => null])->assertOk();

        $this->assertNull($user->fresh()->email);
        // My Profile reads the login's email
        $this->actingAs($user->fresh())->getJson('/api/me')->assertOk()->assertJsonPath('data.email', null);
    }

    public function test_a_cleared_email_can_go_to_another_employee(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Gone', 'last_name' => 'Mail', 'email' => 'old@abcd.co.th']);
        User::factory()->create(['email' => 'old@abcd.co.th', 'employee_id' => $e->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Gone', 'last_name' => 'Mail', 'email' => null])->assertOk();

        $this->postJson('/api/employees', [
            'first_name' => 'New', 'last_name' => 'Owner', 'joined_at' => '2026-09-01', 'email' => 'old@abcd.co.th',
        ])->assertCreated();
    }

    public function test_changing_an_employees_email_moves_their_login_email_along(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Moved', 'last_name' => 'Mail', 'email' => 'old@abcd.co.th']);
        $user = User::factory()->create(['email' => 'old@abcd.co.th', 'employee_id' => $e->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Moved', 'last_name' => 'Mail', 'email' => 'new@abcd.co.th'])->assertOk();

        $this->assertSame('new@abcd.co.th', $user->fresh()->email);
    }

    public function test_employee_cannot_be_their_own_manager(): void
    {
        $this->actingAs($this->super());
        $e = Employee::create(['first_name' => 'Solo', 'last_name' => 'Test']);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'Solo', 'last_name' => 'Test', 'manager_id' => $e->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors('manager_id');
    }

    public function test_manager_cannot_be_a_descendant(): void
    {
        $this->actingAs($this->super());
        $boss = Employee::create(['first_name' => 'Boss', 'last_name' => 'Test']);
        $staff = Employee::create(['first_name' => 'Staff', 'last_name' => 'Test', 'manager_id' => $boss->id]);

        // Making the boss report to its own subordinate must fail.
        $this->putJson("/api/employees/{$boss->id}", ['first_name' => 'Boss', 'last_name' => 'Test', 'manager_id' => $staff->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors('manager_id');
    }

    public function test_the_directory_lists_the_latest_start_date_first_whatever_its_code_length(): void
    {
        $this->actingAs($this->super());
        Employee::create(['code' => 'EMP-999', 'first_name' => 'Older', 'last_name' => 'Hire', 'joined_at' => '2026-01-05']);
        Employee::create(['code' => 'EMP-1001', 'first_name' => 'Newer', 'last_name' => 'Hire', 'joined_at' => '2026-09-01']);

        $codes = collect($this->getJson('/api/employees?per_page=100')->assertOk()->json('data'))->pluck('code')->all();

        $this->assertLessThan(array_search('EMP-999', $codes, true), array_search('EMP-1001', $codes, true));
    }

    public function test_staff_imported_later_do_not_jump_above_a_newer_hire(): void
    {
        $this->actingAs($this->super());
        Employee::create(['code' => 'EMP-1500', 'first_name' => 'Recent', 'last_name' => 'Hire', 'joined_at' => '2026-10-01']);
        Employee::create(['code' => 'EMP-0001', 'first_name' => 'Long', 'last_name' => 'Serving', 'joined_at' => '2015-03-01']);
        Employee::create(['code' => 'EMP-0002', 'first_name' => 'No', 'last_name' => 'Date']);

        $codes = collect($this->getJson('/api/employees?per_page=100')->assertOk()->json('data'))->pluck('code')->values()->all();

        $this->assertSame(['EMP-1500', 'EMP-0001', 'EMP-0002'], array_values(array_intersect($codes, ['EMP-1500', 'EMP-0001', 'EMP-0002'])));
    }

    public function test_manager_refusals_name_their_cause(): void
    {
        $this->actingAs($this->super());
        $boss = Employee::create(['first_name' => 'Boss', 'last_name' => 'Test']);
        $staff = Employee::create(['first_name' => 'Staff', 'last_name' => 'Test', 'manager_id' => $boss->id]);

        $this->putJson("/api/employees/{$boss->id}", ['first_name' => 'Boss', 'last_name' => 'Test', 'manager_id' => $staff->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.manager_id.0', 'manager_loop');
        $this->putJson("/api/employees/{$staff->id}", ['first_name' => 'Staff', 'last_name' => 'Test', 'manager_id' => 999999])
            ->assertStatus(422)
            ->assertJsonPath('errors.manager_id.0', 'manager_not_found');
    }

    public function test_a_resigned_manager_is_refused_when_adding_an_employee(): void
    {
        $this->actingAs($this->super());
        $gone = Employee::create(['first_name' => 'Gone', 'last_name' => 'Boss', 'status' => EmployeeStatus::Resigned]);

        $this->postJson('/api/employees', ['first_name' => 'New', 'last_name' => 'Hire', 'joined_at' => '2026-10-01', 'manager_id' => $gone->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.manager_id.0', 'manager_resigned');
        $this->assertFalse(Employee::where('first_name', 'New')->exists());
    }

    public function test_an_employee_whose_manager_resigned_cannot_be_saved_until_the_manager_changes(): void
    {
        $this->actingAs($this->super());
        $gone = Employee::create(['first_name' => 'Gone', 'last_name' => 'Boss', 'status' => EmployeeStatus::Resigned]);
        $active = Employee::create(['first_name' => 'Still', 'last_name' => 'Boss']);
        $staff = Employee::create(['first_name' => 'Staff', 'last_name' => 'Test', 'manager_id' => $gone->id]);

        // Only the phone changes; the saved manager has left, so the save is refused.
        $this->putJson("/api/employees/{$staff->id}", ['first_name' => 'Staff', 'last_name' => 'Test', 'phone' => 'ต่อ 1305', 'manager_id' => $gone->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.manager_id.0', 'manager_resigned');
        $this->assertNull($staff->fresh()->phone);

        $this->putJson("/api/employees/{$staff->id}", ['first_name' => 'Staff', 'last_name' => 'Test', 'phone' => 'ต่อ 1305', 'manager_id' => $active->id])
            ->assertOk();
        $this->assertSame($active->id, $staff->fresh()->manager_id);
    }

    public function test_a_resigned_employee_may_keep_a_resigned_manager(): void
    {
        $this->actingAs($this->super());
        $gone = Employee::create(['first_name' => 'Gone', 'last_name' => 'Boss', 'status' => EmployeeStatus::Resigned]);
        $leaver = Employee::create(['first_name' => 'Left', 'last_name' => 'Too', 'manager_id' => $gone->id, 'status' => EmployeeStatus::Resigned]);

        $this->putJson("/api/employees/{$leaver->id}", ['first_name' => 'Left', 'last_name' => 'Too', 'phone' => 'ต่อ 1305', 'manager_id' => $gone->id])
            ->assertOk();
    }

    public function test_normal_position_requires_department_section_and_report_to(): void
    {
        $this->actingAs($this->super());
        $position = Position::create(['title' => 'Operator']); // allow_special_position defaults to false
        $emp = Employee::create(['first_name' => 'No', 'last_name' => 'Org']);

        $this->putJson("/api/employees/{$emp->id}", ['first_name' => 'No', 'last_name' => 'Org', 'position_id' => $position->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['department_id', 'section_id', 'manager_id']);
    }

    public function test_position_list_counts_active_holders_apart_from_everyone(): void
    {
        $this->actingAs($this->super());
        $filled = Position::create(['title' => 'Technician']);
        $vacated = Position::create(['title' => 'Driver']);
        Employee::create(['first_name' => 'Still', 'last_name' => 'Here', 'position_id' => $filled->id, 'status' => EmployeeStatus::Active]);
        Employee::create(['first_name' => 'Gone', 'last_name' => 'Away', 'position_id' => $filled->id, 'status' => EmployeeStatus::Resigned]);
        Employee::create(['first_name' => 'Also', 'last_name' => 'Gone', 'position_id' => $vacated->id, 'status' => EmployeeStatus::Resigned]);

        $rows = collect($this->getJson('/api/positions')->assertOk()->json('data'))->keyBy('title');

        $this->assertSame(2, $rows['Technician']['employees_count']);
        $this->assertSame(1, $rows['Technician']['active_employees_count']);
        $this->assertSame(1, $rows['Driver']['employees_count']);
        $this->assertSame(0, $rows['Driver']['active_employees_count']);
    }

    public function test_special_position_skips_department_and_report_to(): void
    {
        $this->actingAs($this->super());
        $position = Position::create(['title' => 'Managing Director', 'allow_special_position' => true]);
        $emp = Employee::create(['first_name' => 'Top', 'last_name' => 'Boss']);

        $this->putJson("/api/employees/{$emp->id}", ['first_name' => 'Top', 'last_name' => 'Boss', 'position_id' => $position->id])
            ->assertOk();
        $this->assertSame($position->id, $emp->fresh()->position_id);
        $this->assertNull($emp->fresh()->department_id);
        $this->assertNull($emp->fresh()->manager_id);
    }

    public function test_update_with_photo_saves_the_file(): void
    {
        Storage::fake('local');
        $this->actingAs($this->super());
        // Special position so department/section/report-to aren't required — isolate the photo path.
        $position = Position::create(['title' => 'MD', 'allow_special_position' => true]);
        $emp = Employee::create(['first_name' => 'Pic', 'last_name' => 'Test']);
        $file = UploadedFile::fake()->image('avatar.png', 600, 600);

        // Mirror the frontend: multipart POST with spoofed PUT.
        $this->post("/api/employees/{$emp->id}", [
            '_method' => 'PUT',
            'first_name' => 'Pic',
            'last_name' => 'Test',
            'position_id' => $position->id,
            'photo' => $file,
        ])->assertOk();

        $path = $emp->fresh()->photo_path;
        $this->assertNotNull($path, 'photo_path should be set after upload');
        Storage::disk('local')->assertExists($path);
    }

    /** Replacing a photo an employee already has: new file stored, old one removed. */
    public function test_update_replaces_an_existing_photo(): void
    {
        Storage::fake('local');
        $this->actingAs($this->super());
        $position = Position::create(['title' => 'MD', 'allow_special_position' => true]);
        Storage::disk('local')->put('employees/old.png', 'old-bytes');
        $emp = Employee::create(['first_name' => 'Pic', 'last_name' => 'Swap', 'photo_path' => 'employees/old.png']);

        $this->post("/api/employees/{$emp->id}", [
            '_method' => 'PUT',
            'first_name' => 'Pic',
            'last_name' => 'Swap',
            'position_id' => $position->id,
            'photo' => UploadedFile::fake()->image('new.png', 600, 600),
        ])->assertOk();

        $path = $emp->fresh()->photo_path;
        $this->assertNotSame('employees/old.png', $path, 'photo_path should point at the new file');
        Storage::disk('local')->assertExists($path);
        Storage::disk('local')->assertMissing('employees/old.png');
    }

    /**
     * The employee's `username` column mirrors their login account's, and only the credentials
     * endpoints write it. The edit form posts `username: null` on every save, so while the form
     * request still accepted the field, saving an unrelated change (a phone number, a
     * department) silently blanked the mirror — the real login kept working, but the list's
     * username column emptied and the group-role fallback that matches by username went dead.
     */
    public function test_editing_an_employee_cannot_blank_their_username(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['code' => 'EMP-U1', 'first_name' => 'Has', 'last_name' => 'Login', 'username' => 'has_login']);

        $this->putJson("/api/employees/{$employee->id}", [
            'first_name' => 'Has', 'last_name' => 'Login', 'code' => 'EMP-U1',
            'username' => null, 'phone' => '02-123-4567',
        ])->assertOk();

        $this->assertSame('has_login', $employee->fresh()->username);
    }

    public function test_the_phone_takes_the_app_formats_and_an_older_stored_phone_stays_editable(): void
    {
        $this->actingAs($this->super());
        $this->postJson('/api/employees', ['first_name' => 'New', 'last_name' => 'Hire', 'joined_at' => '2026-10-01', 'phone' => '12345'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('phone');

        $employee = Employee::create(['first_name' => 'Old', 'last_name' => 'Phone', 'phone' => '12345']);
        $body = ['first_name' => 'Old', 'last_name' => 'Phone Renamed'];
        $this->putJson("/api/employees/{$employee->id}", [...$body, 'phone' => '12345'])->assertOk();
        $this->putJson("/api/employees/{$employee->id}", [...$body, 'phone' => '12346'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('phone');
        $this->putJson("/api/employees/{$employee->id}", [...$body, 'phone' => '1306'])->assertOk();
        $this->assertSame('1306', $employee->fresh()->phone);
    }

    public function test_a_copied_phone_is_saved_as_it_looks_and_an_edit_without_a_phone_keeps_it(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['first_name' => 'Copied', 'last_name' => 'Phone']);

        $this->putJson("/api/employees/{$employee->id}", ['first_name' => 'Copied', 'last_name' => 'Phone', 'phone' => "\u{202A}+66 81 234 5678\u{202C}"])->assertOk();
        $this->assertSame('+66 81 234 5678', $employee->fresh()->phone);

        $this->putJson("/api/employees/{$employee->id}", ['first_name' => 'Copied', 'last_name' => 'Phone Again'])->assertOk();
        $this->assertSame('+66 81 234 5678', $employee->fresh()->phone);
    }

    /**
     * An employee who leaves is resigned, never deleted — the record has to keep their name
     * for every ticket, request and asset that points at it, and a real delete would cascade
     * their whole ticket history away at the DB level.
     *
     * The route exists now, but only for a mis-entry nothing refers to yet; anyone with any
     * history is refused. The full set of blockers lives in EmployeeDeleteTest — this one
     * guards the case that started the rule: a person whose tickets would go with them.
     */
    public function test_an_employee_with_history_cannot_be_deleted_over_the_api(): void
    {
        $this->actingAs($this->super());
        $emp = Employee::create(['first_name' => 'Stays', 'last_name' => 'Put']);
        Ticket::create([
            'subject' => 'Laptop is slow', 'description' => 'Takes minutes to boot',
            'category' => 'hardware', 'requester_id' => $emp->id,
        ]);

        $this->deleteJson("/api/employees/{$emp->id}")->assertStatus(422);

        $this->assertDatabaseHas('employees', ['id' => $emp->id]);
        $this->assertDatabaseCount('tickets', 1);
    }

    /**
     * The API cannot delete an employee, but a seeder or a console command still
     * can — and the photo has to go with the record, since nothing would name that
     * file afterwards.
     */
    public function test_deleting_an_employee_record_removes_their_photo(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('employees/keep.png', 'bytes');
        $emp = Employee::create(['first_name' => 'Gone', 'last_name' => 'Soon', 'photo_path' => 'employees/keep.png']);

        $emp->delete();

        Storage::disk('local')->assertMissing('employees/keep.png');
    }

    /**
     * The photo route is the same URL for the whole life of an employee and its
     * response is cached, so a replaced photo has to arrive under a different URL
     * or the browser keeps painting the old one.
     */
    public function test_photo_url_changes_when_the_photo_is_replaced(): void
    {
        Storage::fake('local');
        $this->actingAs($this->super());
        $position = Position::create(['title' => 'MD', 'allow_special_position' => true]);
        Storage::disk('local')->put('employees/old.png', 'old-bytes');
        $emp = Employee::create(['first_name' => 'Pic', 'last_name' => 'Cache', 'photo_path' => 'employees/old.png']);
        $before = $emp->photo_url;

        $after = $this->post("/api/employees/{$emp->id}", [
            '_method' => 'PUT',
            'first_name' => 'Pic',
            'last_name' => 'Cache',
            'position_id' => $position->id,
            'photo' => UploadedFile::fake()->image('new.png', 600, 600),
        ])->assertOk()->json('data.photo_url');

        $this->assertNotSame($before, $after, 'a replaced photo must not reuse the previous URL');
        $this->assertStringContainsString("/files/employees/{$emp->id}/photo", $after);
        // Nothing changed about the photo → the URL stays put, so it keeps its cache.
        $this->assertSame($after, $emp->fresh()->photo_url);
    }

    public function test_update_full_payload_with_photo_like_the_form(): void
    {
        Storage::fake('local');
        $this->actingAs($this->super());
        $dept = Department::create(['name' => 'IT']);
        $section = Section::create(['department_id' => $dept->id, 'name' => 'Network']);
        $position = Position::create(['title' => 'Operator']); // normal → dept/section/report-to required
        $boss = Employee::create(['first_name' => 'Boss', 'last_name' => 'Test']);
        $emp = Employee::create(['first_name' => 'Pic', 'last_name' => 'Full', 'code' => 'EMP-9001']);
        $file = UploadedFile::fake()->image('avatar.png', 600, 600);

        $this->post("/api/employees/{$emp->id}", [
            '_method' => 'PUT',
            'first_name' => 'Pic',
            'last_name' => 'Full',
            'code' => 'EMP-9001', // its own code — must be ignored by the unique rule
            'department_id' => $dept->id,
            'section_id' => $section->id,
            'position_id' => $position->id,
            'manager_id' => $boss->id,
            'email' => 'pic@x.co',
            'phone' => '0800000000',
            'joined_at' => '2024-01-15',
            'photo' => $file,
        ])->assertOk();

        $this->assertNotNull($emp->fresh()->photo_path);
        $this->assertSame($section->id, $emp->fresh()->section_id);
    }

    public function test_valid_manager_is_accepted(): void
    {
        $this->actingAs($this->super());
        $boss = Employee::create(['first_name' => 'Boss', 'last_name' => 'Test']);
        $staff = Employee::create(['first_name' => 'Staff', 'last_name' => 'Test']);

        $this->putJson("/api/employees/{$staff->id}", ['first_name' => 'Staff', 'last_name' => 'Test', 'manager_id' => $boss->id])
            ->assertOk();
        $this->assertSame($boss->id, $staff->fresh()->manager_id);
    }

    public function test_section_in_the_same_department_is_accepted(): void
    {
        $this->actingAs($this->super());
        $dept = Department::create(['name' => 'IT']);
        $section = Section::create(['department_id' => $dept->id, 'name' => 'Network']);
        $e = Employee::create(['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $dept->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $dept->id, 'section_id' => $section->id])
            ->assertOk();
        $this->assertSame($section->id, $e->fresh()->section_id);
    }

    public function test_section_from_a_different_department_is_rejected(): void
    {
        $this->actingAs($this->super());
        $it = Department::create(['name' => 'IT']);
        $hr = Department::create(['name' => 'HR']);
        $hrSection = Section::create(['department_id' => $hr->id, 'name' => 'Payroll']);
        $e = Employee::create(['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $it->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $it->id, 'section_id' => $hrSection->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors('section_id');
    }

    public function test_null_section_is_allowed(): void
    {
        $this->actingAs($this->super());
        $dept = Department::create(['name' => 'IT']);
        $e = Employee::create(['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $dept->id]);

        $this->putJson("/api/employees/{$e->id}", ['first_name' => 'A', 'last_name' => 'Test', 'department_id' => $dept->id, 'section_id' => null])
            ->assertOk();
    }

    /**
     * The Employee detail's Assets tab reads the held-assets list — gated by employees.view
     * (an Employee-module read), so an employee viewer needs no asset permission.
     */
    public function test_employees_view_can_list_an_employees_held_assets(): void
    {
        $viewer = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $viewer->role_id, 'permission' => 'employees.view', 'allowed' => true]);
        $emp = Employee::create(['first_name' => 'Holder', 'last_name' => 'Person']);
        $asset = Asset::factory()->create(['status' => 'deployed', 'owner_employee_id' => $emp->id, 'tag' => 'NB-1']);

        $this->actingAs($viewer);
        $this->getJson("/api/employees/{$emp->id}/assets")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.tag', 'NB-1')
            ->assertJsonPath('data.0.brand', $asset->brand->name);
    }

    /** Listing an employee's held assets requires employees.view. */
    public function test_held_assets_require_employees_view(): void
    {
        $emp = Employee::create(['first_name' => 'X', 'last_name' => 'Y']);
        $this->actingAs(User::factory()->create(['role' => 'user']));
        $this->getJson("/api/employees/{$emp->id}/assets")->assertForbidden();
    }
}
