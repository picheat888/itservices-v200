// Org chart minimap geometry: squeezes a chart that is very wide (or very tall) into a small map, one bar row per level.
import type { Box, Point } from './org-motion.ts';
import { layoutBounds, NODE_H, NODE_W, type OrgDir } from './org-tree.ts';

/** Space around the bars, in map pixels. */
const PAD = 8;
/** The largest map, padding included; a sideways chart gets a tall one. */
const MAX_SIZE: Record<OrgDir, { width: number; height: number }> = { TB: { width: 280, height: 140 }, LR: { width: 170, height: 240 } };
const MIN_SIDE = 48;
/** Map pixels per chart unit at most, so a small chart makes a small map. */
const MAX_SCALE = 0.09;
const MIN_BAR = 2;
const MIN_FRAME = 12;

/** How the chart lands on the map: each axis has its own scale. */
export type MapScale = { width: number; height: number; bounds: Box; kx: number; ky: number };

/** One bar: a card, or neighbouring cards of one colour too close to tell apart. */
export type MapBar = Box & { color: string };

/** The map for a layout, or null for an empty one. */
export function mapScale(positions: Map<number, Point> | null, dir: OrgDir): MapScale | null {
    const bounds = layoutBounds(positions);
    if (!bounds) {
        return null;
    }
    const max = MAX_SIZE[dir];
    const kx = Math.min(MAX_SCALE, (max.width - PAD * 2) / bounds.width);
    const ky = Math.min(MAX_SCALE, (max.height - PAD * 2) / bounds.height);
    return {
        width: Math.max(MIN_SIDE, bounds.width * kx + PAD * 2),
        height: Math.max(MIN_SIDE, bounds.height * ky + PAD * 2),
        bounds,
        kx,
        ky,
    };
}

/** Every card as a bar at least MIN_BAR pixels long; cards of one colour that touch on a level share a bar. */
export function mapBars(positions: Map<number, Point>, colorOf: (id: number) => string, scale: MapScale, dir: OrgDir): MapBar[] {
    const { bounds, kx, ky } = scale;
    const along = dir === 'TB' ? 'x' : 'y';
    const size = dir === 'TB' ? 'width' : 'height';
    const level = dir === 'TB' ? 'y' : 'x';
    const cards = [...positions].sort(([, a], [, b]) => a[level] - b[level] || a[along] - b[along]);
    const bars: MapBar[] = [];
    for (const [id, p] of cards) {
        const bar: MapBar = {
            x: PAD + (p.x - bounds.x) * kx,
            y: PAD + (p.y - bounds.y) * ky,
            width: Math.max(MIN_BAR, NODE_W * kx),
            height: Math.max(MIN_BAR, NODE_H * ky),
            color: colorOf(id),
        };
        const last = bars[bars.length - 1];
        const touches = last && last[level] === bar[level] && last[along] + last[size] >= bar[along] - 0.5;
        if (touches && last.color === bar.color) {
            last[size] = bar[along] + bar[size] - last[along];
        } else {
            bars.push(bar);
        }
    }
    return bars;
}

/** The frame around the part on screen, kept inside the map and big enough to see and grab. */
export function mapFrame(view: Box, { width, height, bounds, kx, ky }: MapScale): Box {
    const span = (start: number, end: number, limit: number) => {
        const middle = Math.min(limit - MIN_FRAME / 2 - 1, Math.max(MIN_FRAME / 2 + 1, (start + end) / 2));
        const from = Math.min(Math.max(1, start), middle - MIN_FRAME / 2);
        const to = Math.max(Math.min(limit - 1, end), middle + MIN_FRAME / 2);
        return [from, to - from];
    };
    const left = PAD + (view.x - bounds.x) * kx;
    const top = PAD + (view.y - bounds.y) * ky;
    const [x, w] = span(left, left + view.width * kx, width);
    const [y, h] = span(top, top + view.height * ky, height);
    return { x, y, width: w, height: h };
}

/** Whether the screen already shows every card, give or take a pixel's worth of rounding. */
export function showsWhole(view: Box, bounds: Box): boolean {
    return (
        view.x <= bounds.x + 1 &&
        view.y <= bounds.y + 1 &&
        view.x + view.width >= bounds.x + bounds.width - 1 &&
        view.y + view.height >= bounds.y + bounds.height - 1
    );
}

/** The chart point under a point of the map. */
export function chartPoint(at: Point, { bounds, kx, ky }: MapScale): Point {
    return { x: bounds.x + (at.x - PAD) / kx, y: bounds.y + (at.y - PAD) / ky };
}

/** The view's new top-left corner once centred on `centre`; an axis the chart already fits on stays where it is. */
export function viewCentredOn(centre: Point, view: Box, bounds: Box): Point {
    const move = (at: number, start: number, length: number, from: number, size: number) =>
        start <= from && start + length >= from + size ? start : Math.min(from + size, Math.max(from, at)) - length / 2;
    return {
        x: move(centre.x, view.x, view.width, bounds.x, bounds.width),
        y: move(centre.y, view.y, view.height, bounds.y, bounds.height),
    };
}
