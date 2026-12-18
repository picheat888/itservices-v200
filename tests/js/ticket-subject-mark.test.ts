// The mark beside a ticket's subject in the lists: a wrench for a case sent to a technician, else a paperclip for one with files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ticket as en } from '../../resources/js/lang/en/ticket.ts';
import { ticket as th } from '../../resources/js/lang/th/ticket.ts';
import { subjectMark } from '../../resources/js/modules/ticket/lib/subject-mark.ts';
import type { Ticket, TicketAttachment } from '../../resources/js/shared/types/index.ts';

const meta = readFileSync(join(import.meta.dirname, '../../resources/js/modules/ticket/components/ticket-meta.tsx'), 'utf8');
const subjectCell = meta.slice(meta.indexOf('export function TicketSubject('), meta.indexOf('export function TicketCategoryIcon('));

const file = { id: 1, name: 'screen.png', size: 100, mime: 'image/png', url: '/files/1', created_at: null } as unknown as TicketAttachment;
const row = (work_class: Ticket['work_class'], attachments: Ticket['attachments']) => ({ work_class, attachments });

test('a case sent to a technician shows the wrench for its class', () => {
    assert.equal(subjectMark(row('repair_internal', [])), 'repair_internal');
    assert.equal(subjectMark(row('repair_vendor', undefined)), 'repair_vendor');
});

test('a case sent to a technician that also has files still shows the wrench', () => {
    assert.equal(subjectMark(row('repair_internal', [file])), 'repair_internal');
    assert.equal(subjectMark(row('repair_vendor', [file, file])), 'repair_vendor');
});

test('a case with files that is not sent to a technician shows the paperclip', () => {
    assert.equal(subjectMark(row('standard', [file])), 'attachment');
    assert.equal(subjectMark(row(undefined, [file])), 'attachment');
});

test('a case with neither shows no mark', () => {
    assert.equal(subjectMark(row('standard', [])), null);
    assert.equal(subjectMark(row('standard', undefined)), null);
    assert.equal(subjectMark(row(undefined, undefined)), null);
});

test('the subject cell draws the mark from subjectMark in the slot every row keeps', () => {
    assert.match(subjectCell, /const mark = subjectMark\(ticket\);/);
    assert.match(subjectCell, /<span className="flex h-5 w-3\.5 shrink-0 items-center justify-center">/);
    assert.match(subjectCell, /mark === 'attachment' \?/);
    assert.match(subjectCell, /<Paperclip className="text-muted-foreground h-3\.5 w-3\.5" aria-label=\{t\('ticket_attach'\)\}>/);
    assert.match(subjectCell, /<Wrench className="text-muted-foreground h-3\.5 w-3\.5" aria-label=\{t\(TICKET_WORK_CLASS_META\[mark\]\.key\)\}>/);
});

test('the paperclip reads the ticket module word for an attachment in both languages', () => {
    assert.equal(th.ticket_attach, 'ไฟล์แนบ');
    assert.equal(en.ticket_attach, 'Attachment');
});
