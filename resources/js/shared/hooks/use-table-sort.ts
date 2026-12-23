// A list's header sort kept in the URL (?sort=): the DataTable `sort` prop and the value its API takes.
import { useListParams } from '@/shared/hooks/use-list-params';
import { parseSort, sortParam, type TableSort } from '@/shared/lib/table-sort';

export function useTableSort(list: ReturnType<typeof useListParams>, keys: readonly string[], fallback: TableSort | null) {
    const value = parseSort(list.get('sort'), keys);
    return {
        param: value ? sortParam(value) : undefined,
        table: { value, fallback, onChange: (next: TableSort | null) => list.setFilter('sort', next ? sortParam(next) : '') },
    };
}
