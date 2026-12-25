// Plays the org chart's direction change on a layer of copied cards, while the real chart waits underneath in its new layout.
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { easeInOut, type Point } from '../lib/org-motion';
import { NODE_H, NODE_W, type OrgDir } from '../lib/org-tree';
import { MAX_TURNING, plotTurn, turnLine, turnSpot, turnZoom, type View } from '../lib/org-turn';

/** How long the chart takes to turn. */
const ORG_TURN_MS = 680;

const SVG = 'http://www.w3.org/2000/svg';

type Layout = { places: Map<number, Point>; view: View };
type TurnPlan = {
    before: Layout;
    after: Layout;
    /** The person the chart turns around. */
    hub: number;
    dir: OrgDir;
    lines: { source: number; target: number }[];
    /** Opacity of the lines (faint while a search dims the chart). */
    lineOpacity: number;
};

/** The cards React Flow has in the page now, by person. */
function cardsInPage(pane: HTMLElement): Map<number, HTMLElement> {
    const cards = pane.querySelectorAll<HTMLElement>('.react-flow__viewport .react-flow__node');
    return new Map([...cards].map((card) => [Number(card.dataset.id), card]));
}

/** A copy of a card that cannot be found, focused or read as the card itself. */
function copyCard(card: HTMLElement): HTMLElement {
    const copy = card.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-id');
    copy.removeAttribute('id');
    copy.style.transformOrigin = '0 0';
    copy.style.willChange = 'transform';
    return copy;
}

/**
 * The turn between directions. Call `hold` while the old layout is still in the page (it copies the cards on screen and
 * hides the chart behind them), then `play` once the new layout and camera are set. `stop` shows the real chart at once.
 * Only copies move, by transform, so neither React nor React Flow draws anything during the turn.
 */
export function useOrgTurn(paneRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>) {
    const frame = useRef(0);
    const held = useRef<Map<number, HTMLElement> | null>(null);

    const controls = useMemo(() => {
        const stop = () => {
            cancelAnimationFrame(frame.current);
            held.current = null;
            layerRef.current?.replaceChildren();
            paneRef.current?.removeAttribute('data-turning');
        };

        const hold = () => {
            stop();
            const pane = paneRef.current;
            const layer = layerRef.current;
            if (!pane || !layer) {
                return;
            }
            const cards = cardsInPage(pane);
            if (cards.size === 0 || cards.size > MAX_TURNING) {
                return;
            }
            held.current = new Map([...cards].map(([id, card]) => [id, copyCard(card)]));
        };

        /** Starts the turn; false when nothing is held, so the caller shows the change another way. */
        const play = ({ before, after, hub, dir, lines, lineOpacity }: TurnPlan): boolean => {
            const pane = paneRef.current;
            const layer = layerRef.current;
            const copies = held.current;
            const size = { width: pane?.clientWidth ?? 0, height: pane?.clientHeight ?? 0 };
            const turn = plotTurn(before.places, after.places, before.view, after.view, hub, size);
            if (!pane || !layer || !copies || !turn) {
                stop();
                return false;
            }

            const svg = document.createElementNS(SVG, 'svg');
            svg.setAttribute('class', 'absolute inset-0 h-full w-full');
            const path = document.createElementNS(SVG, 'path');
            path.setAttribute('class', 'fill-none stroke-[var(--oc-edge)]');
            path.setAttribute('stroke-linejoin', 'round');
            path.setAttribute('opacity', String(lineOpacity));
            svg.append(path);
            layer.append(svg, ...copies.values());
            pane.setAttribute('data-turning', '');

            let drawn = lines.filter((l) => copies.has(l.source) || copies.has(l.target));
            const draw = (t: number) => {
                const zoom = turnZoom(turn, t);
                for (const [id, copy] of copies) {
                    const spot = turnSpot(turn, id, t);
                    if (spot) {
                        copy.style.transform = `translate(${spot.x - (NODE_W / 2) * zoom}px, ${spot.y - (NODE_H / 2) * zoom}px) scale(${zoom})`;
                    }
                }
                // The middle person's ring keeps its width on screen at any zoom, and is gone by the end
                const ring = copies.get(hub);
                if (ring) {
                    ring.style.zIndex = '1';
                    ring.style.boxShadow = `0 0 0 ${(3 * Math.sin(Math.PI * t)) / zoom}px var(--brand)`;
                }
                const across = dir === 'LR' ? easeInOut(t) : 1 - easeInOut(t);
                path.setAttribute('stroke-width', String(1.6 * zoom));
                path.setAttribute(
                    'd',
                    drawn
                        .map((l) => {
                            const head = turnSpot(turn, l.source, t);
                            const report = turnSpot(turn, l.target, t);
                            return head && report ? turnLine(head, report, zoom, across) : '';
                        })
                        .join(''),
                );
            };
            draw(0);

            // Cards that come into view are copied once React Flow has put them in the page, then the clock starts
            const begin = () => {
                for (const [id, card] of cardsInPage(pane)) {
                    if (!copies.has(id) && copies.size < MAX_TURNING) {
                        const copy = copyCard(card);
                        copies.set(id, copy);
                        layer.append(copy);
                    }
                }
                drawn = lines.filter((l) => copies.has(l.source) || copies.has(l.target));
                draw(0);
                let start = 0;
                const step = (now: number) => {
                    start ||= now;
                    const t = (now - start) / ORG_TURN_MS;
                    if (t >= 1) {
                        stop();
                        return;
                    }
                    draw(t);
                    frame.current = requestAnimationFrame(step);
                };
                frame.current = requestAnimationFrame(step);
            };
            frame.current = requestAnimationFrame(begin);
            return true;
        };

        return { hold, play, stop };
    }, [paneRef, layerRef]);

    useEffect(() => controls.stop, [controls]);

    return controls;
}
