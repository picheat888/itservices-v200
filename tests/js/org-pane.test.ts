// The Teams-style org pane lives in its own file, shared by the employee view and My Profile, and takes server counts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { keepKnown, partialReports } from '../../resources/js/modules/employee/lib/org-pane.ts';

const root = join(import.meta.dirname, '../../resources/js/modules/employee');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const drawer = read('components/employee-view-drawer.tsx');
const pane = read('components/org-pane.tsx');
const barrel = read('index.ts');

test('a list holding every direct report needs no line', () => assert.equal(partialReports(6, 6), null));
test('a shorter list says how many of how many', () => assert.deepEqual(partialReports(1, 7), { listed: 1, direct: 7 }));
test('nobody listed but reports elsewhere still says so', () => assert.deepEqual(partialReports(0, 2), { listed: 0, direct: 2 }));

test('a history with everyone still there is kept as it is', () =>
    assert.deepEqual(
        keepKnown([1, 2, 3], 2, () => true),
        { history: [1, 2, 3], ptr: 2 },
    ));
test('a person who is gone leaves the history and the view steps back', () =>
    assert.deepEqual(
        keepKnown([1, 2, 3], 2, (id) => id !== 3),
        { history: [1, 2], ptr: 1 },
    ));
test('someone gone earlier in the history keeps the view on the same person', () =>
    assert.deepEqual(
        keepKnown([1, 2, 3], 2, (id) => id !== 2),
        { history: [1, 3], ptr: 1 },
    ));
test('home stays even when it is not in the list', () =>
    assert.deepEqual(
        keepKnown([1, 2], 1, () => false),
        { history: [1], ptr: 0 },
    ));

test('the employee view uses the shared pane', () => {
    assert.match(drawer, /import \{ OrgPane \} from '\.\/org-pane';/);
    assert.doesNotMatch(drawer, /function OrgPane\(/);
});

test('server counts win over counting the nodes', () => {
    assert.match(pane, /const totalOf = \(n: OrgPaneNode\) => n\.reports_total \?\? totalReports\(n\.id\);/);
    assert.match(pane, /const directOf = \(n: OrgPaneNode\) => n\.reports_direct \?\? directCount\(n\.id\);/);
    assert.doesNotMatch(pane, /fmtN\(totalReports\(focusId\)\)/);
});

test('the pane walks the history with the people a refetch dropped taken out', () =>
    assert.match(pane, /const view = keepKnown\(history, ptr, \(id\) => nodeById\.has\(id\)\);/));

test('the "showing only" line comes from the caller', () => {
    assert.match(pane, /const partial = partialNote \? partialReports\(directReports\.length, directOf\(focusNode\)\) : null;/);
    assert.doesNotMatch(pane, /scopeName/);
});

test('the home button takes its label from the caller', () => assert.match(pane, /label=\{homeLabel \?\? t\('emp_v_home'\)\}/));

test('the barrel exports the pane', () => assert.match(barrel, /export \{ OrgPane, type OrgPaneNode \} from '\.\/components\/org-pane';/));
