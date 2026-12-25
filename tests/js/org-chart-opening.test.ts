// Org chart opening view: whole levels folded until the chart fits, people without a manager or reports in their own grid, and the minimap.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chartPoint, mapBars, mapFrame, mapScale, showsWhole, viewCentredOn } from '../../resources/js/modules/employee/lib/org-minimap.ts';
import {
    layoutBounds,
    layoutPositions,
    loneIds,
    NODE_H,
    NODE_W,
    startingFolds,
    visibleGraph,
} from '../../resources/js/modules/employee/lib/org-tree.ts';
import type { OrgChartNode } from '../../resources/js/shared/types/index.ts';

const person = (id: number, manager_id: number | null) => ({ id, manager_id }) as OrgChartNode;
const PANE = { width: 1500, height: 560 };

/** One head, `teams` heads below, `size` staff under each. */
function company(teams: number, size: number): OrgChartNode[] {
    const nodes = [person(1, null)];
    for (let i = 0; i < teams; i++) {
        nodes.push(person(100 + i, 1));
        for (let j = 0; j < size; j++) {
            nodes.push(person(1000 + i * 100 + j, 100 + i));
        }
    }
    return nodes;
}

const layoutOf = (nodes: OrgChartNode[], folded = new Set<number>()) => {
    const { visibleIds, edges } = visibleGraph(nodes, folded);
    return layoutPositions([...visibleIds], edges, 'TB', visibleGraph(nodes, new Set()).edges);
};

test('a big company opens with whole levels folded, a small one opens in full', () => {
    const big = company(16, 45);
    const { visibleIds } = visibleGraph(big, startingFolds(big, 'TB', PANE));
    assert.equal(visibleIds.size, 17);
    assert.equal(startingFolds(company(2, 3), 'TB', PANE).size, 0);
});

test('a single tree never opens as one card, even on a narrow screen', () => {
    const big = company(16, 45);
    assert.equal(visibleGraph(big, startingFolds(big, 'TB', { width: 300, height: 300 })).visibleIds.size, 17);
});

test('several trees may open as their heads alone, and a manager loop does not stop the chart opening', () => {
    const many = Array.from({ length: 5 }, (_, i) =>
        company(16, 20).map((n) => person(n.id + i * 10000, n.manager_id && n.manager_id + i * 10000)),
    ).flat();
    assert.equal(visibleGraph(many, startingFolds(many, 'TB', PANE)).visibleIds.size, 5);
    const loop = [person(1, 2), person(2, 1), person(3, null)];
    assert.equal(startingFolds(loop, 'TB', PANE).size, 0);
});

test('people with neither a manager nor reports sit in a grid below the trees, eight to a row', () => {
    const nodes = [...company(3, 2), ...Array.from({ length: 26 }, (_, i) => person(5000 + i, null))];
    const lone = loneIds(nodes);
    assert.equal(lone.size, 26);
    for (const folded of [new Set<number>(), new Set([1])]) {
        const positions = layoutOf(nodes, folded);
        const trees = layoutBounds(new Map([...positions].filter(([id]) => !lone.has(id))))!;
        const grid = [...lone].map((id) => positions.get(id)!);
        assert.ok(Math.min(...grid.map((p) => p.y)) > trees.y + trees.height);
        assert.equal(new Set(grid.map((p) => p.y)).size, 4);
        assert.equal(new Set(grid.map((p) => p.x)).size, 8);
        const box = layoutBounds(new Map([...lone].map((id) => [id, positions.get(id)!])))!;
        assert.ok(Math.abs(box.x + box.width / 2 - (trees.x + trees.width / 2)) < 1, 'the grid is not centred on the trees');
    }
});

test('on a very wide chart every level still shows on the minimap, and one colour shares bars', () => {
    const positions = layoutOf(company(16, 45));
    const scale = mapScale(positions, 'TB')!;
    assert.ok(scale.width <= 280 && scale.height <= 140);
    const bars = mapBars(positions, () => 'red', scale, 'TB');
    assert.equal(new Set(bars.map((b) => b.y)).size, 3);
    assert.ok(bars.every((b) => b.width >= 2 && b.height >= 2));
    assert.ok(bars.length < positions.size / 2);
    assert.ok(bars.every((b) => b.x >= 0 && b.x + b.width <= scale.width + 2));
});

test('the frame stays inside the minimap and big enough to grab, wherever the camera is', () => {
    const scale = mapScale(layoutOf(company(16, 45)), 'TB')!;
    for (const x of [-1e6, 0, 1e5, 1e7]) {
        const f = mapFrame({ x, y: 0, width: 600, height: 200 }, scale);
        assert.ok(f.width >= 12 && f.height >= 12);
        assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.width <= scale.width && f.y + f.height <= scale.height);
    }
});

test('a click on the minimap centres that spot, and an axis the chart fits on does not move', () => {
    const bounds = { x: 0, y: 0, width: 100000, height: 500 };
    const view = { x: 0, y: -100, width: 2000, height: 800 };
    assert.deepEqual(viewCentredOn({ x: 50000, y: 480 }, view, bounds), { x: 49000, y: -100 });
    assert.deepEqual(viewCentredOn({ x: 9e9, y: 0 }, view, bounds), { x: 99000, y: -100 });
    assert.equal(showsWhole(view, bounds), false);
    assert.equal(showsWhole(view, { x: 0, y: 0, width: 1500, height: 500 }), true);
    const scale = mapScale(new Map([[1, { x: 40, y: 20 }], [2, { x: 90000, y: 400 }]]), 'TB')!; // prettier-ignore
    const back = chartPoint({ x: 8 + NODE_W * scale.kx, y: 8 + NODE_H * scale.ky }, scale);
    assert.ok(Math.abs(back.x - 40 - NODE_W) < 1e-6 && Math.abs(back.y - 20 - NODE_H) < 1e-6);
});

test('hovering the minimap never moves the chart after a drag whose release was missed', () => {
    const map = readFileSync(join(import.meta.dirname, '../../resources/js/modules/employee/components/org-chart/org-minimap.tsx'), 'utf8');
    assert.match(map, /if \(\(e\.buttons & 1\) === 0\) \{\s*grab\.current = null;\s*\}\s*if \(grab\.current\) \{\s*moveTo/);
});

test('the zoom buttons take the dark card colours in dark mode only', () => {
    const tab = readFileSync(join(import.meta.dirname, '../../resources/js/modules/employee/components/org-chart/org-chart-tab.tsx'), 'utf8');
    assert.match(tab, /<Controls [^>]*className=\{DARK_CONTROLS\}/);
    const classes = tab.match(/const DARK_CONTROLS =\s*'([^']+)'/)![1].split(' ');
    assert.ok(classes.every((c) => c.startsWith('dark:')));
    assert.ok(classes.includes('dark:[--xy-controls-button-background-color:var(--card)]'));
});

test('the chart is laid out only once its opening folds are known, so it never opens by folding away', () => {
    const tab = readFileSync(join(import.meta.dirname, '../../resources/js/modules/employee/components/org-chart/org-chart-tab.tsx'), 'utf8');
    assert.match(tab, /if \(!layout \|\| !opened\) \{\s*return null;/);
    assert.match(tab, /const mountCanvas = painted && layout != null;/);
});

test('collapse all goes back to the view the chart opened with, or folds to the heads when the whole chart fits', () => {
    const tab = readFileSync(join(import.meta.dirname, '../../resources/js/modules/employee/components/org-chart/org-chart-tab.tsx'), 'utf8');
    assert.equal(tab.match(/openingFolds\(\)/g)?.length, 2, 'the opening and the button share one rule');
    assert.match(tab, /const folded = opening\.size > 0 \? opening : new Set\(withReports\);/);
    assert.match(tab, /collapsed: prev\.collapsed\.size > 0 \? new Set\(\) : folded, focus: null/);
});
