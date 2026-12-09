<?php

namespace Tests\Feature\Report;

use App\Enums\Ticket\SlaScope;
use App\Enums\Ticket\TicketStatus;
use App\Exports\Report\TicketOverviewRawSheet;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Request\ServiceRequest;
use App\Models\Settings\AppSetting;
use App\Models\Settings\SlaTarget;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Services\Report\Tabular\ReportColumn;
use App\Services\Report\Ticket\TicketSlaTargetText;
use App\Services\Report\TicketMetrics;
use App\Services\Report\TicketOverviewReportService;
use App\Support\CompanyProfile;
use App\Support\DateDisplay;
use App\Support\ReportCatalogue;
use App\Support\TicketSla;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\GrantsReports;
use Tests\TestCase;

/**
 * The two SLA reports say which target each case was measured by: a second line under the
 * "in time" pill on the page and in the PDF, and four columns in the Excel sheet. The target is the
 * one stored on the case, so changing the rules afterwards leaves old rows as they were.
 */
class TicketSlaTargetReportTest extends TestCase
{
    use GrantsReports, RefreshDatabase;

    private const RANGE = 'from=2026-09-01&to=2026-09-30';

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['key' => 'super', 'name' => 'Administrator Template', 'is_system' => true]);
        $this->travelTo('2026-09-25 10:00:00');
        TicketSla::flush();
    }

    private function reader(): User
    {
        $role = Role::create(['key' => 'rep_'.uniqid(), 'name' => 'Report Test', 'is_system' => false]);
        foreach ([...$this->reportRights('tickets'), 'tickets.level_hardware', 'tickets.level_software'] as $permission) {
            RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
        }

        return User::factory()->create(['role' => $role->key]);
    }

    /** A closed case as the desk stamps it, then the rules change. */
    private function closedHighCase(array $attributes = []): Ticket
    {
        $ticket = Ticket::factory()->create([
            'requester_id' => Employee::create(['first_name' => 'Anan', 'last_name' => 'User'])->id,
            'category' => 'hardware', 'priority' => 'high', 'status' => 'completed', 'source' => 'manual',
            'created_at' => '2026-09-01 10:00:00', 'responded_at' => '2026-09-01 10:30:00', 'resolved_at' => '2026-09-01 13:00:00',
            ...$attributes,
        ]);
        $ticket->update([...TicketSla::responseStamp($ticket), ...TicketSla::resolveStamp($ticket)]);

        return $ticket->fresh();
    }

    private function column(string $report, string $key): ReportColumn
    {
        foreach (ReportCatalogue::tabular($report)->sheetColumns() as $column) {
            if ($column->key === $key) {
                return $column;
            }
        }
        $this->fail("{$report} has no column {$key}");
    }

    public function test_the_page_rows_carry_the_target_each_verdict_was_measured_by(): void
    {
        $this->closedHighCase();
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'high', 'resolve_hours' => 4, 'clock' => 'business', 'enabled' => true]);
        TicketSla::flush();

        $row = $this->actingAs($this->reader())
            ->getJson('/api/reports/tabular/tickets.manual_sla/rows?'.self::RANGE)->assertOk()->json('data.0');

        $this->assertSame('met', $row['take_sla']);
        $this->assertSame(['minutes' => 120], $row['take_sla_note']);
        $this->assertSame(['hours' => 8, 'clock' => 'business'], $row['close_sla_note']);
    }

    public function test_no_verdict_means_no_target_line(): void
    {
        $open = $this->closedHighCase(['status' => 'open', 'priority' => null, 'responded_at' => null, 'resolved_at' => null, 'created_at' => '2026-09-25 09:00:00']);

        $row = $this->actingAs($this->reader())
            ->getJson('/api/reports/tabular/tickets.manual_sla/rows?'.self::RANGE)->assertOk()->json('data.0');

        $this->assertSame($open->id, $row['id']);
        $this->assertNull($row['take_sla']);
        $this->assertNull($row['take_sla_note']);
        $this->assertNull($row['close_sla_note']);
    }

    public function test_the_pdf_prints_the_target_under_the_verdict(): void
    {
        $case = $this->closedHighCase();

        $take = $this->column('tickets.manual_sla', 'take_sla');
        $close = $this->column('tickets.manual_sla', 'close_sla');
        $this->assertSame('เป้า 2 ชม. ทำการ', $take->noteExport($case));
        $this->assertSame('เป้า 8 ชม. ทำการ', $close->noteExport($case));

        $report = ReportCatalogue::tabular('tickets.manual_sla');
        $filters = $report->resolveFilters(['from' => '2026-09-01', 'to' => '2026-09-30']);
        $viewer = $this->reader();
        $query = $report->query($viewer, $filters);
        $rows = (clone $query)->get();
        $report->hydrateRows($rows, $viewer, $filters);
        $html = view('pdf.reports.tabular', [
            'report' => $report, 'summary' => $report->summary($query, $filters), 'sections' => $report->exportSections($viewer, $filters),
            'scope' => $report->scopeLines($filters), 'rows' => $rows, 'truncated' => false, 'total' => $rows->count(),
            'company' => CompanyProfile::get(), 'documentNo' => null, 'countingNotes' => $report->countingNotes($filters),
            'printedBy' => 'Tester', 'printedAt' => '25/09/2026 10:00',
        ])->render();

        $this->assertStringContainsString('<div class="note">เป้า 8 ชม. ทำการ</div>', $html);
        $this->assertStringContainsString('<div class="note">เป้า 2 ชม. ทำการ</div>', $html);
        $this->assertStringContainsString('เป้าใต้ผล ทัน/ไม่ทัน', $html);
        // New rules move the targets of cases still open, but a take that already happened keeps its target
        $this->assertStringContainsString('ถ้าแก้เกณฑ์ SLA ภายหลัง เคสที่ปิดแล้วยังแสดงเป้าเดิม ส่วนเคสที่ยังไม่ปิดจะเปลี่ยนเป็นเป้าใหม่ ยกเว้นเป้ารับเคสของเคสที่มีคนรับแล้ว', $html);
        $this->assertStringNotContainsString('เคสเก่ายังวัดด้วยเป้าเดิม', $html);
    }

    public function test_a_non_stop_target_and_minutes_read_as_such(): void
    {
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'high', 'resolve_hours' => 240, 'clock' => 'calendar', 'enabled' => true]);
        AppSetting::put(TicketSla::RESPONSE_KEY, '90');
        TicketSla::flush();
        $case = $this->closedHighCase();

        $this->assertSame('เป้า 90 นาที ทำการ', $this->column('tickets.manual_sla', 'take_sla')->noteExport($case));
        $this->assertSame('เป้า 240 ชม.', $this->column('tickets.manual_sla', 'close_sla')->noteExport($case));
    }

    public function test_the_excel_sheet_has_the_four_target_columns_beside_their_deadlines(): void
    {
        $case = $this->closedHighCase();
        $keys = array_map(fn (ReportColumn $c) => $c->key, ReportCatalogue::tabular('tickets.manual_sla')->sheetColumns());

        $after = fn (string $key) => $keys[array_search($key, $keys, true) + 1];
        $this->assertSame('take_target_minutes', $after('response_due_at'));
        $this->assertSame('close_target_hours', $after('resolve_due_at'));
        $this->assertSame('close_target_clock', $after('close_target_hours'));
        $this->assertSame('close_target_rule', $after('close_target_clock'));

        $this->assertSame(120.0, $this->column('tickets.manual_sla', 'take_target_minutes')->sheetValue($case));
        $this->assertSame(8.0, $this->column('tickets.manual_sla', 'close_target_hours')->sheetValue($case));
        $this->assertSame('เวลาทำการ', $this->column('tickets.manual_sla', 'close_target_clock')->sheetValue($case));
        $this->assertSame('ค่าเริ่มต้น', $this->column('tickets.manual_sla', 'close_target_rule')->sheetValue($case));
        $this->assertSame('เป้ารับเคส (นาที)', $this->column('tickets.manual_sla', 'take_target_minutes')->heading);
        $this->assertSame('เกณฑ์ที่ใช้', $this->column('tickets.manual_sla', 'close_target_rule')->heading);
    }

    /** The overview's one SLA verdict is the take while nobody has the case, else the close: its line names that target. */
    public function test_the_overview_rows_name_the_target_of_their_verdict(): void
    {
        $closed = $this->closedHighCase();
        $waiting = $this->closedHighCase(['status' => 'open', 'priority' => null, 'responded_at' => null, 'resolved_at' => null, 'created_at' => '2026-09-24 09:00:00']);
        $notDue = $this->closedHighCase(['status' => 'open', 'priority' => null, 'responded_at' => null, 'resolved_at' => null, 'created_at' => '2026-09-25 09:30:00']);

        $rows = collect($this->actingAs($this->reader())
            ->getJson('/api/reports/tickets/overview/rows?'.self::RANGE)->assertOk()->json('data'))->keyBy('id');

        $this->assertSame('met', $rows[$closed->id]['sla']);
        $this->assertSame(['hours' => 8, 'clock' => 'business'], $rows[$closed->id]['sla_note']);
        $this->assertSame('over_sla', $rows[$waiting->id]['sla']);
        $this->assertSame(['minutes' => 120], $rows[$waiting->id]['sla_note']);
        $this->assertNull($rows[$notDue->id]['sla']);
        $this->assertNull($rows[$notDue->id]['sla_note']);
    }

    public function test_the_overview_pdf_prints_the_target_under_the_verdict(): void
    {
        $this->closedHighCase();
        $viewer = $this->reader();
        $filters = TicketOverviewReportService::resolveFilters(['from' => '2026-09-01', 'to' => '2026-09-30']);
        $reports = app(TicketOverviewReportService::class);

        $html = view('pdf.reports.ticket-overview', [
            'summary' => $reports->summary($viewer, $filters), 'scope' => [], 'rows' => $reports->exportRows($viewer, $filters, 500),
            'truncated' => false, 'company' => CompanyProfile::get(), 'documentNo' => null, 'printedBy' => 'Tester', 'dateConfig' => DateDisplay::config(),
        ])->render();

        $this->assertMatchesRegularExpression('/ทัน SLA<div class="note">เป้า 8 ชม\. ทำการ<\/div>/u', $html);
        $this->assertStringContainsString('เป้าใต้ผล SLA คือเป้าที่ใช้วัดเคสนั้น', $html);
        $this->assertStringContainsString('ถ้าแก้เกณฑ์ SLA ภายหลัง เคสที่ปิดแล้วยังแสดงเป้าเดิม ส่วนเคสที่ยังไม่ปิดจะเปลี่ยนเป็นเป้าใหม่', $html);
        $this->assertStringNotContainsString('เคสเก่ายังวัดด้วยเป้าเดิม', $html);
    }

    public function test_the_target_line_waits_for_a_take_by_the_same_rule_as_the_verdict(): void
    {
        $waiting = new Ticket;
        $waiting->status = TicketStatus::Open;
        $taken = new Ticket;
        $taken->status = TicketStatus::Open;
        $taken->responded_at = now();
        $working = new Ticket;
        $working->status = TicketStatus::InProgress;

        $this->assertTrue(TicketMetrics::waitingToBeTaken($waiting));
        $this->assertFalse(TicketMetrics::waitingToBeTaken($taken));
        $this->assertFalse(TicketMetrics::waitingToBeTaken($working));
        // One rule for both, so the line under a verdict always names the target that verdict was measured by
        $this->assertFalse(method_exists(TicketSlaTargetText::class, 'waitingToBeTaken'));
    }

    public function test_the_overview_workbook_has_the_same_four_columns_beside_its_deadlines(): void
    {
        $case = $this->closedHighCase();
        $columns = TicketOverviewRawSheet::columns();
        $headings = array_column($columns, 'heading');

        $after = fn (string $heading) => $headings[array_search($heading, $headings, true) + 1];
        $this->assertSame('เป้ารับเคส (นาที)', $after('วันที่ครบกำหนด SLA รับเคส'));
        $this->assertSame('เป้าปิดเคส (ชม.)', $after('วันที่ครบกำหนด SLA ปิดเคส'));
        $this->assertSame('วิธีนับ', $after('เป้าปิดเคส (ชม.)'));
        $this->assertSame('เกณฑ์ที่ใช้', $after('วิธีนับ'));

        $row = array_combine($headings, (new TicketOverviewRawSheet(collect([$case])))->map($case));
        $this->assertSame(120, $row['เป้ารับเคส (นาที)']);
        $this->assertSame(8, $row['เป้าปิดเคส (ชม.)']);
        $this->assertSame('เวลาทำการ', $row['วิธีนับ']);
        $this->assertSame('ค่าเริ่มต้น', $row['เกณฑ์ที่ใช้']);
    }

    public function test_the_rule_names_the_request_or_the_priority(): void
    {
        SlaTarget::create(['scope' => SlaScope::RequestType->value, 'match_value' => 'social', 'resolve_hours' => 16, 'clock' => 'business', 'enabled' => true]);
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'high', 'resolve_hours' => 6, 'clock' => 'business', 'enabled' => true]);
        TicketSla::flush();
        $fromRequest = Ticket::factory()->create(['category' => 'software', 'status' => 'completed', 'source' => 'auto_request',
            'created_at' => '2026-09-02 10:00:00', 'responded_at' => '2026-09-02 10:30:00', 'resolved_at' => '2026-09-02 13:00:00']);
        ServiceRequest::create([
            'reference' => 'RQ-2026-0001', 'type' => 'social', 'origin' => 'direct', 'requester_name' => 'Anan',
            'title' => 'Social media', 'reason' => 'For marketing.', 'status' => 'approved', 'ticket_id' => $fromRequest->id,
        ]);
        $fromRequest = $fromRequest->fresh();
        $fromRequest->update(TicketSla::resolveStamp($fromRequest));

        $this->assertSame('คำขอใช้โซเชียลมีเดีย', $this->column('tickets.request_sla', 'close_target_rule')->sheetValue($fromRequest->fresh()));
        $this->assertSame('ความสำคัญ: สูง', $this->column('tickets.manual_sla', 'close_target_rule')->sheetValue($this->closedHighCase()));
    }
}
