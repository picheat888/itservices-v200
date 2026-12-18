// UAT TKT-05-02: the "เคสใหม่ รอคนรับ" bell (and its toast and push) opens the case over the All tickets tab, like the new-case email.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const text = readFileSync(new URL('../../resources/js/modules/notification/lib/notification-text.ts', import.meta.url), 'utf8');

test('a new case opens with tab=all, through the rule every case bell follows', () => {
    const general = text.indexOf("if (n.data.type?.startsWith('ticket_')) return `/tickets?tab=all&view=${n.data.ticket_id}`;");
    assert.ok(general > 0, 'every ticket_ bell, ticket_new included, opens over the All tab');
    assert.doesNotMatch(text, /=== 'ticket_new'\) return `\/tickets/, 'no separate target left for ticket_new');
});
