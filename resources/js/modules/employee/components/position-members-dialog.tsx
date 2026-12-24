// Every employee holding a position.
import { useT } from '@/lang';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import type { Position } from '@/shared/types';
import { useEffect, useState } from 'react';
import { usePositionMembers } from '../hooks/use-positions';
import { MembersDialog } from './members-dialog';

export function PositionMembersDialog({ position, onClose }: { position: Position | null; onClose: () => void }) {
    const t = useT();

    // Retain the last position so content stays rendered while the dialog animates closed.
    const [shown, setShown] = useState<Position | null>(null);
    useEffect(() => {
        if (position) setShown(position);
    }, [position]);
    const view = position ?? shown;

    const openId = position?.id ?? null;
    const membersQuery = usePositionMembers(view?.id ?? null, openId != null);
    useRefetchOnOpen(openId != null, membersQuery);

    return (
        <MembersDialog
            openId={openId}
            onClose={onClose}
            membersQuery={membersQuery}
            title={view?.title ?? ''}
            code={view?.code || undefined}
            rowActive={view?.active_employees_count}
            rowTotal={view?.employees_count}
            unitColumns={['department', 'section']}
            resizeKey="position-members"
            empty={{ title: t('emp_empty_position_members'), hint: t('emp_empty_position_members_hint') }}
            searchPlaceholder={t('emp_search_by_department')}
            searchable={(m) =>
                `${m.name} ${m.name_th ?? ''} ${m.code} ${m.department ?? ''} ${m.department_th ?? ''} ${m.section ?? ''} ${m.section_th ?? ''}`
            }
        />
    );
}
