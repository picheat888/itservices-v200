<?php

// The employee import .xlsx template: column order, sheets, dropdowns (section follows the row's department), text columns, locking and permission.

namespace Tests\Feature;

use App\Models\Employee\Department;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\RolePermission;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use Tests\Concerns\MakesXlsxUploads;
use Tests\TestCase;

class EmployeeImportTemplateTest extends TestCase
{
    use MakesXlsxUploads;
    use RefreshDatabase;

    private const HEADERS = [
        'รหัสพนักงาน', 'ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'ชื่อ (ภาษาไทย)', 'นามสกุล (ภาษาไทย)', 'ชื่อผู้ใช้', 'อีเมล',
        'โทรศัพท์', 'แผนก', 'หน่วยงาน', 'ตำแหน่ง', 'วันเริ่มงาน', 'รหัสหัวหน้า',
    ];

    private function userWith(string ...$permissions): User
    {
        $user = User::factory()->create(['role' => 'user']);
        foreach ($permissions as $permission) {
            RolePermission::create(['role_id' => $user->role_id, 'permission' => $permission, 'allowed' => true]);
        }

        return $user;
    }

    private function template(): Spreadsheet
    {
        $this->actingAs($this->userWith('employees.import'));

        return $this->xlsxFromResponse($this->get('/api/employees/import-template')->assertOk());
    }

    public function test_header_row_is_the_thirteen_thai_headers_in_order(): void
    {
        $sheet = $this->template()->getSheet(0);

        $this->assertSame('พนักงาน', $sheet->getTitle());
        $this->assertSame(self::HEADERS, $sheet->rangeToArray('A1:M1')[0]);
        $this->assertNull($sheet->getCell('N1')->getValue());
    }

    public function test_sheets_are_employees_then_lists_and_there_are_no_example_rows(): void
    {
        $book = $this->template();

        $this->assertSame(['พนักงาน', 'รายการที่ใช้ได้'], $book->getSheetNames());
        $rows = array_slice($book->getSheet(0)->toArray(null, false, false), 1);
        $this->assertCount(0, array_filter($rows, fn (array $row) => array_filter($row, fn ($v) => $v !== null && $v !== '') !== []));
    }

    public function test_department_and_position_cells_offer_the_lists(): void
    {
        Department::create(['code' => 'DEP-0003', 'tag' => 'IT', 'name' => 'Information Technology', 'name_th' => 'ฝ่ายเทคโนโลยีสารสนเทศ']);
        Position::create(['code' => 'PST-0013', 'title' => 'Staff/Officer', 'allow_special_position' => false]);

        $book = $this->template();
        $values = array_merge(...$book->getSheetByName('รายการที่ใช้ได้')->toArray(null, false, false));
        $this->assertContains('Information Technology', $values);
        $this->assertContains('Staff/Officer', $values);

        foreach (['I', 'K'] as $letter) {
            $validation = $book->getSheet(0)->getCell("{$letter}2")->getDataValidation();
            $this->assertSame(DataValidation::TYPE_LIST, $validation->getType(), $letter);
            $this->assertStringContainsString('รายการที่ใช้ได้', $validation->getFormula1(), $letter);
            $this->assertSame("{$letter}2:{$letter}501", $validation->getSqref(), $letter);
            $this->assertFalse($validation->getShowErrorMessage(), $letter);
        }
        $this->assertSame(DataValidation::TYPE_NONE, $book->getSheet(0)->getCell('F2')->getDataValidation()->getType());
    }

    /** Excel reads showDropDown="1" as "hide the in-cell arrow", so a list column must never carry it. */
    public function test_the_three_list_columns_show_the_dropdown_arrow_in_excel(): void
    {
        $this->actingAs($this->userWith('employees.import'));
        $path = tempnam(sys_get_temp_dir(), 'xlsx');
        file_put_contents($path, $this->get('/api/employees/import-template')->assertOk()->streamedContent());
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($path));
        $sheetXml = (string) $zip->getFromName('xl/worksheets/sheet1.xml');
        $zip->close();

        preg_match_all('/<dataValidation [^>]*type="list"[^>]*>/', $sheetXml, $lists);
        $this->assertCount(3, $lists[0]);
        foreach ($lists[0] as $tag) {
            $this->assertStringNotContainsString('showDropDown="1"', $tag);
        }
    }

    /** The section dropdown lists only the sections of the department picked in the same row. */
    public function test_section_list_follows_the_department_of_the_row(): void
    {
        $it = Department::create(['code' => 'DEP-0003', 'tag' => 'IT', 'name' => 'Information Technology']);
        $qc = Department::create(['code' => 'DEP-0010', 'tag' => 'QC', 'name' => 'Quality Control']);
        foreach ([['Support', $it], ['Lab', $qc], ['Infrastructure', $it], ['Inspection', $qc]] as $i => [$name, $department]) {
            Section::create(['code' => 'SEC-000'.$i, 'department_id' => $department->id, 'name' => $name]);
        }

        $book = $this->template();
        $validation = $book->getSheet(0)->getCell('J2')->getDataValidation();
        $formula = $validation->getFormula1();
        $this->assertSame('J2:J501', $validation->getSqref());
        $this->assertMatchesRegularExpression('/^OFFSET\(.+MATCH\(\$I2,.+COUNTIF\(.+\$I2\)/u', $formula);

        // What Excel computes for a row whose department is Quality Control
        preg_match_all("/'รายการที่ใช้ได้'!\\$([A-Z]+)\\$2:\\$([A-Z]+)\\$(\d+)/u", $formula, $refs, PREG_SET_ORDER);
        preg_match("/OFFSET\('รายการที่ใช้ได้'!\\$([A-Z]+)\\$2,/u", $formula, $start);
        $lists = $book->getSheetByName('รายการที่ใช้ได้');
        $pairs = [];
        for ($row = 2; $row <= (int) $refs[0][3]; $row++) {
            $pairs[] = [$lists->getCell("{$refs[0][1]}{$row}")->getValue(), $lists->getCell("{$start[1]}{$row}")->getValue()];
        }
        $departments = array_column($pairs, 0);
        $first = array_search('Quality Control', $departments, true);
        $this->assertSame(['Inspection', 'Lab'], array_column(array_slice($pairs, $first, 2), 1));
        $this->assertSame(['Infrastructure', 'Support'], array_column(array_slice($pairs, array_search('Information Technology', $departments, true), 2), 1));
    }

    public function test_code_username_phone_and_manager_columns_are_text_and_start_date_is_a_date(): void
    {
        $book = $this->template();
        $sheet = $book->getSheet(0);
        $formatOf = fn (string $letter) => $book->getCellXfByIndex($sheet->getColumnDimension($letter)->getXfIndex())->getNumberFormat()->getFormatCode();

        foreach (['A', 'F', 'H', 'M'] as $letter) {
            $this->assertSame(NumberFormat::FORMAT_TEXT, $formatOf($letter), $letter);
        }
        $this->assertSame('dd/mm/yyyy', $formatOf('L'));
        $this->assertNotSame(NumberFormat::FORMAT_TEXT, $formatOf('B'));
    }

    public function test_header_row_is_locked_and_frozen_and_data_rows_are_open(): void
    {
        $book = $this->template();
        $sheet = $book->getSheet(0);

        $this->assertSame('A2', $sheet->getFreezePane());
        $this->assertTrue($sheet->getProtection()->getSheet());
        $this->assertFalse($sheet->getProtection()->getFormatColumns(), 'column widths can be changed');
        $this->assertFalse($sheet->getProtection()->getFormatRows(), 'row heights can be changed');
        $this->assertNotFalse($sheet->getProtection()->getInsertColumns(), 'columns cannot be added');
        $this->assertSame('protected', $sheet->getStyle('A1')->getProtection()->getLocked());
        $this->assertSame('unprotected', $book->getCellXfByIndex($sheet->getColumnDimension('B')->getXfIndex())->getProtection()->getLocked());
    }

    public function test_without_employees_import_the_template_is_forbidden(): void
    {
        $this->actingAs($this->userWith('employees.view'));
        $this->get('/api/employees/import-template')->assertForbidden();

        $this->actingAs($this->userWith('employees.import'));
        $response = $this->get('/api/employees/import-template')->assertOk();
        $this->assertStringContainsString('employee-import-template.xlsx', (string) $response->headers->get('Content-Disposition'));
    }
}
