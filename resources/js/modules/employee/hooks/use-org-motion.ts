// Eases org chart cards to a new layout, frame by frame, so the lines between cards move with them.
import { useEffect, useMemo, useState } from 'react';
import { canGlide, plotMoves, positionsAt, type Box, type CardMove, type Point } from '../lib/org-motion';

/** How long cards take to reach their new places. */
export const ORG_MOTION_MS = 320;

type Positions = Map<number, Point>;
type Run = { moves: Map<number, CardMove>; t: number };

/** What to draw: each card's place now, and while cards move, their trips and how far along (0 to 1) they are. */
export type OrgMotionFrame = { positions: Positions; moves: Map<number, CardMove> | null; t: number };

/** True when the person asked their device for less motion. */
export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Card positions for the chart. A new `target` that comes with a new `motionKey` (a fold) eases in from where the
 * cards are now; a new target alone (fresh data, or a direction change, which useOrgTurn plays) jumps. The first frame is set while
 * rendering, so the new layout never flashes before the cards start moving. `seenDuringMove` gives the part of the chart the
 * camera passes over during the move, if known; cards that stay outside it jump. When too many cards would move at
 * once (the whole chart opening or closing), all of them jump.
 */
export function useOrgMotion(
    target: Positions | null,
    motionKey: unknown,
    managerOf: Map<number, number | null>,
    seenDuringMove?: () => Box | null,
): OrgMotionFrame | null {
    const [seen, setSeen] = useState({ target, motionKey });
    const [run, setRun] = useState<Run | null>(null);

    if (seen.target !== target || seen.motionKey !== motionKey) {
        setSeen({ target, motionKey });
        const eases = seen.target != null && target != null && seen.motionKey !== motionKey && !prefersReducedMotion();
        if (eases) {
            const onScreen = run ? positionsAt(run.moves, run.t) : seen.target!;
            const moves = plotMoves(onScreen, target, managerOf, seenDuringMove?.() ?? null);
            setRun(canGlide(moves) ? { moves, t: 0 } : null);
        } else {
            setRun(null);
        }
    }

    const moves = run?.moves;
    useEffect(() => {
        if (!moves) {
            return;
        }
        let frame = 0;
        const start = performance.now();
        const step = (now: number) => {
            const t = (now - start) / ORG_MOTION_MS;
            if (t >= 1) {
                setRun(null);
                return;
            }
            setRun({ moves, t });
            frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [moves]);

    return useMemo(() => {
        if (!target) {
            return null;
        }
        return run ? { positions: positionsAt(run.moves, run.t), moves: run.moves, t: run.t } : { positions: target, moves: null, t: 1 };
    }, [target, run]);
}
