// "ภาระงานของทีม": each resolver's held in-progress cases, most first.
import { useCountChanges } from '@/shared/hooks/use-count-rises';
import { cn } from '@/shared/lib/utils';
import { useMonitorT } from '../hooks/use-monitor-prefs';
import { useStageHeight } from '../hooks/use-stage-height';
import { TEAM_BUDGET_PX, teamRowsShown } from '../lib/monitor-rows';
import { STAGE_MIN_H } from '../lib/monitor-stage';
import type { MonitorMember } from '../types';
import { MonitorAvatar } from './monitor-avatar';

export function TeamPanel({ team }: { team: MonitorMember[] }) {
    const t = useMonitorT();
    const peak = Math.max(1, ...team.map((m) => m.count));
    // As many rows as the card holds (8 on 16:9, 10 on 16:10); the rest are counted, never cut off silently
    const stageHeight = useStageHeight();
    const shown = team.slice(0, teamRowsShown(team.length, TEAM_BUDGET_PX + stageHeight - STAGE_MIN_H));
    const hidden = team.length - shown.length;

    return (
        <section className="bg-card flex min-h-0 flex-col overflow-hidden rounded-2xl border shadow-sm dark:shadow-none">
            <div className="flex h-[76px] shrink-0 items-center border-b-2 px-6.5">
                <h2 className="text-[32px] font-bold">{t('mon_team_title')}</h2>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-5 px-6.5 pt-4 pb-2.5">
                {team.length === 0 && <p className="text-muted-foreground m-0 text-[22px]">{t('mon_team_empty')}</p>}
                {shown.map((member) => (
                    <MemberRow key={member.id} member={member} peak={peak} />
                ))}
                {hidden > 0 && (
                    <div className="mt-auto grid grid-cols-[50px_minmax(0,1fr)] items-center gap-4">
                        {/* The next two people, stacked like the member lists; the line below gives the count */}
                        <span className="flex" aria-hidden>
                            {team.slice(shown.length, shown.length + 2).map((member, i) => (
                                <MonitorAvatar
                                    key={member.id}
                                    person={member}
                                    className={cn('ring-card size-7 text-[11px] ring-2', i > 0 && '-ml-2')}
                                />
                            ))}
                        </span>
                        <p className="text-muted-foreground m-0 text-[22px] leading-[1.2] whitespace-nowrap">
                            {t('mon_team_more').replace('{n}', String(hidden))}
                        </p>
                    </div>
                )}
            </div>
        </section>
    );
}

/** One team member; the count pops when it changes. */
function MemberRow({ member, peak }: { member: MonitorMember; peak: number }) {
    const { changes } = useCountChanges(member.count);

    return (
        <div className="grid grid-cols-[50px_minmax(0,1fr)_64px] items-center gap-4">
            <MonitorAvatar person={member} className="size-[50px] text-[19px]" />
            <div className="min-w-0">
                <b className="block truncate text-[25px] leading-[1.2]">{member.name}</b>
                <div className="bg-muted mt-2 h-2.5 overflow-hidden rounded-full">
                    <div
                        className="h-full rounded-full bg-violet-600 transition-[width] duration-500 motion-reduce:transition-none dark:bg-violet-400"
                        style={{ width: `${(member.count / peak) * 100}%` }}
                    />
                </div>
            </div>
            <div className={cn('text-right text-[42px] leading-none font-bold', member.count === 0 && 'text-muted-foreground')}>
                <span key={changes} className={cn('inline-block origin-right', changes > 0 && 'badge-pop')}>
                    {member.count}
                </span>
            </div>
        </div>
    );
}
