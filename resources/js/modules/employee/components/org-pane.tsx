// Teams-style org explorer (managers, the person, direct reports) with Home / Back / Next history.
// Used by the employee view's Organization tab and the My Profile drawer's.
import { useT } from '@/lang';
import { EmptyState } from '@/shared/components/empty-state';
import { StatusBadge } from '@/shared/components/status-badge';
import { initials } from '@/shared/components/user-avatar';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { localName, localPair } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import type { OrgChartNode } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useUiStore } from '@/stores/ui';
import { ChevronLeft, ChevronRight, Contact, House, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { keepKnown, partialReports } from '../lib/org-pane';
import { deptColor, deptFill } from '../lib/org-tree';

/** One person in the pane; the counts are company-wide from the server, and without them the pane counts the nodes it was given. */
export type OrgPaneNode = Pick<
    OrgChartNode,
    'id' | 'name' | 'name_th' | 'title' | 'department' | 'department_th' | 'department_code' | 'photo_url' | 'manager_id' | 'resigned'
> & {
    reports_direct?: number;
    reports_total?: number;
};

/**
 * Organization tab: Teams-style explorer (managers, the person, direct reports) with Home/Back/Next history.
 * `homeLabel` names the Home button (defaults to the employee view's); `partialNote` words the line shown when a
 * person's list holds fewer people than they have (given the formatted counts), and without it no such line shows.
 */
export function OrgPane({
    orgNodes,
    nodeById,
    rootFocus,
    onViewProfile,
    homeLabel,
    partialNote,
}: {
    orgNodes: OrgPaneNode[];
    nodeById: Map<number, OrgPaneNode>;
    rootFocus: { id: number; name: string; nameTh?: string | null; title?: string | null; deptCode?: string | null; resigned?: boolean };
    onViewProfile?: (employeeId: number) => void;
    homeLabel?: string;
    partialNote?: (listed: string, total: string) => string;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const lang = useUiStore((s) => s.lang);

    // Managers / reports shown before a "Show N more" control
    const VISIBLE_MANAGERS = 2;
    const VISIBLE_REPORTS = 6;

    // Browse history: history[ptr] is on screen, index 0 is the Home person
    const [history, setHistory] = useState<number[]>([rootFocus.id]);
    const [ptr, setPtr] = useState(0);
    const [managersExpanded, setManagersExpanded] = useState(false);
    const [reportsExpanded, setReportsExpanded] = useState(false);
    useEffect(() => {
        setHistory([rootFocus.id]);
        setPtr(0);
    }, [rootFocus.id]);

    // A refetch that drops someone (e.g. they resigned with nobody left under them) takes them out of the history on screen
    const view = keepKnown(history, ptr, (id) => nodeById.has(id));
    const focusId = view.history[view.ptr];
    const canBack = view.ptr > 0;
    const canNext = view.ptr < view.history.length - 1;
    const canHome = focusId !== rootFocus.id;

    // Collapse the expand toggles whenever the focused person changes.
    useEffect(() => {
        setManagersExpanded(false);
        setReportsExpanded(false);
    }, [focusId]);

    // Navigate to a new person → truncate any forward history and push.
    const navTo = (id: number) => {
        if (id === focusId) return;
        setHistory([...view.history.slice(0, view.ptr + 1), id]);
        setPtr(view.ptr + 1);
    };
    const goTo = (at: number) => {
        setHistory(view.history);
        setPtr(at);
    };
    const goHome = () => goTo(0);
    const goBack = () => goTo(Math.max(0, view.ptr - 1));
    const goNext = () => goTo(Math.min(view.history.length - 1, view.ptr + 1));

    // Children index → direct reports + total-subtree size for any node.
    const childrenOf = useMemo(() => {
        const m = new Map<number, OrgPaneNode[]>();
        for (const n of orgNodes) {
            if (n.manager_id == null) continue;
            const arr = m.get(n.manager_id);
            if (arr) arr.push(n);
            else m.set(n.manager_id, [n]);
        }
        return m;
    }, [orgNodes]);

    // Total people anywhere below a node (all levels), used for the 👥 badge.
    const totalReports = (id: number) => {
        let count = 0;
        const seen = new Set<number>();
        const stack = [...(childrenOf.get(id) ?? [])];
        while (stack.length) {
            const n = stack.pop()!;
            if (seen.has(n.id)) continue;
            seen.add(n.id);
            count++;
            const ch = childrenOf.get(n.id);
            if (ch) stack.push(...ch);
        }
        return count;
    };
    const directCount = (id: number) => childrenOf.get(id)?.length ?? 0;
    const totalOf = (n: OrgPaneNode) => n.reports_total ?? totalReports(n.id);
    const directOf = (n: OrgPaneNode) => n.reports_direct ?? directCount(n.id);

    // Synthetic node for the focus, falling back to rootFocus when not in the org list.
    const focusNode: OrgPaneNode = nodeById.get(focusId) ?? {
        id: rootFocus.id,
        name: rootFocus.name,
        name_th: rootFocus.nameTh ?? null,
        title: rootFocus.title ?? null,
        department: null,
        department_th: null,
        department_code: rootFocus.deptCode ?? null,
        photo_url: null,
        manager_id: null,
        resigned: rootFocus.resigned ?? false,
    };

    // Manager chain above the focus, top → direct-manager.
    const chainTopDown = useMemo(() => {
        const chain: OrgPaneNode[] = [];
        const seen = new Set<number>();
        let cur = nodeById.get(focusId)?.manager_id ?? null;
        while (cur != null && nodeById.has(cur) && !seen.has(cur)) {
            seen.add(cur);
            chain.push(nodeById.get(cur)!);
            cur = nodeById.get(cur)?.manager_id ?? null;
        }
        return chain.reverse();
    }, [focusId, nodeById]);

    const directReports = useMemo(() => childrenOf.get(focusId) ?? [], [childrenOf, focusId]);

    const hiddenManagers = chainTopDown.slice(0, Math.max(0, chainTopDown.length - VISIBLE_MANAGERS));
    const shownManagers = managersExpanded ? chainTopDown : chainTopDown.slice(Math.max(0, chainTopDown.length - VISIBLE_MANAGERS));
    const shownReports = reportsExpanded ? directReports : directReports.slice(0, VISIBLE_REPORTS);
    const hiddenReportsCount = directReports.length - shownReports.length;
    const partial = partialNote ? partialReports(directReports.length, directOf(focusNode)) : null;
    // Under a person whose team is only partly in the list: how many of them it holds
    const partialLine = partial && partialNote && (
        <p className="text-muted-foreground mb-2 text-center text-[11px]">{partialNote(fmtN(partial.listed), fmtN(partial.direct))}</p>
    );

    const nameOf = (n: { name: string; name_th?: string | null }) => localName(n, lang);

    const Connector = () => <div className="bg-border mx-auto h-3 w-px" />;

    // Manager / report card; clicking walks the view to that person
    const NodeCard = ({ node }: { node: OrgPaneNode }) => {
        const total = totalOf(node);
        return (
            <div
                role="button"
                tabIndex={0}
                onClick={() => navTo(node.id)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), navTo(node.id))}
                className="border-border bg-card focus-visible:ring-brand relative flex w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg border py-1.5 pr-2.5 pl-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
                <NodeAvatar node={node} size="md" />
                <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[13px] leading-tight font-bold">{nameOf(node)}</span>
                        {node.resigned && (
                            <StatusBadge tone="red" className="shrink-0 px-2 py-0 text-[10.5px] font-semibold">
                                {t('resigned')}
                            </StatusBadge>
                        )}
                    </div>
                    <div className="text-muted-foreground truncate text-[11px]">{node.title || '—'}</div>
                </div>
                {total > 0 && (
                    <span className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-[11px]">
                        <Users className="h-3 w-3" />
                        {fmtN(total)}
                    </span>
                )}
            </div>
        );
    };

    const dc = deptColor(focusNode.department_code);

    return (
        <div className="flex h-full min-h-0 flex-col">
            {/* Navigation bar (top-left controls + current person) — flush at the top of the tab */}
            <div className="border-border bg-card/40 flex shrink-0 items-center gap-1.5 border-b px-4 py-2.5">
                <NavBtn onClick={goHome} disabled={!canHome} label={homeLabel ?? t('emp_v_home')}>
                    <House className="h-3.5 w-3.5" />
                </NavBtn>
                <NavBtn onClick={goBack} disabled={!canBack} label={t('back')}>
                    <ChevronLeft className="h-4 w-4" />
                </NavBtn>
                <NavBtn onClick={goNext} disabled={!canNext} label={t('next')}>
                    <ChevronRight className="h-4 w-4" />
                </NavBtn>
                <div className="text-muted-foreground ml-2 min-w-0 truncate text-xs">
                    <span className="text-foreground font-medium">{t('emp_v_viewing')}:</span> {nameOf(focusNode)}
                </div>
            </div>

            {/* Diagram — fills the remaining height and is the single scroll container */}
            <div className="min-h-0 flex-1 overflow-auto p-4">
                <div className="mx-auto flex w-full max-w-[460px] flex-col">
                    {/* Collapsed managers → "Show N more" pill with an avatar stack */}
                    {!managersExpanded && hiddenManagers.length > 0 && (
                        <>
                            <button
                                type="button"
                                onClick={() => setManagersExpanded(true)}
                                className="border-border bg-card hover:bg-accent mx-auto inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition"
                            >
                                <span className="flex -space-x-2">
                                    {hiddenManagers.slice(0, 3).map((m) => (
                                        <span key={m.id} className="ring-card inline-flex rounded-full ring-2">
                                            <NodeAvatar node={m} size="sm" />
                                        </span>
                                    ))}
                                </span>
                                {t('emp_v_show_more').replace('{n}', fmtN(hiddenManagers.length))}
                            </button>
                            <Connector />
                        </>
                    )}

                    {/* Manager chain (clickable) */}
                    {shownManagers.map((node) => (
                        <div key={node.id} className="flex flex-col">
                            <NodeCard node={node} />
                            <Connector />
                        </div>
                    ))}

                    {/* Focused person — highlighted card */}
                    <div
                        className="bg-card relative overflow-hidden rounded-lg border border-[var(--dept)] px-3.5 py-2.5 shadow-[0_0_0_2px_color-mix(in_oklch,var(--dept)_16%,transparent)]"
                        style={{ '--dept': dc } as React.CSSProperties}
                    >
                        <div className="flex items-start gap-2.5">
                            <NodeAvatar node={focusNode} size="lg" />
                            <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate text-[14px] leading-tight font-bold">{nameOf(focusNode)}</span>
                                    {focusNode.resigned && (
                                        <StatusBadge tone="red" className="shrink-0 px-2 py-0 text-[10.5px] font-semibold">
                                            {t('resigned')}
                                        </StatusBadge>
                                    )}
                                </div>
                                <div className="text-muted-foreground truncate text-[12px]">{focusNode.title || '—'}</div>
                                {focusNode.department && (
                                    <div className="text-muted-foreground truncate text-[11px]">
                                        {localPair(focusNode.department, focusNode.department_th, lang)}
                                    </div>
                                )}
                            </div>
                        </div>
                        {/* Footer: View profile (left) + report counts (right) */}
                        <div className="border-border mt-2.5 flex items-center justify-between gap-3 border-t pt-2">
                            {onViewProfile ? (
                                <Button variant="outline" size="sm" onClick={() => onViewProfile(focusId)}>
                                    <Contact className="h-4 w-4" />
                                    {t('emp_v_view_profile')}
                                </Button>
                            ) : (
                                <span />
                            )}
                            <div className="text-muted-foreground shrink-0 text-right text-[11px] leading-tight">
                                <div>
                                    <span className="text-foreground font-bold">{fmtN(totalOf(focusNode))}</span> {t('emp_v_total_reports')}
                                </div>
                                <div className="mt-0.5">
                                    <span className="text-foreground font-bold">{directOf(focusNode)}</span> {t('emp_v_direct')}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Direct reports */}
                    {directReports.length > 0 ? (
                        <>
                            <div className="my-2.5 flex items-center gap-3">
                                <div className="bg-border h-px flex-1" />
                                <span className="text-muted-foreground text-[11px]">
                                    {t('emp_v_reporting_to')} <span className="text-foreground font-semibold">{nameOf(focusNode)}</span>
                                </span>
                                <div className="bg-border h-px flex-1" />
                            </div>
                            {partialLine}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {shownReports.map((r) => (
                                    <NodeCard key={r.id} node={r} />
                                ))}
                            </div>
                            {hiddenReportsCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setReportsExpanded(true)}
                                    className="border-border bg-card hover:bg-accent mx-auto mt-3 inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition"
                                >
                                    {t('emp_v_show_more').replace('{n}', fmtN(hiddenReportsCount))}
                                </button>
                            )}
                        </>
                    ) : partial ? (
                        <div className="mt-3">{partialLine}</div>
                    ) : (
                        <EmptyState title={t('emp_empty_drawer_reports')} hint={t('emp_empty_drawer_reports_hint')} className="min-h-0 py-4" />
                    )}
                </div>
            </div>
        </div>
    );
}

// Icon-only Home / Back / Next button of the org explorer
function NavBtn({ onClick, disabled, label, children }: { onClick: () => void; disabled?: boolean; label: string; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={label}
            aria-label={label}
            className="border-border bg-card text-foreground hover:bg-accent focus-visible:ring-brand grid h-7 w-7 place-items-center rounded-md border transition focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
            {children}
        </button>
    );
}

// NodeAvatar sizes: box px and initials at 0.36 of the box
const NODE_AVATAR_SIZES = {
    sm: { box: 'size-[20px]', text: 'text-[7.2px]' },
    md: { box: 'size-[32px]', text: 'text-[11.52px]' },
    lg: { box: 'size-[42px]', text: 'text-[15.12px]' },
} as const;

// Round photo or initials on the department fill
function NodeAvatar({ node, size }: { node: OrgPaneNode; size: keyof typeof NODE_AVATAR_SIZES }) {
    const { box, text } = NODE_AVATAR_SIZES[size];
    return (
        <div
            className={cn('shrink-0 overflow-hidden rounded-full shadow-[inset_0_0_0_2px_rgba(255,255,255,.18)]', box, node.resigned && 'grayscale')}
        >
            {node.photo_url ? (
                <img src={node.photo_url} alt="" className="h-full w-full object-cover" />
            ) : (
                <div
                    className={cn('grid h-full w-full place-items-center bg-[var(--dept-fill)] font-bold text-white', text)}
                    style={{ '--dept-fill': deptFill(node.department_code) } as React.CSSProperties}
                >
                    {initials(node.name || '?')}
                </div>
            )}
        </div>
    );
}
