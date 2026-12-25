// Org chart layout: every head sits centred over their staff, staff stay side by side, each team keeps its own band, no cards overlap, in both directions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutBounds, layoutPositions, NODE_H, NODE_W, type OrgDir } from '../../resources/js/modules/employee/lib/org-tree.ts';

type Edge = { source: number; target: number };

/** Builds ids + edges from [id, managerId] pairs, walking from the roots like visibleGraph does. */
function tree(pairs: [number, number | null][]): { ids: number[]; edges: Edge[] } {
    return {
        ids: pairs.map(([id]) => id),
        edges: pairs.filter(([, m]) => m != null).map(([id, m]) => ({ source: m as number, target: id })),
    };
}

/** A department shaped like the one that showed the bug: a head with 10 staff, one with 4 staff, one with 1, next to a sister department. */
function departmentFixture(): { ids: number[]; edges: Edge[] } {
    const pairs: [number, number | null][] = [
        [1, null],
        [2, 1],
        [3, 1],
    ];
    for (let i = 0; i < 10; i++) {
        pairs.push([100 + i, 2]);
    }
    pairs.push([200, 104]);
    for (let i = 0; i < 4; i++) {
        pairs.push([210 + i, 107]);
    }
    for (let i = 0; i < 6; i++) {
        pairs.push([300 + i, 3]);
        pairs.push([400 + i, 300 + i]);
    }
    return tree(pairs);
}

/** A seeded random org of a few hundred people with wide and uneven teams, plus people with no manager. */
function randomOrgFixture(seed = 7): { ids: number[]; edges: Edge[] } {
    let s = seed;
    const rand = () => {
        s = (s * 1103515245 + 12345) % 2147483648;
        return s / 2147483648;
    };
    const pairs: [number, number | null][] = [
        [1, null],
        [2, null],
        [3, null],
    ];
    let next = 4;
    const grow = (head: number, depth: number) => {
        if (depth >= 5) {
            return;
        }
        const staff = Math.floor(rand() * (depth === 1 ? 14 : 7));
        for (let i = 0; i < staff; i++) {
            const id = next++;
            pairs.push([id, head]);
            if (rand() < 0.35) {
                grow(id, depth + 1);
            }
        }
    };
    grow(1, 0);
    grow(2, 1);
    for (let i = 0; i < 5; i++) {
        pairs.push([next++, null]);
    }
    return tree(pairs);
}

/** Card centres on the breadth axis (x for TB, y for LR) and the depth axis. */
function centres(positions: Map<number, { x: number; y: number }>, dir: OrgDir) {
    const out = new Map<number, { across: number; depth: number }>();
    for (const [id, p] of positions) {
        out.set(id, dir === 'TB' ? { across: p.x + NODE_W / 2, depth: p.y } : { across: p.y + NODE_H / 2, depth: p.x });
    }
    return out;
}

function staffOf(edges: Edge[]): Map<number, number[]> {
    const map = new Map<number, number[]>();
    for (const e of edges) {
        map.set(e.source, [...(map.get(e.source) ?? []), e.target]);
    }
    return map;
}

function assertTidy(fixture: { ids: number[]; edges: Edge[] }, dir: OrgDir) {
    const positions = layoutPositions(fixture.ids, fixture.edges, dir);
    const c = centres(positions, dir);
    const breadth = dir === 'TB' ? NODE_W : NODE_H;

    assert.equal(positions.size, fixture.ids.length);

    for (const [head, staff] of staffOf(fixture.edges)) {
        const across = staff.map((id) => c.get(id)!.across).sort((a, b) => a - b);
        const mid = (across[0] + across[across.length - 1]) / 2;
        assert.ok(Math.abs(c.get(head)!.across - mid) < 1, `${dir}: head ${head} is not centred over their staff`);

        const row = c.get(staff[0])!.depth;
        const between = [...c].filter(
            ([id, p]) => !staff.includes(id) && p.depth === row && p.across > across[0] && p.across < across[across.length - 1],
        );
        assert.deepEqual(
            between.map(([id]) => id),
            [],
            `${dir}: another card sits between the staff of head ${head}`,
        );
    }

    // Each team keeps its own band: no card of a neighbouring team sits above or below any of its cards
    const staffByHead = staffOf(fixture.edges);
    const band = (id: number): [number, number] => {
        let lo = c.get(id)!.across - breadth / 2;
        let hi = lo + breadth;
        for (const kid of staffByHead.get(id) ?? []) {
            const [a, b] = band(kid);
            lo = Math.min(lo, a);
            hi = Math.max(hi, b);
        }
        return [lo, hi];
    };
    for (const [head, team] of staffByHead) {
        const bands = team.map(band).sort((a, b) => a[0] - b[0]);
        for (let i = 0; i + 1 < bands.length; i++) {
            assert.ok(bands[i][1] <= bands[i + 1][0], `${dir}: two teams under head ${head} share a band`);
        }
    }

    const all = [...c.values()];
    for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
            if (all[i].depth === all[j].depth) {
                assert.ok(Math.abs(all[i].across - all[j].across) >= breadth, `${dir}: two cards overlap`);
            }
        }
    }
}

test('a department head sits centred over their staff and the staff stay side by side (top to bottom)', () => {
    assertTidy(departmentFixture(), 'TB');
});

test('a department head sits centred over their staff and the staff stay side by side (left to right)', () => {
    assertTidy(departmentFixture(), 'LR');
});

test('a large uneven org keeps every team together with no overlapping cards', () => {
    assertTidy(randomOrgFixture(), 'TB');
    assertTidy(randomOrgFixture(), 'LR');
});

test('a small team next to a deep, wide one stays beside it instead of above its lower rows', () => {
    // Head 1 has a deep team (2 → 20 → 8 staff) and a small one (3 → 30, 31) beside it
    const pairs: [number, number | null][] = [
        [1, null],
        [2, 1],
        [3, 1],
        [20, 2],
        [30, 3],
        [31, 3],
    ];
    for (let i = 0; i < 8; i++) {
        pairs.push([200 + i, 20]);
    }
    const fixture = tree(pairs);
    assertTidy(fixture, 'TB');
    assertTidy(fixture, 'LR');
    const p = layoutPositions(fixture.ids, fixture.edges, 'TB');
    const deepEnd = Math.max(...[2, 20, ...pairs.filter(([, m]) => m === 20).map(([id]) => id)].map((id) => p.get(id)!.x)) + NODE_W;
    assert.ok(Math.min(p.get(3)!.x, p.get(30)!.x, p.get(31)!.x) >= deepEnd, 'the small team sits over the deep team');
});

test('each level is one row, one rank step apart', () => {
    const { ids, edges } = departmentFixture();
    const tb = layoutPositions(ids, edges, 'TB');
    assert.equal(tb.get(1)!.y, 0);
    assert.equal(tb.get(2)!.y - tb.get(1)!.y, tb.get(104)!.y - tb.get(2)!.y);
    assert.equal(tb.get(200)!.y, tb.get(210)!.y);
    const lr = layoutPositions(ids, edges, 'LR');
    assert.equal(lr.get(1)!.x, 0);
    assert.equal(lr.get(200)!.x, lr.get(210)!.x);
});

test('separate trees never interleave and people with no manager and no staff sit below them', () => {
    const { ids, edges } = tree([
        [1, null],
        [9, null],
        [2, 1],
        [3, 1],
        [4, null],
        [5, 4],
        [6, 5],
        [7, 5],
    ]);
    const p = layoutPositions(ids, edges, 'TB');
    const span = (members: number[]) => [Math.min(...members.map((id) => p.get(id)!.x)), Math.max(...members.map((id) => p.get(id)!.x)) + NODE_W];
    const [, firstEnd] = span([1, 2, 3]);
    const [secondStart, secondEnd] = span([4, 5, 6, 7]);
    const [firstStart] = span([1, 2, 3]);
    assert.ok(secondStart >= firstEnd || firstStart >= secondEnd, 'two trees overlap');
    const lowest = Math.max(...[1, 2, 3, 4, 5, 6, 7].map((id) => p.get(id)!.y)) + NODE_H;
    assert.ok(p.get(9)!.y > lowest, 'the lone card is not below the trees');
});

test('folding a team gives its room to the next team, as if that staff were not there', () => {
    // Head 1 leads 2 (10 staff) and 3 (2 staff); folding 2 should bring 3 right beside it
    const pairs: [number, number | null][] = [
        [1, null],
        [2, 1],
        [3, 1],
        [300, 3],
        [301, 3],
    ];
    for (let i = 0; i < 10; i++) {
        pairs.push([100 + i, 2]);
    }
    const full = tree(pairs);
    const shown = tree(pairs.filter(([, m]) => m !== 2));
    const before = layoutPositions(full.ids, full.edges, 'TB');
    const after = layoutPositions(shown.ids, shown.edges, 'TB', full.edges);
    assert.deepEqual(after, layoutPositions(shown.ids, shown.edges, 'TB'));
    assert.ok(after.get(3)!.x - after.get(2)!.x < before.get(3)!.x - before.get(2)!.x, 'the next team did not move in');
    assertTidy(shown, 'TB');
});

test('a folded tree keeps its place among the trees, and lone cards stay past the last level', () => {
    const full = tree([
        [1, null],
        [2, 1],
        [3, 1],
        [4, 1],
        [5, null],
        [6, 5],
        [9, null],
    ]);
    // Tree 1 (4 people) folded: only its head shows, smaller than tree 5
    const shown = { ids: [1, 5, 6, 9], edges: [{ source: 5, target: 6 }] };
    for (const dir of ['TB', 'LR'] as const) {
        const p = centres(layoutPositions(shown.ids, shown.edges, dir, full.edges), dir);
        assert.ok(p.get(1)!.across < p.get(5)!.across, `${dir}: the folded tree moved after the smaller one`);
        assert.ok(p.get(9)!.depth > p.get(6)!.depth, `${dir}: the lone card is not past the last level`);
    }
    // Without the full chart the folded head would count as a lone card and leave the trees
    const plain = centres(layoutPositions(shown.ids, shown.edges, 'TB'), 'TB');
    assert.ok(plain.get(1)!.depth > plain.get(6)!.depth);
});

test('with nothing folded the full chart changes nothing, so the first fold starts from the same places', () => {
    const { ids, edges } = randomOrgFixture();
    for (const dir of ['TB', 'LR'] as const) {
        assert.deepEqual(layoutPositions(ids, edges, dir, edges), layoutPositions(ids, edges, dir));
    }
});

test('the bounds of a layout cover every card', () => {
    const bounds = layoutBounds(
        new Map([
            [1, { x: -100, y: 0 }],
            [2, { x: 400, y: 190 }],
        ]),
    );
    assert.deepEqual(bounds, { x: -100, y: 0, width: 500 + NODE_W, height: 190 + NODE_H });
    assert.equal(layoutBounds(new Map()), null);
});
