// Step 2 of the employee import dialog: one summary line, why no login is made (when it cannot be), the rows with their
// problems, and the notes under the table. While filtered, rows bad when the filter was applied stay until it is toggled again.
import { useT } from '@/lang';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { cn } from '@/shared/lib/utils';
import { FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { AccountsRefusal, CheckedEmployeeRow, EmployeeImportOptions } from '../../api/employeeImportApi';
import { EMPLOYEE_IMPORT_COLUMNS, type EmployeeImportColumnKey } from '../../lib/import-columns';
import { badRowCount, type CellEdit, type RowEdits } from '../../lib/import-rows';
import { ImportCheckTable } from './import-check-table';

/** Id of the screen-reader-only reason the next button is off; the dialog points the button at it. */
export const NEXT_BLOCKED_ID = 'employee-import-next-blocked';

interface Props {
    fileName: string;
    /** Rows with the user's edits applied. */
    rows: CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    /** Headers in the file the template does not know; their cells are not imported. */
    ignoredColumns: string[];
    /** Why no login can be made in this import, or null when rows with a username get one. */
    accountsRefusal: AccountsRefusal | null;
    edits: RowEdits;
    onEdit: (line: number, column: EmployeeImportColumnKey, value: CellEdit) => void;
}

const badLines = (rows: CheckedEmployeeRow[]) => new Set(rows.filter((row) => row.issues.length > 0).map((row) => row.line));

export function ImportCheckStep({ fileName, rows, options, ignoredColumns, accountsRefusal, edits, onEdit }: Props) {
    const t = useT();
    const fmtN = useNumberFormat();
    const bad = badRowCount(rows);
    const [onlyBad, setOnlyBad] = useState(bad > 0);
    const [pinned, setPinned] = useState(() => badLines(rows));

    const choose = useCallback(
        (next: boolean) => {
            setOnlyBad(next);
            if (next) setPinned(badLines(rows));
        },
        [rows],
    );

    const shown = useMemo(() => (onlyBad ? rows.filter((row) => pinned.has(row.line) || row.issues.length > 0) : rows), [onlyBad, pinned, rows]);
    // No username column when this import cannot make logins
    const columns = useMemo(
        () => EMPLOYEE_IMPORT_COLUMNS.filter((column) => column.key !== 'username' || accountsRefusal === null),
        [accountsRefusal],
    );

    const summary = t('emp_import_summary_line')
        .replace('{rows}', fmtN(rows.length))
        .replace('{ready}', fmtN(rows.length - bad));
    const filters = [
        { only: false, label: t('emp_import_show_all') },
        { only: true, label: t('emp_import_show_bad') },
    ];

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
            <h3 tabIndex={-1} className="sr-only">
                {t('emp_import_step_check')}
            </h3>

            {/* Summary line and the row filter */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                    <span className="font-medium" translate="no">
                        {fileName}
                    </span>
                    <span className="text-muted-foreground">{summary}</span>
                    {bad > 0 && (
                        <span className="font-semibold text-red-700 dark:text-red-300">{t('emp_import_bad_rows').replace('{count}', fmtN(bad))}</span>
                    )}
                </p>
                <div className="flex-1" />
                <div role="group" className="border-border bg-card dark:bg-background inline-flex gap-0.5 rounded-md border p-0.5">
                    {filters.map((item) => (
                        <button
                            key={String(item.only)}
                            type="button"
                            aria-pressed={onlyBad === item.only}
                            onClick={() => choose(item.only)}
                            className={cn(
                                'focus-visible:ring-ring h-8 rounded px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-hidden',
                                onlyBad === item.only ? 'bg-accent text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Why no login is made */}
            {accountsRefusal !== null && (
                <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {t(`emp_import_accounts_refused_${accountsRefusal}`)}
                </p>
            )}

            {/* Table */}
            <ImportCheckTable columns={columns} rows={shown} allRows={rows} options={options} edits={edits} onEdit={onEdit} />

            {/* Notes under the table */}
            <p className="text-muted-foreground text-xs">{t('emp_import_check_note')}</p>
            {ignoredColumns.length > 0 && (
                <p className="text-muted-foreground text-xs">
                    {t('import_ignored_columns')} <span translate="no">{ignoredColumns.join(', ')}</span>
                </p>
            )}
            {bad > 0 && (
                <span id={NEXT_BLOCKED_ID} className="sr-only">
                    {t('emp_import_next_blocked')}
                </span>
            )}
        </div>
    );
}
