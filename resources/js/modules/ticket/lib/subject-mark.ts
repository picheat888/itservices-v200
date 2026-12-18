// Which mark sits beside a ticket's subject in the lists: a wrench for a case sent to a technician, else a paperclip for one with files.
// Pure (no React), so node tests load it as is.
import type { Ticket, TicketWorkClass } from '../../../shared/types';

export type SubjectMark = Exclude<TicketWorkClass, 'standard'> | 'attachment' | null;

/** The repair class (wrench) wins over attached files (paperclip); a case with neither gets no mark. */
export function subjectMark(ticket: Pick<Ticket, 'work_class' | 'attachments'>): SubjectMark {
    if (ticket.work_class && ticket.work_class !== 'standard') return ticket.work_class;
    return ticket.attachments?.length ? 'attachment' : null;
}
