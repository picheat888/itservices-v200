// Zoom and position of the crop dialog's picture: buttons, slider and wheel set a target, the picture eases to it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Point } from 'react-easy-crop';
import { clampZoom, cropAroundPoint, easeZoom, MAX_ZOOM_RATIO, wheelZoom } from '../lib/crop-math';

const CENTRE: Point = { x: 0, y: 0 };

export function useSmoothZoom() {
    const [crop, setCropState] = useState<Point>(CENTRE);
    const [zoom, setZoomState] = useState(1);
    const [target, setTargetState] = useState(1);
    const [minZoom, setMinZoom] = useState(1);
    // Latest values for the animation frames and the wheel listener, which run between renders
    const live = useRef({ crop: CENTRE, zoom: 1, target: 1, min: 1, anchor: CENTRE, frame: 0 });

    const setCrop = useCallback((next: Point) => {
        live.current.crop = next;
        setCropState(next);
    }, []);

    const showZoom = useCallback((next: number) => {
        live.current.zoom = next;
        setZoomState(next);
    }, []);

    const setTarget = useCallback((next: number) => {
        live.current.target = next;
        setTargetState(next);
    }, []);

    const cancelFrame = useCallback(() => {
        cancelAnimationFrame(live.current.frame);
        live.current.frame = 0;
    }, []);

    useEffect(() => cancelFrame, [cancelFrame]);

    /** Show a zoom at once (pinch, which already follows the fingers). */
    const setZoom = useCallback(
        (next: number) => {
            cancelFrame();
            setTarget(next);
            showZoom(next);
        },
        [cancelFrame, setTarget, showZoom],
    );

    /** Freeze where the picture is now, so a drag never fights the animation. */
    const stop = useCallback(() => {
        if (live.current.frame) setZoom(live.current.zoom);
    }, [setZoom]);

    /** Start over at `min`, the smallest zoom allowed. */
    const reset = useCallback(
        (min: number) => {
            live.current.min = min;
            setMinZoom(min);
            setZoom(min);
        },
        [setZoom],
    );

    /** Ease to a zoom, keeping the picture still under `anchor` (measured from the centre of the frame). */
    const zoomTo = useCallback(
        (next: number, anchor: Point = CENTRE) => {
            const state = live.current;
            setTarget(clampZoom(next, state.min));
            state.anchor = anchor;

            const show = (value: number) => {
                setCrop(cropAroundPoint(state.crop, state.zoom, value, state.anchor));
                showZoom(value);
            };
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                show(state.target);
                return;
            }
            if (state.frame) return;

            let last = performance.now();
            const step = (now: number) => {
                const value = easeZoom(state.zoom, state.target, Math.max(0, now - last));
                last = now;
                show(value);
                state.frame = value === state.target ? 0 : requestAnimationFrame(step);
            };
            state.frame = requestAnimationFrame(step);
        },
        [setCrop, setTarget, showZoom],
    );

    /** Jump to the end of a running zoom and render it, so the cropper reports the final area before this returns. */
    const finish = useCallback(() => {
        const state = live.current;
        if (!state.frame) return;
        cancelFrame();
        flushSync(() => {
            setCrop(cropAroundPoint(state.crop, state.zoom, state.target, state.anchor));
            showZoom(state.target);
        });
    }, [cancelFrame, setCrop, showZoom]);

    /** Zoom by a share of the smallest zoom: 0.1 is one press of the + button. */
    const zoomBy = useCallback((share: number) => zoomTo(live.current.target + share * live.current.min), [zoomTo]);

    /** Replaces the cropper's own wheel zoom, which jumps; false tells it to do nothing more. */
    const onWheel = useCallback(
        (e: WheelEvent) => {
            e.preventDefault();
            const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const anchor = { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
            zoomTo(wheelZoom(live.current.target, e), anchor);
            return false;
        },
        [zoomTo],
    );

    return { crop, setCrop, zoom, setZoom, target, minZoom, maxZoom: minZoom * MAX_ZOOM_RATIO, reset, stop, finish, zoomTo, zoomBy, onWheel };
}
