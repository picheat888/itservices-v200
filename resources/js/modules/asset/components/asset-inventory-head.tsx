// The asset register's columns (widths, sort, drag limits) and its header row; the page draws the rows itself, for the tick boxes and row locks.
import { useT } from '@/lang';
import { ResizeGrip, SortButton } from '@/shared/components/table-head-cell';
import { useColumnWidths } from '@/shared/hooks/use-column-widths';
import { useDateColumnWidth } from '@/shared/hooks/use-date-column-width';
import type { useTableSort } from '@/shared/hooks/use-table-sort';
import { TABLE_HEAD } from '@/shared/lib/surface';
import { ARIA_SORT, nextSort, type SortDir } from '@/shared/lib/table-sort';
import { cn } from '@/shared/lib/utils';
import { useUiStore } from '@/stores/ui';
import { Fragment, type ReactNode } from 'react';

interface InventoryColumn {
    key: string;
    label: string;
    width?: string;
    minWidth?: string;
    align?: 'right';
    /** The first direction a click on the header gives. */
    sortable?: SortDir;
    resizeMin?: number;
}

/** What ?sort= may name; the same keys as AssetListService::sortColumns(). */
export const INVENTORY_SORT_KEYS = [
    'code',
    'model',
    'type',
    'serial',
    'holder',
    'place',
    'status',
    'cover',
    'purchased',
    'handed_over',
    'supplier',
    'value',
];

/** The columns with the widths the reader dragged. In Thai they add up to what a 1920px screen shows, so the header can stick there. */
export function useInventoryColumns() {
    const t = useT();
    const isThai = useUiStore((s) => s.lang === 'th');
    const dateWidth = useDateColumnWidth();
    const columns: InventoryColumn[] = [
        { key: 'select', label: '', width: '52px' },
        { key: 'code', label: t('asset_col_code_tag'), sortable: 'asc', resizeMin: 110, width: isThai ? '137px' : '147px' },
        { key: 'model', label: t('asset_col_brand_model'), sortable: 'asc', resizeMin: 120, minWidth: '160px' },
        { key: 'type', label: t('asset_type'), sortable: 'asc', resizeMin: 90, width: isThai ? '132px' : '145px' },
        { key: 'serial', label: t('asset_col_serial'), sortable: 'asc', resizeMin: 90, width: '116px' },
        { key: 'holder', label: t('asset_col_holder_dept'), sortable: 'asc', resizeMin: 100, width: '126px' },
        { key: 'place', label: t('asset_col_place'), sortable: 'asc', resizeMin: 100, width: isThai ? '127px' : '162px' },
        { key: 'status', label: t('asset_status'), sortable: 'asc', resizeMin: 100, width: isThai ? '117px' : '172px' },
        { key: 'cover', label: t('asset_col_cover'), sortable: 'asc', resizeMin: 100, width: `max(${dateWidth}, 126px)` },
        { key: 'purchased', label: t('asset_col_purchased'), sortable: 'desc', resizeMin: 90, width: `max(${dateWidth}, ${isThai ? 90 : 112}px)` },
        { key: 'handed_over', label: t('asset_col_handed_over'), sortable: 'desc', resizeMin: 90, width: `max(${dateWidth}, 96px)` },
        { key: 'supplier', label: t('asset_supplier'), sortable: 'asc', resizeMin: 90, width: '111px' },
        { key: 'value', label: t('asset_value'), align: 'right', sortable: 'desc', resizeMin: 90, width: '104px' },
        { key: 'actions', label: t('asset_actions'), width: '48px' },
    ];
    return useColumnWidths('assets', columns);
}

interface InventoryHeadProps {
    table: ReturnType<typeof useInventoryColumns>;
    sort: ReturnType<typeof useTableSort>['table'];
    /** The header stays at the top of the page while it scrolls. */
    sticky: boolean;
    /** The tick-the-whole-page cell, a <th>. */
    selectAll: ReactNode;
}

export function InventoryHead({ table, sort, sticky, selectAll }: InventoryHeadProps) {
    const { columns, widths, resize, save } = table;

    const headerOf = (c: InventoryColumn) => {
        if (c.key === 'select') return selectAll;
        if (c.key === 'actions') {
            return (
                <th className="bg-card dark:bg-muted sticky right-0 z-[2]">
                    <span className="sr-only">{c.label}</span>
                </th>
            );
        }
        // The spare column, there while every other one has a dragged width
        if (!c.sortable) return <td />;

        const { key, sortable } = c;
        const dir = sort.value?.key === key ? sort.value.dir : undefined;
        const isCode = key === 'code';
        return (
            <th
                data-column={key}
                title={c.label}
                aria-sort={dir && ARIA_SORT[dir]}
                className={cn('p-0', isCode ? 'bg-card dark:bg-muted sticky left-13 z-[2]' : 'relative')}
            >
                <SortButton
                    label={c.label}
                    dir={dir}
                    picked={dir !== undefined}
                    align={c.align}
                    onClick={() => sort.onChange(nextSort(sort.value, key, sortable, sort.fallback))}
                />
                <ResizeGrip
                    label={c.label}
                    min={c.resizeMin ?? 0}
                    width={widths[key]}
                    last={false}
                    onResize={(px) => resize(key, px)}
                    onDone={save}
                />
            </th>
        );
    };

    return (
        <>
            <colgroup>
                {columns.map((c) => (
                    <col key={c.key} style={c.width ? { width: c.width } : undefined} />
                ))}
            </colgroup>
            <thead className={cn(sticky && 'bg-card sticky top-[var(--sticky-top,0px)] z-10 shadow-[0_1px_0_var(--color-border)]')}>
                <tr
                    className={cn(
                        TABLE_HEAD,
                        'border-border text-muted-foreground border-b text-left text-[11.5px] font-semibold tracking-wide uppercase',
                    )}
                >
                    {columns.map((c) => (
                        <Fragment key={c.key}>{headerOf(c)}</Fragment>
                    ))}
                </tr>
            </thead>
        </>
    );
}
