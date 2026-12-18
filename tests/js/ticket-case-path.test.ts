// The case-status rail and the progress tab of the ticket drawer: who opened, took, forwarded and updated the case.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ticket as en } from '../../resources/js/lang/en/ticket.ts';
import { ticket as th } from '../../resources/js/lang/th/ticket.ts';
import { caseSpine, progressEntries } from '../../resources/js/modules/ticket/lib/case-path.ts';
import type { Ticket, TicketUpdate } from '../../resources/js/shared/types/index.ts';

const tTh = (key: string) => (th as Record<string, string>)[key] ?? key;
const tEn = (key: string) => (en as Record<string, string>)[key] ?? key;
const drawer = readFileSync(join(import.meta.dirname, '../../resources/js/modules/ticket/components/ticket-detail-drawer.tsx'), 'utf8');

const note = (id: number, author: string, authorTh: string | null = null): TicketUpdate => ({
    id,
    author_name: author,
    author_name_th: authorTh,
    kind: 'note',
    meta: null,
    body: 'Noted',
    created_at: '2026-12-17T13:40:00+07:00',
});
const forward = (id: number, from: string, to: string, toTh: string | null = null, at = '2026-12-17T14:20:00+07:00'): TicketUpdate => ({
    id,
    author_name: from,
    kind: 'forwarded',
    meta: { from, to, to_th: toTh },
    body: '',
    created_at: at,
});
const ticket = (over: Partial<Ticket>): Ticket =>
    ({
        status: 'in_progress',
        requester_code: 'E001',
        requester_name: 'Somchai Jaidee',
        requester_name_th: 'สมชาย ใจดี',
        assignee_name: 'Administrator',
        assignee_name_th: null,
        created_at: '2026-10-16T10:15:00+07:00',
        responded_at: '2026-12-17T13:04:00+07:00',
        resolved_at: null,
        take_note: null,
        resolution: null,
        updates: [],
        ...over,
    }) as Ticket;
const shape = (t: Ticket, tr = tTh, lang = 'th') => caseSpine(t, tr, lang).map((s) => [s.key, s.tone, s.title]);

test('step 1 names who opened the case, in the reader language', () => {
    assert.equal(caseSpine(ticket({}), tTh, 'th')[0].title, 'เปิดเคสโดย สมชาย ใจดี');
    assert.equal(caseSpine(ticket({}), tEn, 'en')[0].title, 'Opened by Somchai Jaidee');
    assert.equal(caseSpine(ticket({ requester_name: null, requester_name_th: null }), tTh, 'th')[0].title, 'เปิดเคสโดย E001');
    assert.equal(caseSpine(ticket({}), tTh, 'th')[0].when, '2026-10-16T10:15:00+07:00');
});

test('a case nobody forwarded keeps three steps, as before', () => {
    assert.deepEqual(shape(ticket({ status: 'open', assignee_name: null, responded_at: null })), [
        ['created', 'done', 'เปิดเคสโดย สมชาย ใจดี'],
        ['taken', 'current', 'รอเจ้าหน้าที่รับเคส'],
        ['closed', 'future', 'ปิดเคส'],
    ]);
    assert.deepEqual(shape(ticket({})), [
        ['created', 'done', 'เปิดเคสโดย สมชาย ใจดี'],
        ['taken', 'working', 'รับเคสโดย Administrator'],
        ['closed', 'future', 'ปิดเคส'],
    ]);
    // Canceled before anybody took it: the take step never happened
    assert.deepEqual(shape(ticket({ status: 'canceled', assignee_name: null, responded_at: null, resolved_at: '2026-12-18T09:00:00+07:00' })), [
        ['created', 'done', 'เปิดเคสโดย สมชาย ใจดี'],
        ['taken', 'future', 'รอเจ้าหน้าที่รับเคส'],
        ['closed', 'canceled', 'ปิดเคส - ยกเลิก'],
    ]);
});

test('a forwarded case shows who holds it now as its own step, and the first holder stays on the take step', () => {
    const forwarded = ticket({
        assignee_name: 'Chatchai Montri',
        updates: [
            note(1, 'Administrator'),
            forward(2, 'Administrator', 'Daniel Prasertsuk'),
            forward(3, 'Daniel Prasertsuk', 'Chatchai Montri', 'ชาติชาย มนตรี', '2026-12-17T16:00:00+07:00'),
        ],
    });
    assert.deepEqual(shape(forwarded), [
        ['created', 'done', 'เปิดเคสโดย สมชาย ใจดี'],
        ['taken', 'done', 'รับเคสโดย Administrator'],
        ['forwarded', 'working', 'ส่งต่อให้ ชาติชาย มนตรี'],
        ['closed', 'future', 'ปิดเคส'],
    ]);
    assert.equal(caseSpine(forwarded, tEn, 'en')[2].title, 'Forwarded to Chatchai Montri');
    // The latest hand-over is when the current holder got it
    assert.equal(caseSpine(forwarded, tTh, 'th')[2].when, '2026-12-17T16:00:00+07:00');
    assert.equal(caseSpine(forwarded, tTh, 'th')[1].when, '2026-12-17T13:04:00+07:00');
});

test('a forwarded case that closed keeps the forward step done before the closing one', () => {
    const closed = { updates: [forward(2, 'Administrator', 'Daniel Prasertsuk')], resolved_at: '2026-12-18T09:00:00+07:00' };
    assert.deepEqual(
        shape(ticket({ ...closed, status: 'completed' })).map(([key, tone]) => [key, tone]),
        [
            ['created', 'done'],
            ['taken', 'done'],
            ['forwarded', 'done'],
            ['closed', 'ok'],
        ],
    );
    assert.deepEqual(
        shape(ticket({ ...closed, status: 'canceled' })).map(([key, tone]) => [key, tone]),
        [
            ['created', 'done'],
            ['taken', 'done'],
            ['forwarded', 'done'],
            ['closed', 'canceled'],
        ],
    );
});

test('a progress note says it is an update and by whom, the way the take row does', () => {
    const rows = progressEntries(ticket({ updates: [note(1, 'Administrator'), note(2, 'Somsak Dee', 'สมศักดิ์ ดี')] }), tTh, 'th');
    assert.deepEqual(
        rows.map((r) => [r.kind, r.title]),
        [
            ['taken', 'รับเคสโดย Administrator'],
            ['note', 'อัปเดตโดย Administrator'],
            ['note', 'อัปเดตโดย สมศักดิ์ ดี'],
        ],
    );
    assert.equal(progressEntries(ticket({ updates: [note(1, 'Somsak Dee', 'สมศักดิ์ ดี')] }), tEn, 'en')[1].title, 'Updated by Somsak Dee');
    assert.equal(rows[1].body, 'Noted');
});

test('the new words exist in both languages', () => {
    for (const key of ['ticket_created_event', 'ticket_forwarded_to', 'ticket_updated_by']) {
        assert.match(th[key as keyof typeof th], /\{name\}/, key);
        assert.match(en[key as keyof typeof en], /\{name\}/, key);
    }
});

test('the drawer draws the rail from caseSpine, one line per step title', () => {
    assert.match(drawer, /caseSpine\(view, t, lang\)/);
    // truncate clips at the line box; 2px of padding, taken back by the margin, keeps stacked Thai marks (ปิ่, ุ้, ฎ) whole
    assert.match(drawer, /'-my-0\.5 truncate py-0\.5 text-sm leading-tight font-medium'/);
    assert.doesNotMatch(drawer, /function spineTones\(/);
});

test('the requester section shows one line per fact: label left, value right', () => {
    const requester = drawer.slice(
        drawer.indexOf("<SectionLabel>{t('ticket_open_by')}</SectionLabel>"),
        drawer.indexOf("<SectionLabel>{t('ticket_responsible_by')}"),
    );
    assert.equal((requester.match(/<RailField/g) ?? []).length, 2);
    assert.doesNotMatch(requester, /<KV/);
    assert.match(requester, /href=\{`tel:/);
});
