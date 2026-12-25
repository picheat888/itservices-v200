// A list's header sort kept in the URL (?sort=): the DataTable `sort` prop and what its API takes.
import { useListParams } from '@/shared/hooks/use-list-params';
import { useSortLang } from '@/shared/hooks/use-sort-lang';
import { parseSort, sortParam, type TableSort } from '@/shared/lib/table-sort';

export function useTableSort(list: ReturnType<typeof useListParams>, keys: readonly string[], fallback: TableSort | null) {
    const value = parseSort(list.get('sort'), keys);
    const [lang, pinLang] = useSortLang();
    return {
        param: value ? sortParam(value) : undefined,
        lang,
        /** The API's sort parameters (see listConfig); empty in the list's own order. */
        query: value ? { sort: sortParam(value), sort_lang: lang } : {},
        table: {
            value,
            fallback,
            onChange: (next: TableSort | null) => {
                pinLang();
                list.setFilter('sort', next ? sortParam(next) : '');
            },
        },
    };
}
