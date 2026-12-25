// Header sort of a table that already holds all its rows (inside a dialog): the sorted rows and the DataTable `sort` prop.
import { useSortLang } from '@/shared/hooks/use-sort-lang';
import { sortRows, type SortValues, type TableSort } from '@/shared/lib/table-sort';
import { useCallback, useState } from 'react';

/** `fallback` names the order the rows arrive in, when that is one column. */
export function useRowSort<T>(rows: T[], values: SortValues<T>, fallback: TableSort | null = null) {
    const [lang, pinLang] = useSortLang();
    const [value, setValue] = useState<TableSort | null>(null);
    const onChange = useCallback(
        (next: TableSort | null) => {
            pinLang();
            setValue(next);
        },
        [pinLang],
    );
    return { rows: sortRows(rows, value, values, lang), table: { value, fallback, onChange } };
}
