<?php

namespace App\Exports\Report;

use App\Services\Report\Tabular\ReportColumn;
use App\Services\Report\Tabular\ReportSummary;
use App\Services\Report\Tabular\TabularReport;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithStrictNullComparison;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Events\AfterSheet;

/**
 * "Summary" sheet of any tabular report workbook: the report's title, the dates and filters the
 * file covers, who made it from which system, how many data rows it holds, then its headline numbers.
 * Each part has a bold heading (SummaryLayout); the headline numbers lie across.
 */
class TabularSummarySheet implements FromArray, WithEvents, WithStrictNullComparison, WithTitle
{
    public const TITLE = 'Summary';

    private ?SummaryLayout $layout = null;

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

    /** @return array<class-string, callable> */
    public function registerEvents(): array
    {
        return [AfterSheet::class => fn (AfterSheet $event) => $this->layout()->style($event->sheet->getDelegate())];
    }

    /**
     * @return list<list<mixed>>
     */
    public function array(): array
    {
        return $this->layout()->rows();
    }

    /**
     * What each column of the "Data" sheet holds, in the sheet's column order: its heading, its meaning
     * (may be empty), and the kind of data (allowed values, date format, money in baht). Not written to the sheet.
     *
     * @return list<array{0: string, 1: string, 2: string}>
     */
    public function columnList(): array
    {
        return array_map(
            fn (ReportColumn $column): array => [$column->heading, $this->report->columnMeaning($column), $column->typeLabel()],
            $this->report->sheetColumns(),
        );
    }

    private function layout(): SummaryLayout
    {
        if ($this->layout !== null) {
            return $this->layout;
        }

        $layout = (new SummaryLayout)
            ->part($this->report->title())
            ->pairs([...$this->scope, ...$this->fileFacts]);

        // Headline numbers: names across, each value under its name, formatted by kind (counts group thousands, money two decimals)
        if ($this->summary !== []) {
            $formats = array_map(fn (ReportSummary $item) => match ($item->format) {
                'count' => '#,##0',
                'money' => '#,##0.00',
                'hours', 'years', 'days' => '#,##0.0',
                default => null,
            }, $this->summary);
            $layout->part('ตัวชี้วัด')->table(
                array_map(fn (ReportSummary $item) => $item->heading, $this->summary),
                [array_map(fn (ReportSummary $item) => $item->value, $this->summary)],
                $formats,
            );
        }

        // Note on negative days-left values
        foreach ($this->report->sheetColumns() as $column) {
            if ($column->type === 'days_left') {
                $layout->gap()->pairs([['หมายเหตุ', "{$column->heading} ติดลบ คือเลยกำหนดมาแล้ว"]]);
            }
        }

        return $this->layout = $layout;
    }
}
