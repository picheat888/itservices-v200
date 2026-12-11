// Org chart folding: the chart is laid out again from the cards in view, and cards glide to their new places with their lines.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { easeOut, keepCard, keepLine, placeCard, plotMoves, positionsAt } from '../../resources/js/modules/employee/lib/org-motion.ts';

const root = join(import.meta.dirname, '../..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const at = (x: number, y = 0) => ({ x, y });

// 1 heads 2, 2 heads 3, 3 heads 4
const managerOf = new Map<number, number | null>([
    [1, null],
    [2, 1],
    [3, 2],
    [4, 3],
]);

test('a card that stays slides from where it is to its new place', () => {
    const moves = plotMoves(new Map([[1, at(0)]]), new Map([[1, at(50)]]), managerOf);
    assert.deepEqual(moves.get(1), { from: at(0), to: at(50), fade: null });
});

test('cards that open grow out of their nearest head on screen and fade in', () => {
    const moves = plotMoves(
        new Map([
            [1, at(0)],
            [2, at(10)],
        ]),
        new Map([
            [1, at(0)],
            [2, at(5)],
            [3, at(7)],
            [4, at(9)],
        ]),
        managerOf,
    );
    assert.deepEqual(moves.get(3), { from: at(10), to: at(7), fade: 'in' });
    assert.deepEqual(moves.get(4), { from: at(10), to: at(9), fade: 'in' }, 'a card two levels down grows out of the head on screen');
});

test('cards that close fold into their nearest head that stays and fade out', () => {
    const moves = plotMoves(
        new Map([
            [1, at(0)],
            [2, at(10)],
            [3, at(20)],
            [4, at(30)],
        ]),
        new Map([
            [1, at(0)],
            [2, at(4)],
        ]),
        managerOf,
    );
    assert.deepEqual(moves.get(3), { from: at(20), to: at(4), fade: 'out' });
    assert.deepEqual(moves.get(4), { from: at(30), to: at(4), fade: 'out' });
});

test('a card with no head on screen stays put, and a manager loop never hangs the search', () => {
    const loop = new Map<number, number | null>([
        [1, 2],
        [2, 1],
    ]);
    assert.deepEqual(plotMoves(new Map(), new Map([[1, at(5)]]), loop).get(1), { from: at(5), to: at(5), fade: 'in' });
});

test('positions run from start to end, quick at first and gentle at the end', () => {
    const moves = plotMoves(new Map([[1, at(0, 0)]]), new Map([[1, at(100, 40)]]), managerOf);
    assert.deepEqual(positionsAt(moves, 0).get(1), at(0, 0));
    assert.deepEqual(positionsAt(moves, 1).get(1), at(100, 40));
    assert.ok(positionsAt(moves, 0.5).get(1)!.x > 50, 'not eased out');
    assert.equal(easeOut(0), 0);
    assert.equal(easeOut(1), 1);
    for (let t = 0; t < 1; t += 0.1) {
        assert.ok(easeOut(t + 0.1) >= easeOut(t));
    }
});

test('the chart lays out the cards in view after every fold, keeping the trees in their full-chart order', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /layoutPositions\(ids, edges, layoutDir, fullEdges\)/);
    assert.match(tab, /const fullEdges = useMemo\(\(\) => visibleGraph\(data, new Set\(\)\)\.edges, \[data\]\);/);
    assert.doesNotMatch(read('resources/js/modules/employee/lib/org-tree.ts'), /collapsing never re-packs/);
});

test('cards ease on a fold or a direction change, a data refresh jumps, and reduced motion always jumps', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /const motionKey = useMemo\(\(\) => \(\{ collapsed, dir: layoutDir \}\), \[collapsed, layoutDir\]\);/);
    const hook = read('resources/js/modules/employee/hooks/use-org-motion.ts');
    assert.match(hook, /prefers-reduced-motion: reduce/);
    // The JS motion moves the lines with the cards; a CSS transform transition would lag the cards behind them
    assert.doesNotMatch(read('resources/css/app.css'), /\.react-flow__node \{\s*transition: transform/);
});

test('fit and jump-to-person aim at where the cards end up, not where they are mid-glide', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /const b = layoutBounds\(targetRef\.current\);/);
    assert.match(tab, /const spot = targetRef\.current\?\.get\(id\);/);
});

test('a card re-renders only when its data changes, not on every frame it moves', () => {
    const card = read('resources/js/modules/employee/components/org-chart/org-node.tsx');
    assert.match(card, /export const OrgNode = memo\(\s*function OrgNode\(/);
    assert.match(card, /\(prev, next\) => prev\.data === next\.data,?\s*\);/);
});

test('a card that stays in place keeps the same object, so React Flow skips it', () => {
    const card = { id: '1', position: at(0) };
    const first = placeCard(card, at(10, 20), null, false);
    assert.deepEqual(first, { id: '1', position: at(10, 20) });
    assert.equal(placeCard(card, at(10, 20), null, false), first);
    assert.notEqual(placeCard(card, at(11, 20), null, false), first, 'a moved card is a new object');
    const fading = placeCard(card, at(11, 20), 0.5, false);
    assert.deepEqual(fading.style, { opacity: 0.5 });
    const closing = placeCard(card, at(11, 20), 0.5, true);
    assert.notEqual(closing, fading);
    assert.equal(closing.selectable, false);
    assert.equal(closing.focusable, false);
    assert.equal(closing.zIndex, -1, 'a closing card slides under its head');
});

test('cards carry their size, so moving a card never makes React Flow measure every card again', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /measured: \{ width: NODE_W, height: NODE_H \},/);
    // Handle sides set per card would re-measure the cards one by one on a direction change (seconds at 800 cards)
    assert.doesNotMatch(tab, /sourcePosition:|targetPosition:/);
    assert.match(tab, /remeasure\(rf\.getNodes\(\)\.map\(\(n\) => n\.id\)\);/);
    assert.match(tab, /placeCard\(card, position, 1 - shown, true\)/);
});

test('a card whose source and look are unchanged keeps its object across rebuilds', () => {
    const person = { id: 1 };
    const onToggle = () => {};
    const build = (collapsed: boolean) => ({ id: '1', position: at(0), measured: { width: 1, height: 2 }, data: { name: 'A', collapsed, onToggle } });
    const first = keepCard(person, build(false));
    assert.equal(keepCard(person, build(false)), first);
    const folded = keepCard(person, build(true));
    assert.notEqual(folded, first);
    assert.equal(folded.data.collapsed, true);
    assert.notEqual(keepCard({ id: 1 }, build(true)), folded, 'fresh data from the server makes new cards');
    const line = keepLine(person, { id: '0-1', style: { stroke: 'x' } });
    assert.equal(keepLine(person, { id: '0-1', style: { stroke: 'x' } }), line, 'lines keep their objects too');
    assert.equal(keepCard(person, build(true)), folded, 'a line and a card for the same person are kept apart');
});

test('a fold rebuilds the cards and lines but keeps the objects of those that look the same', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /useOrgMotion\(target, motionKey, managerOf\)/);
    assert.match(tab, /byId\.set\(\s*n\.id,\s*keepCard\(n, \{/);
    assert.match(tab, /return person \? keepLine\(person, line\) : line;/);
    assert.match(read('resources/js/modules/employee/hooks/use-org-motion.ts'), /plotMoves\(onScreen, target, managerOf\)/);
});

test('React Flow gets the same props every frame, so card motion never redraws the MiniMap or resets its settings', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    const canvas = tab.slice(tab.indexOf('<ReactFlow'), tab.indexOf('</ReactFlow>'));
    assert.doesNotMatch(canvas, /=\{\{|=\{\(/, 'an object or arrow written inline is new on every render');
    assert.match(canvas, /nodeColor=\{miniMapColor\}/);
    assert.match(canvas, /onPaneClick=\{clearSelection\}/);
});

test('closing cards and lines keep their place in the lists, so a fold never makes React move hundreds of DOM nodes', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /rfEdges: closingLines\.length > 0 \? \[\.\.\.lines, \.\.\.closingLines\] : lines/);
    assert.doesNotMatch(tab, /\[\.\.\.closing, \.\.\.open\]/);
});
