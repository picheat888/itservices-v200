// Sideways scrolling for a bar chart: opens on the latest column and reports what is hidden on each side.
import { scrollEdges } from '@/shared/lib/chart-scroll';
import { useCallback, useRef, useState } from 'react';

/** Pass `ref`, `onScroll` and `hasOlder` to `MonthBarChart`; `isAway` says when to offer `toLatest`. */
export function useChartScroll(columns: number) {
    const box = useRef<HTMLDivElement | null>(null);
    const isAwayRef = useRef(false);
    const [edges, setEdges] = useState({ hasOlder: false, isAway: false });

    const onScroll = useCallback(() => {
        if (!box.current) return;
        const next = scrollEdges(box.current, columns);
        isAwayRef.current = next.isAway;
        setEdges((now) => (now.hasOlder === next.hasOlder && now.isAway === next.isAway ? now : next));
    }, [columns]);

    /** Starts at the latest column, and stays there when the card changes width. */
    const ref = useCallback(
        (el: HTMLDivElement) => {
            const showLatest = () => {
                if (!isAwayRef.current) el.scrollLeft = el.scrollWidth;
                onScroll();
            };
            box.current = el;
            isAwayRef.current = false;
            showLatest();
            const observer = new ResizeObserver(showLatest);
            observer.observe(el);

            return () => {
                observer.disconnect();
                box.current = null;
            };
        },
        [onScroll],
    );

    const toLatest = () => {
        const el = box.current;
        if (!el) return;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        // The button that called this disappears, so focus moves to the chart
        el.focus({ preventScroll: true });
        el.scrollTo({ left: el.scrollWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    };

    return { ref, onScroll, ...edges, toLatest };
}
