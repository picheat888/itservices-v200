<?php

// Report workbooks are ready for Power BI and an outside audit: zeros stay 0, dates are real
// ISO date cells, the data sheet is a filterable table, and the file says who made it and how.

namespace Tests\Feature\Report;

use App\Exports\Report\SummaryLayout;
use App\Exports\Report\TabularSectionSheet;
use App\Exports\Report\TabularSummarySheet;
use App\Models\Asset\Asset;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Settings\AppSetting;
use App\Models\User;
use App\Services\Report\Asset\AssetOverviewReport;
use App\Services\Report\Asset\AssetTransferHistoryReport;
use App\Services\Report\Asset\AssetWriteoffReport;
use App\Services\Report\Contract\ContractOverviewReport;
use App\Services\Report\Request\RequestApprovalsReport;
use App\Services\Report\Stock\StockBelowMinReport;
use App\Services\Report\Tabular\CellDate;
use App\Services\Report\Tabular\TabularReportExporter;
use App\Support\ReportCatalogue;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Maatwebsite\Excel\Concerns\WithMultipleSheets;
use Maatwebsite\Excel\Excel as ExcelWriter;
use Maatwebsite\Excel\Facades\Excel;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use Tests\TestCase;

class ExcelAnalysisReadyTest extends TestCase
{
    use RefreshDatabase;

    private User $viewer;

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['key' => 'super', 'name' => 'Administrator Template', 'is_system' => true]);
        Storage::fake('local');
        $this->travelTo('2026-09-25 10:00:00');
        AppSetting::put('date_format', 'd_mon_y');
        AppSetting::put('date_era', 'be');
        $this->viewer = User::factory()->create(['name' => 'Audit Reader']);
        Asset::factory()->create(['status' => 'ready', 'value' => 0, 'purchase_date' => '2026-08-31']);
    }

    /** @param list<string>|null $columns */
    private function workbook(?array $columns = null): Spreadsheet
    {
        $report = app(AssetOverviewReport::class)->showOnly($columns);
        $file = app(TabularReportExporter::class)->store($report, $this->viewer, $report->resolveFilters([]), 'xlsx', 'audit');

        return IOFactory::load(Storage::disk('local')->path($file['path']));
    }

    /** @return array<string, mixed> heading → cell of the first data row */
    private function firstRow(Worksheet $sheet): array
    {
        $rows = $sheet->toArray(null, false, false);

        return array_combine($rows[0], $rows[1]);
    }

    private function labelValue(Worksheet $sheet, string $label): mixed
    {
        foreach ($sheet->toArray(null, false, false) as $row) {
            if ($row[0] === $label) {
                return $row[1];
            }
        }
        $this->fail("No row [{$label}] on sheet {$sheet->getTitle()}");
    }

    /** A headline number: its name sits in a row across the sheet, the value right under it. */
    private function valueUnder(Worksheet $sheet, string $name): mixed
    {
        $lines = $sheet->toArray(null, false, false);
        foreach ($lines as $r => $cells) {
            $c = array_search($name, $cells, true);
            if ($c !== false) {
                return $lines[$r + 1][$c];
            }
        }
        $this->fail("No [{$name}] on sheet {$sheet->getTitle()}");
    }

    public function test_every_workbook_opens_on_summary_and_ends_with_the_data_sheet(): void
    {
        $titles = $this->workbook()->getSheetNames();

        $this->assertSame('Summary', $titles[0]);
        $this->assertSame('Data', end($titles));
    }

    public function test_a_zero_stays_zero_in_the_data_and_summary_sheets(): void
    {
        $book = $this->workbook();

        $this->assertSame(0, (int) $this->firstRow($book->getSheetByName('Data'))['มูลค่า']);
        $this->assertNotNull($this->firstRow($book->getSheetByName('Data'))['มูลค่า']);
        $this->assertSame(0, $this->valueUnder($book->getSheetByName('Summary'), 'รอรับคืน'));
    }

    public function test_dates_are_real_excel_dates_shown_as_iso_whatever_the_date_setting(): void
    {
        $sheet = $this->workbook()->getSheetByName('Data');
        $headings = $sheet->toArray(null, false, false)[0];
        $cell = $sheet->getCell([array_search('วันที่ซื้อ', $headings, true) + 1, 2]);

        $this->assertIsFloat($cell->getValue());
        $this->assertSame('yyyy-mm-dd', $cell->getStyle()->getNumberFormat()->getFormatCode());
        $this->assertSame('2026-08-31', $cell->getFormattedValue());
    }

    public function test_the_data_sheet_is_a_filterable_table_with_a_frozen_bold_heading(): void
    {
        $sheet = $this->workbook()->getSheetByName('Data');

        $this->assertSame('A2', $sheet->getFreezePane());
        $this->assertSame('A1:'.$sheet->getHighestDataColumn().'2', $sheet->getAutoFilter()->getRange());
        $this->assertTrue($sheet->getStyle('A1')->getFont()->getBold());
    }

    public function test_the_summary_says_who_exported_from_which_system_and_how_many_rows(): void
    {
        AppSetting::put('brand_name', 'IT Service Desk V2.0');
        $summary = $this->workbook(['asset_code', 'status'])->getSheetByName('Summary');

        $this->assertSame('Audit Reader', $this->labelValue($summary, 'ส่งออกโดย'));
        $this->assertSame('IT Service Desk V2.0', $this->labelValue($summary, 'ระบบ'));
        $this->assertSame(1, $this->labelValue($summary, 'จำนวนแถวในชีต "Data"'));
    }

    public function test_excel_keeps_every_column_whatever_the_column_picker_hides(): void
    {
        $picked = $this->workbook(['asset_code', 'status'])->getSheetByName('Data')->toArray(null, false, false)[0];

        $this->assertSame($this->workbook()->getSheetByName('Data')->toArray(null, false, false)[0], $picked);
        $this->assertContains('หมวดหมู่', $picked);
    }

    public function test_the_file_properties_name_the_system_the_report_and_the_exporter(): void
    {
        AppSetting::put('brand_name', 'IT Service Desk V2.0');
        $properties = $this->workbook()->getProperties();

        $this->assertSame('IT Service Desk V2.0', $properties->getCreator());
        $this->assertSame('Audit Reader', $properties->getLastModifiedBy());
        $this->assertSame('ภาพรวมของทรัพย์สิน', $properties->getTitle());
        $this->assertSame('assets.overview', $properties->getSubject());
    }

    public function test_the_summary_has_bold_part_headings_and_no_column_list(): void
    {
        $summary = $this->workbook()->getSheetByName('Summary');
        $lines = $summary->toArray(null, false, false);

        $this->assertTrue($summary->getStyle('A1')->getFont()->getBold());
        $this->assertSame([], array_filter(array_column($lines, 0), fn ($cell) => is_string($cell) && str_starts_with($cell, 'คำอธิบายคอลัมน์')));
        // A filter or file fact still sits beside its label
        $this->assertSame('left', $summary->getStyle('B2')->getAlignment()->getHorizontal());
        $this->assertSame((float) SummaryLayout::COLUMN_WIDTH, $summary->getColumnDimension('B')->getWidth());
    }

    public function test_the_column_list_names_each_data_column_and_its_kind_of_data(): void
    {
        $headings = $this->workbook()->getSheetByName('Data')->toArray(null, false, false)[0];
        $columns = collect((new TabularSummarySheet(app(AssetOverviewReport::class), []))->columnList())->keyBy(0);

        $this->assertSame($headings, $columns->keys()->all());
        $this->assertSame('วันที่ (ปี ค.ศ. yyyy-mm-dd)', $columns['วันที่ซื้อ'][2]);
        $this->assertSame('จำนวนเงิน (บาท)', $columns['มูลค่า'][2]);
        $this->assertStringStartsWith('มีแค่ ', $columns['สถานะ'][2]);
        $this->assertStringContainsString(' หรือ ', $columns['สถานะ'][2]);
        // Plain text has no word; a name read from master data says which language
        $this->assertSame('', $columns['รหัสทรัพย์สิน'][2]);
        $this->assertSame('ชื่อไทย ถ้าไม่มีใช้ชื่ออังกฤษ', $columns['หมวดหมู่'][2]);
        $this->assertNotSame('', $columns['มูลค่า'][1]);
    }

    public function test_headline_numbers_lie_across_under_their_own_bold_heading(): void
    {
        $summary = $this->workbook()->getSheetByName('Summary');
        $lines = $summary->toArray(null, false, false);
        $heading = array_search('ตัวชี้วัด', array_column($lines, 0), true);

        $this->assertIsInt($heading);
        $this->assertTrue($summary->getStyle('A'.($heading + 1))->getFont()->getBold());
        $this->assertSame([null], array_unique($lines[$heading - 1]));
        $this->assertContains('รอรับคืน', $lines[$heading + 1]);
        $this->assertIsInt($lines[$heading + 2][0]);
    }

    public function test_codes_sit_beside_names_and_nobody_is_an_empty_cell_not_a_dash(): void
    {
        $department = Department::create(['code' => 'D-IT', 'name' => 'IT', 'name_th' => 'ไอที']);
        $employee = Employee::create(['code' => 'EMP-5', 'first_name' => 'Anan', 'last_name' => 'Tech', 'department_id' => $department->id]);
        Asset::query()->update(['owner_employee_id' => null, 'owner' => null]);
        Asset::factory()->create(['status' => 'deployed', 'owner_employee_id' => $employee->id, 'owner' => null]);

        $rows = collect($this->workbook()->getSheetByName('Data')->toArray(null, false, false));
        $headings = $rows->first();
        $byHolderCode = $rows->slice(1)->map(fn (array $row) => array_combine($headings, $row))->keyBy(fn (array $row) => $row['รหัสพนักงานผู้ถือ'] ?? 'none');

        $this->assertSame(array_search('ผู้ถือ', $headings, true) + 1, array_search('รหัสพนักงานผู้ถือ', $headings, true));
        $this->assertSame(array_search('แผนก', $headings, true) + 1, array_search('รหัสแผนก', $headings, true));
        $this->assertSame('D-IT', $byHolderCode['EMP-5']['รหัสแผนก']);
        $this->assertNull($byHolderCode['none']['ผู้ถือ']);
    }

    public function test_master_data_names_carry_their_record_id_as_the_code_beside_them(): void
    {
        $asset = Asset::query()->sole();
        $rows = $this->workbook()->getSheetByName('Data')->toArray(null, false, false);
        $headings = $rows[0];
        $row = array_combine($headings, $rows[1]);

        foreach (['หมวดหมู่' => 'รหัสหมวดหมู่', 'ยี่ห้อ' => 'รหัสยี่ห้อ', 'คลัง' => 'รหัสคลัง', 'สถานที่' => 'รหัสสถานที่'] as $name => $code) {
            $this->assertSame(array_search($name, $headings, true) + 1, array_search($code, $headings, true), $code);
        }
        $this->assertEquals($asset->category_id, $row['รหัสหมวดหมู่']);
        $this->assertEquals($asset->brand_id, $row['รหัสยี่ห้อ']);

        $vendorCodes = fn ($report) => array_values(array_filter(array_map(fn ($c) => $c->heading, $report->sheetColumns()), fn ($h) => $h === 'รหัสผู้ขาย'));
        $this->assertSame(['รหัสผู้ขาย'], $vendorCodes(app(ContractOverviewReport::class)));
        $this->assertContains('รหัสหมวด', array_map(fn ($c) => $c->heading, app(StockBelowMinReport::class)->sheetColumns()));
    }

    public function test_a_display_only_mix_stays_off_the_sheet_and_its_parts_stay_on(): void
    {
        $headings = array_map(fn ($c) => $c->heading, app(StockBelowMinReport::class)->sheetColumns());

        $this->assertNotContains('Min – Max', $headings);
        $this->assertContains('Min', $headings);
        $this->assertContains('Max', $headings);
        $this->assertContains('Min – Max', array_map(fn ($c) => $c->heading, app(StockBelowMinReport::class)->screenColumns()));
    }

    public function test_rows_without_a_number_of_their_own_end_with_the_record_id(): void
    {
        $last = fn ($report) => last($report->sheetColumns())->heading;

        $this->assertSame('เลขที่รายการในระบบ', $last(app(AssetTransferHistoryReport::class)));
        $this->assertSame('เลขที่รายการในระบบ', $last(app(RequestApprovalsReport::class)));
        $this->assertNotSame('เลขที่รายการในระบบ', $last(app(AssetOverviewReport::class)));
    }

    public function test_approver_kinds_read_in_thai_on_the_sheet(): void
    {
        $keys = array_map(fn ($c) => $c->key, app(RequestApprovalsReport::class)->sheetColumns());

        $this->assertContains('approver_kind_th', $keys);
        $this->assertNotContains('approver_kind', $keys);
    }

    /** Money, days-left and hours-left figures are worked out by the system, so the glossary says how. */
    public function test_every_calculated_money_and_time_column_is_explained_in_the_glossary(): void
    {
        foreach (array_keys(ReportCatalogue::definitions()) as $key) {
            $report = ReportCatalogue::tabular($key);
            if ($report === null) {
                continue;
            }
            foreach ($report->sheetColumns() as $column) {
                if (in_array($column->type, ['money', 'days_left', 'hours_left'], true)) {
                    $this->assertNotSame('', $report->columnMeaning($column), "{$key} / {$column->key}");
                }
            }
        }

        $columns = collect((new TabularSummarySheet(app(AssetWriteoffReport::class), []))->columnList())->keyBy(0);
        $this->assertStringContainsString('30.44', $columns['ประกันเหลือ (เดือน)'][1]);
        $this->assertStringNotContainsString('—', $columns['ประกันตอนตัดจำหน่าย'][2]);
    }

    public function test_a_section_sheet_writes_dates_as_dates_and_keeps_zeros(): void
    {
        $sheet = $this->readSheet(new TabularSectionSheet([
            'title' => 'แยกตามเดือน',
            'headings' => ['เดือน', 'จำนวน', 'วันที่'],
            'rows' => [[CellDate::month('2026-08'), 0, CellDate::date('2026-08-31')]],
        ]));

        $this->assertSame('2026-08', $sheet->getCell('A2')->getFormattedValue());
        $this->assertSame(0, $sheet->getCell('B2')->getValue());
        $this->assertSame('2026-08-31', $sheet->getCell('C2')->getFormattedValue());
        $this->assertSame('A2', $sheet->getFreezePane());
    }

    public function test_the_pdf_still_prints_section_dates_in_the_date_setting(): void
    {
        $this->assertSame('ส.ค. 2569', CellDate::month('2026-08')->display());
        $this->assertSame('31 ส.ค. 2569', CellDate::date('2026-08-31')->display());
        $this->assertNull(CellDate::date(null));
    }

    private function readSheet(object $sheet): Worksheet
    {
        $export = new class($sheet) implements WithMultipleSheets
        {
            public function __construct(private object $sheet) {}

            public function sheets(): array
            {
                return [$this->sheet];
            }
        };

        $path = tempnam(sys_get_temp_dir(), 'xl').'.xlsx';
        file_put_contents($path, Excel::raw($export, ExcelWriter::XLSX));
        $worksheet = IOFactory::load($path)->getSheet(0);
        unlink($path);

        return $worksheet;
    }
}
