import { useT } from '@/lang';
import { ClearFiltersButton } from '@/shared/components/clear-filters-button';
import { Column, DataTable } from '@/shared/components/data-table';
import { FilterPopover } from '@/shared/components/filter-popover';
import { LoadFailed } from '@/shared/components/load-failed';
import { NEW_ROW_CLASS, NewBadge } from '@/shared/components/new-badge';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { ToneDot } from '@/shared/components/status-badge';
import { useListParams } from '@/shared/hooks/use-list-params';
import { useNewRows } from '@/shared/hooks/use-new-rows';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useSelectRefresh } from '@/shared/hooks/use-select-refresh';
import { useTableSort } from '@/shared/hooks/use-table-sort';
import { refusalReason } from '@/shared/lib/api-errors';
import { localName, localPair } from '@/shared/lib/local-name';
import { sortRows } from '@/shared/lib/table-sort';
import { cn } from '@/shared/lib/utils';
import type { Lang, Section } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { useUiStore } from '@/stores/ui';
import { Building2, Plus, SquarePen, Trash2, Users } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useDepartments } from '../hooks/use-departments';
import { useSectionMutations, useSections } from '../hooks/use-sections';
import { blockedMembersLine, memberWords } from '../lib/member-counts';
import { SectionMembersDialog } from './section-members-dialog';
import { SectionModal } from './section-modal';

const SORT_KEYS = ['code', 'name', 'department', 'members'];

// Icon-only row action buttons
const ICON_BTN =
    'hover:bg-accent focus-visible:ring-ring flex h-8 w-8 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none';

export function SectionsTab({ canAdd, canEdit, canDelete }: { canAdd: boolean; canEdit: boolean; canDelete: boolean }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const confirm = useConfirm();
    const lang = useUiStore((s) => s.lang);
    // The sections table refreshes on browser-tab return; the department filter reloads when opened
    const sectionsQuery = useSections(undefined, { refetchOnWindowFocus: true });
    const { data: sections = [], isLoading } = sectionsQuery;
    const departmentsQuery = useDepartments();
    const refreshDepartments = useSelectRefresh(departmentsQuery);
    const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
    const mut = useSectionMutations();
    const [editSection, setEditSection] = useState<Section | null>(null);
    const [modalOpen, setModalOpen] = useState(false);
    // Search, department, order, page and rows-per-page live in the URL (?search, dept, sort, page, per).
    const list = useListParams();
    const deptParam = list.get('dept');
    const deptFilter = departments.length === 0 || departments.some((d) => String(d.id) === deptParam) ? deptParam : '';
    const sort = useTableSort(list, SORT_KEYS, null);
    const setDeptFilter = (value: string) => list.setFilter('dept', value);
    const activeFilterCount = deptFilter ? 1 : 0;
    const deptFieldId = useId();
    const clearFilters = () => list.setParams({ dept: null, page: null });
    // A section the user just added stays on top for a minute, whatever the department filter
    const newSections = useNewRows({ scope: 'sections', rows: sections, rowKey: (s) => s.id, view: list.view('dept', 'sort') });
    const [membersOf, setMembersOf] = useState<Section | null>(null);

    const sectionLabel = (s: Section) => localName(s, lang);
    const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
    const deptLabel = (s: Section, as: Lang = lang) => localPair(s.department, deptById.get(s.department_id)?.name_th, as);

    const deptOptions = useMemo(
        () => [
            { value: '', label: t('all_departments'), search: t('all_departments'), icon: <ToneDot tone="gray" /> },
            ...departments.map((d) => ({
                value: String(d.id),
                label: localName(d, lang),
                sub: d.tag,
                search: `${d.name} ${d.name_th ?? ''} ${d.tag}`,
            })),
        ],
        [departments, lang, t],
    );

    // Filter by department, then the picked column; with none picked the API order stays (department, then name)
    const inDepartment = deptFilter ? sections.filter((s) => String(s.department_id) === deptFilter) : sections;
    const view = sortRows(
        inDepartment,
        sort.table.value,
        {
            code: (s) => s.code,
            name: (s, as) => localName(s, as),
            department: (s, as) => deptLabel(s, as),
            members: (s) => s.active_employees_count ?? 0,
        },
        sort.lang,
    );

    // Only an empty section can be deleted; otherwise a notice
    const handleDelete = (s: Section) => {
        const name = localName(s, lang);
        const count = s.members_count ?? 0;
        if (count > 0) {
            confirm({
                variant: 'warn',
                hideCancel: true,
                title: t('section_del_blocked_title'),
                description: t('section_del_blocked_desc'),
                entity: {
                    name,
                    sub: blockedMembersLine(s.active_employees_count ?? 0, count, fmtN, memberWords(t)),
                    subBelow: true,
                },
                confirmText: t('got_it'),
            });
            return;
        }
        confirm({
            variant: 'danger',
            entity: { name },
            action: () => mut.remove.mutateAsync(s.id),
            errorMessage: (err) => (refusalReason(err)?.reason === 'section_has_employees' ? t('section_del_blocked_desc') : undefined),
        });
    };

    const columns: Column<Section>[] = [
        {
            key: 'code',
            sortable: 'asc',
            resizeMin: 110,
            width: '150px',
            header: t('section_code'),
            render: (s) => (
                <div className="flex flex-col items-start gap-0.5">
                    <span className="text-muted-foreground text-xs">{s.code}</span>
                    {newSections.isNew(s) && <NewBadge />}
                </div>
            ),
        },
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 140,
            minWidth: '14rem',
            header: t('section'),
            render: (s) => <span className="font-medium">{localName(s, lang)}</span>,
        },
        {
            key: 'department',
            sortable: 'asc',
            resizeMin: 120,
            width: '260px',
            header: t('department'),
            render: (s) => <span className="text-muted-foreground">{deptLabel(s) ?? '—'}</span>,
        },
        {
            key: 'members',
            sortable: 'desc',
            resizeMin: 96,
            width: '130px',
            header: t('section_members'),
            align: 'right',
            render: (s) => (
                <span className="inline-flex items-center justify-end gap-1.5 text-xs">
                    <Users className="text-muted-foreground h-3.5 w-3.5" />
                    {fmtN(s.active_employees_count ?? 0)}
                </span>
            ),
        },
        {
            key: 'actions',
            width: '120px',
            header: t('actions'),
            align: 'right',
            render: (s) =>
                canEdit || canDelete ? (
                    // Stop row-click (which opens the members dialog) from firing on the action buttons.
                    <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        {canEdit && (
                            <button
                                type="button"
                                onClick={() => {
                                    setEditSection(s);
                                    setModalOpen(true);
                                }}
                                aria-label={`${t('edit')} ${sectionLabel(s)}`}
                                className={ICON_BTN}
                            >
                                <SquarePen aria-hidden className="h-4 w-4" />
                            </button>
                        )}
                        {canDelete && (
                            <button
                                type="button"
                                onClick={() => handleDelete(s)}
                                aria-label={`${t('delete')} ${sectionLabel(s)}`}
                                className={cn(ICON_BTN, 'text-destructive hover:bg-destructive/10')}
                            >
                                <Trash2 aria-hidden className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                ) : (
                    <span className="text-muted-foreground">—</span>
                ),
        },
    ];

    return (
        <div className="space-y-3">
            <DataTable
                columns={columns}
                rows={view}
                sort={sort.table}
                resizeKey="sections"
                pinned={newSections.pinned}
                rowKey={(s) => s.id}
                rowClassName={(s) => (newSections.isNew(s) ? NEW_ROW_CLASS : undefined)}
                loading={isLoading}
                emptyState={sectionsQuery.isError && !sectionsQuery.data ? <LoadFailed onRetry={() => void sectionsQuery.refetch()} /> : undefined}
                empty={
                    sections.length === 0
                        ? {
                              kind: 'empty',
                              title: t('emp_empty_sections_none'),
                              hint: canAdd ? t('emp_empty_sections_none_hint').replace('{button}', t('add_section')) : null,
                          }
                        : { kind: 'search', title: t('emp_empty_sections_search'), hint: t('emp_empty_sections_search_hint') }
                }
                onRowClick={(s) => setMembersOf(s)}
                searchPlaceholder={t('emp_sections_search')}
                searchable={(s) => `${s.code} ${s.name} ${s.name_th ?? ''} ${s.department ?? ''} ${deptById.get(s.department_id)?.name_th ?? ''}`}
                search={list.table.search}
                paging={list.table.paging}
                filters={
                    <>
                        <FilterPopover count={activeFilterCount} onClear={clearFilters} resultCount={view.length}>
                            {() => (
                                <div>
                                    <label htmlFor={deptFieldId} className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
                                        <Building2 className="h-3.5 w-3.5" />
                                        {t('department')}
                                    </label>
                                    <SearchableSelect
                                        id={deptFieldId}
                                        refresh={refreshDepartments}
                                        active={deptFilter !== ''}
                                        value={deptFilter}
                                        onChange={setDeptFilter}
                                        options={deptOptions}
                                        placeholder={t('all_departments')}
                                    />
                                </div>
                            )}
                        </FilterPopover>
                        <ClearFiltersButton active={activeFilterCount > 0} onClear={clearFilters} />
                    </>
                }
                actions={
                    canAdd && (
                        <Button
                            onClick={() => {
                                setEditSection(null);
                                setModalOpen(true);
                            }}
                        >
                            <Plus className="h-4 w-4" />
                            {t('add_section')}
                        </Button>
                    )
                }
            />
            <SectionModal open={modalOpen} onClose={() => setModalOpen(false)} section={editSection} />
            <SectionMembersDialog section={membersOf} onClose={() => setMembersOf(null)} />
        </div>
    );
}
