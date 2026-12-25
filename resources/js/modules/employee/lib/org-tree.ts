import type { OrgChartNode } from '@/shared/types';
import type { Node } from '@xyflow/react';

/** Fixed node box used for both rendering and the layout. */
export const NODE_W = 292;
export const NODE_H = 106;

/** Chart orientation: top-to-bottom or left-to-right. */
export type OrgDir = 'TB' | 'LR';

/** Data carried by each React Flow node (the record + UI state + callbacks). */
export type OrgNodeData = OrgChartNode & {
    collapsed: boolean;
    hasReports: boolean;
    isRoot: boolean;
    selected: boolean;
    dimmed: boolean;
    /** The other-language name, set only while a search matched the card through it. */
    searchName: string | null;
    dir: OrgDir;
    color: string;
    onToggle: (id: number) => void;
    [key: string]: unknown;
};

export type OrgFlowNode = Node<OrgNodeData, 'orgNode'>;

// Per-department OKLCH hue; unknown codes fall back to a stable hash
const DEPT_HUE: Record<string, number> = {
    OPS: 255,
    PRD: 150,
    QA: 305,
    FIN: 185,
    LOG: 70,
    HR: 25,
    IT: 230,
    SAL: 340,
    ENG: 115,
    RND: 200,
};

/** Stable hue (0–360) derived from a string, for departments not in DEPT_HUE. */
function hashHue(key: string): number {
    let h = 0;
    for (let i = 0; i < key.length; i++) {
        h = (h * 31 + key.charCodeAt(i)) % 360;
    }
    return h;
}

/** Decorative accent colour for a department code (bars, borders, minimap). */
export function deptColor(code: string | null, l = 0.6, c = 0.14): string {
    if (!code) {
        return `oklch(${l} 0.03 250)`;
    }
    const hue = DEPT_HUE[code] ?? hashHue(code);
    return `oklch(${l} ${c} ${hue})`;
}

// Lightness tuned so text on/in a department colour passes 4.5:1 (ratios measured across every hue)
const FILL_L = 0.52;
const INK_LIGHT_L = 0.46;
const INK_DARK_L = 0.8;

/** Solid department fill that carries white text (avatar initials), ≥4.7:1. */
export function deptFill(code: string | null): string {
    return deptColor(code, FILL_L);
}

/** Department-coloured small text on its own tint: `light` ≥5.2:1 on white, `dark` ≥7.5:1 on the dark card. */
export function deptInk(code: string | null): { light: string; dark: string } {
    return { light: deptColor(code, INK_LIGHT_L), dark: deptColor(code, INK_DARK_L) };
}

/** Children by manager id; a missing or out-of-set manager files under `null` (the roots). */
export function buildChildrenIndex(nodes: OrgChartNode[]): Map<number | null, OrgChartNode[]> {
    const ids = new Set(nodes.map((n) => n.id));
    const index = new Map<number | null, OrgChartNode[]>();
    for (const n of nodes) {
        const key = n.manager_id != null && ids.has(n.manager_id) ? n.manager_id : null;
        let arr = index.get(key);
        if (!arr) {
            arr = [];
            index.set(key, arr);
        }
        arr.push(n);
    }
    return index;
}

/** The forest roots — people whose manager is not in the list. */
export function rootIds(nodes: OrgChartNode[]): Set<number> {
    return new Set((buildChildrenIndex(nodes).get(null) ?? []).map((n) => n.id));
}

/** Visible ids, parent→child edges and tier count, skipping collapsed subtrees. */
export function visibleGraph(
    nodes: OrgChartNode[],
    collapsed: Set<number>,
): { visibleIds: Set<number>; edges: { source: number; target: number }[]; levels: number } {
    const index = buildChildrenIndex(nodes);
    const visibleIds = new Set<number>();
    const edges: { source: number; target: number }[] = [];
    const seen = new Set<number>();
    let maxDepth = 0;

    // `seen` stops a manager_id cycle from recursing forever
    const walk = (n: OrgChartNode, depth: number) => {
        if (seen.has(n.id)) {
            return;
        }
        seen.add(n.id);
        visibleIds.add(n.id);
        maxDepth = Math.max(maxDepth, depth);
        if (collapsed.has(n.id)) {
            return;
        }
        for (const child of index.get(n.id) ?? []) {
            edges.push({ source: n.id, target: child.id });
            walk(child, depth + 1);
        }
    };
    (index.get(null) ?? []).forEach((root) => walk(root, 0));

    return { visibleIds, edges, levels: visibleIds.size ? maxDepth + 1 : 0 };
}

/** Every node id that has at least one listed direct report. */
export function nodesWithReports(nodes: OrgChartNode[]): Set<number> {
    const index = buildChildrenIndex(nodes);
    const result = new Set<number>();
    for (const [managerId, children] of index) {
        if (managerId != null && children.length > 0) {
            result.add(managerId);
        }
    }
    return result;
}

/**
 * Gaps between cards on one row: `staff` between people of the same head, `team` between neighbouring teams
 * further down, `tree` between separate trees; `rank` is the gap between levels.
 */
const GAPS: Record<OrgDir, { staff: number; team: number; tree: number; rank: number }> = {
    TB: { staff: 36, team: 72, tree: 144, rank: 84 },
    LR: { staff: 24, team: 48, tree: 96, rank: 110 },
};

/** The group of people with neither a head nor staff: cards on one line, and the space its heading takes past the trees. */
const LONE_PER_LINE: Record<OrgDir, number> = { TB: 8, LR: 10 };
const LONE_GAP = 170;

/** A laid-out subtree: centre offsets of the leftmost and rightmost card on each level or any level below it, relative to its head. */
type SubtreeShape = { lo: number[]; hi: number[]; size: number };

/** Staff by head from parent→child edges, each person under their first head only; `known` (if given) drops anyone else. */
function teamsOf(edges: { source: number; target: number }[], known?: Set<number>): { staff: Map<number, number[]>; hasHead: Set<number> } {
    const staff = new Map<number, number[]>();
    const hasHead = new Set<number>();
    for (const e of edges) {
        if ((known && (!known.has(e.source) || !known.has(e.target))) || hasHead.has(e.target)) {
            continue;
        }
        hasHead.add(e.target);
        const team = staff.get(e.source);
        if (team) {
            team.push(e.target);
        } else {
            staff.set(e.source, [e.target]);
        }
    }
    return { staff, hasHead };
}

/** A head and everyone under them, counting a manager loop once. */
function teamMembers(id: number, staff: Map<number, number[]>): Set<number> {
    const members = new Set<number>();
    const queue = [id];
    while (queue.length > 0) {
        const next = queue.pop()!;
        if (members.has(next)) {
            continue;
        }
        members.add(next);
        queue.push(...(staff.get(next) ?? []));
    }
    return members;
}

/** How many people a head leads, themselves included. */
function teamSize(id: number, staff: Map<number, number[]>): number {
    return teamMembers(id, staff).size;
}

/**
 * Tidy tree positions by id (Reingold–Tilford): every head sits centred over their staff, staff stay side by side,
 * and each team keeps its own band, so no card of one team sits above or below another team's cards.
 * People with no head and no staff form a grid of their own past the last level, centred on the trees.
 * Pass only the cards in view, so a folded team gives its room to its neighbours, and `fullEdges` (the chart with
 * nothing folded) so the trees keep their order and a head whose team is folded keeps their tree's place.
 */
export function layoutPositions(
    ids: number[],
    edges: { source: number; target: number }[],
    dir: OrgDir = 'TB',
    fullEdges?: { source: number; target: number }[],
): Map<number, { x: number; y: number }> {
    const gaps = GAPS[dir];
    const step = dir === 'TB' ? NODE_W : NODE_H;
    const known = new Set(ids);
    const { staff, hasHead } = teamsOf(edges, known);
    const fullStaff = fullEdges ? teamsOf(fullEdges).staff : staff;

    // Offset of each card from its head's centre, filled bottom-up
    const offset = new Map<number, number>();
    const visited = new Set<number>();
    const gapAt = (row: number) => (row === 0 ? gaps.staff : gaps.team);

    const layOut = (id: number): SubtreeShape => {
        visited.add(id);
        const kids = (staff.get(id) ?? []).filter((k) => !visited.has(k));
        const shapes = kids.map(layOut);
        if (shapes.length === 0) {
            return { lo: [0], hi: [0], size: 1 };
        }

        // Pack the teams left to right, then centre the head between the first and the last
        const packed = packFromLeft(shapes, step, gapAt);
        const middle = packed[packed.length - 1] / 2;
        const placed = packed.map((x) => x - middle);

        const lo = [0];
        const hi = [0];
        shapes.forEach((shape, i) => {
            offset.set(kids[i], placed[i]);
            shape.lo.forEach((v, row) => {
                lo[row + 1] = Math.min(lo[row + 1] ?? Infinity, v + placed[i]);
                hi[row + 1] = Math.max(hi[row + 1] ?? -Infinity, shape.hi[row] + placed[i]);
            });
        });
        // Each level also claims the width of the levels below, so a neighbouring team never sits over this one
        for (let row = lo.length - 2; row >= 0; row--) {
            lo[row] = Math.min(lo[row], lo[row + 1]);
            hi[row] = Math.max(hi[row], hi[row + 1]);
        }
        return { lo, hi, size: 1 + shapes.reduce((sum, s) => sum + s.size, 0) };
    };

    // Trees biggest first, then people with no head and no staff in a grid past the last level
    const roots = ids.filter((id) => !hasHead.has(id));
    const trees = roots.filter((id) => fullStaff.has(id)).map((id) => ({ id, shape: layOut(id), size: teamSize(id, fullStaff) }));
    trees.sort((a, b) => b.size - a.size);
    const lone = roots.filter((id) => !fullStaff.has(id));
    lone.forEach((id) => visited.add(id));
    // A manager cycle has no root: show its members as lone cards
    ids.filter((id) => !visited.has(id)).forEach((id) => lone.push(id));

    const across = new Map<number, number>();
    const depthOf = new Map<number, number>();
    const place = (id: number, at: number, depth: number) => {
        across.set(id, at);
        depthOf.set(id, depth);
        for (const kid of staff.get(id) ?? []) {
            if (offset.has(kid) && !across.has(kid)) {
                place(kid, at + offset.get(kid)!, depth + 1);
            }
        }
    };

    let cursor = step / 2;
    for (const { id, shape } of trees) {
        const at = cursor - Math.min(...shape.lo);
        place(id, at, 0);
        cursor = at + Math.max(...shape.hi) + step + gaps.tree;
    }

    const depthSize = dir === 'TB' ? NODE_H : NODE_W;
    const positions = new Map<number, { x: number; y: number }>();
    const put = (id: number, middle: number, depth: number) =>
        positions.set(id, dir === 'TB' ? { x: middle - NODE_W / 2, y: depth } : { x: depth, y: middle - NODE_H / 2 });

    let treesEnd = 0;
    for (const [id, middle] of across) {
        const depth = depthOf.get(id)! * (depthSize + gaps.rank);
        treesEnd = Math.max(treesEnd, depth + depthSize);
        put(id, middle, depth);
    }

    const perLine = Math.min(lone.length, LONE_PER_LINE[dir]);
    const lineLength = perLine * (step + gaps.staff) - gaps.staff;
    const loneStart = trees.length > 0 ? (cursor - step / 2 - gaps.tree - lineLength) / 2 : 0;
    const loneDepth = trees.length > 0 ? treesEnd + LONE_GAP : 0;
    lone.forEach((id, i) => {
        const line = Math.floor(i / perLine);
        put(id, loneStart + step / 2 + (i % perLine) * (step + gaps.staff), loneDepth + line * (depthSize + gaps.staff));
    });
    return positions;
}

/** People with no listed head and no listed staff; the chart shows them as a group of their own. */
export function loneIds(nodes: OrgChartNode[]): Set<number> {
    const heads = nodesWithReports(nodes);
    return new Set([...rootIds(nodes)].filter((id) => !heads.has(id)));
}

/** The smallest zoom the chart may open at: below this a card is a speck. */
const START_ZOOM = 0.2;

/**
 * The heads to fold when the chart opens: as many whole levels as fit `pane` at START_ZOOM or closer stay open.
 * A single tree always opens to its second level, so the chart never starts as one card.
 */
export function startingFolds(nodes: OrgChartNode[], dir: OrgDir, pane: { width: number; height: number }): Set<number> {
    const index = buildChildrenIndex(nodes);
    const fullEdges = visibleGraph(nodes, new Set()).edges;
    const roots = (index.get(null) ?? []).map((n) => n.id);
    const levelOf = new Map<number, number>(roots.map((id) => [id, 0]));
    for (const { source, target } of fullEdges) {
        levelOf.set(target, levelOf.get(source)! + 1);
    }
    const heads = [...levelOf].filter(([id]) => index.has(id));
    const foldedFrom = (level: number) => new Set(heads.filter(([, at]) => at >= level).map(([id]) => id));
    const fits = (folded: Set<number>) => {
        const { visibleIds, edges } = visibleGraph(nodes, folded);
        const bounds = layoutBounds(layoutPositions([...visibleIds], edges, dir, fullEdges));
        return bounds != null && bounds.width * START_ZOOM <= pane.width && bounds.height * START_ZOOM <= pane.height;
    };

    let level = roots.length === 1 ? 1 : 0;
    const deepest = Math.max(0, ...levelOf.values());
    while (level < deepest && fits(foldedFrom(level + 1))) {
        level++;
    }
    return foldedFrom(level);
}

/** The box around every card of a layout, or null for none. */
export function layoutBounds(
    positions: Map<number, { x: number; y: number }> | null,
): { x: number; y: number; width: number; height: number } | null {
    if (!positions || positions.size === 0) {
        return null;
    }
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { x, y } of positions.values()) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + NODE_W);
        bottom = Math.max(bottom, y + NODE_H);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The box the camera frames after `id` folds or opens their team: their card alone after a fold (`withTeam` false),
 * or their card and everyone now open under them along `edges` after an unfold. Null when the card is not laid out.
 */
export function teamBounds(
    id: number,
    positions: Map<number, { x: number; y: number }>,
    edges: { source: number; target: number }[],
    withTeam: boolean,
): { x: number; y: number; width: number; height: number } | null {
    if (!positions.has(id)) {
        return null;
    }
    const members = withTeam ? teamMembers(id, teamsOf(edges).staff) : new Set([id]);
    return layoutBounds(new Map([...members].filter((m) => positions.has(m)).map((m) => [m, positions.get(m)!])));
}

/** Sibling subtree centres packed as tightly as their shapes allow, the first at 0 and each next one pushed right. */
function packFromLeft(shapes: SubtreeShape[], step: number, gapAt: (row: number) => number): number[] {
    const rightEdge: number[] = [];
    return shapes.map((shape, i) => {
        let x = i === 0 ? 0 : -Infinity;
        shape.lo.forEach((v, row) => {
            if (rightEdge[row] !== undefined) {
                x = Math.max(x, rightEdge[row] - v + step + gapAt(row));
            }
        });
        shape.hi.forEach((v, row) => (rightEdge[row] = Math.max(rightEdge[row] ?? -Infinity, v + x)));
        return x;
    });
}
