// An item in a draft stock count takes no movement on the counted shelf; the form names the count that holds it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { countHoldFor, countHoldsFor, countOverlapFor } from '../../resources/js/modules/stock/lib/count-lock.ts';
import { greedyAlloc } from '../../resources/js/modules/stock/lib/fulfil-alloc.ts';

const item = (counting: { id: number; reference: string; warehouse: string | null }[]) => ({ counting });

test('a one-warehouse count holds only its own warehouse', () => {
    const held = item([{ id: 3, reference: 'SC-2026-003', warehouse: 'Main' }]);
    assert.deepEqual(countHoldFor(held, 'Main'), { id: 3, reference: 'SC-2026-003', warehouse: 'Main' });
    assert.equal(countHoldFor(held, 'Branch'), null);
    assert.deepEqual(
        countHoldsFor(held, ['Branch', 'Main', 'Main', '', null]).map((h) => h.warehouse),
        ['Main'],
    );
});

test('an all-warehouse count holds every warehouse, each under its own name', () => {
    const held = item([{ id: 4, reference: 'SC-2026-004', warehouse: null }]);
    assert.deepEqual(
        countHoldsFor(held, ['Main', 'Branch']).map((h) => [h.warehouse, h.id]),
        [
            ['Main', 4],
            ['Branch', 4],
        ],
    );
    assert.equal(countHoldFor(held, null)?.reference, 'SC-2026-004');
});

test('no count, or no item yet, holds nothing', () => {
    assert.equal(countHoldFor(item([]), 'Main'), null);
    assert.equal(countHoldFor(undefined, 'Main'), null);
    assert.deepEqual(countHoldsFor({}, ['Main']), []);
});

test('the fulfil fill passes over the warehouse being counted, though it holds the most', () => {
    const paper = item([{ id: 36, reference: 'SC-2026-010', warehouse: 'IT Store' }]);
    const balances = [
        { warehouse: 'Main Store', qty: 5 },
        { warehouse: 'IT Store', qty: 10 },
        { warehouse: 'Building B', qty: 8 },
    ];
    const free = balances.filter((b) => !countHoldFor(paper, b.warehouse));
    assert.deepEqual(greedyAlloc(free, 8), { 'Building B': 8 });
});

test('the fulfil dialog, the request preview and the movement form name the count on screen', () => {
    const read = (file: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules/stock', file), 'utf8');
    for (const file of ['pages/tabs/requests-tab.tsx', 'components/request-detail-dialog.tsx', 'components/movement-drawer.tsx']) {
        assert.match(read(file), /<CountHoldNote /, file);
    }
    assert.match(read('pages/tabs/requests-tab.tsx'), /greedyAlloc\(freeBalances,/);
});

test('a new count overlaps a draft on its own warehouse, and an all-warehouse count overlaps every one', () => {
    const main = item([{ id: 11, reference: 'SC-2026-011', warehouse: 'Main' }]);
    assert.equal(countOverlapFor(main, 'Main'), 'SC-2026-011');
    assert.equal(countOverlapFor(main, 'Branch'), null);
    assert.equal(countOverlapFor(main, null), 'SC-2026-011');
    assert.equal(countOverlapFor(item([{ id: 12, reference: 'SC-2026-012', warehouse: null }]), 'Branch'), 'SC-2026-012');
    assert.equal(countOverlapFor(item([]), null), null);
});
