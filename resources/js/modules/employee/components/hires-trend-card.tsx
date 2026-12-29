import { useT } from '@/lang';
import { CurrentMonthLegend, MonthBarChart, type BarUnit, type MonthBar } from '@/shared/components/month-bar-chart';
import { useChartScroll } from '@/shared/hooks/use-chart-scroll';
import { chartScrolls } from '@/shared/lib/chart-scroll';
import { CARD_HEADING } from '@/shared/lib/surface';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ArrowRightToLine, TrendingUp } from 'lucide-react';

/**
 * Hiring trend over the chosen period. The bars themselves are the shared `MonthBarChart`
 * (the Assets overview draws its hand-over activity with the same one); this card owns only
 * the framing — what the numbers are about. A long run of years scrolls, opening on the latest.
 */
export function HiresTrendCard({ trend, highlightLast }: { trend: { unit: BarUnit; data: MonthBar[] }; highlightLast: boolean }) {
    const t = useT();
    const { toLatest, isAway, ...scroll } = useChartScroll(trend.data.length);
    const scrolls = chartScrolls(trend.unit, trend.data.length);
    const showBackButton = scrolls && isAway;

    return (
        <Card className="overflow-hidden">
            <div className={cn(CARD_HEADING, 'border-border flex items-center gap-2 border-b px-5 py-3.5')}>
                <TrendingUp className="text-muted-foreground h-4 w-4" />
                <span className="text-sm font-semibold">{t('emp_hires_trend')}</span>
            </div>

            <div className="px-5 pt-5 pb-3.5">
                <div className="mb-2.5 flex min-h-[18px] items-center justify-between gap-3">
                    <p className="text-muted-foreground text-xs">{t('emp_hires_trend_cap').replace('{unit}', t(`period_unit_${trend.unit}`))}</p>
                    {showBackButton && (
                        <Button variant="outline" size="sm" onClick={toLatest} className="touch-hit relative -my-2 h-8 px-2.5 text-xs">
                            {t(highlightLast ? 'emp_hires_trend_to_current' : 'emp_hires_trend_to_latest')}
                            <ArrowRightToLine aria-hidden />
                        </Button>
                    )}
                    {!showBackButton && highlightLast && <CurrentMonthLegend />}
                </div>

                <MonthBarChart
                    data={trend.data}
                    unit={trend.unit}
                    highlightLast={highlightLast}
                    guides
                    scroll={scrolls ? { ...scroll, label: t('emp_hires_trend') } : undefined}
                    empty={{ kind: 'empty', title: t('emp_empty_overview_hires_trend'), hint: t('emp_empty_overview_hires_trend_hint') }}
                />
            </div>
        </Card>
    );
}
