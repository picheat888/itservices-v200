// The path a case takes, for the drawer's status rail and progress tab: opened, taken, forwarded, updated, closed.
// Pure (no React), so node tests load it as is.
import { localPair } from '../../../shared/lib/local-name.ts';
import type { Ticket, TicketStatus, TicketUpdate } from '../../../shared/types';

type Translate = (key: string) => string;

/** Visual tone of a spine step: done (brand check), ok (green), canceled (gray ✕, matches the status badge), current/working (pulsing), future (hollow gray). */
export type SpineTone = 'done' | 'ok' | 'canceled' | 'current' | 'working' | 'future';

export interface SpineStepData {
    key: 'created' | 'taken' | 'forwarded' | 'closed';
    tone: SpineTone;
    title: string;
    when: string | null;
}

/** Maps the ticket status onto the three base steps: created → taken → closed. */
function spineTones(status: TicketStatus): [SpineTone, SpineTone, SpineTone] {
    switch (status) {
        case 'open':
            return ['done', 'current', 'future'];
        case 'in_progress':
            return ['done', 'working', 'future'];
        case 'completed':
            return ['done', 'done', 'ok'];
        case 'canceled':
            return ['done', 'done', 'canceled'];
    }
}

/** Who first held the case: a forward moves the assignee, so the earliest hand-over names them. */
function firstHolderName(ticket: Ticket, lang: string): string {
    const firstForward = (ticket.updates ?? []).find((u) => u.kind === 'forwarded');
    if (firstForward?.meta?.from) return localPair(firstForward.meta.from, firstForward.meta.from_th, lang) ?? firstForward.meta.from;
    return localPair(ticket.assignee_name, ticket.assignee_name_th, lang) ?? '';
}

/** The latest hand-over, which gave the case to whoever holds it now. */
function latestForward(ticket: Ticket): TicketUpdate | undefined {
    const forwards = (ticket.updates ?? []).filter((u) => u.kind === 'forwarded');
    return forwards[forwards.length - 1];
}

/**
 * The rail's steps. A forwarded case gets a step for the person holding it now, after the take step, which keeps
 * the first holder; that step then carries the live tone and the take step reads as done.
 */
export function caseSpine(ticket: Ticket, t: Translate, lang: string): SpineStepData[] {
    const [created, taken, closed] = spineTones(ticket.status);
    // A ticket canceled before anyone took it never reached the take step.
    const wasTaken = ticket.responded_at != null || ticket.assignee_name != null;
    const reachedTake = ticket.status !== 'open' && wasTaken;
    const handOver = reachedTake ? latestForward(ticket) : undefined;
    const requester = localPair(ticket.requester_name, ticket.requester_name_th, lang) ?? ticket.requester_code ?? '';

    const steps: SpineStepData[] = [
        { key: 'created', tone: created, title: t('ticket_created_event').replace('{name}', requester).trim(), when: ticket.created_at },
        {
            key: 'taken',
            tone: ticket.status !== 'open' && !wasTaken ? 'future' : handOver ? 'done' : taken,
            title: reachedTake ? `${t('ticket_taken_by')} ${firstHolderName(ticket, lang)}`.trim() : t('ticket_waiting'),
            when: ticket.responded_at,
        },
    ];
    if (handOver) {
        steps.push({
            key: 'forwarded',
            tone: taken,
            title: t('ticket_forwarded_to').replace('{name}', localPair(handOver.meta?.to, handOver.meta?.to_th, lang) || '—'),
            when: handOver.created_at,
        });
    }
    steps.push({
        key: 'closed',
        tone: closed,
        title: t(
            ticket.status === 'completed' ? 'ticket_completed_event' : ticket.status === 'canceled' ? 'ticket_canceled_event' : 'ticket_step_closed',
        ),
        when: ticket.resolved_at,
    });

    return steps;
}

/** One row of the progress timeline. The two ends of the case sit in the same list as the notes. */
export type ProgressKind = 'taken' | 'note' | 'forwarded' | 'completed' | 'canceled';

export interface ProgressEntry {
    key: string;
    kind: ProgressKind;
    /** What happened, and who did it. */
    title: string;
    when: string | null;
    body?: string | null;
}

/** The case's path in one list; the two ends come from the ticket itself, the middle from ticket_updates. */
export function progressEntries(ticket: Ticket, t: Translate, lang: string): ProgressEntry[] {
    const entries: ProgressEntry[] = [];

    // A case canceled before anybody took it never reached this step.
    if (ticket.responded_at != null || ticket.assignee_name != null) {
        entries.push({
            key: 'taken',
            kind: 'taken',
            title: `${t('ticket_taken_by')} ${firstHolderName(ticket, lang)}`.trim(),
            when: ticket.responded_at,
            body: ticket.take_note,
        });
    }

    for (const u of ticket.updates ?? []) {
        if (u.kind === 'forwarded') {
            entries.push({
                key: `update-${u.id}`,
                kind: 'forwarded',
                title: t('ticket_forwarded_event')
                    .replace('{from}', localPair(u.meta?.from, u.meta?.from_th, lang) || '—')
                    .replace('{to}', localPair(u.meta?.to, u.meta?.to_th, lang) || '—'),
                when: u.created_at,
                // Who moved it, when that was a dispatcher rather than the person it left.
                body: u.author_name && u.author_name !== u.meta?.from ? t('ticket_forwarded_by').replace('{name}', u.author_name) : null,
            });
            continue;
        }
        entries.push({
            key: `update-${u.id}`,
            kind: 'note',
            title: t('ticket_updated_by').replace('{name}', localPair(u.author_name, u.author_name_th, lang) ?? u.author_name),
            when: u.created_at,
            body: u.body,
        });
    }

    if (ticket.resolved_at != null) {
        const canceled = ticket.status === 'canceled';
        entries.push({
            key: 'closed',
            kind: canceled ? 'canceled' : 'completed',
            title: t(canceled ? 'ticket_canceled_event' : 'ticket_completed_event'),
            when: ticket.resolved_at,
            body: ticket.resolution,
        });
    }

    return entries;
}
