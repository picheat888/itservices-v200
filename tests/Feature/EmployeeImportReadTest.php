<?php

// EmployeeImportReader: cells read by header name as the text the user sees, blank rows skipped, and files that are not the employee template refused.

namespace Tests\Feature;

use App\Services\Employee\EmployeeImportReader;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use Tests\Concerns\MakesXlsxUploads;
use Tests\TestCase;

class EmployeeImportReadTest extends TestCase
{
    use MakesXlsxUploads;

    private const SHEET = 'พนักงาน';

    private function reader(): EmployeeImportReader
    {
        return app(EmployeeImportReader::class);
    }

    private function save(Spreadsheet $book, string $name = 'employees.xlsx'): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'xlsx');
        IOFactory::createWriter($book, 'Xlsx')->save($path);

        return new UploadedFile($path, $name, null, null, true);
    }

    /** @return array<string, mixed> */
    private function refusalOf(UploadedFile $file): array
    {
        try {
            $this->reader()->read($file);
        } catch (ValidationException $e) {
            return $e->response->getData(true);
        }
        $this->fail('Expected a refusal.');
    }

    public function test_cells_are_read_by_header_not_position(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [
            ['นามสกุล (อังกฤษ)', 'ชื่อ (อังกฤษ)', 'ตำแหน่ง', 'ชื่อผู้ใช้'],
            ['Jaidee', 'Somchai', 'Staff/Officer', 'somchai_j'],
            ['Kittisak', 'Wichai', 'Manager', ''],
        ]]);

        $result = $this->reader()->read($file);

        $this->assertSame([2, 3], array_column($result['rows'], 'line'));
        $this->assertSame('Somchai', $result['rows'][0]['cells']['first_name']);
        $this->assertSame('Jaidee', $result['rows'][0]['cells']['last_name']);
        $this->assertSame('somchai_j', $result['rows'][0]['cells']['username']);
        $this->assertSame('', $result['rows'][1]['cells']['username']);
        $this->assertSame([], $result['ignored']);
    }

    public function test_numeric_cells_read_as_typed(): void
    {
        $book = new Spreadsheet;
        $sheet = $book->getActiveSheet();
        $sheet->setTitle(self::SHEET);
        $sheet->fromArray([['รหัสพนักงาน', 'ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'โทรศัพท์']], null, 'A1', true);
        $sheet->setCellValueExplicit('A2', '0123', DataType::TYPE_STRING);
        $sheet->setCellValue('B2', 'Somchai');
        $sheet->setCellValue('C2', 'Jaidee');
        $sheet->setCellValueExplicit('D2', '0812345678', DataType::TYPE_STRING);
        $sheet->setCellValue('B3', 'Wichai');
        $sheet->setCellValueExplicit('D3', 66812345678, DataType::TYPE_NUMERIC);

        $rows = $this->reader()->read($this->save($book))['rows'];

        $this->assertSame('0123', $rows[0]['cells']['employee_code']);
        $this->assertSame('0812345678', $rows[0]['cells']['phone']);
        $this->assertSame('66812345678', $rows[1]['cells']['phone']);
    }

    public function test_a_date_cell_reads_as_y_m_d_and_typed_text_stays_as_typed(): void
    {
        $book = new Spreadsheet;
        $sheet = $book->getActiveSheet();
        $sheet->setTitle(self::SHEET);
        $sheet->fromArray([['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'วันเริ่มงาน']], null, 'A1', true);
        $sheet->fromArray([['Somchai', 'Jaidee', 46357], ['Wichai', 'Kittisak', '15/01/2026']], null, 'A2', true);
        $sheet->getStyle('C2')->getNumberFormat()->setFormatCode('dd/mm/yyyy');
        $sheet->setCellValueExplicit('C3', '15/01/2026', DataType::TYPE_STRING);

        $rows = $this->reader()->read($this->save($book))['rows'];

        $this->assertSame('2026-12-01', $rows[0]['cells']['joined_at']);
        $this->assertSame('15/01/2026', $rows[1]['cells']['joined_at']);
    }

    public function test_trailing_formatted_blank_rows_are_not_rows(): void
    {
        $book = new Spreadsheet;
        $sheet = $book->getActiveSheet();
        $sheet->setTitle(self::SHEET);
        $sheet->fromArray([['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)'], ['Somchai', 'Jaidee']], null, 'A1', true);
        $sheet->getStyle('A3:B40')->getNumberFormat()->setFormatCode(NumberFormat::FORMAT_TEXT);
        $sheet->setCellValueExplicit('A5', "\u{A0}", DataType::TYPE_STRING);

        $rows = $this->reader()->read($this->save($book))['rows'];

        $this->assertSame([2], array_column($rows, 'line'));
    }

    public function test_unknown_columns_are_listed_as_ignored(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [
            ['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'ชื่อเล่น'],
            ['Somchai', 'Jaidee', 'ชาย'],
        ]]);

        $this->assertSame(['ชื่อเล่น'], $this->reader()->read($file)['ignored']);
    }

    public function test_a_csv_or_an_asset_template_is_refused(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'csv');
        file_put_contents($path, "first_name,last_name\nSomchai,Jaidee\n");
        $this->assertSame('import_unreadable', $this->refusalOf(new UploadedFile($path, 'employees.csv', null, null, true))['message']);

        $bySheet = $this->xlsxUpload(['ทรัพย์สินเช่า' => [['ประเภท (Type)', 'ยี่ห้อ (Brand)'], ['Notebook', 'Lenovo']]]);
        $byColumn = $this->xlsxUpload(['Sheet1' => [['ประเภท (Type)', 'Serial (Serial No.)'], ['Notebook', 'SN-1']]]);
        foreach ([$bySheet, $byColumn] as $file) {
            $this->assertSame('import_wrong_template', $this->refusalOf($file)['message']);
        }
    }

    public function test_an_employee_file_with_a_column_named_like_an_asset_column_is_still_read(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [
            ['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)', 'หมายเหตุ'],
            ['Somchai', 'Jaidee', 'ย้ายมาจากสาขา'],
        ]]);

        $this->assertSame(['หมายเหตุ'], $this->reader()->read($file)['ignored']);
    }

    public function test_a_sheet_without_its_header_row_is_refused(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [['Somchai', 'Jaidee']]]);

        $this->assertSame('import_header_missing', $this->refusalOf($file)['message']);
    }

    public function test_missing_name_columns_are_named(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [['ชื่อ (อังกฤษ)', 'อีเมล'], ['Somchai', 'somchai@abcd.co.th']]]);

        $refusal = $this->refusalOf($file);

        $this->assertSame('import_missing_columns', $refusal['message']);
        $this->assertSame('นามสกุล (อังกฤษ)', $refusal['columns']);
    }

    public function test_501_rows_are_refused(): void
    {
        $rows = [['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)']];
        for ($i = 1; $i <= 501; $i++) {
            $rows[] = ["Name{$i}", 'Test'];
        }

        $refusal = $this->refusalOf($this->xlsxUpload([self::SHEET => $rows]));

        $this->assertSame('import_too_many_rows', $refusal['message']);
        $this->assertSame(501, $refusal['count']);
        $this->assertSame(500, $refusal['max']);
    }

    public function test_an_empty_template_is_refused(): void
    {
        $file = $this->xlsxUpload([self::SHEET => [['ชื่อ (อังกฤษ)', 'นามสกุล (อังกฤษ)']]]);

        $this->assertSame('import_empty', $this->refusalOf($file)['message']);
    }
}
