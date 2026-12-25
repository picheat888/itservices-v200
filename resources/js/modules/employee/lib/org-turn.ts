// The turn between a vertical and a horizontal org chart: cards sweep around one person, on screen, in pixels.
import { easeInOut, type Point } from './org-motion.ts';
import { NODE_H, NODE_W } from './org-tree.ts';

export type View = { x: number; y: number; zoom: number };

/** Where a card sits as seen from the person the chart turns around. */
type Spoke = { angle: number; reach: number };
type Trip = { from: Spoke; to: Spoke; sweep: number; delay: number };

/** A planned turn: the path of the person in the middle, and every other card's trip around them. */
export type Turn = { hubFrom: Point; hubTo: Point; zoomFrom: number; zoomTo: number; trips: Map<number, Trip> };

/** The most cards copied for a turn; past this the chart changes in one step. */
export const MAX_TURNING = 200;

/** How much of the turn the cards farthest from the middle wait before they start. */
const MAX_DELAY = 0.18;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** The middle of a card on screen. */
function middleOf(place: Point, view: View): Point {
    return { x: (place.x + NODE_W / 2) * view.zoom + view.x, y: (place.y + NODE_H / 2) * view.zoom + view.y };
}

/** A trip that starts or ends far off screen is shortened to little more than `far`, so nothing crosses the screen at a blur. */
function spokeTo(spot: Point, hub: Point, far: number): Spoke {
    const x = spot.x - hub.x;
    const y = spot.y - hub.y;
    const reach = Math.hypot(x, y);
    return { angle: Math.atan2(y, x), reach: reach <= far ? reach : far + Math.log1p((reach - far) / far) * far * 0.25 };
}

/** Plans the turn of the cards in both layouts around `hub`, each the shorter way round. Null when `hub` is not in both. */
export function plotTurn(
    before: Map<number, Point>,
    after: Map<number, Point>,
    from: View,
    to: View,
    hub: number,
    pane: { width: number; height: number },
): Turn | null {
    const hubBefore = before.get(hub);
    const hubAfter = after.get(hub);
    if (!hubBefore || !hubAfter) {
        return null;
    }
    const hubFrom = middleOf(hubBefore, from);
    const hubTo = middleOf(hubAfter, to);
    const far = Math.hypot(pane.width, pane.height) || 1;
    const trips = new Map<number, Trip>();
    for (const [id, place] of before) {
        const next = after.get(id);
        if (!next) {
            continue;
        }
        const start = spokeTo(middleOf(place, from), hubFrom, far);
        const end = spokeTo(middleOf(next, to), hubTo, far);
        const turn = end.angle - start.angle;
        trips.set(id, {
            from: start,
            to: end,
            sweep: Math.atan2(Math.sin(turn), Math.cos(turn)),
            delay: Math.min(1, Math.min(start.reach, end.reach) / far) * MAX_DELAY,
        });
    }
    return { hubFrom, hubTo, zoomFrom: from.zoom, zoomTo: to.zoom, trips };
}

/** The zoom `t` (0 to 1) of the way through the turn. */
export function turnZoom(turn: Turn, t: number): number {
    return mix(turn.zoomFrom, turn.zoomTo, easeInOut(t));
}

/** The middle of a card on screen `t` (0 to 1) of the way through the turn. */
export function turnSpot(turn: Turn, id: number, t: number): Point | null {
    const trip = turn.trips.get(id);
    if (!trip) {
        return null;
    }
    const moved = easeInOut(t);
    const k = easeInOut((t - trip.delay) / (1 - MAX_DELAY));
    const angle = trip.from.angle + trip.sweep * k;
    const reach = mix(trip.from.reach, trip.to.reach, k);
    return {
        x: mix(turn.hubFrom.x, turn.hubTo.x, moved) + Math.cos(angle) * reach,
        y: mix(turn.hubFrom.y, turn.hubTo.y, moved) + Math.sin(angle) * reach,
    };
}

/** The SVG path of a line from a head to a report; `across` goes from 0 (vertical chart) to 1 (horizontal chart). */
export function turnLine(head: Point, report: Point, zoom: number, across: number): string {
    const down = 1 - across;
    const a = { x: head.x + (NODE_W / 2) * zoom * across, y: head.y + (NODE_H / 2) * zoom * down };
    const b = { x: report.x - (NODE_W / 2) * zoom * across, y: report.y - (NODE_H / 2) * zoom * down };
    const halfX = ((b.x - a.x) / 2) * across;
    const halfY = ((b.y - a.y) / 2) * down;
    const points = [a, { x: a.x + halfX, y: a.y + halfY }, { x: b.x - halfX, y: b.y - halfY }, b];
    return `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`;
}
