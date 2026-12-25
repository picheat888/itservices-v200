// Org chart minimap: one bar row per level in department colours, with a frame on the part shown; click or drag to move there.
import { useT } from '@/lang';
import { Panel, useReactFlow, useStore } from '@xyflow/react';
import { memo, useMemo, useRef } from 'react';
import { chartPoint, mapBars, mapFrame, mapScale, showsWhole, viewCentredOn, type MapBar } from '../../lib/org-minimap';
import { viewBox, type Point } from '../../lib/org-motion';
import type { OrgDir } from '../../lib/org-tree';

const MapBars = memo(function MapBars({ bars }: { bars: MapBar[] }) {
    return bars.map((b) => <rect key={`${b.x},${b.y}`} x={b.x} y={b.y} width={b.width} height={b.height} fill={b.color} />);
});

/** Hidden while the whole chart is on screen, and on screens under 1024px. */
export function OrgMinimap({ positions, colorOf, dir }: { positions: Map<number, Point> | null; colorOf: (id: number) => string; dir: OrgDir }) {
    const t = useT();
    const rf = useReactFlow();
    const [x, y, zoom] = useStore((s) => s.transform);
    const paneWidth = useStore((s) => s.width);
    const paneHeight = useStore((s) => s.height);
    // From the pointer to the middle of the frame while dragging, in chart units
    const grab = useRef<Point | null>(null);

    const scale = useMemo(() => mapScale(positions, dir), [positions, dir]);
    const bars = useMemo(() => (positions && scale ? mapBars(positions, colorOf, scale, dir) : []), [positions, colorOf, scale, dir]);

    const view = viewBox({ x, y, zoom }, paneWidth, paneHeight);
    if (!scale || paneWidth === 0 || showsWhole(view, scale.bounds)) {
        return null;
    }
    const frame = mapFrame(view, scale);

    const pointOnMap = (e: React.PointerEvent<SVGSVGElement>): Point => {
        const box = e.currentTarget.getBoundingClientRect();
        return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const moveTo = (at: Point) => {
        const to = chartPoint(at, scale);
        const corner = viewCentredOn({ x: to.x + (grab.current?.x ?? 0), y: to.y + (grab.current?.y ?? 0) }, view, scale.bounds);
        void rf.setViewport({ x: -corner.x * zoom, y: -corner.y * zoom, zoom });
    };
    const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
        if (e.button !== 0) {
            return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = pointOnMap(e);
        const inFrame = at.x >= frame.x && at.x <= frame.x + frame.width && at.y >= frame.y && at.y <= frame.y + frame.height;
        const under = chartPoint(at, scale);
        grab.current = inFrame ? { x: view.x + view.width / 2 - under.x, y: view.y + view.height / 2 - under.y } : { x: 0, y: 0 };
        if (!inFrame) {
            moveTo(at);
        }
    };
    const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
        // The map can hide mid-drag and miss the release, so a pointer that is not pressed ends the drag
        if ((e.buttons & 1) === 0) {
            grab.current = null;
        }
        if (grab.current) {
            moveTo(pointOnMap(e));
        }
    };
    const endDrag = () => {
        grab.current = null;
    };

    const outside = `M0,0h${scale.width}v${scale.height}h${-scale.width}z M${frame.x},${frame.y}h${frame.width}v${frame.height}h${-frame.width}z`;
    return (
        <Panel position="bottom-left" className="border-border bg-card hidden overflow-hidden rounded-lg border shadow-sm lg:block">
            <svg
                data-org-minimap
                role="img"
                aria-label={t('org_minimap')}
                width={scale.width}
                height={scale.height}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
                className="block cursor-pointer touch-none select-none"
            >
                <MapBars bars={bars} />
                <path d={outside} fillRule="evenodd" className="fill-foreground/10 pointer-events-none dark:fill-black/45" />
                <rect
                    x={frame.x}
                    y={frame.y}
                    width={frame.width}
                    height={frame.height}
                    rx={3}
                    strokeWidth={2}
                    className="stroke-brand pointer-events-none fill-none"
                />
            </svg>
        </Panel>
    );
}
