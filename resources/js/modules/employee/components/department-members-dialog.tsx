// Every employee in a department.
import { useT } from '@/lang';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { localName } from '@/shared/lib/local-name';
import type { Department } from '@/shared/types';
import { useUiStore } from '@/stores/ui';
import { useEffect, useState } from 'react';
import { useDepartmentMembers } from '../hooks/use-departments';
import { useSections } from '../hooks/use-sections';
import { CountPlaceholder } from './count-placeholder';
import { MembersDialog } from './members-dialog';

export function DepartmentMembersDialog({ department, onClose }: { department: Department | null; onClose: () => void }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const lang = useUiStore((s) => s.lang);

    // Retain the last department so content stays rendered while the dialog animates closed.
    const [shown, setShown] = useState<Department | null>(null);
    useEffect(() => {
        if (department) setShown(department);
    }, [department]);
    const view = department ?? shown;

    const openId = department?.id ?? null;
    const membersQuery = useDepartmentMembers(view?.id ?? null, openId != null);
    const sectionsQuery = useSections(view?.id ?? null);
    const { data: sections = [], isLoading: sectionsLoading } = sectionsQuery;
    useRefetchOnOpen(openId != null, membersQuery, sectionsQuery);

    return (
        <MembersDialog
            openId={openId}
            onClose={onClose}
            membersQuery={membersQuery}
            title={view ? localName(view, lang) : ''}
            code={view?.tag || undefined}
            lead={
                <>
                    {sectionsLoading ? <CountPlaceholder label={t('loading')} /> : fmtN(sections.length)} {t('sub_sections')}
                </>
            }
            leadLoading={sectionsLoading}
            rowActive={view?.active_employees_count}
            rowTotal={view?.count}
            unitColumns={['section', 'position']}
            resizeKey="department-members"
            empty={{ title: t('emp_empty_dept_members'), hint: t('emp_empty_dept_members_hint') }}
            searchPlaceholder={t('emp_search_by_position')}
            searchable={(m) => `${m.name} ${m.name_th ?? ''} ${m.code} ${m.position ?? ''} ${m.section ?? ''} ${m.section_th ?? ''}`}
        />
    );
}
