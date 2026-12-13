<?php

namespace App\Exports\Report;

use App\Enums\Ticket\TicketCategory;
use App\Services\Report\TicketLabels;
use App\Support\DateDisplay;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithStrictNullComparison;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Events\AfterSheet;

/**
 * "Summary" sheet of the ticket report workbook: headline numbers and the breakdowns, down to
 * every department by category and every IT staff member, as the page shows them, then what each
 * column of the "Data" and "History" sheets means.
 */
class TicketOverviewSummarySheet implements FromArray, ShouldAutoSize, WithEvents, WithStrictNullComparison, WithTitle
{
    public const TITLE = 'Summary';

    /** @param array<string, mixed> $summary */
    /** @param list<list<string|int>> $fileFacts SheetLayout::fileFacts() */
    public function __construct(private array $summary, private array $fileFacts = []) {}

    public function title(): string
    {
        return self::TITLE;
    }

    /**
     * Whole-number cells (counts) group thousands; averages and rates keep their own look. Cells stay numeric.
     * Column widths are fixed to fit the tables before the column list goes in below them, so a long
     * meaning runs on over the empty cells beside it instead of widening a table column.
     *
     * @return array<class-string, callable>
     */
    public function registerEvents(): array
    {
        return [AfterSheet::class => function (AfterSheet $event): void {
            $row = 0;
            foreach ($this->array() as $cells) {
                // The writer leaves out empty rows, so they take no line in the sheet.
                if ($cells === []) {
                    continue;
                }
                $row++;
                foreach (array_values($cells) as $c => $value) {
                    if (is_int($value)) {
                        $event->sheet->getDelegate()->getStyle([$c + 1, $row])->getNumberFormat()->setFormatCode('#,##0');
                    }
                }
            }

            $sheet = $event->sheet->getDelegate();
            $sheet->calculateColumnWidths();
            foreach ($sheet->getColumnDimensions() as $dimension) {
                $dimension->setAutoSize(false);
            }
            $sheet->fromArray(self::columnList(), null, 'A'.($sheet->getHighestDataRow() + 2));
        }];
    }

    /**
     * What each column of the "Data" and "History" sheets means, read from those sheets' columns() so a
     * column added there is explained here too, then how the hour and date figures are written.
     *
     * @return list<list<string>>
     */
    public static function columnList(): array
    {
        $rows = [];
        foreach ([TicketOverviewRawSheet::TITLE => TicketOverviewRawSheet::columns(), TicketOverviewHistorySheet::TITLE => TicketOverviewHistorySheet::columns()] as $sheet => $columns) {
            $rows[] = ["คอลัมน์ในชีต \"{$sheet}\"", 'ความหมาย'];
            foreach ($columns as $column) {
                $rows[] = [$column['heading'], $column['meaning']];
            }
            $rows[] = [];
        }

        $rows[] = ['หมายเหตุ', 'ความหมาย'];
        $rows[] = ['ชั่วโมง (ชม.)', 'นับเป็นชั่วโมงตามปฏิทิน (รวมนอกเวลาทำการและวันหยุด) ส่วนกำหนดเวลา SLA คำนวณตามกติกา SLA ที่ตั้งไว้ในหน้า "ตั้งค่า"'];
        $rows[] = ['วันที่และวันเวลา', 'เซลล์วันที่ของ Excel ปี ค.ศ. แบบ yyyy-mm-dd hh:mm กรอง เรียง และนำเข้าโปรแกรมอื่นได้ทันที'];

        return $rows;
    }

    /**
     * @return list<list<string|int|float|null>>
     */
    public function array(): array
    {
        $s = $this->summary;
        $k = $s['kpi'];

        $rows = [
            ['รายงานภาพรวม Ticket & SLA'],
            ['ช่วงวันที่', DateDisplay::range($s['range']['from'], $s['range']['to'])],
            ...$this->fileFacts,
            [],
            ['ตัวชี้วัด', 'ค่า'],
            ['Ticket ทั้งหมด', $k['total']],
            ['ปิดสำเร็จ', $k['completed']],
            ['ยกเลิก', $k['canceled']],
            ['ปิดทัน SLA (%)', $k['sla_rate']],
            ['Ticket ที่วัด SLA ได้', $k['sla_measured']],
            ['Ticket ที่ทัน SLA', $k['sla_met']],
            ['เวลาแก้ไขโดยเฉลี่ย (ชม.)', $k['avg_resolve_hours']],
            ['90% ของเคสแก้ไขเสร็จภายใน (ชม.)', $k['p90_resolve_hours']],
            ['ค้างอยู่ตอนนี้', $s['backlog']['open'] + $s['backlog']['in_progress']],
            ['ค้างเกิน SLA', $s['backlog']['over_sla']],
            [],
            ['SLA ตามความสำคัญ', 'วัดได้', 'ทัน SLA', 'ทัน SLA (%)'],
        ];
        foreach ($s['sla_by_priority'] as $p) {
            $rows[] = [TicketLabels::priority($p['priority']), $p['measured'], $p['met'], $p['rate']];
        }
        $rows[] = [];
        $rows[] = ['หมวด', 'จำนวน'];
        foreach ($s['by_category'] as $c) {
            $rows[] = [TicketLabels::category($c['category']), $c['count']];
        }
        $categories = TicketCategory::cases();
        $rows[] = [];
        $rows[] = ['แผนก', 'Ticket', ...array_map(fn (TicketCategory $c) => TicketLabels::category($c->value), $categories), 'ยังไม่ปิด', 'ทัน SLA (%)'];
        foreach ($s['by_department'] as $d) {
            $rows[] = [
                $d['name_th'] ?: ($d['name'] ?? 'ไม่ระบุแผนก'),
                $d['count'],
                ...array_map(fn (TicketCategory $c) => $d['categories'][$c->value] ?? 0, $categories),
                $d['open'],
                $d['sla_rate'],
            ];
        }
        $rows[] = [];
        $rows[] = ['ผลงานเจ้าหน้าที่ IT (นับเคสที่ปิดในช่วงวันที่)'];
        $rows[] = ['ผู้รับผิดชอบ', 'ทั้งหมด', 'ปิดสำเร็จ', 'ยกเลิก', 'เวลาแก้ไขโดยเฉลี่ย (ชม.)', 'ทัน SLA (%)'];
        foreach ($s['by_assignee'] as $a) {
            $rows[] = [$a['name'], $a['total'], $a['completed'], $a['canceled'], $a['avg_resolve_hours'], $a['sla_rate']];
        }

        return $rows;
    }
}
