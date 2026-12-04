<?php

namespace Tests\Feature;

use App\Enums\Ticket\SlaScope;
use App\Models\Employee\Employee;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\Settings\SlaTarget;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Support\TicketSla;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class TicketSlaTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Targets/window are memoized statically per process — reset between tests.
        TicketSla::flush();
        // SLA math counts working time (Mon–Fri 08:00–17:00 by default), so results
        // depend on the calendar — pin "now" to a Wednesday noon for every test.
        $this->travelTo('2026-01-14 12:00:00');
    }

    private function super(): User
    {
        return User::factory()->create([
            'role' => 'super',
            'employee_id' => Employee::create(['first_name' => 'Boss', 'last_name' => 'Test', 'status' => 'active'])->id,
        ]);
    }

    /** A case as the desk files it: both deadlines stamped from the targets in force today. */
    private function stamped(array $attributes): Ticket
    {
        $ticket = Ticket::factory()->create($attributes);
        $ticket->update(['sla_response_due_at' => TicketSla::responseDueAt($ticket), 'sla_resolve_due_at' => TicketSla::resolveDueAt($ticket)]);

        return $ticket;
    }

    public function test_sla_met_pct_uses_priority_resolution_targets(): void
    {
        $this->actingAs($this->super());

        // Critical target = 4 working hours. Closed in 1.5h → met; a ticket from
        // Tuesday closed Wednesday → missed (its business due passed Tuesday noon).
        $this->stamped([
            'priority' => 'critical', 'status' => 'completed',
            'created_at' => '2026-01-14 08:30:00', 'resolved_at' => '2026-01-14 10:00:00',
        ]);
        $this->stamped([
            'priority' => 'critical', 'status' => 'completed',
            'created_at' => '2026-01-13 08:30:00', 'resolved_at' => '2026-01-14 09:00:00',
        ]);

        $this->getJson('/api/tickets/summary')->assertOk()->assertJsonPath('sla_met_pct', 50);
    }

    public function test_summary_counts_cases_currently_past_their_sla(): void
    {
        $this->actingAs($this->super());

        // Open & untaken with the response deadline passed → breached now.
        Ticket::factory()->create(['status' => 'open', 'sla_response_due_at' => now()->subHour()]);
        // In progress with the resolution deadline still ahead → not breached.
        Ticket::factory()->create(['status' => 'in_progress', 'sla_resolve_due_at' => now()->addHour()]);
        // Already closed tickets never count, however old their deadline.
        Ticket::factory()->create(['status' => 'completed', 'sla_resolve_due_at' => now()->subDay()]);

        $this->getJson('/api/tickets/summary')->assertOk()->assertJsonPath('over_sla_now', 1);
    }

    public function test_sla_target_is_configurable_in_settings(): void
    {
        $this->actingAs($this->super());

        // Tighten critical resolution to 1h, then a 2h close should now miss. Targets are rows
        // now (sla_targets), not a JSON blob in app_settings — see SlaTargetTest.
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'critical', 'resolve_hours' => 1]);
        $this->stamped([
            'priority' => 'critical', 'status' => 'completed',
            'created_at' => '2026-01-14 08:00:00', 'resolved_at' => '2026-01-14 10:00:00',
        ]);

        $this->getJson('/api/tickets/summary')->assertOk()->assertJsonPath('sla_met_pct', 0);
    }

    /** A closed case keeps the verdict of the deadlines it ran under, so old periods hold when the targets change. */
    public function test_the_overview_judges_closed_cases_by_their_stored_deadlines(): void
    {
        $this->actingAs($this->super());

        // Ran under 4 working hours to close and 120 minutes to take: taken 08:30, closed 10:00
        Ticket::factory()->create([
            'priority' => 'critical', 'status' => 'completed',
            'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 08:30:00', 'resolved_at' => '2026-01-14 10:00:00',
            'sla_response_due_at' => '2026-01-14 10:00:00', 'sla_resolve_due_at' => '2026-01-14 12:30:00',
        ]);
        // Tightened afterwards to 1 hour to close and 15 minutes to take
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'critical', 'resolve_hours' => 1]);
        AppSetting::put(TicketSla::RESPONSE_KEY, '15');
        TicketSla::flush();

        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('sla_met_pct', 100)
            ->assertJsonPath('response_sla_met_pct', 100);
    }

    /** Like the reports: a case with no deadline on record has nothing to be measured against. */
    public function test_the_overview_leaves_out_a_closed_case_with_no_deadline_on_record(): void
    {
        $this->actingAs($this->super());

        Ticket::factory()->create([
            'priority' => 'critical', 'status' => 'completed',
            'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 08:30:00', 'resolved_at' => '2026-01-14 10:00:00',
        ]);

        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('sla_met_pct', null)
            ->assertJsonPath('response_sla_met_pct', null);
    }

    public function test_response_sla_met_pct_uses_business_time(): void
    {
        $this->actingAs($this->super());

        // Medium response target = 120 working minutes.
        // Filed Friday 16:30, taken Monday 08:03 → only 33 working minutes → met.
        $this->stamped([
            'status' => 'in_progress',
            'created_at' => '2026-01-09 16:30:00', 'responded_at' => '2026-01-12 08:03:00',
        ]);
        // Filed Wednesday 08:00, taken 11:00 → 180 working minutes → missed.
        $this->stamped([
            'status' => 'in_progress',
            'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 11:00:00',
        ]);
        // Still open (never responded) — not counted in this metric.
        Ticket::factory()->create(['status' => 'open', 'created_at' => '2026-01-12 08:00:00']);

        $this->getJson('/api/tickets/summary')->assertOk()->assertJsonPath('response_sla_met_pct', 50);
    }

    public function test_response_sla_is_null_without_responses(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->create(['status' => 'open', 'created_at' => '2026-01-14 08:00:00']);

        // The configured target rides along so the dashboard card can show it.
        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('response_sla_met_pct', null)
            ->assertJsonPath('response_target_minutes', 120);
    }

    public function test_avg_response_minutes_is_computed(): void
    {
        $this->actingAs($this->super());

        Ticket::factory()->create(['created_at' => now()->subMinutes(100), 'responded_at' => now()->subMinutes(70)]); // 30m
        Ticket::factory()->create(['created_at' => now()->subMinutes(100), 'responded_at' => now()->subMinutes(10)]); // 90m
        // Previous window (responded 40 days ago): avg 90m → this window is 30m faster.
        Ticket::factory()->create(['created_at' => now()->subDays(40)->subMinutes(90), 'responded_at' => now()->subDays(40)]);

        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('avg_response_minutes', 60)
            ->assertJsonPath('avg_response_delta_minutes', -30);
    }

    public function test_summary_accepts_a_custom_date_range(): void
    {
        $this->actingAs($this->super());
        // Inside the custom window (Jan 5–9) vs outside it (Jan 12).
        Ticket::factory()->create(['created_at' => '2026-01-07 10:00:00']);
        Ticket::factory()->create(['created_at' => '2026-01-12 10:00:00']);

        $this->getJson('/api/tickets/summary?from=2026-01-05&to=2026-01-09')->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('range_days', 5);

        // An inverted pair is rejected, and both ends are required together.
        $this->getJson('/api/tickets/summary?from=2026-01-09&to=2026-01-05')->assertStatus(422);
        $this->getJson('/api/tickets/summary?from=2026-01-05')->assertStatus(422);
    }

    public function test_summary_over_a_long_custom_range_has_no_earlier_data_to_compare(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->create(['created_at' => '2025-03-02 10:00:00']);
        Ticket::factory()->create(['created_at' => '2026-01-12 10:00:00']);
        Ticket::factory()->create([
            'status' => 'completed', 'created_at' => '2025-06-02 09:00:00',
            'resolved_at' => '2025-06-02 10:00:00', 'sla_resolve_due_at' => '2025-06-02 12:00:00',
        ]);

        $this->getJson('/api/tickets/summary?from=2025-03-02&to=2026-01-14')->assertOk()
            ->assertJsonPath('created', 3)
            ->assertJsonPath('created_delta_count', 3)
            ->assertJsonPath('resolved_delta_count', 1)
            ->assertJsonPath('period_sla.from', '2025-03-02')
            ->assertJsonPath('period_sla.to', '2026-01-14')
            ->assertJsonPath('period_sla.rate', 100)
            ->assertJsonPath('period_sla.delta_pts', null);
    }

    public function test_days_all_is_no_longer_a_window_and_falls_back_to_thirty_days(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->create(['created_at' => '2025-03-02 10:00:00']);
        Ticket::factory()->create(['created_at' => '2026-01-12 10:00:00']);

        $this->getJson('/api/tickets/summary?days=all')->assertOk()
            ->assertJsonPath('range_days', 30)
            ->assertJsonPath('created', 1);
    }

    public function test_metrics_are_null_without_data(): void
    {
        $this->actingAs($this->super());

        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('sla_met_pct', null)
            ->assertJsonPath('avg_response_minutes', null)
            ->assertJsonPath('over_sla_oldest_days', null)
            ->assertJsonPath('period_sla.rate', null)
            ->assertJsonPath('period_sla.delta_pts', null)
            ->assertJsonCount(6, 'flow');
    }

    /** The stored deadlines already carry each case's target, so no request type is looked up, per case or at all. */
    public function test_summary_looks_up_no_request_types(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->count(5)->create([
            'status' => 'completed', 'created_at' => '2026-01-12 09:00:00', 'resolved_at' => '2026-01-13 09:00:00',
        ]);

        DB::enableQueryLog();
        $this->getJson('/api/tickets/summary')->assertOk();
        $lookups = collect(DB::getQueryLog())->filter(fn (array $q) => str_contains($q['query'], 'service_requests'));

        $this->assertCount(0, $lookups);
    }

    public function test_period_sla_counts_like_the_overview_report_and_splits_by_source(): void
    {
        $this->actingAs($this->super());
        $closed = fn (string $source, string $created, string $resolved, string $due) => Ticket::factory()->create([
            'source' => $source, 'status' => 'completed',
            'created_at' => $created, 'resolved_at' => $resolved, 'sla_resolve_due_at' => $due,
        ]);

        // This window (Dec 15 – Jan 14): requests 1 of 2 on time, manual 1 of 1.
        $closed('auto_request', '2026-01-05 09:00:00', '2026-01-06 09:00:00', '2026-01-07 09:00:00');
        $closed('auto_request', '2026-01-05 09:00:00', '2026-01-09 09:00:00', '2026-01-07 09:00:00');
        $closed('manual', '2026-01-08 09:00:00', '2026-01-08 10:00:00', '2026-01-08 12:00:00');
        // The window before: one late close.
        $closed('manual', '2025-12-01 09:00:00', '2025-12-05 09:00:00', '2025-12-02 09:00:00');

        $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('period_sla.from', '2025-12-15')
            ->assertJsonPath('period_sla.to', '2026-01-14')
            ->assertJsonPath('period_sla.goal', TicketSla::goalPercent())
            ->assertJsonPath('period_sla.met', 2)
            ->assertJsonPath('period_sla.measured', 3)
            ->assertJsonPath('period_sla.rate', 66.7)
            ->assertJsonPath('period_sla.delta_pts', 66.7)
            ->assertJsonPath('period_sla.request_rate', 50)
            ->assertJsonPath('period_sla.manual_rate', 100);
    }

    public function test_summary_reports_the_oldest_past_sla_case_and_the_flow_slices(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->create(['status' => 'open', 'created_at' => now()->subDays(10), 'sla_response_due_at' => now()->subDays(9)]);
        Ticket::factory()->create(['status' => 'open', 'created_at' => now()->subDays(3), 'sla_response_due_at' => now()->subDays(2)]);
        // Old but still inside its deadline: not the oldest past-SLA case.
        Ticket::factory()->create(['status' => 'in_progress', 'created_at' => now()->subDays(20), 'sla_resolve_due_at' => now()->addDay()]);
        Ticket::factory()->create(['status' => 'completed', 'created_at' => now()->subDays(28), 'resolved_at' => now()->subHour()]);

        $body = $this->getJson('/api/tickets/summary')->assertOk()
            ->assertJsonPath('over_sla_oldest_days', 10)
            ->assertJsonCount(6, 'flow')
            ->json();

        $this->assertSame($body['created'], array_sum(array_column($body['flow'], 'opened')));
        $this->assertSame($body['resolved'], array_sum(array_column($body['flow'], 'closed')));
        $this->assertSame(1, $body['flow'][0]['opened']);
        $this->assertSame(1, $body['flow'][5]['closed']);
    }

    public function test_settings_expose_and_persist_sla_targets(): void
    {
        $this->actingAs($this->super());

        $this->getJson('/api/settings')->assertOk()->assertJsonPath('data.ticket_sla.critical.resolve', 4);

        $this->putJson('/api/settings/sla', ['ticket_sla' => [
            'critical' => ['response' => 10, 'resolve' => 2],
            'high' => ['response' => 30, 'resolve' => 8],
            'medium' => ['response' => 120, 'resolve' => 24],
            'low' => ['response' => 240, 'resolve' => 72],
        ]])->assertOk()->assertJsonPath('data.ticket_sla.critical.resolve', 2);
    }

    // ---- Per-ticket SLA clocks (TicketSla::forTicket) ----

    public function test_open_ticket_runs_against_the_response_clock(): void
    {
        // No priority yet → medium response target (120m). 10m in → on track, ~8%.
        $sla = TicketSla::forTicket(Ticket::factory()->make(['status' => 'open', 'created_at' => now()->subMinutes(10)]));

        $this->assertSame('on_track', $sla['state']);
        $this->assertSame(8, $sla['pct_elapsed']);

        // 110m in (92%) → at risk; 130m in → response target blown.
        $atRisk = TicketSla::forTicket(Ticket::factory()->make(['status' => 'open', 'created_at' => now()->subMinutes(110)]));
        $this->assertSame('near_due', $atRisk['state']);

        $breached = TicketSla::forTicket(Ticket::factory()->make(['status' => 'open', 'created_at' => now()->subMinutes(130)]));
        $this->assertSame('over_sla', $breached['state']);
    }

    public function test_in_progress_ticket_runs_against_the_resolution_clock(): void
    {
        // Critical resolve target = 4h counted from the moment the case was taken, so it is
        // responded_at that moves the clock here, not the filing time. 1h in (25%) → on track
        // even though the response target has long passed — response was already given.
        $base = ['status' => 'in_progress', 'priority' => 'critical', 'created_at' => '2026-01-13 08:00:00'];
        $sla = TicketSla::forTicket(Ticket::factory()->make([...$base, 'responded_at' => now()->subHour()]));
        $this->assertSame('on_track', $sla['state']);

        $atRisk = TicketSla::forTicket(Ticket::factory()->make([...$base, 'responded_at' => now()->subMinutes(200)]));
        $this->assertSame('near_due', $atRisk['state']);

        // Taken Tuesday 16:00: 1 working hour Tuesday + 3 Wednesday → due 11:00, now past it.
        $breached = TicketSla::forTicket(Ticket::factory()->make([...$base, 'responded_at' => '2026-01-13 16:00:00']));
        $this->assertSame('over_sla', $breached['state']);
    }

    public function test_completed_ticket_reports_the_final_verdict(): void
    {
        // Critical filed 08:00 Wednesday → business due 12:00 the same day.
        $dues = ['sla_response_due_at' => '2026-01-14 10:00:00', 'sla_resolve_due_at' => '2026-01-14 12:00:00'];
        $met = TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'completed', 'priority' => 'critical',
            'created_at' => '2026-01-14 08:00:00', 'resolved_at' => '2026-01-14 10:00:00', ...$dues,
        ]));
        $this->assertSame('met', $met['state']);
        $this->assertSame(100, $met['pct_elapsed']);

        $missed = TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'completed', 'priority' => 'critical',
            'created_at' => '2026-01-14 08:00:00', 'resolved_at' => '2026-01-14 13:00:00', ...$dues,
        ]));
        $this->assertSame('missed', $missed['state']);
    }

    /** The list badge, the drawer and the monitor read a closed case the way the reports do. */
    public function test_a_closed_case_keeps_its_verdict_and_deadlines_when_the_targets_change(): void
    {
        $ticket = Ticket::factory()->make([
            'status' => 'completed', 'priority' => 'critical',
            'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 08:30:00', 'resolved_at' => '2026-01-14 10:00:00',
            'sla_response_due_at' => '2026-01-14 10:00:00', 'sla_resolve_due_at' => '2026-01-14 12:30:00',
        ]);
        SlaTarget::create(['scope' => SlaScope::Priority->value, 'match_value' => 'critical', 'resolve_hours' => 1]);
        AppSetting::put(TicketSla::RESPONSE_KEY, '15');
        TicketSla::flush();

        $sla = TicketSla::forTicket($ticket);
        $this->assertSame('met', $sla['state']);
        $this->assertSame(Carbon::parse('2026-01-14 12:30:00')->toIso8601String(), $sla['resolve_due_at']);
        $this->assertSame(Carbon::parse('2026-01-14 10:00:00')->toIso8601String(), $sla['response_due_at']);

        // No deadline on record: nothing to judge, as in the reports
        $this->assertNull(TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'completed', 'priority' => 'critical',
            'created_at' => '2026-01-14 08:00:00', 'resolved_at' => '2026-01-14 10:00:00',
        ])));
    }

    public function test_canceled_ticket_has_no_sla(): void
    {
        $this->assertNull(TicketSla::forTicket(Ticket::factory()->make(['status' => 'canceled', 'created_at' => now()->subHour()])));
    }

    public function test_ticket_list_includes_the_sla_snapshot(): void
    {
        $this->actingAs($this->super());
        Ticket::factory()->create(['status' => 'open', 'created_at' => now()->subMinutes(10)]);

        $this->getJson('/api/tickets')->assertOk()
            ->assertJsonPath('data.0.sla.state', 'on_track')
            ->assertJsonPath('data.0.sla.response_due_at', fn ($v) => is_string($v) && $v !== '');
    }

    // ---- Business-hours clock (Mon–Fri 08:00–17:00 by default) ----

    public function test_target_spills_into_the_next_working_day(): void
    {
        // Response = 120m (system-wide), filed Friday 16:50: 10m left Friday, 110m Monday.
        $sla = TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'open', 'priority' => 'critical', 'created_at' => '2026-01-16 16:50:00',
        ]));

        $this->assertStringStartsWith('2026-01-19T09:50:00', $sla['response_due_at']);
    }

    public function test_response_target_is_a_single_configurable_value(): void
    {
        // Tighten the system-wide first-response target to 15 minutes.
        AppSetting::put(TicketSla::RESPONSE_KEY, '15');
        TicketSla::flush();

        $sla = TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'open', 'priority' => 'critical', 'created_at' => '2026-01-16 16:50:00',
        ]));

        // 10m left Friday, 5m Monday.
        $this->assertStringStartsWith('2026-01-19T08:05:00', $sla['response_due_at']);
    }

    public function test_weekend_ticket_starts_its_clock_monday_morning(): void
    {
        // Filed Saturday: no working time has elapsed yet — clock opens Monday 08:00.
        $this->travelTo('2026-01-17 12:00:00'); // Saturday noon
        $sla = TicketSla::forTicket(Ticket::factory()->make(['status' => 'open', 'created_at' => '2026-01-17 10:00:00']));

        $this->assertSame('on_track', $sla['state']);
        $this->assertSame(0, $sla['pct_elapsed']);
        // Medium response = 120m → due Monday 10:00.
        $this->assertStringStartsWith('2026-01-19T10:00:00', $sla['response_due_at']);
    }

    public function test_working_window_is_configurable(): void
    {
        // Extend the window to Mon–Sat 08:00–20:00: the Friday-16:50 ticket's
        // 120m response target now fits the same evening.
        AppSetting::put(TicketSla::HOURS_KEY, json_encode(['days' => [1, 2, 3, 4, 5, 6], 'start' => '08:00', 'end' => '20:00']));
        TicketSla::flush();

        $sla = TicketSla::forTicket(Ticket::factory()->make([
            'status' => 'open', 'priority' => 'critical', 'created_at' => '2026-01-16 16:50:00',
        ]));

        $this->assertStringStartsWith('2026-01-16T18:50:00', $sla['response_due_at']);
    }

    public function test_lunch_break_is_not_counted(): void
    {
        // Default break 12:00–13:00: an hour spanning lunch costs no business time.
        $this->assertSame(120, TicketSla::businessMinutesBetween(
            Carbon::parse('2026-01-14 11:00:00'),
            Carbon::parse('2026-01-14 14:00:00'),
        ));

        // 60 working minutes from 11:30 lands at 13:30 — the due jumps the break.
        $this->assertSame(
            '2026-01-14 13:30:00',
            TicketSla::addBusinessMinutes(Carbon::parse('2026-01-14 11:30:00'), 60)->toDateTimeString(),
        );
    }

    public function test_ticket_filed_during_lunch_starts_after_the_break(): void
    {
        $this->assertSame(
            '2026-01-14 13:15:00',
            TicketSla::addBusinessMinutes(Carbon::parse('2026-01-14 12:30:00'), 15)->toDateTimeString(),
        );
    }

    public function test_break_can_be_cleared_and_survives_bad_values(): void
    {
        // Explicit nulls = no break (the default lunch hour must NOT sneak back).
        AppSetting::put(TicketSla::HOURS_KEY, json_encode([
            'days' => [1, 2, 3, 4, 5], 'start' => '08:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null,
        ]));
        TicketSla::flush();
        $this->assertNull(TicketSla::hours()['break_start']);

        // A break outside the window is dropped, not applied.
        AppSetting::put(TicketSla::HOURS_KEY, json_encode([
            'days' => [1, 2, 3, 4, 5], 'start' => '08:00', 'end' => '17:00', 'break_start' => '18:00', 'break_end' => '19:00',
        ]));
        TicketSla::flush();
        $this->assertNull(TicketSla::hours()['break_start']);
    }

    public function test_unusable_saved_window_falls_back_to_the_defaults(): void
    {
        AppSetting::put(TicketSla::HOURS_KEY, json_encode(['days' => [], 'start' => '17:00', 'end' => '08:00']));
        TicketSla::flush();

        $this->assertSame(TicketSla::hoursDefaults(), TicketSla::hours());
    }

    // ---- Persisted SLA deadlines (SQL sort/filter) ----

    public function test_create_persists_both_sla_deadlines(): void
    {
        $this->actingAs($this->super());
        $id = $this->postJson('/api/tickets', [
            'subject' => 'VPN drops every few minutes',
            'description' => 'Started this morning, affects the whole team.',
            'category' => 'network',
            'callback_phone' => '081 111 2222',
        ])->assertCreated()->json('data.id');

        $ticket = Ticket::find($id);
        // Parity: the stored columns must equal the live business-time computation.
        $this->assertSame(TicketSla::responseDueAt($ticket)->toDateTimeString(), $ticket->sla_response_due_at->toDateTimeString());
        $this->assertSame(TicketSla::resolveDueAt($ticket)->toDateTimeString(), $ticket->sla_resolve_due_at->toDateTimeString());
    }

    public function test_take_repins_the_resolution_deadline_to_the_chosen_priority(): void
    {
        $staff = $this->super();
        $this->actingAs($staff);
        // Created 08:00 with no priority → resolve due runs on medium (24 wh).
        $ticket = Ticket::factory()->create(['created_at' => '2026-01-14 08:00:00', 'status' => 'open']);

        $this->postJson("/api/tickets/{$ticket->id}/take", ['priority' => 'critical'])->assertOk();

        // Taken at the frozen "now" (Wednesday 12:00, the start of the lunch break): critical
        // = 4 working hours from there → 13:00–17:00 the same day.
        $this->assertSame('2026-01-14 17:00:00', $ticket->fresh()->sla_resolve_due_at->toDateTimeString());
    }

    public function test_the_resolution_clock_starts_when_the_case_is_taken_not_when_it_was_filed(): void
    {
        $staff = $this->super();
        $this->actingAs($staff);

        // The scenario the desk works to: filed 08:00, answered within the 120-minute
        // response target, taken at 10:00 with a 4-hour resolution target. The four hours
        // are IT's working time on the case, so they run 10:00–12:00 and 13:00–15:00 —
        // the two hours the case spent waiting in the queue are the response clock's
        // business, and charging them twice would eat half the repair window before
        // anybody had opened the case.
        $ticket = Ticket::factory()->create(['created_at' => '2026-01-14 08:00:00', 'status' => 'open']);
        $this->assertSame('2026-01-14 10:00:00', TicketSla::responseDueAt($ticket)->toDateTimeString());

        $this->travelTo('2026-01-14 10:00:00');
        $this->postJson("/api/tickets/{$ticket->id}/take", ['priority' => 'critical'])->assertOk();

        $ticket = $ticket->fresh();
        $this->assertSame('2026-01-14 10:00:00', $ticket->responded_at->toDateTimeString());
        $this->assertSame('2026-01-14 15:00:00', $ticket->sla_resolve_due_at->toDateTimeString());
        // The stored column and the live calculation are the same deadline, or the list
        // would sort by one number while the detail page showed another.
        $this->assertSame('2026-01-14 15:00:00', TicketSla::resolveDueAt($ticket)->toDateTimeString());
    }

    public function test_an_untaken_case_still_shows_a_provisional_deadline_from_its_filing_time(): void
    {
        // Nobody has taken it, so there is no start yet — the filing time stands in, which
        // keeps the queue sortable by urgency instead of leaving the column empty.
        $ticket = Ticket::factory()->create([
            'created_at' => '2026-01-14 08:00:00', 'status' => 'open', 'priority' => 'critical',
        ]);

        $this->assertNull($ticket->responded_at);
        $this->assertSame('2026-01-14 12:00:00', TicketSla::resolveDueAt($ticket)->toDateTimeString());
    }

    public function test_saving_sla_settings_recomputes_active_deadlines(): void
    {
        $this->actingAs($this->super());
        $ticket = Ticket::factory()->create(['created_at' => '2026-01-14 08:00:00', 'status' => 'open']);
        $ticket->update(['sla_response_due_at' => TicketSla::responseDueAt($ticket)]);

        $this->putJson('/api/settings/sla', [
            'ticket_sla' => TicketSla::defaults(),
            'ticket_sla_response' => 30,
        ])->assertOk();

        // 30m from 08:00 → 08:30 under the new target.
        $this->assertSame('2026-01-14 08:30:00', $ticket->fresh()->sla_response_due_at->toDateTimeString());
    }

    /** Taking a case is over once it happens: a later target change moves its close deadline, never its take deadline. */
    public function test_saving_sla_settings_leaves_the_take_deadline_of_a_taken_case(): void
    {
        $this->actingAs($this->super());
        $taken = $this->stamped([
            'status' => 'in_progress', 'priority' => 'medium',
            'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 09:30:00',
        ]);
        $taken->update(['sla_response_alert_level' => 'warning']);
        $waiting = $this->stamped(['status' => 'open', 'created_at' => '2026-01-14 08:00:00']);
        $resolveBefore = $taken->sla_resolve_due_at->toDateTimeString();

        $this->putJson('/api/settings/sla', [
            'ticket_sla' => ['medium' => ['resolve' => 4]] + TicketSla::defaults(),
            'ticket_sla_response' => 30,
        ])->assertOk();

        $taken = $taken->fresh();
        // Taken at 09:30 against 10:00: still in time, and its alert stage is kept
        $this->assertSame('2026-01-14 10:00:00', $taken->sla_response_due_at->toDateTimeString());
        $this->assertSame('warning', $taken->sla_response_alert_level);
        // The close deadline still follows the new 4 working hours from the take, across the lunch break
        $this->assertNotSame($resolveBefore, $taken->sla_resolve_due_at->toDateTimeString());
        $this->assertSame('2026-01-14 14:30:00', $taken->sla_resolve_due_at->toDateTimeString());
        // A case nobody has taken yet moves to the new 30 minutes
        $this->assertSame('2026-01-14 08:30:00', $waiting->fresh()->sla_response_due_at->toDateTimeString());
    }

    public function test_list_sorts_and_filters_by_sla_urgency(): void
    {
        $this->actingAs($this->super());
        // Breached: waiting since Tuesday morning (response due Tue 10:00 << now).
        $breached = Ticket::factory()->create(['status' => 'open', 'created_at' => '2026-01-13 08:00:00']);
        // On track: filed at 11:00 today (response due 14:00 > now).
        $fresh = Ticket::factory()->create(['status' => 'open', 'created_at' => '2026-01-14 11:00:00']);
        foreach ([$breached, $fresh] as $t) {
            $t->update(['sla_response_due_at' => TicketSla::responseDueAt($t), 'sla_resolve_due_at' => TicketSla::resolveDueAt($t)]);
        }

        // Most-urgent first: the breached ticket leads even though it's older.
        $this->getJson('/api/tickets?sort=sla_due')->assertOk()->assertJsonPath('data.0.id', $breached->id);

        // The over-SLA filter returns only the overdue one.
        $this->getJson('/api/tickets?sla=over_sla')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $breached->id);
    }

    public function test_sla_endpoint_persists_the_working_window(): void
    {
        $this->actingAs($this->super());

        $this->putJson('/api/settings/sla', [
            'ticket_sla' => TicketSla::defaults(),
            'ticket_sla_hours' => ['days' => [1, 2, 3, 4, 5, 6], 'start' => '07:30', 'end' => '20:00'],
        ])->assertOk()
            ->assertJsonPath('data.ticket_sla_hours.end', '20:00')
            ->assertJsonPath('data.ticket_sla_hours.days.5', 6);

        // Rejects an inverted window.
        $this->putJson('/api/settings/sla', [
            'ticket_sla' => TicketSla::defaults(),
            'ticket_sla_hours' => ['days' => [1], 'start' => '17:00', 'end' => '08:00'],
        ])->assertStatus(422)->assertJsonValidationErrors(['ticket_sla_hours.end']);
    }

    public function test_granted_user_can_update_sla(): void
    {
        $user = User::factory()->create(['role' => 'admin']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'settings.sla', 'allowed' => true]);

        $this->actingAs($user)
            ->putJson('/api/settings/sla', ['ticket_sla' => ['critical' => ['response' => 15, 'resolve' => 4]]])
            ->assertOk();
    }
}
