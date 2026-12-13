<?php

namespace App\Exports\Report;

use App\Models\Ticket\Ticket;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\WithMultipleSheets;
use Maatwebsite\Excel\Concerns\WithProperties;

/**
 * Excel workbook of the "Ticket & SLA overview" report: the summary (ending with what each data and
 * history column means), the short ticket list, then the raw data — every field of every ticket and
 * what happened on each. Public properties so tests can inspect what went into the file.
 */
class TicketOverviewExport implements WithMultipleSheets, WithProperties
{
    /**
     * @param  array<string, mixed>  $summary  TicketOverviewReportService::summary()
     * @param  Collection<int, Ticket>  $rows  with the relations TicketOverviewExporter loads
     * @param  Collection<int, array<string, mixed>>  $history  TicketHistory::for($rows)
     */
    public function __construct(public array $summary, public Collection $rows, public ?Collection $history = null, public string $exportedBy = '') {}

    /**
     * @return list<object>
     */
    public function sheets(): array
    {
        return [
            new TicketOverviewSummarySheet($this->summary, SheetLayout::fileFacts($this->exportedBy, $this->rows->count(), TicketOverviewRawSheet::TITLE)),
            new TicketOverviewRowsSheet($this->rows),
            new TicketOverviewRawSheet($this->rows),
            new TicketOverviewHistorySheet($this->history ?? collect()),
        ];
    }

    /** @return array<string, string> */
    public function properties(): array
    {
        return SheetLayout::properties('รายงานภาพรวม Ticket & SLA', 'tickets.overview', $this->exportedBy);
    }
}
