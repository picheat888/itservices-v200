// The members list of a department, position or section: header with counts, then a searchable table that sorts from its headers.
import { useT } from '@/lang';
import { type Column, DataTable } from '@/shared/components/data-table';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { StatusBadge } from '@/shared/components/status-badge';
import { UserAvatar } from '@/shared/components/user-avatar';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { localName, localPair } from '@/shared/lib/local-name';
import type { Employee, Lang } from '@/shared/types';
import { Dialog, DialogContent, focusDialogOnOpen, mediumDialogContentClass } from '@/shared/ui/dialog';
import { useUiStore } from '@/stores/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { MemberCount } from './member-count';

type UnitColumn = 'department' | 'section' | 'position';

interface Props {
    /** The unit on screen; null while closed. */
    openId: number | null;
    onClose: () => void;
    membersQuery: UseQueryResult<Employee[]>;
    title: string;
    code: string | undefined;
    /** Subtitle text before the member count. */
    lead?: ReactNode;
    leadLoading?: boolean;
    /** Counts from the clicked row, shown until the list arrives. */
    rowActive: number | undefined;
    rowTotal: number | undefined;
    /** Columns between the employee code and the status. */
    unitColumns: UnitColumn[];
    resizeKey: string;
    empty: { title: string; hint: string };
    searchPlaceholder: string;
    searchable: (member: Employee) => string;
}

export function MembersDialog({
    openId,
    onClose,
    membersQuery,
    title,
    code,
    lead,
    leadLoading = false,
    rowActive,
    rowTotal,
    unitColumns,
    resizeKey,
    empty,
    searchPlaceholder,
    searchable,
}: Props) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const { data: members = [], isLoading } = membersQuery;
    const failed = membersQuery.isError && !membersQuery.data;

    const units: Record<UnitColumn, { header: string; text: (m: Employee, as?: Lang) => string | null | undefined }> = {
        department: { header: t('department'), text: (m, as = lang) => localPair(m.department, m.department_th, as) },
        section: { header: t('emp_section'), text: (m, as = lang) => localPair(m.section, m.section_th, as) },
        position: { header: t('position'), text: (m) => m.position },
    };
    const sorted = useRowSort(members, {
        name: (m, as) => localName(m, as),
        code: (m) => m.code,
        department: units.department.text,
        section: units.section.text,
        position: units.position.text,
        status: (m) => (m.status === 'resigned' ? 1 : 0),
    });
    const sortBy = sorted.table.onChange;

    // Each opening starts with an empty search and the list's own order
    const [query, setQuery] = useState('');
    useEffect(() => {
        if (openId === null) return;
        setQuery('');
        sortBy(null);
    }, [openId, sortBy]);

    const columns: Column<Employee>[] = [
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 150,
            minWidth: '10rem',
            header: t('order_name'),
            render: (m) => (
                <div className="flex items-center gap-2.5">
                    <UserAvatar name={m.name} photoUrl={m.photo_url} />
                    <span className="truncate font-medium">{localName(m, lang)}</span>
                </div>
            ),
        },
        {
            key: 'code',
            sortable: 'asc',
            resizeMin: 100,
            width: '120px',
            header: t('tbl_emp_id'),
            render: (m) => <span className="text-muted-foreground text-xs">{m.code}</span>,
        },
        ...unitColumns.map(
            (key): Column<Employee> => ({
                key,
                sortable: 'asc',
                resizeMin: 110,
                width: '142px',
                header: units[key].header,
                render: (m) => <span className="text-muted-foreground text-sm">{units[key].text(m) ?? '—'}</span>,
            }),
        ),
        {
            key: 'status',
            sortable: 'asc',
            resizeMin: 110,
            width: '120px',
            header: t('status'),
            align: 'right',
            render: (m) => (
                <StatusBadge tone={m.status === 'resigned' ? 'red' : 'green'}>{m.status === 'resigned' ? t('resigned') : t('active')}</StatusBadge>
            ),
        },
    ];

    return (
        <Dialog open={openId !== null} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className={mediumDialogContentClass} onOpenAutoFocus={focusDialogOnOpen}>
                <FocusDialogHeader
                    icon={Users}
                    eyebrow={t('employees')}
                    title={title}
                    code={code}
                    srDescription={title}
                    subtitle={
                        <span className="text-muted-foreground flex flex-wrap gap-x-3 text-xs" aria-busy={isLoading || leadLoading || undefined}>
                            {lead && <span>{lead}</span>}
                            <MemberCount members={members} loading={isLoading || failed} rowActive={rowActive} rowTotal={rowTotal} />
                        </span>
                    }
                />

                <div className="min-h-0 border-t px-6 py-5">
                    {failed ? (
                        <LoadFailedPanel onRetry={() => membersQuery.refetch()} />
                    ) : (
                        <DataTable
                            columns={columns}
                            rows={sorted.rows}
                            sort={sorted.table}
                            resizeKey={resizeKey}
                            rowKey={(m) => m.id}
                            loading={isLoading && rowTotal !== 0}
                            loadingRows={rowTotal ? Math.min(rowTotal, 20) : undefined}
                            loadingAvatar
                            maxBodyHeight="52dvh"
                            search={{ value: query, onChange: setQuery }}
                            empty={
                                query
                                    ? { kind: 'search', title: t('emp_empty_members_search'), hint: t('emp_empty_members_search_hint') }
                                    : { kind: 'empty', ...empty }
                            }
                            searchPlaceholder={searchPlaceholder}
                            searchable={searchable}
                        />
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
