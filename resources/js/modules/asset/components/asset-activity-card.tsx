import { useT } from '@/lang';
import { CurrentMonthLegend, MonthBarChart } from '@/shared/components/month-bar-chart';
import { CARD_HEADING } from '@/shared/lib/surface';
import { cn } from '@/shared/lib/utils';
import type { AssetSummary } from '@/shared/types';
import { Card } from '@/shared/ui/card';
import { ArrowLeftRight } from 'lucide-react';
import { useState } from 'react';

type View = 'handover' | 'returned';

/**
 * Custody activity over the chosen period: how many assets went out to people and how many
 * came back into the pool. Two series in a half-width card would be twenty-four bars wide,
 * so one shows at a time and a pair of buttons switches which — the same reading the rest of
 * the dashboard gives, one question at a time.
 *
 * The view is component state, not a URL parameter: it is a way of looking at one card, not
 * a filter someone would want to link to or come back to.
 *
 * The card fills the height its grid row gives it (the "By type" card beside it sets that), and
 * the chart grows into it — never shorter than its own 172px.
 */
export function AssetActivityCard({ activity, highlightLast }: { activity: AssetSummary['activity']; highlightLast: boolean }) {
    const t = useT();
    const [view, setView] = useState<View>('handover');

    const bars = activity.data.map((m) => ({ month: m.month, count: view === 'handover' ? m.handover : m.returned }));

    return (
        <Card className="flex h-full flex-col overflow-hidden">
            <div className={cn(CARD_HEADING, 'border-border flex items-center justify-between gap-3 border-b px-5 py-3.5')}>
                <div className="flex items-center gap-2">
                    <ArrowLeftRight className="text-muted-foreground h-4 w-4" aria-hidden />
                    <span className="text-sm font-semibold">{t('asset_activity_title')}</span>
                </div>
                <div className="bg-muted flex shrink-0 gap-0.5 rounded-lg p-0.5">
                    {(['handover', 'returned'] as const).map((v) => (
                        <button
                            key={v}
                            type="button"
                            onClick={() => setView(v)}
                            aria-pressed={view === v}
                            className={cn(
                                'rounded-[6px] px-2.5 py-1 text-xs font-semibold transition',
                                view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {t(v === 'handover' ? 'asset_handover' : 'asset_returned')}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex flex-1 flex-col px-5 pt-5 pb-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-3">
                    <p className="text-muted-foreground text-xs">
                        {t(view === 'handover' ? 'asset_activity_cap_handover' : 'asset_activity_cap_returned').replace(
                            '{unit}',
                            t(`period_unit_${activity.unit}`),
                        )}
                    </p>
                    {highlightLast && <CurrentMonthLegend />}
                </div>

                <MonthBarChart
                    data={bars}
                    unit={activity.unit}
                    highlightLast={highlightLast}
                    guides
                    empty={{
                        kind: 'empty',
                        title: t(view === 'handover' ? 'asset_empty_activity_handover' : 'asset_empty_activity_returned'),
                        hint: t(view === 'handover' ? 'asset_empty_activity_handover_hint' : 'asset_empty_activity_returned_hint'),
                    }}
                    className="h-auto min-h-[172px] flex-1"
                />
            </div>
        </Card>
    );
}
