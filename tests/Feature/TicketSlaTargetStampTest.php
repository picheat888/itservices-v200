<?php

namespace Tests\Feature;

use App\Enums\Ticket\SlaScope;
use App\Enums\Ticket\TicketPriority;
use App\Enums\Ticket\TicketStatus;
use App\Models\Employee\Employee;
use App\Models\Request\ServiceRequest;
use App\Models\Settings\SlaTarget;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Services\Ticket\TicketDeadlineService;
use App\Support\TicketSla;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Each case keeps the targets its deadlines were counted from: the minutes to take it, and the hours,
 * clock and rule to close it. They are written with the deadlines, so a closed case later shows the
 * target it was measured by, not today's.
 */
class TicketSlaTargetStampTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        TicketSla::flush();
        $this->travelTo('2026-01-14 12:00:00');
    }

    private function staff(): User
    {
        $employee = Employee::create(['first_name' => 'Tech', 'last_name' => 'Desk', 'status' => 'active']);

        return User::factory()->create(['role' => 'super', 'employee_id' => $employee->id]);
    }

    private function rule(SlaScope $scope, string $value, int $hours, string $clock = 'business'): void
    {
        SlaTarget::create(['scope' => $scope->value, 'match_value' => $value, 'resolve_hours' => $hours, 'clock' => $clock, 'enabled' => true]);
        TicketSla::flush();
    }

    /** @param  array<string, mixed>  $attributes */
    private function stamped(array $attributes): Ticket
    {
        $ticket = Ticket::factory()->create($attributes);
        $ticket->update([...TicketSla::responseStamp($ticket), ...TicketSla::resolveStamp($ticket)]);

        return $ticket->fresh();
    }

    /** @return array{0: ?int, 1: ?int, 2: ?string, 3: ?string, 4: ?string} */
    private function targets(Ticket $ticket): array
    {
        $ticket = $ticket->fresh();

        return [$ticket->sla_response_minutes, $ticket->sla_resolve_hours, $ticket->sla_resolve_clock, $ticket->sla_resolve_rule, $ticket->sla_resolve_rule_value];
    }

    public function test_a_new_case_stores_the_take_target_and_the_provisional_close_target(): void
    {
        $this->actingAs($this->staff());
        $id = $this->postJson('/api/tickets', [
            'subject' => 'Printer on floor 2 is jammed',
            'description' => 'Nothing comes out.',
            'category' => 'hardware',
            'callback_phone' => '081 111 2222',
        ])->assertCreated()->json('data.id');

        // 120 minutes to take; 24 working hours (medium) until somebody sets a priority
        $this->assertSame([120, 24, 'business', null, null], $this->targets(Ticket::find($id)));
    }

    public function test_taking_a_case_stores_the_target_of_the_chosen_priority(): void
    {
        $this->rule(SlaScope::Priority, 'critical', 3);
        $this->actingAs($this->staff());
        $ticket = $this->stamped(['created_at' => '2026-01-14 08:00:00', 'status' => 'open']);

        $this->postJson("/api/tickets/{$ticket->id}/take", ['priority' => 'critical'])->assertOk();

        $this->assertSame([120, 3, 'business', 'priority', 'critical'], $this->targets($ticket));
    }

    public function test_a_case_from_a_request_stores_the_request_type_rule(): void
    {
        $this->rule(SlaScope::RequestType, 'mobile', 72, 'calendar');
        $this->actingAs($staff = $this->staff());
        $ticket = $this->stamped(['created_at' => '2026-01-14 08:00:00', 'status' => 'open', 'category' => 'hardware']);
        ServiceRequest::create([
            'reference' => 'RQ-2026-0001', 'type' => 'mobile', 'origin' => 'direct', 'user_id' => $staff->id,
            'requester_name' => 'Somebody', 'title' => 'A phone', 'reason' => 'The old one broke.', 'ticket_id' => $ticket->id,
        ]);

        // A case from a request takes no priority: its type picks the target
        $this->postJson("/api/tickets/{$ticket->id}/take", [])->assertOk();

        $this->assertSame([120, 72, 'calendar', 'request_type', 'mobile'], $this->targets($ticket));
    }

    public function test_classifying_the_work_stores_the_repair_rule(): void
    {
        $this->rule(SlaScope::WorkClass, TicketSla::workClassKey('hardware', 'repair_vendor'), 360, 'calendar');
        $staff = $this->staff();
        $ticket = $this->stamped(['category' => 'hardware', 'priority' => TicketPriority::High, 'responded_at' => '2026-01-14 09:00:00']);
        $ticket->update(['assignee_id' => $staff->id, 'status' => TicketStatus::InProgress]);

        $this->actingAs($staff)->postJson("/api/tickets/{$ticket->id}/updates", [
            'work_class' => 'repair_vendor',
            'body' => 'The main cable is cut; the contractor has to lay a new one.',
        ])->assertCreated();

        $this->assertSame([120, 360, 'calendar', 'work_class', 'hardware:repair_vendor'], $this->targets($ticket));
    }

    /** A settings change re-stamps the targets of open cases, keeps a taken case's take target, and leaves closed cases alone. */
    public function test_saving_settings_restamps_open_cases_only(): void
    {
        $this->actingAs($this->staff());
        $closed = $this->stamped([
            'status' => 'completed', 'priority' => 'high',
            'created_at' => '2026-01-13 08:00:00', 'responded_at' => '2026-01-13 08:30:00', 'resolved_at' => '2026-01-13 11:00:00',
        ]);
        $working = $this->stamped(['status' => 'in_progress', 'priority' => 'high', 'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 08:30:00']);
        $waiting = $this->stamped(['status' => 'open', 'created_at' => '2026-01-14 08:00:00']);

        $this->putJson('/api/settings/sla', [
            'ticket_sla' => ['high' => ['resolve' => 4]] + TicketSla::defaults(),
            'ticket_sla_response' => 30,
        ])->assertOk();

        $this->assertSame([120, 8, 'business', null, null], $this->targets($closed));
        $this->assertSame([120, 4, 'business', 'priority', 'high'], $this->targets($working));
        // No priority yet, so no rule: the medium default
        $this->assertSame([30, 24, 'business', null, null], $this->targets($waiting));
    }

    /** What the migration does for tickets from before: open ones get today's targets, a closed one's past target stays unknown. */
    public function test_the_backfill_stamps_open_cases_and_leaves_closed_ones_empty(): void
    {
        $open = Ticket::factory()->create(['status' => 'open', 'created_at' => '2026-01-14 08:00:00']);
        $closed = Ticket::factory()->create([
            'status' => 'completed', 'priority' => 'high',
            'created_at' => '2026-01-13 08:00:00', 'responded_at' => '2026-01-13 08:30:00', 'resolved_at' => '2026-01-13 11:00:00',
        ]);

        app(TicketDeadlineService::class)->recomputeOpen();

        $this->assertSame([120, 24, 'business', null, null], $this->targets($open));
        $this->assertSame([null, null, null, null, null], $this->targets($closed));
    }

    /** An open case's Target row follows the rules its running clock counts against. */
    public function test_an_open_case_shows_todays_target(): void
    {
        $this->actingAs($this->staff());
        $working = $this->stamped(['status' => 'in_progress', 'priority' => 'high', 'created_at' => '2026-01-14 08:00:00', 'responded_at' => '2026-01-14 08:30:00']);
        $this->rule(SlaScope::Priority, 'high', 4);

        $this->getJson("/api/tickets/{$working->id}")->assertOk()
            ->assertJsonPath('data.sla_target.hours', 4)
            ->assertJsonPath('data.sla_target.scope', 'priority');
    }

    /** The drawer's Target and Rule rows read what the case was measured by. */
    public function test_a_closed_case_shows_the_target_it_was_measured_by(): void
    {
        $this->actingAs($this->staff());
        $closed = $this->stamped([
            'status' => 'completed', 'priority' => 'high',
            'created_at' => '2026-01-13 08:00:00', 'responded_at' => '2026-01-13 08:30:00', 'resolved_at' => '2026-01-13 11:00:00',
        ]);
        $this->rule(SlaScope::Priority, 'high', 4);

        $this->getJson("/api/tickets/{$closed->id}")->assertOk()
            ->assertJsonPath('data.sla_target.hours', 8)
            ->assertJsonPath('data.sla_target.scope', null)
            ->assertJsonPath('data.sla_target.clock', 'business');
    }
}
