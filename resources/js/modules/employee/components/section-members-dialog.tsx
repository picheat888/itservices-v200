// Every employee in a section.
import { useT } from '@/lang';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { localName, localPair } from '@/shared/lib/local-name';
import type { Section } from '@/shared/types';
import { useUiStore } from '@/stores/ui';
import { useEffect, useState } from 'react';
import { useDepartments } from '../hooks/use-departments';
import { useSectionMembers } from '../hooks/use-sections';
import { MembersDialog } from './members-dialog';

export function SectionMembersDialog({ section, onClose }: { section: Section | null; onClose: () => void }) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);

    // Retain the last section so content stays rendered while the dialog animates closed.
    const [shown, setShown] = useState<Section | null>(null);
    useEffect(() => {
        if (section) setShown(section);
    }, [section]);
    const view = section ?? shown;

    const openId = section?.id ?? null;
    const membersQuery = useSectionMembers(view?.id ?? null, openId != null);
    useRefetchOnOpen(openId != null, membersQuery);
    const { data: departments = [] } = useDepartments();
    const department = departments.find((d) => d.id === view?.department_id);

    return (
        <MembersDialog
            openId={openId}
            onClose={onClose}
            membersQuery={membersQuery}
            title={view ? localName(view, lang) : ''}
            code={view?.code || undefined}
            lead={localPair(view?.department, department?.name_th, lang)}
            rowActive={view?.active_employees_count}
            rowTotal={view?.members_count}
            unitColumns={['position']}
            resizeKey="section-members"
            empty={{ title: t('emp_empty_section_members'), hint: t('emp_empty_section_members_hint') }}
            searchPlaceholder={t('emp_search_by_position')}
            searchable={(m) => `${m.name} ${m.name_th ?? ''} ${m.code} ${m.position ?? ''}`}
        />
    );
}
