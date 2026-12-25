// Org chart motion: where each card starts and ends when the chart is laid out again, and where it is part-way through.
import { NODE_H, NODE_W } from './org-tree.ts';

export type Point = { x: number; y: number };

/** A part of the chart, in chart units. */
export type Box = { x: number; y: number; width: number; height: number };

/** One card's trip: `fade` is 'in' for a card that opens, 'out' for one that closes. */
export type CardMove = { from: Point; to: Point; fade: 'in' | 'out' | null };

/** The highest head above `id` that has a place in `places`, or `id` itself; a manager loop ends the climb. */
export function topHead(id: number, managerOf: Map<number, number | null>, places: Map<number, Point>): number {
    const passed = new Set([id]);
    let top = id;
    let head = managerOf.get(id) ?? null;
    while (head != null && places.has(head) && !passed.has(head)) {
        passed.add(head);
        top = head;
        head = managerOf.get(head) ?? null;
    }
    return top;
}

/** Where the nearest head above `id` sits in `places`, if any head there; a manager loop ends the search. */
function nearestHead(id: number, places: Map<number, Point>, managerOf: Map<number, number | null>): Point | undefined {
    const passed = new Set<number>();
    let head = managerOf.get(id) ?? null;
    while (head != null && !passed.has(head)) {
        const spot = places.get(head);
        if (spot) {
            return spot;
        }
        passed.add(head);
        head = managerOf.get(head) ?? null;
    }
    return undefined;
}

/** The part of the chart a camera (`x`, `y`, `zoom`) shows on a pane `width` by `height` pixels. */
export function viewBox(view: { x: number; y: number; zoom: number }, width: number, height: number): Box {
    return { x: -view.x / view.zoom, y: -view.y / view.zoom, width: width / view.zoom, height: height / view.zoom };
}

/** The smallest box holding both boxes. */
export function joinBoxes(a: Box, b: Box): Box {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** Whether a card passes through `view` on its way from `from` to `to`. */
function passesThrough(from: Point, to: Point, view: Box): boolean {
    const left = Math.min(from.x, to.x);
    const top = Math.min(from.y, to.y);
    const right = Math.max(from.x, to.x) + NODE_W;
    const bottom = Math.max(from.y, to.y) + NODE_H;
    return left < view.x + view.width && right > view.x && top < view.y + view.height && bottom > view.y;
}

/**
 * How each card moves from the chart on screen (`shown`) to a new layout (`target`). A card that stays slides across;
 * one that opens grows out of its nearest head on screen; one that closes folds into its nearest head that stays.
 * With a `seen` box (the part of the chart the camera passes over), a card whose whole trip stays outside it goes
 * straight to its end, and a closing card outside it is not drawn, so only the cards anyone can see are redrawn.
 */
export function plotMoves(
    shown: Map<number, Point>,
    target: Map<number, Point>,
    managerOf: Map<number, number | null>,
    seen: Box | null = null,
): Map<number, CardMove> {
    const moves = new Map<number, CardMove>();
    const unseen = (from: Point, to: Point) => seen != null && !passesThrough(from, to, seen);
    for (const [id, to] of target) {
        const from = shown.get(id) ?? nearestHead(id, shown, managerOf) ?? to;
        moves.set(id, { from: unseen(from, to) ? to : from, to, fade: shown.has(id) ? null : 'in' });
    }
    for (const [id, from] of shown) {
        const to = target.has(id) ? null : (nearestHead(id, target, managerOf) ?? from);
        if (to && !unseen(from, to)) {
            moves.set(id, { from, to, fade: 'out' });
        }
    }
    return moves;
}

/** The person nearest the middle of the screen among those in both layouts, or null when there is none. */
export function personInMiddle(
    view: { x: number; y: number; zoom: number },
    before: Map<number, Point>,
    after: Map<number, Point>,
    pane: { width: number; height: number },
): number | null {
    // The middle of the screen as the top-left corner of a card there, in chart units
    const x = (pane.width / 2 - view.x) / view.zoom - NODE_W / 2;
    const y = (pane.height / 2 - view.y) / view.zoom - NODE_H / 2;
    let nearest: number | null = null;
    let shortest = Infinity;
    for (const [id, from] of before) {
        const distance = Math.hypot(from.x - x, from.y - y);
        if (after.has(id) && distance < shortest) {
            shortest = distance;
            nearest = id;
        }
    }
    return nearest;
}

/**
 * The camera after a layout change that keeps the person nearest the middle of the screen (in `before`) where they
 * were, at the same zoom, so the chart turns around them. Someone who was off screen comes to the middle. Null when
 * nobody is in both layouts.
 */
export function viewKeepingMiddle(
    view: { x: number; y: number; zoom: number },
    before: Map<number, Point>,
    after: Map<number, Point>,
    pane: { width: number; height: number },
): { x: number; y: number; zoom: number } | null {
    const id = personInMiddle(view, before, after, pane);
    const from = id == null ? undefined : before.get(id);
    const to = id == null ? undefined : after.get(id);
    if (!from || !to) {
        return null;
    }
    const spot = { x: (from.x + NODE_W / 2) * view.zoom + view.x, y: (from.y + NODE_H / 2) * view.zoom + view.y };
    const middle = { x: pane.width / 2, y: pane.height / 2 };
    const seen = spot.x >= 0 && spot.x <= pane.width && spot.y >= 0 && spot.y <= pane.height;
    const at = seen ? spot : middle;
    return { x: at.x - (to.x + NODE_W / 2) * view.zoom, y: at.y - (to.y + NODE_H / 2) * view.zoom, zoom: view.zoom };
}

/** The most cards that move at once: redrawing hundreds on every frame can crash the page on an iPad. */
const MAX_GLIDING = 120;

/** Whether few enough cards move to ease them into place; otherwise the chart goes straight to its new layout. */
export function canGlide(moves: Map<number, CardMove>): boolean {
    let moving = 0;
    for (const { from, to, fade } of moves.values()) {
        if (fade || from.x !== to.x || from.y !== to.y) {
            moving++;
        }
    }
    return moving <= MAX_GLIDING;
}

/** Quick at first, gentle into place (cubic ease-out). */
export function easeOut(t: number): number {
    return 1 - (1 - t) ** 3;
}

/** Gentle at both ends (cubic); below 0 and above 1 it stays at the ends. */
export function easeInOut(t: number): number {
    const k = Math.min(1, Math.max(0, t));
    return k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
}

/** Every card's position `t` (0 to 1) of the way through its move, eased. */
export function positionsAt(moves: Map<number, CardMove>, t: number): Map<number, Point> {
    const k = easeOut(Math.min(1, Math.max(0, t)));
    const positions = new Map<number, Point>();
    for (const [id, { from, to }] of moves) {
        positions.set(id, { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
    }
    return positions;
}

type Placement = { x: number; y: number; opacity: number | null; closing: boolean; node: object };
const placements = new WeakMap<object, Placement>();

/**
 * A card drawn at a spot, faded to `opacity` (null for none); a closing card slides under the others and can't be
 * picked or focused.
 * Gives back the same object as last time when nothing changed, so React Flow redraws only the cards that move.
 */
export function placeCard<N extends object>(
    card: N,
    position: Point,
    opacity: number | null,
    closing: boolean,
): N & { position: Point; style?: { opacity: number }; selectable?: boolean; focusable?: boolean; zIndex?: number } {
    type Placed = ReturnType<typeof placeCard<N>>;
    const last = placements.get(card);
    if (last && last.x === position.x && last.y === position.y && last.opacity === opacity && last.closing === closing) {
        return last.node as Placed;
    }
    const node: Placed = {
        ...card,
        position,
        ...(opacity != null && { style: { opacity } }),
        ...(closing && { selectable: false, focusable: false, zIndex: -1 }),
    };
    placements.set(card, { x: position.x, y: position.y, opacity, closing, node });
    return node;
}

/** Whether two values match, looking one level into plain objects. */
function sameShallow(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true;
    }
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
        return false;
    }
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/** Reuse for objects rebuilt on every fold: one built last time for the same source stays when nothing in it differs. */
function keeper(): <C extends object>(source: object, built: C) => C {
    const last = new WeakMap<object, object>();
    return (source, built) => {
        const before = last.get(source) as typeof built | undefined;
        const keys = Object.keys(built) as (keyof typeof built)[];
        if (before && keys.length === Object.keys(before).length && keys.every((k) => sameShallow(before[k], built[k]))) {
            return before;
        }
        last.set(source, built);
        return built;
    };
}

/**
 * The card built last time for the same `source` (a person from the server) when nothing in it differs from the one
 * just built, otherwise the new one. A fold rebuilds every card; this keeps the object of each one that looks the
 * same, so neither React Flow nor the card redraws it.
 */
export const keepCard = keeper();

/** The same for the line into a person (`source`), so a fold redraws only the lines that changed. */
export const keepLine = keeper();
