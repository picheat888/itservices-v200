// An SLA verdict cell of the ticket SLA reports: the ทัน / ไม่ทัน / เกิน SLA pill and, under it, the target the case was measured by.
import { useT } from '@/lang';
import { StatusBadge } from '@/shared/components/status-badge';
import { formatNumber } from '@/shared/lib/number';
import { useUiStore } from '@/stores/ui';
import { slaTargetLine } from '../lib/sla-target-line';

const SLA_TONE: Record<string, 'green' | 'red'> = { met: 'green', missed: 'red', over: 'red' };

export function SlaVerdictCell({ value, note }: { value: unknown; note: unknown }) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    if (typeof value !== 'string' || !SLA_TONE[value]) return <>—</>;
    const target = slaTargetLine(note, t, (n) => formatNumber(n, lang));

    return (
        <div>
            <StatusBadge tone={SLA_TONE[value]}>{t(`rep_rs_sla_${value}`)}</StatusBadge>
            {target && <div className="text-muted-foreground mt-0.5 text-[11px] whitespace-nowrap">{target}</div>}
        </div>
    );
}
