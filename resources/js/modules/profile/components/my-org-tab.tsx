// My Profile's Organization tab: your manager line up to the top and your department, in the employee view's org pane.
import { useT } from '@/lang';
import { OrgPane, type OrgPaneNode } from '@/modules/employee';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { localPair } from '@/shared/lib/local-name';
import type { MyOrgChart } from '@/shared/types';
import { Skeleton } from '@/shared/ui/skeleton';
import { useUiStore } from '@/stores/ui';
import { useMemo } from 'react';
import { showLoadFailed } from '../lib/load-failed';

/** Placeholder shaped like the pane: the Home / Back / Next bar, two manager cards and your own card. */
function MyOrgSkeleton() {
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy="true">
            <div className="border-border flex shrink-0 items-center gap-1.5 border-b px-4 py-2.5">
                <Skeleton className="h-7 w-7 rounded-md" />
                <Skeleton className="h-7 w-7 rounded-md" />
                <Skeleton className="h-7 w-7 rounded-md" />
                <Skeleton className="ml-2 h-3 w-32" />
            </div>
            <div className="p-4">
                <div className="mx-auto flex w-full max-w-[460px] flex-col gap-3">
                    <Skeleton className="h-11 w-full rounded-lg" />
                    <Skeleton className="h-11 w-full rounded-lg" />
                    <Skeleton className="h-24 w-full rounded-lg" />
                </div>
            </div>
        </div>
    );
}

export function MyOrgTab({
    chart,
    loading,
    isError,
    onRetry,
    rootFocus,
}: {
    chart: MyOrgChart | undefined;
    loading: boolean;
    isError: boolean;
    onRetry: () => void;
    rootFocus: { id: number; name: string; nameTh?: string | null; title?: string | null };
}) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const nodes = useMemo<OrgPaneNode[]>(() => chart?.nodes ?? [], [chart]);
    const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

    if (loading) return <MyOrgSkeleton />;
    if (showLoadFailed({ isError, hasData: chart !== undefined })) {
        return (
            <div className="py-16">
                <LoadFailedPanel onRetry={onRetry} />
            </div>
        );
    }

    // The list is a slice: your department's people, or without a department your own line
    const department = chart ? localPair(chart.department, chart.department_th, lang) : null;
    const partialNote = (listed: string, total: string) =>
        t(department ? 'profile_org_partial' : 'profile_org_partial_line')
            .replaceAll('{n}', () => listed)
            .replaceAll('{total}', () => total)
            .replaceAll('{department}', () => department ?? '');

    return <OrgPane orgNodes={nodes} nodeById={nodeById} rootFocus={rootFocus} homeLabel={t('profile_org_home')} partialNote={partialNote} />;
}
