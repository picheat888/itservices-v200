// Rows of "waiting for you to accept" while accepts land: nothing leaves its place, and each row keeps its result.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptRows, stillPending, unsettled, type AcceptAttempt } from '../../resources/js/modules/profile/lib/accept-rows.ts';

const asset = (id: number, status = 'pending_acceptance') => ({ id, status }) as never;
const attempts = (...list: [number, number, AcceptAttempt['failure']?][]) =>
    new Map(list.map(([id, row, failure]) => [id, { asset: asset(id), row, failure }]));
const ids = (rows: { id: number }[]) => rows.map((a) => a.id);

test('recalled assets that left the list keep the rows they were on', () => {
    const list = [asset(1, 'deployed'), asset(2, 'deployed'), asset(4), asset(6), asset(9, 'deployed')];
    const tried = attempts([5, 4, 'gone'], [1, 0], [2, 1], [3, 2, 'gone'], [4, 3], [6, 5]);
    assert.deepEqual(ids(acceptRows(list, tried)), [1, 2, 3, 4, 5, 6]);
});

test('the count leaves out what was refused but keeps what is worth another try', () => {
    assert.deepEqual(ids(stillPending([asset(1), asset(2), asset(3), asset(4, 'deployed')], attempts([1, 0, 'gone'], [2, 1, 'retry']))), [2, 3]);
});

test('clearing the finished rows keeps the ones to retry', () => {
    assert.deepEqual([...unsettled(attempts([1, 0], [2, 1, 'gone'], [3, 2, 'retry'])).keys()], [3]);
});

test('with no attempt the rows are the pending assets', () => {
    assert.deepEqual(ids(acceptRows([asset(1), asset(2, 'deployed')], new Map())), [1]);
});
