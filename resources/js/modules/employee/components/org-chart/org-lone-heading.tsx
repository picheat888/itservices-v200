// Heading over the org chart's group of people with neither a manager nor reports; it stays readable as the chart zooms out.
import { useT } from '@/lang';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useStore, ViewportPortal } from '@xyflow/react';
import type { Point } from '../../lib/org-motion';

const SCREEN_PX = 13;
const MAX_CHART_PX = 56;
const GAP = 24;

export function OrgLoneHeading({ corner, count }: { corner: Point; count: number }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fontSize = useStore((s) => Math.round(Math.min(MAX_CHART_PX, SCREEN_PX / Math.min(1, s.transform[2]))));

    return (
        <ViewportPortal>
            <div
                className="text-muted-foreground pointer-events-none absolute top-0 left-0 leading-tight font-semibold whitespace-nowrap"
                style={{ fontSize, transform: `translate(${corner.x}px, ${corner.y - GAP}px) translateY(-100%)` }}
            >
                {t('org_lone_group').replace('{n}', fmtN(count))}
            </div>
        </ViewportPortal>
    );
}
