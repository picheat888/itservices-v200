// The org chart's direction change: cards sweep around one person while the lines bend with them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { easeInOut, personInMiddle, topHead } from '../../resources/js/modules/employee/lib/org-motion.ts';
import { NODE_H, NODE_W } from '../../resources/js/modules/employee/lib/org-tree.ts';
import { plotTurn, turnLine, turnSpot, turnZoom, type View } from '../../resources/js/modules/employee/lib/org-turn.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../..', rel), 'utf8');
const pane = { width: 1000, height: 600 };
const from: View = { x: 100, y: 50, zoom: 0.5 };
const to: View = { x: 300, y: 80, zoom: 0.4 };
// 1 heads 2 (left), 3 (right) and 4 (straight below)
const before = new Map([[1, { x: 400, y: 0 }], [2, { x: 0, y: 200 }], [3, { x: 800, y: 200 }], [4, { x: 400, y: 200 }]]); // prettier-ignore
const after = new Map([[1, { x: 0, y: 200 }], [2, { x: 400, y: 0 }], [3, { x: 400, y: 400 }], [4, { x: 400, y: 200 }]]); // prettier-ignore
const middle = (p: { x: number; y: number }, v: View) => ({ x: (p.x + NODE_W / 2) * v.zoom + v.x, y: (p.y + NODE_H / 2) * v.zoom + v.y });
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;

test('every card starts where it was on screen and ends where the new layout has it', () => {
    const turn = plotTurn(before, after, from, to, 1, pane)!;
    for (const id of before.keys()) {
        assert.ok(near(turnSpot(turn, id, 0)!, middle(before.get(id)!, from)), `${id}: start`);
        assert.ok(near(turnSpot(turn, id, 1)!, middle(after.get(id)!, to)), `${id}: end`);
    }
    assert.equal(turnZoom(turn, 0), 0.5);
    assert.equal(turnZoom(turn, 1), 0.4);
});

test('the cards go around the middle person instead of cutting through', () => {
    const still = { ...from };
    const turn = plotTurn(before, after, from, still, 1, pane)!;
    for (const id of [2, 3]) {
        const hub = turnSpot(turn, 1, 0.5)!;
        const spot = turnSpot(turn, id, 0.5)!;
        const trip = turn.trips.get(id)!;
        assert.ok(Math.abs(trip.sweep) <= Math.PI, 'the shorter way round');
        assert.ok(Math.hypot(spot.x - hub.x, spot.y - hub.y) >= Math.min(trip.from.reach, trip.to.reach) - 0.01);
    }
});

test('a card far off screen makes a short trip, and a person missing from a layout has none', () => {
    const farBefore = new Map([...before, [5, { x: 200000, y: 200 }], [6, { x: 0, y: 0 }]] as const);
    const farAfter = new Map([...after, [5, { x: 400, y: 100000 }]] as const);
    const turn = plotTurn(farBefore, farAfter, from, to, 1, pane)!;
    assert.ok(turn.trips.get(5)!.from.reach < 3 * Math.hypot(pane.width, pane.height));
    assert.equal(turnSpot(turn, 6, 0.5), null);
    assert.equal(plotTurn(before, new Map(), from, to, 1, pane), null);
});

test('a line leaves the bottom of a head in a vertical chart and the right side in a horizontal one', () => {
    const [head, report] = [{ x: 500, y: 100 }, { x: 700, y: 300 }]; // prettier-ignore
    assert.equal(turnLine(head, report, 1, 0), 'M500.0 153.0L500.0 200.0L700.0 200.0L700.0 247.0');
    assert.equal(turnLine(head, report, 1, 1), 'M646.0 100.0L600.0 100.0L600.0 300.0L554.0 300.0');
});

test('the chart turns around the person in the middle, or the head of their tree', () => {
    assert.equal(personInMiddle({ x: 0, y: 0, zoom: 1 }, before, after, { width: 1092, height: 506 }), 4);
    const managerOf = new Map([[1, null], [2, 1], [3, 2], [7, 8], [8, 7]]); // prettier-ignore
    assert.equal(topHead(3, managerOf, before), 1);
    assert.equal(topHead(3, managerOf, new Map([[3, { x: 0, y: 0 }]])), 3);
    assert.equal(topHead(7, managerOf, new Map([[7, { x: 0, y: 0 }], [8, { x: 0, y: 0 }]])), 8, 'a manager loop ends'); // prettier-ignore
    assert.equal(easeInOut(-1), 0);
    assert.equal(easeInOut(2), 1);
});

test('only copies move, and any press, wheel, key, fit or search pick shows the real chart at once', () => {
    const hook = read('resources/js/modules/employee/hooks/use-org-turn.ts');
    assert.match(hook, /cloneNode\(true\)/);
    assert.match(hook, /cards\.size > MAX_TURNING/);
    assert.match(hook, /useEffect\(\(\) => controls\.stop, \[controls\]\);/);
    assert.match(read('resources/css/app.css'), /\[data-turning\] \.react-flow__viewport \{\s*opacity: 0;/);
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.equal(tab.match(/turn\.stop\(\);/g)?.length, 6);
    assert.match(tab, /ref=\{turnLayerRef\} aria-hidden inert/);
});
