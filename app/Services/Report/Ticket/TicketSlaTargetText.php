<?php

// The targets a case was measured by, as the report files word them in Thai and as the page reads them typed.

namespace App\Services\Report\Ticket;

use App\Enums\Request\RequestType;
use App\Enums\Ticket\SlaScope;
use App\Enums\Ticket\TicketSlaClock;
use App\Enums\Ticket\TicketStatus;
use App\Models\Ticket\Ticket;
use App\Services\Report\TicketLabels;
use App\Support\TicketSla;

final class TicketSlaTargetText
{
    /**
     * The take target for the page; null when the case stores none.
     *
     * @return array{minutes: int}|null
     */
    public static function takeValue(Ticket $ticket): ?array
    {
        return $ticket->sla_response_minutes === null ? null : ['minutes' => $ticket->sla_response_minutes];
    }

    /**
     * The close target for the page; null when the case stores none.
     *
     * @return array{hours: int, clock: string}|null
     */
    public static function closeValue(Ticket $ticket): ?array
    {
        $target = TicketSla::storedTarget($ticket);

        return $target === null ? null : ['hours' => $target['hours'], 'clock' => $target['clock']->value];
    }

    /**
     * The target behind a single SLA verdict (TicketMetrics::slaState): the take while nobody has the
     * case, else the close, for the page.
     *
     * @return array{minutes: int}|array{hours: int, clock: string}|null
     */
    public static function activeValue(Ticket $ticket): ?array
    {
        return self::waitingToBeTaken($ticket) ? self::takeValue($ticket) : self::closeValue($ticket);
    }

    /** The same target as activeValue(), in the files' Thai. */
    public static function active(Ticket $ticket): ?string
    {
        return self::waitingToBeTaken($ticket) ? self::take($ticket) : self::close($ticket);
    }

    private static function waitingToBeTaken(Ticket $ticket): bool
    {
        return $ticket->status === TicketStatus::Open && $ticket->responded_at === null;
    }

    /** "เป้า 2 ชม. ทำการ", or "เป้า 90 นาที ทำการ" when it is not whole hours; null when the case stores none. */
    public static function take(Ticket $ticket): ?string
    {
        $minutes = $ticket->sla_response_minutes;
        if ($minutes === null) {
            return null;
        }

        return $minutes % 60 === 0 ? 'เป้า '.intdiv($minutes, 60).' ชม. ทำการ' : "เป้า {$minutes} นาที ทำการ";
    }

    /** "เป้า 8 ชม. ทำการ" on working hours, "เป้า 240 ชม." non-stop; null when the case stores none. */
    public static function close(Ticket $ticket): ?string
    {
        $target = TicketSla::storedTarget($ticket);
        if ($target === null) {
            return null;
        }

        return $target['clock'] === TicketSlaClock::Calendar ? "เป้า {$target['hours']} ชม." : "เป้า {$target['hours']} ชม. ทำการ";
    }

    /** "เวลาทำการ" or "นับต่อเนื่อง", the words of Settings → Ticket & SLA. */
    public static function clock(Ticket $ticket): ?string
    {
        return match (TicketSla::storedTarget($ticket)['clock'] ?? null) {
            TicketSlaClock::Business => 'เวลาทำการ',
            TicketSlaClock::Calendar => 'นับต่อเนื่อง',
            default => null,
        };
    }

    /** The rule the close target came from: "ค่าเริ่มต้น", "ความสำคัญ: สูง", "คำขออุปกรณ์มือถือ", "งานซ่อม (ช่างภายนอก)". */
    public static function rule(Ticket $ticket): ?string
    {
        $target = TicketSla::storedTarget($ticket);
        if ($target === null) {
            return null;
        }

        return match ($target['scope']) {
            null => 'ค่าเริ่มต้น',
            SlaScope::Priority => 'ความสำคัญ: '.TicketLabels::priority((string) $target['value']),
            SlaScope::RequestType => self::request((string) $target['value']),
            SlaScope::WorkClass => match (TicketSla::workClassFromKey((string) $target['value'])) {
                'repair_internal' => 'งานซ่อม (ช่างในบริษัท)',
                'repair_vendor' => 'งานซ่อม (ช่างภายนอก)',
                default => 'งานซ่อม',
            },
        };
    }

    /** "คำขอ" before the type's name, unless the name already reads as one ("ขอใช้…" → "คำขอใช้…", "คำขออื่น ๆ"). */
    private static function request(string $type): string
    {
        $name = RequestType::tryFrom($type)?->labelTh() ?? $type;

        return match (true) {
            str_starts_with($name, 'คำขอ') => $name,
            str_starts_with($name, 'ขอ') => 'คำ'.$name,
            default => 'คำขอ'.$name,
        };
    }
}
