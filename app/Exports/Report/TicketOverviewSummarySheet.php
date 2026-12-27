<?php

namespace App\Exports\Report;

use App\Enums\Ticket\TicketCategory;
use App\Services\Report\TicketLabels;
use App\Support\DateDisplay;
use Maatwebsite\Excel\Concerns\FromArray;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithStrictNullComparison;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Events\AfterSheet;

/**
 * "Summary" sheet of the ticket report workbook: headline numbers and the breakdowns, down to
 * every department by category and every IT staff member, as the page shows them, then how the
 * hour and date figures are written. Each part has a bold heading (SummaryLayout).
 */
class TicketOverviewSummarySheet implements FromArray, WithEvents, WithStrictNullComparison, WithTitle
{
    public const TITLE = 'Summary';

    private ?SummaryLayout $layout = null;

    /** @param array<string, mixed> $summary */
    /** @param list<list<string|int>> $fileFacts SheetLayout::fileFacts() */
    public function __construct(private array $summary, private array $fileFacts = []) {}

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
     * What each column of the "Data" and "History" sheets means, read from those sheets' columns() so a
     * column added there is explained here too. Not written to the sheet.
     *
     * @return array<string, list<array{0: string, 1: string}>> sheet title → [heading, meaning] per column
     */
    public static function columnList(): array
    {
        $lists = [];
        foreach ([TicketOverviewRawSheet::TITLE => TicketOverviewRawSheet::columns(), TicketOverviewHistorySheet::TITLE => TicketOverviewHistorySheet::columns()] as $sheet => $columns) {
            $lists[$sheet] = array_map(fn (array $column) => [$column['heading'], $column['meaning']], $columns);
        }

        return $lists;
    }

    /**
     * How the hour and date figures are written.
     *
     * @return list<array{0: string, 1: string}>
     */
    public static function notes(): array
    {
        return [
            ['ชั่วโมง (ชม.)', 'นับเป็นชั่วโมงตามปฏิทิน (รวมนอกเวลาทำการและวันหยุด) ส่วนกำหนดเวลา SLA คำนวณตามกติกา SLA ที่ตั้งไว้ในหน้า "ตั้งค่า"'],
            ['วันที่และวันเวลา', 'เซลล์วันที่ของ Excel ปี ค.ศ. แบบ yyyy-mm-dd hh:mm กรอง เรียง และนำเข้าโปรแกรมอื่นได้ทันที'],
        ];
    }

    /**
     * @return list<list<mixed>>
     */
    public function array(): array
    {
        return $this->layout()->rows();
    }

    private function layout(): SummaryLayout
    {
        if ($this->layout !== null) {
            return $this->layout;
        }

        $s = $this->summary;
        $k = $s['kpi'];
        $layout = (new SummaryLayout)
            ->part('รายงานภาพรวม Ticket & SLA')
            ->pairs([['ช่วงวันที่', DateDisplay::range($s['range']['from'], $s['range']['to'])], ...$this->fileFacts]);

        // Whole numbers group thousands; averages and rates keep their own look
        $kpis = [
            'Ticket ทั้งหมด' => $k['total'],
            'ปิดสำเร็จ' => $k['completed'],
            'ยกเลิก' => $k['canceled'],
            'ปิดทัน SLA (%)' => $k['sla_rate'],
            'Ticket ที่วัด SLA ได้' => $k['sla_measured'],
            'Ticket ที่ทัน SLA' => $k['sla_met'],
            'เวลาแก้ไขโดยเฉลี่ย (ชม.)' => $k['avg_resolve_hours'],
            '90% ของเคสแก้ไขเสร็จภายใน (ชม.)' => $k['p90_resolve_hours'],
            'ค้างอยู่ตอนนี้' => $s['backlog']['open'] + $s['backlog']['in_progress'],
            'ค้างเกิน SLA' => $s['backlog']['over_sla'],
        ];
        $layout->part('ตัวชี้วัด')->table(array_keys($kpis), [array_values($kpis)]);

        $layout->part('SLA ตามความสำคัญ')->table(
            ['ความสำคัญ', 'วัดได้', 'ทัน SLA', 'ทัน SLA (%)'],
            array_map(fn (array $p) => [TicketLabels::priority($p['priority']), $p['measured'], $p['met'], $p['rate']], $s['sla_by_priority']),
        );

        $layout->part('แยกตามหมวด')->table(
            ['หมวด', 'จำนวน'],
            array_map(fn (array $c) => [TicketLabels::category($c['category']), $c['count']], $s['by_category']),
        );

        $categories = TicketCategory::cases();
        $layout->part('แยกตามแผนก')->table(
            ['แผนก', 'Ticket', ...array_map(fn (TicketCategory $c) => TicketLabels::category($c->value), $categories), 'ยังไม่ปิด', 'ทัน SLA (%)'],
            array_map(fn (array $d) => [
                $d['name_th'] ?: ($d['name'] ?? 'ไม่ระบุแผนก'),
                $d['count'],
                ...array_map(fn (TicketCategory $c) => $d['categories'][$c->value] ?? 0, $categories),
                $d['open'],
                $d['sla_rate'],
            ], $s['by_department']),
        );

        $layout->part('ผลงานเจ้าหน้าที่ IT (นับเคสที่ปิดในช่วงวันที่)')->table(
            ['ผู้รับผิดชอบ', 'ทั้งหมด', 'ปิดสำเร็จ', 'ยกเลิก', 'เวลาแก้ไขโดยเฉลี่ย (ชม.)', 'ทัน SLA (%)'],
            array_map(fn (array $a) => [($a['name_th'] ?? null) ?: $a['name'], $a['total'], $a['completed'], $a['canceled'], $a['avg_resolve_hours'], $a['sla_rate']], $s['by_assignee']),
        );

        $layout->part('หมายเหตุ')->pairs(self::notes());

        return $this->layout = $layout;
    }
}
