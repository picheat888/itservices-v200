// Ticket & SLA tab: priority and request-type targets take another admin's saved change one item at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TicketSlaRequestTarget, TicketSlaTargets } from '../../resources/js/modules/settings/api/settingsApi.ts';
import { rebaseRequestRows, rebaseTargets } from '../../resources/js/modules/settings/lib/sla-form-rebase.ts';

const TARGETS: TicketSlaTargets = {
    critical: { resolve: 4, clock: 'calendar' },
    high: { resolve: 8, clock: 'business' },
    medium: { resolve: 24, clock: 'business' },
    low: { resolve: 48, clock: 'business' },
};

const ROWS: TicketSlaRequestTarget[] = [
    { type: 'access', resolve: 8, clock: 'business', enabled: true },
    { type: 'purchase', resolve: 24, clock: 'business', enabled: false },
    { type: 'borrow', resolve: 16, clock: 'business', enabled: true },
];

test("a priority edited here keeps its value, and another admin's change to a different one comes in", () => {
    const draft = { ...TARGETS, critical: { resolve: 2, clock: 'calendar' as const } };
    const fresh = { ...TARGETS, low: { resolve: 72, clock: 'business' as const } };
    const next = rebaseTargets(TARGETS, draft, fresh);
    assert.deepEqual(next.critical, { resolve: 2, clock: 'calendar' });
    assert.deepEqual(next.low, { resolve: 72, clock: 'business' });
    assert.deepEqual(next.high, TARGETS.high);
});

test('a priority the server no longer has goes unless it was changed here', () => {
    const withoutLow = Object.fromEntries(Object.entries(TARGETS).filter(([key]) => key !== 'low'));
    assert.equal(rebaseTargets(TARGETS, TARGETS, withoutLow).low, undefined);
    const edited = { ...TARGETS, low: { resolve: 36, clock: 'business' as const } };
    assert.deepEqual(rebaseTargets(TARGETS, edited, withoutLow).low, { resolve: 36, clock: 'business' });
});

test("a request row edited here keeps its value, another admin's change to a different type comes in, in the fresh order", () => {
    const rows = ROWS.map((row) => (row.type === 'access' ? { ...row, resolve: 4 } : row));
    const fresh = [ROWS[0], { ...ROWS[1], enabled: true, resolve: 48 }, ROWS[2]];
    const next = rebaseRequestRows(ROWS, rows, fresh);
    assert.deepEqual(
        next.map((row) => row.type),
        ['access', 'purchase', 'borrow'],
    );
    assert.equal(next[0].resolve, 4);
    assert.deepEqual(next[1], { type: 'purchase', resolve: 48, clock: 'business', enabled: true });
    assert.equal(next[2], ROWS[2]);
});

test('with nothing changed here, the rows become the fresh ones', () => {
    const fresh = ROWS.map((row) => ({ ...row, resolve: row.resolve + 1 }));
    assert.deepEqual(rebaseRequestRows(ROWS, ROWS, fresh), fresh);
    assert.deepEqual(rebaseTargets(TARGETS, TARGETS, { medium: TARGETS.medium }), { medium: TARGETS.medium });
});
