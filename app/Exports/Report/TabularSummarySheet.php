<?php

namespace App\Exports\Report;

use App\Services\Report\Tabular\ReportColumn;
use App\Services\Report\Tabular\ReportSummary;
use App\Services\Report\Tabular\TabularReport;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithColumnWidths;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithStrictNullComparison;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;

/**
 * "Summary" sheet of any tabular report workbook: the report's title, the dates and filters the
 * file covers, who made it from which system, how many data rows it holds, its headline numbers,
 * then what each column of the "Data" sheet holds, so the file reads without the app (Power BI, outside audit).
 */
class TabularSummarySheet implements FromArray, ShouldAutoSize, WithColumnWidths, WithEvents, WithStrictNullComparison, WithTitle
{
    public const TITLE = 'Summary';

    /** Width of column B, which holds the headline values and each data column's meaning (wrapped). */
    private const VALUE_WIDTH = 80;

    /** @var array<int, string> sheet row → number format of a headline value */
    private array $valueFormats = [];

    /**
     * @param  list<ReportSummary>  $summary
     * @param  list<array{0: string, 1: string}>  $scope  TabularReport::scopeLines()
     * @param  list<list<string|int>>  $fileFacts  SheetLayout::fileFacts()
     */
    public function __construct(private TabularReport $report, private array $summary, private array $scope = [], private array $fileFacts = []) {}

    public function title(): string
    {
        return self::TITLE;
    }

    /** @return array<string, int> */
    public function columnWidths(): array
    {
        return ['B' => self::VALUE_WIDTH];
    }

    /**
     * Headline values get a number format by kind (counts group thousands, money two decimals); cells stay numeric.
     * Values sit at the left of the wide column, beside their labels; the column list wraps and reads from the top.
     *
     * @return array<class-string, callable>
     */
    public function registerEvents(): array
    {
        return [AfterSheet::class => function (AfterSheet $event): void {
            $sheet = $event->sheet->getDelegate();
            foreach ($this->valueFormats as $row => $format) {
                $sheet->getStyle("B{$row}")->getNumberFormat()->setFormatCode($format);
            }
            $sheet->getStyle('A1')->getFont()->setBold(true);

            $lastRow = $sheet->getHighestDataRow();
            $sheet->getStyle("B1:B{$lastRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
            for ($row = 1; $row <= $lastRow; $row++) {
                if ($sheet->getCell("A{$row}")->getValue() === $this->columnListHeading()) {
                    $sheet->getStyle('A'.($row + 1).":B{$lastRow}")->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_TOP);
                    break;
                }
            }
        }];
    }

    /**
     * @return list<list<string|int|float|null>>
     */
    public function array(): array
    {
        $rows = [
            [$this->report->title()],
            ...$this->scope,
            ...$this->fileFacts,
            [],
            ['ตัวชี้วัด', 'ค่า'],
        ];

        // The writer leaves out empty rows, so a sheet row counts only the filled ones
        $sheetRow = count(array_filter($rows, fn (array $cells) => $cells !== []));
        foreach ($this->summary as $item) {
            $rows[] = [$item->heading, $item->value];
            $sheetRow++;
            $format = match ($item->format) {
                'count' => '#,##0',
                'money' => '#,##0.00',
                'hours', 'years', 'days' => '#,##0.0',
                default => null,
            };
            if ($format !== null && $item->value !== null) {
                $this->valueFormats[$sheetRow] = $format;
            }
        }

        // Note on negative days-left values
        foreach ($this->report->sheetColumns() as $column) {
            if ($column->type === 'days_left') {
                $rows[] = [];
                $rows[] = ['หมายเหตุ', "{$column->heading} ติดลบ คือเลยกำหนดมาแล้ว"];
            }
        }

        $rows[] = [];
        $rows[] = [$this->columnListHeading(), 'ความหมาย'];

        return [...$rows, ...$this->columnList()];
    }

    /**
     * One line per column of the "Data" sheet: its heading, then what it holds over the kind of data
     * (allowed values, date format, money in baht) on a second line.
     *
     * @return list<array{0: string, 1: string}>
     */
    public function columnList(): array
    {
        return array_map(function (ReportColumn $column): array {
            $meaning = $this->report->columnMeaning($column);

            return [$column->heading, $meaning === '' ? $column->typeLabel() : "{$meaning}\n{$column->typeLabel()}"];
        }, $this->report->sheetColumns());
    }

    private function columnListHeading(): string
    {
        return 'คอลัมน์ในชีต "'.$this->report->sheetTitle().'"';
    }
}
