import { useT } from '@/lang';
import { StatusBadge } from '@/shared/components/status-badge';
import { initials } from '@/shared/components/user-avatar';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { localName, localPair } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { useUiStore } from '@/stores/ui';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { ChevronRight } from 'lucide-react';
import { memo, type CSSProperties } from 'react';
import type { OrgFlowNode, OrgNodeData } from '../../lib/org-tree';
import { deptFill, deptInk, NODE_W } from '../../lib/org-tree';

/**
 * One person card in the org chart: department bar + avatar, four text lines, code chip and collapse toggle.
 * It draws from `data` alone, so it skips the re-render on each frame its position moves while the chart re-lays out.
 */
export const OrgNode = memo(
    function OrgNode({ data }: NodeProps<OrgFlowNode>) {
        const t = useT();
        const fmtN = useNumberFormat();
        const lang = useUiStore((s) => s.lang);
        const d = data as OrgNodeData;
        const vertical = d.dir === 'TB';
        const targetPos = vertical ? Position.Top : Position.Left;
        const sourcePos = vertical ? Position.Bottom : Position.Right;
        const name = localName(d, lang);
        const sectionLabel = localPair(d.section, d.section_th, lang);
        const departmentLabel = localPair(d.department, d.department_th, lang);
        const ink = deptInk(d.department_code);
        const branchLabel = t(d.collapsed ? 'org_expand_branch' : 'org_collapse_branch').replace('{n}', fmtN(d.reports_count));

        return (
            <div
                className={cn(
                    'bg-card relative cursor-pointer overflow-hidden rounded-[15px] border py-[13px] pr-3 pl-[18px] shadow-md transition-[translate,box-shadow,opacity,filter] duration-150 hover:-translate-y-px hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0',
                    d.selected ? 'border-brand ring-brand/20 ring-[3px]' : 'border-border',
                    d.isRoot && !d.selected && 'ring-input shadow-lg ring-1',
                    d.dimmed && 'opacity-30 saturate-[.55]',
                )}
                style={{ width: NODE_W }}
            >
                <Handle type="target" position={targetPos} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />

                {/* Department accent bar */}
                <span aria-hidden className="absolute inset-y-0 left-0 w-[10px]" style={{ backgroundColor: d.color }} />

                <div className="flex items-center gap-[13px]">
                    {/* Avatar, with the resigned badge under it */}
                    <div className="flex w-[56px] shrink-0 flex-col items-center gap-1">
                        <Avatar
                            className={cn('h-[56px] w-[56px] shrink-0 ring-2 ring-white/20 ring-inset', d.resigned && 'grayscale')}
                            style={{ backgroundColor: deptFill(d.department_code) }}
                        >
                            {d.photo_url && <AvatarImage src={d.photo_url} alt={d.name} />}
                            <AvatarFallback className="bg-transparent text-[17px] font-bold text-white">{initials(d.name)}</AvatarFallback>
                        </Avatar>
                        {d.resigned && (
                            <StatusBadge tone="red" dot={false} className="shrink-0 px-[7px] py-0 text-[11px] leading-[17px] font-semibold">
                                {t('resigned')}
                            </StatusBadge>
                        )}
                    </div>

                    {/* Name, position, section, department */}
                    <div className="min-w-0 flex-1">
                        {/* Clear of the department chip (up to 46px) */}
                        <div
                            className={cn(
                                'text-foreground truncate leading-snug font-bold tracking-tight',
                                d.isRoot ? 'text-[16px]' : 'text-[14.5px]',
                                d.department_code && 'pr-12',
                            )}
                        >
                            {name}
                            {d.searchName && <span className="text-muted-foreground ml-2 font-normal">{d.searchName}</span>}
                        </div>
                        <div className="text-muted-foreground truncate text-[12px] leading-[17px]" title={d.title ?? undefined}>
                            {d.title ?? '—'}
                        </div>
                        <div
                            className="text-foreground/85 truncate text-[12px] leading-[17px]"
                            title={sectionLabel ? `${t('org_card_section')}: ${sectionLabel}` : undefined}
                        >
                            {sectionLabel ?? '—'}
                        </div>
                        <div
                            className={cn('text-foreground/85 truncate text-[12px] leading-[17px]', d.hasReports && 'pr-9')}
                            title={departmentLabel ? `${t('org_card_department')}: ${departmentLabel}` : undefined}
                        >
                            {departmentLabel ?? '—'}
                        </div>
                    </div>
                </div>

                {/* Department chip; without a short code the department line says it */}
                {d.department_code && (
                    <span
                        title={departmentLabel ?? undefined}
                        className="absolute top-[11px] right-[11px] max-w-[46px] truncate rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[var(--dept-ink)] dark:text-[var(--dept-ink-dark)]"
                        style={
                            {
                                '--dept-ink': ink.light,
                                '--dept-ink-dark': ink.dark,
                                backgroundColor: `color-mix(in oklch, ${d.color} 14%, var(--card))`,
                            } as CSSProperties
                        }
                    >
                        {d.department_code}
                    </span>
                )}

                {d.hasReports && (
                    <button
                        type="button"
                        title={branchLabel}
                        aria-label={branchLabel}
                        aria-expanded={!d.collapsed}
                        onClick={(e) => {
                            e.stopPropagation();
                            d.onToggle(d.id);
                        }}
                        className="nokey bg-brand/10 text-brand-ink hover:bg-brand/20 focus-visible:ring-brand absolute right-[11px] bottom-[11px] inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
                    >
                        <ChevronRight
                            className={cn('h-3 w-3 transition-transform duration-150 motion-reduce:transition-none', !d.collapsed && 'rotate-90')}
                        />
                        {fmtN(d.reports_count)}
                    </button>
                )}

                <Handle type="source" position={sourcePos} className="!h-1.5 !w-1.5 !border-0 !bg-transparent !opacity-0" />
            </div>
        );
    },
    (prev, next) => prev.data === next.data,
);
