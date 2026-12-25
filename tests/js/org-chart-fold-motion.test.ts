// Org chart folding: the chart is laid out again from the cards in view, and cards glide to their new places with their lines.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
    canGlide,
    easeOut,
    joinBoxes,
    keepCard,
    keepLine,
    placeCard,
    plotMoves,
    positionsAt,
    viewBox,
    viewKeepingMiddle,
} from '../../resources/js/modules/employee/lib/org-motion.ts';
import { NODE_H, NODE_W, teamBounds } from '../../resources/js/modules/employee/lib/org-tree.ts';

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

test('cards ease on a fold, a direction change turns them on its own layer, a data refresh jumps, and reduced motion always jumps', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /lastLayout\.current\.dir !== layoutDir && !prefersReducedMotion\(\)\) \{\s*turn\.hold\(\);/);
    const hook = read('resources/js/modules/employee/hooks/use-org-motion.ts');
    assert.match(hook, /prefers-reduced-motion: reduce/);
    // The JS motion moves the lines with the cards; a CSS transform transition would lag the cards behind them
    assert.doesNotMatch(read('resources/css/app.css'), /\.react-flow__node \{\s*transition: transform/);
});

test('fit and jump-to-person aim at where the cards end up, not where they are mid-glide', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /const b = layoutBounds\(targetRef\.current\);/);
    assert.match(tab, /const spot = targetRef\.current\?\.get\(id\);/);
    assert.match(tab, /\}, \[layoutDir, collapsed, fitChart, rf, turn\]\);/);
});

test('a card re-renders only when its data changes, not on every frame it moves', () => {
    const card = read('resources/js/modules/employee/components/org-chart/org-node.tsx');
    assert.match(card, /export const OrgNode = memo\(\s*function OrgNode\(/);
    assert.match(card, /\(prev, next\) => prev\.data === next\.data,?\s*\);/);
});

// 1 heads 2 and 5, 2 heads 3 and 4; 6 stands alone
const spots = new Map([
    [1, at(500, 0)],
    [2, at(300, 200)],
    [3, at(100, 400)],
    [4, at(500, 400)],
    [5, at(900, 200)],
    [6, at(1400, 0)],
]);
const lines = [
    { source: 1, target: 2 },
    { source: 1, target: 5 },
    { source: 2, target: 3 },
    { source: 2, target: 4 },
];

test('after a fold the camera frames the folded card alone', () => {
    assert.deepEqual(teamBounds(2, spots, lines, false), { x: 300, y: 200, width: NODE_W, height: NODE_H });
});

test('after an unfold the camera frames the card and everyone now open under it, not its head or neighbours', () => {
    assert.deepEqual(teamBounds(2, spots, lines, true), { x: 100, y: 200, width: 400 + NODE_W, height: 200 + NODE_H });
    assert.deepEqual(teamBounds(1, spots, lines, true), { x: 100, y: 0, width: 800 + NODE_W, height: 400 + NODE_H });
});

test('a card not in the layout gives no box, and a manager loop never hangs the walk', () => {
    assert.equal(teamBounds(9, spots, lines, true), null);
    const loop = [
        { source: 1, target: 2 },
        { source: 2, target: 1 },
    ];
    assert.deepEqual(teamBounds(1, spots, loop, true), { x: 300, y: 0, width: 200 + NODE_W, height: 200 + NODE_H });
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

test('a fold or unfold moves the camera to that person with the cards; fold all and a direction change fit the whole chart', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /return \{ collapsed: next, focus: \{ id, opened: prev\.has\(id\) \} \};/);
    assert.match(tab, /teamBounds\(folds\.focus\.id, target, edges, folds\.focus\.opened\)/);
    assert.match(tab, /getViewportForBounds\(bounds, paneWidth, paneHeight, MIN_ZOOM, FOCUS_ZOOM, 0\.1\)/);
    // Fold all, a direction change and a search pick drop the focus, so the camera fits the chart or the person instead
    assert.equal(tab.match(/focus: null/g)?.length, 5);
    // The default camera flies out past both views, which draws hundreds of cards on the way
    assert.match(tab, /duration: prefersReducedMotion\(\) \? 0 : duration, ease: easeOut, interpolate: 'linear' as const/);
    assert.match(tab, /rf\.setViewport\(cameraRef\.current, move\)/);
    assert.match(tab, /rf\.fitBounds\(lifted, \{ padding: 0\.05, \.\.\.move \}\)/);
    assert.match(tab, /rf\.setCenter\(spot\.x \+ NODE_W \/ 2, spot\.y \+ NODE_H \/ 2, \{ zoom: FOCUS_ZOOM, \.\.\.cameraMove\(520\) \}\)/);
});

test('cards carry their size, so moving a card never makes React Flow measure every card again', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /measured: \{ width: NODE_W, height: NODE_H \},/);
    // Handle sides set per card would re-measure the cards one by one on a direction change (seconds at 800 cards)
    assert.doesNotMatch(tab, /sourcePosition:|targetPosition:/);
    assert.match(tab, /remeasure\(rf\.getNodes\(\)\.map\(\(n\) => n\.id\)\);/);
    assert.match(tab, /placeCard\(card, position, 1 - shown, true\)/);
});

test('expanding or collapsing the whole chart jumps, a single team still glides, so an iPad never animates hundreds of cards', () => {
    const team = (size: number) => new Map([[1, at(0)], ...Array.from({ length: size }, (_, i) => [i + 2, at(i * 300, 190)] as const)]);
    const managerOf = new Map<number, number | null>([[1, null], ...Array.from({ length: 800 }, (_, i) => [i + 2, 1] as const)]);
    assert.equal(canGlide(plotMoves(team(0), team(60), managerOf)), true);
    assert.equal(canGlide(plotMoves(team(0), team(800), managerOf)), false);
    assert.equal(canGlide(plotMoves(team(800), team(0), managerOf)), false);
    assert.equal(canGlide(plotMoves(team(800), team(800), managerOf)), true, 'cards that stay put do not count');
    assert.match(read('resources/js/modules/employee/hooks/use-org-motion.ts'), /setRun\(canGlide\(moves\) \? \{ moves, t: 0 \} : null\)/);
});

test('the camera never waits for the cards: it glides over the same time, or jumps in the same frame', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /const move = glidingRef\.current \? cameraMove\(ORG_MOTION_MS\) : undefined;/);
    assert.match(tab, /glidingRef\.current = motion\?\.moves != null;/);
    assert.doesNotMatch(tab, /setTimeout\(runFit/, 'a delayed fit leaves the screen empty after a jump');
});

test('a direction change on a big chart keeps the person in the middle where they were, at the same zoom', () => {
    const pane = { width: 1000, height: 500 };
    const view = { x: -4000, y: 0, zoom: 0.5 };
    const before = new Map([[1, at(0, 0)], [2, at(8854, 300)], [3, at(20000, 300)]]); // prettier-ignore
    const after = new Map([[1, at(0, 0)], [2, at(400, 3000)], [3, at(400, 9000)]]); // prettier-ignore
    const spot = (v: typeof view, p: { x: number; y: number }) => [(p.x + NODE_W / 2) * v.zoom + v.x, (p.y + NODE_H / 2) * v.zoom + v.y];
    const turned = viewKeepingMiddle(view, before, after, pane)!;
    assert.deepEqual(spot(turned, after.get(2)!), spot(view, before.get(2)!));
    assert.equal(turned.zoom, 0.5);
    const lost = viewKeepingMiddle({ x: 90000, y: 0, zoom: 0.5 }, before, after, pane)!;
    assert.deepEqual(spot(lost, after.get(1)!), [500, 250], 'nobody on screen: the nearest person comes to the middle');
    assert.equal(viewKeepingMiddle(view, before, new Map(), pane), null);
});

test('only the cards on screen are in the page, and lines know where off-screen cards end', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /<ReactFlow[^]*?\bonlyRenderVisibleElements\b/);
    assert.match(tab, /handles: CARD_HANDLES\[layoutDir\],/);
});

test('the part of the chart a camera shows on a pane, and the box around two parts', () => {
    assert.deepEqual(viewBox({ x: -200, y: 100, zoom: 2 }, 800, 400), { x: 100, y: -50, width: 400, height: 200 });
    assert.deepEqual(joinBoxes({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: -5, width: 10, height: 10 }), {
        x: 0,
        y: -5,
        width: 30,
        height: 15,
    });
});

test('a trip that never passes through the view jumps to its end, and a closing card off screen is not drawn', () => {
    const view = { x: 0, y: 0, width: 1000, height: 500 };
    const moves = plotMoves(
        new Map([
            [1, at(0)],
            [2, at(5000)],
            [3, at(5000, 300)],
            [4, at(5300, 300)],
        ]),
        new Map([
            [1, at(400)],
            [2, at(900)],
            [3, at(6000)],
            [5, at(7000)],
        ]),
        new Map<number, number | null>([
            [1, null],
            [2, null],
            [3, null],
            [4, 3],
            [5, 3],
        ]),
        view,
    );
    assert.deepEqual(moves.get(1), { from: at(0), to: at(400), fade: null }, 'on screen the whole way');
    assert.deepEqual(moves.get(2), { from: at(5000), to: at(900), fade: null }, 'comes into view');
    assert.deepEqual(moves.get(3), { from: at(6000), to: at(6000), fade: null }, 'off screen the whole way');
    assert.equal(moves.has(4), false);
    assert.deepEqual(moves.get(5), { from: at(7000), to: at(7000), fade: 'in' });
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

test('a fold glides only the cards that pass through the screen, and unchanged cards keep their objects', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /useOrgMotion\(target, collapsed, managerOf, seenDuringMove\)/);
    assert.match(tab, /byId\.set\(\s*n\.id,\s*keepCard\(n, \{/);
    assert.match(tab, /return person \? keepLine\(person, line\) : line;/);
    assert.match(
        read('resources/js/modules/employee/hooks/use-org-motion.ts'),
        /plotMoves\(onScreen, target, managerOf, seenDuringMove\?\.\(\) \?\? null\)/,
    );
});

test('React Flow gets the same props every frame, so card motion never redraws the MiniMap or resets its settings', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    const canvas = tab.slice(tab.indexOf('<ReactFlow'), tab.indexOf('</ReactFlow>'));
    assert.doesNotMatch(canvas, /=\{\{|=\{\(/, 'an object or arrow written inline is new on every render');
    assert.match(canvas, /<OrgMinimap positions=\{target\} colorOf=\{mapColor\} dir=\{layoutDir\} \/>/);
    assert.match(canvas, /onPaneClick=\{clearSelection\}/);
});

test('closing cards and lines keep their place in the lists, so a fold never makes React move hundreds of DOM nodes', () => {
    const tab = read('resources/js/modules/employee/components/org-chart/org-chart-tab.tsx');
    assert.match(tab, /rfEdges: closingLines\.length > 0 \? \[\.\.\.lines, \.\.\.closingLines\] : lines/);
    assert.doesNotMatch(tab, /\[\.\.\.closing, \.\.\.open\]/);
});
