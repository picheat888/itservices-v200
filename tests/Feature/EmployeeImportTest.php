<?php

namespace Tests\Feature;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\Role;
use App\Models\User;
use App\Services\Employee\EmployeeImportService;
use Database\Seeders\EmployeeDepartmentSeeder;
use Database\Seeders\EmployeePositionSeeder;
use Database\Seeders\EmployeeSectionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

/**
 * Covers the CSV employee import: how the free-text department / section / position
 * columns are matched against the master data, how the reporting line is resolved
 * from employee codes, and which rows the org-chart rules reject.
 */
class EmployeeImportTest extends TestCase
{
    use RefreshDatabase;

    /**
     * A row's issues as "code:column" (plus ":value" when one is quoted), for compact asserts.
     *
     * @param  list<array<string, mixed>>  $issues
     * @return list<string>
     */
    private function issues(array $issues): array
    {
        return array_map(fn (array $i) => implode(':', array_filter([$i['code'], $i['column'] ?? null, $i['value'] ?? null], fn ($v) => $v !== null)), $issues);
    }

    private EmployeeImportService $service;

    private Department $it;

    private Department $qc;

    private Section $support;

    private Position $staff;

    private Position $vicePresident;

    private Employee $boss;

    protected function setUp(): void
    {
        parent::setUp();
        $this->markTestSkipped('The CSV import is replaced by the .xlsx import: every case moved to EmployeeImportTemplateTest, EmployeeImportReadTest, EmployeeImportCheckTest and EmployeeImportRunTest. Delete this file once approved.');

        $this->service = app(EmployeeImportService::class);

        // Tag spelled as EmployeeDepartmentSeeder writes it: the seeded-org-chart test below
        // runs that seeder over this row, and firstOrCreate matches on code — so a fixture
        // with a different tag would keep its own and leave the section seeder looking for
        // a department tagged IT that no longer exists. The rows still import 'It', which is
        // what proves the matching is case-insensitive.
        $this->it = Department::create(['code' => 'DEP-0003', 'tag' => 'IT', 'name' => 'Information Technology', 'name_th' => 'ฝ่ายเทคโนโลยีสารสนเทศ']);
        $this->qc = Department::create(['code' => 'DEP-0010', 'tag' => 'QC', 'name' => 'Quality Control', 'name_th' => 'ฝ่ายควบคุมคุณภาพ']);

        $this->support = Section::create(['code' => 'SEC-0002', 'department_id' => $this->it->id, 'name' => 'Support']);
        Section::create(['code' => 'SEC-0004', 'department_id' => $this->qc->id, 'name' => 'Quality Control']);

        $this->staff = Position::create(['code' => 'PST-0013', 'title' => 'Staff/Officer', 'allow_special_position' => false]);
        $this->vicePresident = Position::create(['code' => 'PST-0001', 'title' => 'Vice President', 'allow_special_position' => true]);

        $this->boss = Employee::create([
            'code' => 'EMP-1005',
            'first_name' => 'Big',
            'last_name' => 'Boss',
            'position_id' => $this->vicePresident->id,
            'status' => EmployeeStatus::Active,
        ]);
    }

    /**
     * Builds one CSV row keyed exactly like the template headers, so the tests
     * exercise the same column names the downloaded file carries.
     *
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function row(array $overrides = []): array
    {
        return array_merge([
            'employee_code' => '',
            'first_name' => 'Somchai',
            'last_name' => 'Jaidee',
            'first_name_th' => 'สมชาย',
            'last_name_th' => 'ใจดี',
            'email' => '',
            'phone' => '',
            'department' => 'It',
            'section' => 'Support',
            'position' => 'Staff/Officer',
            'joined_at' => '2024-01-15',
            'report_to_employee_code' => 'EMP-1005',
        ], $overrides);
    }

    public function test_matches_department_section_and_position_by_text_case_insensitively(): void
    {
        $result = $this->service->importRows([
            $this->row([
                'department' => 'ฝ่ายเทคโนโลยีสารสนเทศ',   // department by Thai name
                'section' => 'support',                    // section by name, lower-cased
                'position' => 'staff/officer',             // position by title, lower-cased
            ]),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(1, $result['imported']);

        $employee = Employee::where('first_name', 'Somchai')->firstOrFail();
        $this->assertSame($this->it->id, $employee->department_id);
        $this->assertSame($this->support->id, $employee->section_id);
        $this->assertSame($this->staff->id, $employee->position_id);
        $this->assertSame($this->boss->id, $employee->manager_id);
        $this->assertSame('2024-01-15', $employee->joined_at->format('Y-m-d'));
    }

    public function test_matches_department_by_tag_and_code_too(): void
    {
        $result = $this->service->importRows([
            $this->row(['employee_code' => 'EMP-2001', 'department' => 'It']),
            $this->row(['employee_code' => 'EMP-2002', 'first_name' => 'Somsri', 'department' => 'DEP-0003']),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(2, $result['imported']);
        $this->assertSame(2, Employee::where('department_id', $this->it->id)->count());
    }

    public function test_section_must_belong_to_the_department_on_the_same_row(): void
    {
        // "Quality Control" IS a section — but of the QC department, not of IT.
        $result = $this->service->importRows([
            $this->row(['department' => 'It', 'section' => 'Quality Control']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertCount(1, $result['errors']);
        $this->assertSame(['section_not_in_department:section:Quality Control'], $this->issues($result['errors'][0]['issues']));
        $this->assertSame('Information Technology', $result['errors'][0]['issues'][0]['department']);
        $this->assertSame(2, $result['errors'][0]['row']);
        $this->assertSame(0, Employee::where('first_name', 'Somchai')->count());
    }

    public function test_values_past_the_form_limits_are_reported_instead_of_failing_the_insert(): void
    {
        $result = $this->service->importRows([
            $this->row(['first_name' => str_repeat('ก', 256), 'employee_code' => str_repeat('E', 11)]),
            $this->row(['first_name' => 'Phone', 'phone' => 'n/a']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertContains('too_long:first_name', $this->issues($result['errors'][0]['issues']));
        $this->assertContains('too_long:employee_code', $this->issues($result['errors'][0]['issues']));
        $this->assertSame(255, collect($result['errors'][0]['issues'])->firstWhere('column', 'first_name')['max']);
        $this->assertSame(10, collect($result['errors'][0]['issues'])->firstWhere('column', 'employee_code')['max']);
        $this->assertSame(['phone_format:phone:n/a'], $this->issues($result['errors'][1]['issues']));
    }

    public function test_a_copied_phone_is_imported_as_it_looks(): void
    {
        $result = $this->service->importRows([$this->row(['phone' => "\u{202A}+66 81 234 5678\u{202C}"])]);

        $this->assertSame([], $result['errors']);
        $this->assertSame('+66 81 234 5678', Employee::where('first_name', 'Somchai')->value('phone'));
    }

    public function test_a_code_with_other_than_english_letters_digits_and_hyphens_is_reported(): void
    {
        $result = $this->service->importRows([
            $this->row(['first_name' => 'Space', 'employee_code' => 'IN 5138']),
            $this->row(['first_name' => 'Thai', 'employee_code' => 'รหัส01']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertSame(['code_chars:employee_code:IN 5138'], $this->issues($result['errors'][0]['issues']));
        $this->assertSame(['code_chars:employee_code:รหัส01'], $this->issues($result['errors'][1]['issues']));
    }

    public function test_a_code_cell_of_hyphens_only_gets_a_minted_code(): void
    {
        $result = $this->service->importRows([
            $this->row(['first_name' => 'Dash', 'employee_code' => '-']),
            $this->row(['first_name' => 'Dashes', 'employee_code' => ' -- ']),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(2, $result['imported']);
        $this->assertStringStartsWith('EMP-', Employee::where('first_name', 'Dash')->value('code'));
        $this->assertStringStartsWith('EMP-', Employee::where('first_name', 'Dashes')->value('code'));
    }

    public function test_invisible_spaces_around_a_cell_are_trimmed(): void
    {
        $result = $this->service->importRows([
            $this->row(['employee_code' => "IN-5138\u{00A0}", 'first_name' => "\u{200B}Somchai\u{00A0}"]),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame('IN-5138', Employee::where('first_name', 'Somchai')->value('code'));
    }

    public function test_unknown_position_text_is_reported(): void
    {
        $result = $this->service->importRows([
            $this->row(['position' => 'Chief Happiness Officer']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertSame(['not_found:position:Chief Happiness Officer'], $this->issues($result['errors'][0]['issues']));
    }

    public function test_department_text_matching_two_departments_is_reported_as_ambiguous(): void
    {
        // A tag on one department that is another department's name: 'Sales' hits both.
        Department::create(['code' => 'DEP-0004', 'tag' => 'Sales', 'name' => 'Sales Domestic', 'name_th' => null]);
        Department::create(['code' => 'DEP-0012', 'tag' => 'SLE', 'name' => 'Sales', 'name_th' => null]);

        $result = $this->service->importRows([
            $this->row(['department' => 'Sales', 'section' => '']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertContains('ambiguous:department:Sales', $this->issues($result['errors'][0]['issues']));
    }

    public function test_a_normal_position_requires_department_section_and_report_to(): void
    {
        $result = $this->service->importRows([
            $this->row(['department' => '', 'section' => '', 'report_to_employee_code' => '']),
        ]);

        $this->assertSame(0, $result['imported']);
        $issue = $result['errors'][0]['issues'][0];
        $this->assertSame('position_needs', $issue['code']);
        $this->assertSame('department, section, report_to_employee_code', $issue['fields']);
    }

    public function test_a_special_position_may_omit_department_section_and_report_to(): void
    {
        $result = $this->service->importRows([
            $this->row([
                'first_name' => 'Taro',
                'last_name' => 'Inaba',
                'position' => 'Vice President',
                'department' => '',
                'section' => '',
                'report_to_employee_code' => '',
            ]),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(1, $result['imported']);

        $employee = Employee::where('first_name', 'Taro')->firstOrFail();
        $this->assertNull($employee->department_id);
        $this->assertNull($employee->manager_id);
    }

    public function test_report_to_may_reference_a_manager_defined_further_down_the_file(): void
    {
        $result = $this->service->importRows([
            // The subordinate comes first and points at a code created by the row below it.
            $this->row(['first_name' => 'Junior', 'report_to_employee_code' => 'EMP-3001']),
            $this->row([
                'employee_code' => 'EMP-3001',
                'first_name' => 'Senior',
                'position' => 'Vice President',
                'department' => '',
                'section' => '',
                'report_to_employee_code' => '',
            ]),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(2, $result['imported']);

        $junior = Employee::where('first_name', 'Junior')->firstOrFail();
        $senior = Employee::where('code', 'EMP-3001')->firstOrFail();
        $this->assertSame($senior->id, $junior->manager_id);
    }

    public function test_imported_employees_record_who_imported_them(): void
    {
        $importer = User::factory()->create(['role' => 'super']);
        $this->actingAs($importer);

        $this->service->importRows([$this->row(['first_name' => 'Imported'])]);

        // The reporting line is linked by a second, query-level write after the insert; it stamps too.
        $employee = Employee::where('first_name', 'Imported')->firstOrFail();
        $this->assertSame($this->boss->id, $employee->manager_id);
        $this->assertSame($importer->id, $employee->created_by);
        $this->assertSame($importer->id, $employee->updated_by);
    }

    public function test_report_to_pointing_at_an_unknown_code_is_reported(): void
    {
        $result = $this->service->importRows([
            $this->row(['report_to_employee_code' => 'EMP-9999']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertSame(['report_to_not_found:report_to_employee_code:EMP-9999'], $this->issues($result['errors'][0]['issues']));
    }

    public function test_report_to_pointing_at_a_resigned_employee_is_reported(): void
    {
        Employee::create(['code' => 'EMP-1006', 'first_name' => 'Gone', 'last_name' => 'Boss', 'status' => EmployeeStatus::Resigned]);

        $result = $this->service->importRows([
            $this->row(['report_to_employee_code' => 'emp-1006']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertSame(['report_to_resigned:report_to_employee_code:emp-1006'], $this->issues($result['errors'][0]['issues']));
    }

    public function test_a_reporting_loop_inside_the_file_is_reported(): void
    {
        $result = $this->service->importRows([
            $this->row(['employee_code' => 'EMP-4001', 'first_name' => 'Aaa', 'report_to_employee_code' => 'EMP-4002']),
            $this->row(['employee_code' => 'EMP-4002', 'first_name' => 'Bbb', 'report_to_employee_code' => 'EMP-4001']),
        ]);

        $this->assertSame(0, $result['imported']);
        $this->assertNotEmpty($result['errors']);
        $this->assertSame(0, Employee::whereIn('code', ['EMP-4001', 'EMP-4002'])->count());
    }

    /**
     * A row that merely reports INTO a loop is not itself in one — breaking the loop
     * fixes it — so it must not be told that its own line is the problem.
     */
    public function test_only_the_rows_inside_a_reporting_loop_are_flagged(): void
    {
        $result = $this->service->importRows([
            $this->row(['employee_code' => 'EMP-4010', 'first_name' => 'Outside', 'report_to_employee_code' => 'EMP-4011']),
            $this->row(['employee_code' => 'EMP-4011', 'first_name' => 'InLoopA', 'report_to_employee_code' => 'EMP-4012']),
            $this->row(['employee_code' => 'EMP-4012', 'first_name' => 'InLoopB', 'report_to_employee_code' => 'EMP-4011']),
        ], dryRun: true);

        $byName = collect($result['rows'])->keyBy('name');
        $this->assertSame([], $byName['Outside Jaidee']['errors']);
        $this->assertNotEmpty($byName['InLoopA Jaidee']['errors']);
        $this->assertNotEmpty($byName['InLoopB Jaidee']['errors']);
    }

    /**
     * The generator mints codes off `max(id)`, so a code typed into the file can be the
     * very one it is about to hand a blank row. That used to reach the database and come
     * back as a unique-constraint 500 AFTER the preview had passed the file as clean.
     */
    public function test_a_code_typed_into_the_file_is_never_minted_for_another_row(): void
    {
        $taken = 'EMP-'.((int) Employee::max('id') + 1);

        $result = $this->service->importRows([
            $this->row(['employee_code' => '', 'first_name' => 'Blank']),
            $this->row(['employee_code' => $taken, 'first_name' => 'Explicit']),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(2, $result['imported']);
        $this->assertSame($taken, Employee::where('first_name', 'Explicit')->value('code'));
        $this->assertNotSame($taken, Employee::where('first_name', 'Blank')->value('code'));
    }

    /**
     * The codes the generator mints and the ids it counts from drift apart the moment
     * anybody types a code in by hand, so the next number it reaches can already be
     * taken. It must step over that code, not hand out a second copy of it.
     */
    public function test_the_generator_steps_over_a_code_that_already_exists(): void
    {
        // Sits on the code the generator will reach once the next row has been created.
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

    public function test_a_blank_line_does_not_shift_the_reported_row_numbers(): void
    {
        $this->markTestSkipped('Moved to EmployeeImportCheckTest::test_the_preview_counts_rows_names_ignored_columns_and_writes_nothing (.xlsx). Delete once approved.');
        // Physical line 2 is blank, line 3 is valid, line 4 is missing a first name.
        $file = $this->csvFile(
            '',
            ',Somchai,Jaidee,,,,,It,Support,Staff/Officer,2024-01-15,EMP-1005',
            ',,Jaidee,,,,,It,Support,Staff/Officer,2024-01-15,EMP-1005',
        );

        $response = $this->actingAs($this->importer())->postJson('/api/employees/import/preview', ['file' => $file]);

        $response->assertOk();
        $response->assertJsonPath('meta.total', 2);
        $response->assertJsonPath('data.0.row', 3);
        $response->assertJsonPath('data.1.row', 4);
    }

    /** A 5 MB file is tens of thousands of rows; the dialog must not be handed all of them. */
    public function test_the_preview_returns_at_most_a_page_of_rows_but_counts_them_all(): void
    {
        $this->markTestSkipped('No preview page cap any more: the reader refuses over 500 rows (EmployeeImportReadTest::test_501_rows_are_refused). Delete once approved.');
        $lines = [];
        for ($i = 0; $i < EmployeeImportService::PREVIEW_LIMIT + 5; $i++) {
            $lines[] = ",Somchai{$i},Jaidee,,,,,It,Support,Staff/Officer,2024-01-15,EMP-1005";
        }

        $response = $this->actingAs($this->importer())
            ->postJson('/api/employees/import/preview', ['file' => $this->csvFile(...$lines)]);

        $response->assertOk();
        $response->assertJsonPath('meta.total', EmployeeImportService::PREVIEW_LIMIT + 5);
        $response->assertJsonPath('meta.valid', EmployeeImportService::PREVIEW_LIMIT + 5);
        $response->assertJsonPath('meta.shown', EmployeeImportService::PREVIEW_LIMIT);
        $this->assertCount(EmployeeImportService::PREVIEW_LIMIT, $response->json('data'));
    }

    public function test_still_accepts_the_legacy_code_column_name(): void
    {
        $row = $this->row();
        unset($row['employee_code']);
        $row['code'] = 'EMP-5001';

        $result = $this->service->importRows([$row]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(1, Employee::where('code', 'EMP-5001')->count());
    }

    /**
     * The real org chart, not a fixture: several departments carry a section of the same
     * name (Purchasing, Maintenance, Accounting…), and every department's tag is short
     * enough to collide with something. This pins that the spellings actually in use
     * resolve to exactly one record each — an org chart that grows a genuinely ambiguous
     * name should fail here, not silently attach people to the wrong unit.
     */
    public function test_the_seeded_org_chart_resolves_the_spellings_people_actually_use(): void
    {
        $this->seed(EmployeeDepartmentSeeder::class);
        $this->seed(EmployeeSectionSeeder::class);
        $this->seed(EmployeePositionSeeder::class);

        $result = $this->service->importRows([
            // Department by English name, with a section that shares that exact name.
            $this->row(['first_name' => 'Aaa', 'department' => 'Purchasing', 'section' => 'Purchasing', 'position' => 'Manager']),
            // Department by Thai name, section by Thai-less English name, position by title.
            $this->row(['first_name' => 'Bbb', 'department' => 'ฝ่ายจัดซื้อ', 'section' => 'Purchasing', 'position' => 'Asst. Manager']),
            // Department by tag, one of production's nine sections.
            $this->row(['first_name' => 'Ccc', 'department' => 'PD', 'section' => 'Forklift', 'position' => 'Leader']),
            // A section whose name is also a department's name, under its own department.
            $this->row(['first_name' => 'Ddd', 'department' => 'Mn', 'section' => 'Maintenance', 'position' => 'Supervisor']),
        ]);

        $this->assertSame([], $result['errors']);
        $this->assertSame(4, $result['imported']);

        $purchasing = Department::where('tag', 'PU')->firstOrFail();
        $this->assertSame($purchasing->id, Employee::where('first_name', 'Aaa')->firstOrFail()->department_id);
        $this->assertSame($purchasing->id, Employee::where('first_name', 'Bbb')->firstOrFail()->department_id);
        $this->assertSame('Forklift', Employee::where('first_name', 'Ccc')->firstOrFail()->section->name);
        $this->assertSame('Maintenance', Employee::where('first_name', 'Ddd')->firstOrFail()->section->name);
    }

    /** Builds a CSV file exactly as the template does — headers, UTF-8 BOM and all. */
    private function csvFile(string ...$dataLines): UploadedFile
    {
        $content = "\xEF\xBB\xBF".implode(',', EmployeeImportService::COLUMNS)."\n".implode("\n", $dataLines)."\n";

        return UploadedFile::fake()->createWithContent('employees.csv', $content);
    }

    private function importer(): User
    {
        Role::firstOrCreate(['key' => 'super'], ['name' => 'Administrator Template', 'is_system' => true]);

        return User::factory()->create(['role' => 'super']);
    }

    public function test_the_template_ships_the_section_and_reporting_columns(): void
    {
        $this->markTestSkipped('CSV template replaced by .xlsx: EmployeeImportTemplateTest. Delete once approved.');
        $response = $this->actingAs($this->importer())->get('/api/employees/import-template');

        $response->assertOk();
        $csv = $response->streamedContent();
        $this->assertStringContainsString('section', $csv);
        $this->assertStringContainsString('report_to_employee_code', $csv);
        $this->assertStringContainsString('employee_code', $csv);
        // The example row is filled from the master data that actually exists.
        $this->assertStringContainsString('Support', $csv);
        $this->assertStringContainsString('EMP-1005', $csv);
    }

    /**
     * The sheet is filled in Excel, away from the dialog, so the spellings the import
     * accepts have to be downloadable alongside the template — not only visible on a
     * screen nobody has open while they type.
     */
    public function test_the_reference_file_lists_the_spellings_the_import_accepts(): void
    {
        $this->markTestSkipped('Reference CSV removed: the .xlsx template carries the lists (EmployeeImportTemplateTest). Delete once approved.');
        $response = $this->actingAs($this->importer())->get('/api/employees/import-reference');

        $response->assertOk();
        $csv = $response->streamedContent();

        $this->assertStringContainsString('column,value,in_department,also_accepted', $csv);
        // A department by its name, with the tag and code that stand in for it.
        $this->assertStringContainsString('Information Technology', $csv);
        $this->assertStringContainsString('DEP-0003', $csv);
        // A section, and the department it only resolves inside of.
        $this->assertStringContainsString('Support', $csv);
        // A position by its title.
        $this->assertStringContainsString('Staff/Officer', $csv);
    }

    public function test_a_near_miss_is_told_the_closest_spelling(): void
    {
        $result = $this->service->importRows([
            $this->row(['department' => 'Information Technolgy']),
        ], dryRun: true);

        $issue = $result['rows'][0]['errors'][0];
        $this->assertSame('Information Technolgy', $issue['value']);
        $this->assertSame('Information Technology', $issue['closest'], 'the closest spelling is offered');
    }

    public function test_a_position_near_miss_is_told_the_closest_title(): void
    {
        $result = $this->service->importRows([
            $this->row(['position' => 'Staff / Oficer']),
        ], dryRun: true);

        $this->assertSame('Staff/Officer', $result['rows'][0]['errors'][0]['closest']);
    }

    /** Nothing close enough is no suggestion at all — a wrong guess is worse than none. */
    public function test_nonsense_gets_no_suggestion(): void
    {
        $result = $this->service->importRows([
            $this->row(['department' => 'zzzzzzzzzz']),
        ], dryRun: true);

        $issue = $result['rows'][0]['errors'][0];
        $this->assertSame('zzzzzzzzzz', $issue['value']);
        $this->assertArrayNotHasKey('closest', $issue);
    }

    public function test_the_preview_endpoint_counts_valid_rows_and_names_ignored_columns(): void
    {
        $this->markTestSkipped('Moved to EmployeeImportCheckTest::test_the_preview_counts_rows_names_ignored_columns_and_writes_nothing (.xlsx). Delete once approved.');
        $file = UploadedFile::fake()->createWithContent('hr-export.csv', implode("\n", [
            'employee_code,first_name,last_name,department,section,position,report_to_employee_code,salary',
            ',Somchai,Jaidee,It,Support,Staff/Officer,EMP-1005,45000',
            ',Somsri,Rakdee,It,Accounting,Staff/Officer,EMP-1005,38000',
        ])."\n");

        $response = $this->actingAs($this->importer())->postJson('/api/employees/import/preview', ['file' => $file]);

        $response->assertOk();
        $response->assertJsonPath('meta.total', 2);
        $response->assertJsonPath('meta.valid', 1);
        $response->assertJsonPath('meta.invalid', 1);
        $response->assertJsonPath('meta.ignored_columns', ['salary']);
        $response->assertJsonPath('data.0.department', 'Information Technology');
        // "Accounting" is no section of IT, so the second row cannot be resolved.
        $this->assertNotEmpty($response->json('data.1.errors'));
        $this->assertSame(0, Employee::where('first_name', 'Somchai')->count());
    }

    public function test_the_import_endpoint_saves_the_rows(): void
    {
        $file = $this->csvFile(',Somchai,Jaidee,สมชาย,ใจดี,,,It,Support,Staff/Officer,2024-01-15,EMP-1005');

        $response = $this->actingAs($this->importer())->postJson('/api/employees/import', ['file' => $file]);

        $response->assertOk();
        $response->assertJsonPath('imported', 1);

        $employee = Employee::where('first_name', 'Somchai')->firstOrFail();
        $this->assertSame($this->support->id, $employee->section_id);
        $this->assertSame($this->boss->id, $employee->manager_id);
    }

    public function test_the_import_endpoint_writes_nothing_when_a_row_is_bad(): void
    {
        $file = $this->csvFile(
            ',Somchai,Jaidee,,,,,It,Support,Staff/Officer,2024-01-15,EMP-1005',
            ',Somsri,Rakdee,,,,,It,Quality Control,Staff/Officer,2024-01-15,EMP-1005',
        );

        $response = $this->actingAs($this->importer())->postJson('/api/employees/import', ['file' => $file]);

        $response->assertStatus(422);
        $response->assertJsonPath('errors.0.row', 3);
        $this->assertSame(0, Employee::whereIn('first_name', ['Somchai', 'Somsri'])->count());
    }

    public function test_dry_run_validates_and_previews_without_writing(): void
    {
        $result = $this->service->importRows([
            $this->row(['first_name' => 'Preview']),
        ], dryRun: true);

        $this->assertSame([], $result['errors']);
        $this->assertSame(0, $result['imported']);
        $this->assertSame(0, Employee::where('first_name', 'Preview')->count());

        // The preview carries the resolved labels so the dialog can show what will be saved.
        $this->assertCount(1, $result['rows']);
        $this->assertSame('Information Technology', $result['rows'][0]['department']);
        $this->assertSame('Support', $result['rows'][0]['section']);
        $this->assertSame('Staff/Officer', $result['rows'][0]['position']);
        $this->assertSame('EMP-1005', $result['rows'][0]['report_to']);
    }
}
