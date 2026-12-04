<?php

// Recomputes the stored SLA deadlines of open tickets after SLA targets or holidays change.

namespace App\Services\Ticket;

use App\Enums\Ticket\TicketStatus;
use App\Models\Ticket\Ticket;
use App\Support\TicketSla;
use Carbon\CarbonInterface;

class TicketDeadlineService
{
    /**
     * Stored deadlines of open tickets, and the targets they were counted from, follow the current
     * rules; closed history stays frozen. A taken case keeps its take deadline and target, since the take
     * already happened and its verdict is final. Returns the tickets whose deadlines moved.
     */
    public function recomputeOpen(): int
    {
        $moved = 0;

        Ticket::query()->with('serviceRequest')->whereIn('status', TicketStatus::liveValues())->chunkById(200, function ($tickets) use (&$moved) {
            foreach ($tickets as $ticket) {
                // Compute before timestamps=false, which also drops the created_at cast
                $stamps = ['sla_resolve' => TicketSla::resolveStamp($ticket)];
                if ($ticket->responded_at === null) {
                    $stamps['sla_response'] = TicketSla::responseStamp($ticket);
                }
                $changes = [];
                $dueMoved = false;
                foreach ($stamps as $clock => $stamp) {
                    // A moved deadline re-evaluates its own alert stage
                    if ($ticket->{"{$clock}_due_at"}?->timestamp !== $stamp["{$clock}_due_at"]->timestamp) {
                        $changes["{$clock}_alert_level"] = null;
                        $dueMoved = true;
                    }
                    foreach ($stamp as $column => $value) {
                        $same = $value instanceof CarbonInterface
                            ? $ticket->{$column}?->timestamp === $value->timestamp
                            : $ticket->{$column} === $value;
                        if (! $same) {
                            $changes[$column] = $value;
                        }
                    }
                }
                if ($changes === []) {
                    continue;
                }
                $ticket->timestamps = false; // a recompute is not an edit, keep updated_at
                $ticket->forceFill($changes)->saveQuietly();
                $moved += $dueMoved ? 1 : 0;
            }
        });

        return $moved;
    }
}
