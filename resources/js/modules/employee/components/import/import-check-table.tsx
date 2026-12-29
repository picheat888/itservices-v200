// Table of the employee import's check step: one row per sheet row. Cells with a problem, cells the user already edited
// and every start date are inputs; the result column names the column to fix and jumps to it. Own table because DataTable has no row headers.
import { useT } from '@/lang';
import { SearchableSelect, type SearchOption } from '@/shared/components/searchable-select';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { fillWords } from '@/shared/lib/fill-words';
import { matchesAllWords } from '@/shared/lib/search-words';
import { cn } from '@/shared/lib/utils';
import { DateInput } from '@/shared/ui/date-input';
import { Input } from '@/shared/ui/input';
import { Check, CircleAlert, CircleCheck } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckedEmployeeRow, EmployeeImportOptions } from '../../api/employeeImportApi';
import { useEmployeePicker } from '../../hooks/use-employee-pickers';
import type { EmployeeImportColumn, EmployeeImportColumnKey } from '../../lib/import-columns';
import { fullName, issueText, managerNameInFile, optionsFor, peopleByCode, type CellEdit, type RowEdits } from '../../lib/import-rows';

const cellDomId = (line: number, column: string) => `employee-import-cell-${line}-${column}`;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const LIST_ID: Partial<Record<EmployeeImportColumnKey, 'department_id' | 'section_id' | 'position_id'>> = {
    department: 'department_id',
    section: 'section_id',
    position: 'position_id',
};
const isCodeColumn = (column: EmployeeImportColumnKey) =>
    column === 'employee_code' || column === 'username' || column === 'email' || column === 'report_to_employee_code';

// Scrolls the cell into view past the pinned columns and puts the cursor in it
function focusCell(line: number, column: string) {
    const cell = document.getElementById(cellDomId(line, column));
    if (!cell) return;
    cell.scrollIntoView({ block: 'nearest', inline: 'center' });
    cell.focus({ preventScroll: true });
}

const stickyRow = 'sticky left-0 z-[1] w-16 min-w-16 bg-card';
const stickyResult = 'sticky left-16 z-[1] min-w-36 shadow-[1px_0_0_var(--color-border)] bg-card';

type EditHandler = (line: number, column: EmployeeImportColumnKey, value: CellEdit) => void;

interface TableProps {
    columns: EmployeeImportColumn[];
    /** Rows on screen (the filter may hide some). */
    rows: CheckedEmployeeRow[];
    /** Every row of the file, for the managers listed in it. */
    allRows: CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    edits: RowEdits;
    onEdit: EditHandler;
}

export function ImportCheckTable({ columns, rows, allRows, options, edits, onEdit }: TableProps) {
    const t = useT();
    const people = useMemo(() => peopleByCode(allRows), [allRows]);
    // Read by a manager list when it opens; passed as rows it would draw every row again on each key typed
    const latestRows = useRef(allRows);
    useEffect(() => {
        latestRows.current = allRows;
    }, [allRows]);
    const readAllRows = useCallback(() => latestRows.current, []);
    const headClass = 'bg-card sticky top-0 px-3 py-2.5 whitespace-nowrap shadow-[0_1px_0_var(--color-border)]';

    return (
        <div className="border-border flex min-h-0 flex-1 flex-col overflow-clip rounded-xl border">
            <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full text-sm">
                    <caption className="sr-only">{t('emp_import_step_check')}</caption>
                    <thead>
                        <tr className="text-muted-foreground text-left text-[11.5px] font-semibold">
                            <th scope="col" className={cn(headClass, 'left-0 z-20 w-16 min-w-16')}>
                                {t('emp_import_col_row')}
                            </th>
                            <th
                                scope="col"
                                className={cn(headClass, 'left-16 z-20 min-w-36 shadow-[1px_0_0_var(--color-border),0_1px_0_var(--color-border)]')}
                            >
                                {t('emp_import_col_result')}
                            </th>
                            {columns.map((column) => (
                                <th key={column.key} scope="col" className={cn(headClass, 'z-10', column.widthClass)}>
                                    {t(column.labelKey)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <CheckRow
                                key={row.line}
                                row={row}
                                rowEdits={edits[row.line]}
                                columns={columns}
                                managerName={managerNameInFile(row, people)}
                                readAllRows={readAllRows}
                                options={options}
                                onEdit={onEdit}
                            />
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

interface RowProps {
    row: CheckedEmployeeRow;
    rowEdits: RowEdits[number] | undefined;
    columns: EmployeeImportColumn[];
    /** The row's manager when listed in this file, by the name now typed there. */
    managerName: string | undefined;
    readAllRows: () => CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    onEdit: EditHandler;
}

// Memoised: rows without edits keep their identity across edits, so only the touched row renders again
const CheckRow = memo(function CheckRow({ row, rowEdits, columns, managerName, readAllRows, options, onEdit }: RowProps) {
    const t = useT();
    const fmtN = useNumberFormat();
    const labelOf = (column: string) => {
        const key = `emp_import_col_${column}`;
        return t(key) === key ? column : t(key);
    };
    // Names the row too, so a control read out of context is not one of many with the same name
    const controlLabel = (column: EmployeeImportColumnKey) => `${labelOf(column)} ${t('emp_import_col_row')} ${fmtN(row.line)}`;
    const firstBad = columns.find((column) => row.issues.some((issue) => issue.column === column.key))?.key ?? row.issues[0]?.column;

    return (
        <tr className="border-border border-b last:border-0">
            <th scope="row" className={cn(stickyRow, 'px-3 py-2 text-left align-top font-medium tabular-nums')}>
                {fmtN(row.line)}
            </th>
            <td className={cn(stickyResult, 'px-3 py-2 align-top whitespace-nowrap')}>
                {firstBad === undefined ? (
                    <span className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CircleCheck className="h-4 w-4" aria-hidden="true" />
                        {t('emp_import_row_ready')}
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={() => focusCell(row.line, firstBad)}
                        className="hover:bg-accent focus-visible:ring-ring inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-red-700 focus-visible:ring-2 focus-visible:outline-hidden dark:text-red-300"
                    >
                        <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {fillWords(t('emp_import_fix_column'), { column: labelOf(firstBad) })}
                    </button>
                )}
            </td>
            {columns.map((column) => {
                const issues = row.issues.filter((issue) => issue.column === column.key);
                const edited = rowEdits !== undefined && column.key in rowEdits;
                return (
                    <td key={column.key} className="px-3 py-2 align-top">
                        {/* The start date is always a calendar; other cells turn into inputs once they have a problem or an edit */}
                        {issues.length > 0 || edited || column.editor === 'date' ? (
                            <EditableCell
                                row={row}
                                column={column}
                                label={labelOf(column.key)}
                                controlLabel={controlLabel(column.key)}
                                edit={rowEdits?.[column.key]}
                                edited={edited}
                                managerName={managerName}
                                readAllRows={readAllRows}
                                options={options}
                                issues={issues.map((issue) => issueText(issue, t))}
                                closest={issues.find((issue) => issue.closest !== undefined)?.closest}
                                onEdit={onEdit}
                            />
                        ) : (
                            <PlainCell row={row} column={column.key} options={options} />
                        )}
                    </td>
                );
            })}
        </tr>
    );
});

/** A clean cell: the name for a picked list item, the manager's name, a blank code or username in words, otherwise the file's text. */
function PlainCell({ row, column, options }: { row: CheckedEmployeeRow; column: EmployeeImportColumnKey; options: EmployeeImportOptions }) {
    const t = useT();
    const fmt = useDateFormat();
    const muted = (words: string) => <span className="text-muted-foreground whitespace-nowrap">{words}</span>;

    if (column === 'employee_code' && row.values.employee_code === null) return muted(t('emp_import_auto_code'));
    if (column === 'username' && row.values.username === null) return muted(t('emp_import_no_account'));
    let text = row.cells[column] ?? '';
    const idField = LIST_ID[column];
    if (idField) {
        const id = row.values[idField];
        const list = column === 'department' ? options.departments : column === 'section' ? options.sections : options.positions;
        text = list.find((option) => option.id === id)?.name ?? text;
    }
    if (column === 'joined_at' && row.values.joined_at !== null && ISO_DAY.test(row.values.joined_at)) text = fmt.date(row.values.joined_at);
    if (column === 'report_to_employee_code' && row.report_to_label) text = row.report_to_label;
    if (column === 'username' && row.values.username !== null) text = row.values.username;

    return (
        <span className={cn('whitespace-nowrap', isCodeColumn(column) && 'tabular-nums')} translate={isCodeColumn(column) ? 'no' : undefined}>
            {text}
        </span>
    );
}

interface CellProps {
    row: CheckedEmployeeRow;
    column: EmployeeImportColumn;
    /** The column's name, for the list's search box. */
    label: string;
    /** The column's name with the row, for screen readers. */
    controlLabel: string;
    edit: CellEdit | undefined;
    edited: boolean;
    managerName: string | undefined;
    readAllRows: () => CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    /** Problems already in words; empty once fixed. */
    issues: string[];
    closest: number | undefined;
    onEdit: EditHandler;
}

/** A cell the user can change: a list for department, section and position, a calendar for the start date, a picker for the manager, a text box for the rest. */
function EditableCell({ row, column, label, controlLabel, edit, edited, managerName, readAllRows, options, issues, closest, onEdit }: CellProps) {
    const t = useT();
    const id = cellDomId(row.line, column.key);
    const errorId = `${id}-error`;
    const invalid = issues.length > 0;
    const field = { id, controlLabel, invalid, describedBy: invalid ? errorId : undefined, edited };

    return (
        <div className={column.widthClass}>
            {column.editor === 'date' ? (
                <DateCell row={row} field={field} onEdit={onEdit} />
            ) : column.editor === 'manager' ? (
                <ManagerCell row={row} field={field} managerName={managerName} readAllRows={readAllRows} onEdit={onEdit} />
            ) : column.editor === 'text' ? (
                <Input
                    id={id}
                    aria-label={controlLabel}
                    aria-invalid={invalid}
                    aria-describedby={field.describedBy}
                    translate={isCodeColumn(column.key) ? 'no' : undefined}
                    value={typeof edit === 'string' ? edit : (row.cells[column.key] ?? '')}
                    onChange={(event) => onEdit(row.line, column.key, event.target.value)}
                    className={cn('h-9 text-sm', invalid && 'border-destructive focus-visible:border-destructive')}
                />
            ) : (
                <ListCell row={row} column={column.key} label={label} field={field} options={options} closest={closest} onEdit={onEdit} />
            )}
            {invalid && (
                <div id={errorId} className="text-destructive mt-1 space-y-0.5 text-xs">
                    {issues.map((words, index) => (
                        <p key={index} className="flex items-start gap-1">
                            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {words}
                        </p>
                    ))}
                </div>
            )}
            {!invalid && edited && (
                <p className="mt-1 flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('emp_import_cell_fixed')}
                </p>
            )}
        </div>
    );
}

interface Field {
    id: string;
    controlLabel: string;
    invalid: boolean;
    describedBy: string | undefined;
    edited: boolean;
}

// Until a date is typed or picked, one the file had wrong shows as the placeholder. Text that is no date goes to the row's own checks
function DateCell({ row, field, onEdit }: { row: CheckedEmployeeRow; field: Field; onEdit: EditHandler }) {
    const current = row.values.joined_at;
    const value = current !== null && ISO_DAY.test(current) ? current : '';
    const typed = field.edited ? '' : (row.cells.joined_at ?? '').trim();

    return (
        <DateInput
            id={field.id}
            aria-label={`${field.controlLabel} ${value ? '' : typed}`.trim()}
            aria-required
            aria-invalid={field.invalid}
            aria-describedby={field.describedBy}
            value={value}
            placeholder={typed || undefined}
            onChange={(next) => onEdit(row.line, 'joined_at', next)}
            onProblem={(_, text) => onEdit(row.line, 'joined_at', text)}
            className={cn('h-9', field.invalid && 'border-destructive')}
        />
    );
}

interface ListCellProps {
    row: CheckedEmployeeRow;
    column: EmployeeImportColumnKey;
    label: string;
    field: Field;
    options: EmployeeImportOptions;
    closest: number | undefined;
    onEdit: EditHandler;
}

// Department, section (only the row's department) or position, the closest name first
function ListCell({ row, column, label, field, options, closest, onEdit }: ListCellProps) {
    const idField = LIST_ID[column];
    if (!idField) return null;
    const choices = optionsFor(column, options, row, closest);
    const current = row.values[idField];
    const value = current === null ? '' : String(current);
    // Until the user picks, the trigger shows what the file had, so the name not found can be seen
    const typed = field.edited ? '' : (row.cells[column] ?? '').trim();

    return (
        <div className={cn(field.invalid && '[&_[role=combobox]]:border-destructive')}>
            <SearchableSelect
                id={field.id}
                aria-label={field.controlLabel}
                aria-invalid={field.invalid}
                aria-describedby={field.describedBy}
                value={value}
                options={choices}
                placeholder={typed || undefined}
                searchPlaceholder={label}
                onChange={(next) => onEdit(row.line, column, next === '' ? null : Number(next))}
            />
        </div>
    );
}

interface ManagerCellProps {
    row: CheckedEmployeeRow;
    field: Field;
    managerName: string | undefined;
    readAllRows: () => CheckedEmployeeRow[];
    onEdit: EditHandler;
}

// The manager by code: people listed in this file first, then active employees the search finds
function ManagerCell({ row, field, managerName, readAllRows, onEdit }: ManagerCellProps) {
    const t = useT();
    const { employees, pickerProps } = useEmployeePicker({ status: 'active' });
    const [term, setTerm] = useState('');
    const [picked, setPicked] = useState<SearchOption | undefined>(undefined);
    const value = row.values.report_to_employee_code ?? '';

    const [fileRows, setFileRows] = useState<CheckedEmployeeRow[]>([]);
    const loadFileRows = () => setFileRows(readAllRows());
    const inFile: SearchOption[] = fileRows
        .filter((other) => other.line !== row.line && other.values.employee_code !== null)
        .map((other) => {
            const code = other.values.employee_code ?? '';
            const name = fullName(other.values);
            return { value: code, label: name, sub: code, tag: t('emp_import_manager_in_file'), search: `${code} ${name}` };
        })
        .filter((option) => term === '' || matchesAllWords(option.search, term));
    const taken = new Set(inFile.map((option) => option.value.toUpperCase()));
    const found: SearchOption[] = employees
        .filter((employee) => !taken.has(employee.code.toUpperCase()))
        .map((employee) => ({ value: employee.code, label: employee.name, sub: employee.code, search: '' }));
    const outsideFile = picked?.value === value ? picked : value !== '' ? { value, label: row.report_to_label ?? value, search: '' } : undefined;
    const current = managerName === undefined ? outsideFile : { value, label: managerName, sub: value, search: '' };
    const typed = field.edited ? '' : (row.cells.report_to_employee_code ?? '').trim();

    return (
        <div
            className={cn(field.invalid && '[&_[role=combobox]]:border-destructive')}
            // Before the click opens the list, so it opens on the person already chosen
            onPointerDownCapture={loadFileRows}
            onKeyDownCapture={loadFileRows}
        >
            <SearchableSelect
                {...pickerProps}
                onOpenChange={(open) => {
                    if (open) loadFileRows();
                    pickerProps.onOpenChange(open);
                }}
                onSearch={(query) => {
                    setTerm(query);
                    pickerProps.onSearch(query);
                }}
                id={field.id}
                aria-label={field.controlLabel}
                aria-invalid={field.invalid}
                aria-describedby={field.describedBy}
                value={value}
                options={[...inFile, ...found]}
                selectedOption={current}
                triggerLabel={managerName}
                placeholder={typed || undefined}
                clearable
                onChange={(next) => {
                    setPicked([...inFile, ...found].find((option) => option.value === next));
                    onEdit(row.line, 'report_to_employee_code', next === '' ? null : next);
                }}
            />
        </div>
    );
}
