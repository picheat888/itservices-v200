// Rows of the employee import dialog: applying edits, the checks the page can run while typing (same rules and issue
// codes as app/Services/Employee/EmployeeImportChecker.php), dropdown options, the summary and the request payload. Pure logic.
import type { SearchOption } from '@/shared/components/searchable-select';
import { fillWords } from '../../../shared/lib/fill-words.ts';
import { cleanPhone, isValidPhone } from '../../../shared/lib/phone.ts';
import { isEmail } from '../../../shared/lib/utils.ts';
import type {
    CheckedEmployeeRow,
    CheckedEmployeeValues,
    EmployeeImportIssue,
    EmployeeImportOptions,
    EmployeeImportRunRow,
} from '../api/employeeImportApi';
import { USERNAME_MAX_LENGTH, USERNAME_PATTERN } from './credentials.ts';
import { EMPLOYEE_CODE_MAX, EMPLOYEE_CODE_PATTERN, trimEmployeeCode } from './employee-code.ts';
import type { EmployeeImportColumnKey } from './import-columns.ts';

/** Value typed or picked for a cell: an id for the dropdown columns, text for the rest. */
export type CellEdit = string | number | null;

/** Edits by sheet line, then by column. */
export type RowEdits = Record<number, Partial<Record<EmployeeImportColumnKey, CellEdit>>>;

export interface IssueContext {
    /** Every row, edits applied, for the repeated-in-file checks. */
    rows: CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    /** Usernames are checked only when the import may create logins. */
    accountsAllowed: boolean;
}

/** A label and how many rows carry it; a null label means the rows left the column blank. */
export type SummaryEntry = [label: string | null, count: number];

export interface SummaryGroups {
    departments: SummaryEntry[];
    positions: SummaryEntry[];
    minted: number;
    fromFile: number;
    accounts: number;
    noAccount: number;
}

type IdColumn = 'department' | 'section' | 'position';

// Same limits as the server checker
const TEXT_MAX: Partial<Record<EmployeeImportColumnKey, number>> = {
    employee_code: EMPLOYEE_CODE_MAX,
    first_name: 255,
    last_name: 255,
    first_name_th: 255,
    last_name_th: 255,
    email: 255,
    phone: 50,
};
const ID_FIELD: Record<IdColumn, 'department_id' | 'section_id' | 'position_id'> = {
    department: 'department_id',
    section: 'section_id',
    position: 'position_id',
};
const ORG_COLUMNS: EmployeeImportColumnKey[] = ['department', 'section', 'position', 'report_to_employee_code'];
/** What a normal position needs; a special one may leave these blank. */
const POSITION_NEEDS: EmployeeImportColumnKey[] = ['department', 'section', 'report_to_employee_code'];
const DUPLICATE_COLUMNS = ['employee_code', 'email', 'username'] as const;
type DuplicateColumn = (typeof DUPLICATE_COLUMNS)[number];

const isIdColumn = (column: EmployeeImportColumnKey): column is IdColumn => column in ID_FIELD;

function valueOf(values: CheckedEmployeeValues, column: EmployeeImportColumnKey): string | number | null {
    return isIdColumn(column) ? values[ID_FIELD[column]] : values[column];
}

function textOf(value: CellEdit): string {
    return value === null ? '' : String(value).trim();
}

// The server's clash key per column: codes upper-cased, emails and usernames lower-cased, blank when there is none
function sameKey(column: DuplicateColumn, value: string | null): string {
    const text = (value ?? '').trim();
    return column === 'employee_code' ? text.toUpperCase() : text.toLowerCase();
}

// Line of the first row holding `text` when that row is not `line` itself (the server flags only later occurrences)
function firstLineOf(line: number, column: DuplicateColumn, text: string, rows: CheckedEmployeeRow[]): number | null {
    const needle = sameKey(column, text);
    for (const other of rows) {
        const key = other.line === line ? needle : sameKey(column, other.values[column]);
        if (key === needle) return other.line === line ? null : other.line;
    }
    return null;
}

function duplicateIssue(row: CheckedEmployeeRow, column: DuplicateColumn, text: string, ctx: IssueContext): EmployeeImportIssue[] {
    return firstLineOf(row.line, column, text, ctx.rows) === null ? [] : [{ code: 'dup_in_file', column, value: text }];
}

function tooLong(column: EmployeeImportColumnKey, text: string): EmployeeImportIssue[] {
    const max = TEXT_MAX[column];
    return max !== undefined && [...text].length > max ? [{ code: 'too_long', column, max }] : [];
}

function isRealDate(text: string): boolean {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!parts) return false;
    const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    const real = new Date(Date.UTC(year, month - 1, day));
    return real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
}

function usernameIssues(row: CheckedEmployeeRow, text: string, ctx: IssueContext): EmployeeImportIssue[] {
    const username = text.toLowerCase();
    if (username.length > USERNAME_MAX_LENGTH) return [{ code: 'too_long', column: 'username', max: USERNAME_MAX_LENGTH }];
    if (!USERNAME_PATTERN.test(username)) return [{ code: 'username_format', column: 'username', value: username }];
    return duplicateIssue(row, 'username', username, ctx);
}

function sectionIssues(row: CheckedEmployeeRow, sectionId: number, ctx: IssueContext): EmployeeImportIssue[] {
    const section = ctx.options.sections.find((option) => option.id === sectionId);
    if (!section) return [{ code: 'not_found', column: 'section', value: String(sectionId) }];
    const departmentId = row.values.department_id;
    if (departmentId === null) return [{ code: 'section_needs_department', column: 'section', value: section.name }];
    if (section.department_id === departmentId) return [];
    const department = ctx.options.departments.find((option) => option.id === departmentId)?.name ?? '';
    return [{ code: 'section_not_in_department', column: 'section', value: section.name, department }];
}

/**
 * Problems of one cell with the value as typed. Uses the server's issue codes so the check table words them with the
 * same lang keys. Rules that need the database (taken codes, emails and usernames, unknown managers) stay with the server.
 */
export function localIssues(row: CheckedEmployeeRow, column: EmployeeImportColumnKey, value: CellEdit, ctx: IssueContext): EmployeeImportIssue[] {
    if (isIdColumn(column)) {
        if (value === null || value === '') return column === 'position' ? [{ code: 'required', column }] : [];
        return column === 'section' ? sectionIssues(row, Number(value), ctx) : [];
    }

    const text = column === 'employee_code' ? trimEmployeeCode(String(value ?? '')) : textOf(value);
    if (text === '') return column === 'first_name' || column === 'last_name' ? [{ code: 'required', column }] : [];

    switch (column) {
        case 'employee_code':
            if (text.replace(/-/g, '') === '') return [];
            return [
                ...(EMPLOYEE_CODE_PATTERN.test(text) ? [] : [{ code: 'code_chars', column, value: text }]),
                ...tooLong(column, text),
                ...duplicateIssue(row, column, text, ctx),
            ];
        case 'username':
            return ctx.accountsAllowed ? usernameIssues(row, text, ctx) : [];
        case 'email':
            return [
                ...(isEmail(text) ? [] : [{ code: 'email_invalid', column, value: text }]),
                ...tooLong(column, text),
                ...duplicateIssue(row, column, text, ctx),
            ];
        case 'phone': {
            const phone = cleanPhone(text);
            return [...tooLong(column, phone), ...(isValidPhone(phone) ? [] : [{ code: 'phone_format', column, value: phone }])];
        }
        case 'joined_at':
            return isRealDate(text) ? [] : [{ code: 'date_format', column, value: text }];
        case 'report_to_employee_code': {
            const own = row.values.employee_code;
            return own !== null && own.toUpperCase() === text.toUpperCase() ? [{ code: 'report_to_self', column, value: text }] : [];
        }
        default:
            return tooLong(column, text);
    }
}

/**
 * As in the employee form, only a special position may skip department, section and manager. Each one missing is
 * flagged on its own cell, as the server does, so the cell turns into an input. A column that already has an issue is
 * not also reported missing.
 */
function positionNeeds(row: CheckedEmployeeRow, options: EmployeeImportOptions): EmployeeImportIssue[] {
    const position = options.positions.find((option) => option.id === row.values.position_id);
    if (!position || position.special) return [];
    const flagged = new Set(row.issues.map((issue) => issue.column));
    return POSITION_NEEDS.filter((column) => valueOf(row.values, column) === null && !flagged.has(column)).map((column) => ({
        code: 'required',
        column,
    }));
}

function applyEdit(
    values: CheckedEmployeeValues,
    column: EmployeeImportColumnKey,
    edit: CellEdit,
    options: EmployeeImportOptions,
): CheckedEmployeeValues {
    if (isIdColumn(column)) {
        const id = edit === null || edit === '' ? null : Number(edit);
        const next = { ...values, [ID_FIELD[column]]: id };
        // A new department drops a section that is not in it
        if (column === 'department' && next.section_id !== null) {
            const section = options.sections.find((option) => option.id === next.section_id);
            if (section?.department_id !== id) next.section_id = null;
        }
        return next;
    }
    const text = textOf(edit);
    switch (column) {
        case 'first_name':
        case 'last_name':
            return { ...values, [column]: text };
        case 'employee_code': {
            const code = trimEmployeeCode(String(edit ?? ''));
            return { ...values, employee_code: code.replace(/-/g, '') === '' ? null : code };
        }
        case 'username':
            return { ...values, username: text === '' ? null : text.toLowerCase() };
        case 'phone':
            return { ...values, phone: cleanPhone(text) || null };
        default:
            return { ...values, [column]: text === '' ? null : text };
    }
}

// Replaces every row's dup_in_file flags with the first-occurrence rule, so fixing one row clears the ones that pointed
// at it. A row whose flags are unchanged keeps its identity.
function withDuplicateFlags(rows: CheckedEmployeeRow[], accountsAllowed: boolean): CheckedEmployeeRow[] {
    const columns = DUPLICATE_COLUMNS.filter((column) => accountsAllowed || column !== 'username');
    const firstSeen = new Map<DuplicateColumn, Map<string, number>>();
    for (const column of columns) {
        const seen = new Map<string, number>();
        for (const row of rows) {
            const key = sameKey(column, row.values[column]);
            if (key !== '' && !seen.has(key)) seen.set(key, row.line);
        }
        firstSeen.set(column, seen);
    }
    const isFlag = (issue: EmployeeImportIssue) => issue.code === 'dup_in_file' && (columns as string[]).includes(issue.column);
    return rows.map((row) => {
        const flags: EmployeeImportIssue[] = [];
        for (const column of columns) {
            const value = row.values[column];
            const first = value === null ? undefined : firstSeen.get(column)?.get(sameKey(column, value));
            if (first !== undefined && first !== row.line) flags.push({ code: 'dup_in_file', column, value: value ?? '' });
        }
        const current = row.issues.filter(isFlag);
        const same = current.length === flags.length && current.every((issue) => flags.some((flag) => flag.column === issue.column));
        return same ? row : { ...row, issues: [...row.issues.filter((issue) => !isFlag(issue)), ...flags] };
    });
}

/** Manager problems that an edit on another row can settle. */
const CROSS_ROW_REPORTING = ['report_to_loop', 'report_to_not_found'];

/** Every row's code and manager in one string, to tell whether the file's reporting lines moved. */
function reportingPicture(rows: CheckedEmployeeRow[]): string {
    return rows
        .map((row) => `${row.line}:${(row.values.employee_code ?? '').toUpperCase()}>${(row.values.report_to_employee_code ?? '').toUpperCase()}`)
        .join('|');
}

/** Every employee code now in the file, upper-cased as the server compares them. */
function codesInFile(rows: CheckedEmployeeRow[]): Set<string> {
    return new Set(rows.flatMap(({ values }) => (values.employee_code === null ? [] : [values.employee_code.toUpperCase()])));
}

/** Whether a manager the server could not find is still missing: no other row of the file has that code. */
function managerStillMissing(row: CheckedEmployeeRow, codes: Set<string>): boolean {
    const manager = (row.values.report_to_employee_code ?? '').toUpperCase();
    return !codes.has(manager) || manager === row.values.employee_code?.toUpperCase();
}

/** Rows already cleared of those problems, so the same row gives the same object on every key typed and is not drawn again. */
const clearedRows = new WeakMap<CheckedEmployeeRow, CheckedEmployeeRow>();

function withoutSettledReporting(row: CheckedEmployeeRow, codes: Set<string>): CheckedEmployeeRow {
    const flag = row.issues.find((issue) => CROSS_ROW_REPORTING.includes(issue.code));
    if (!flag || (flag.code === 'report_to_not_found' && managerStillMissing(row, codes))) return row;
    const known = clearedRows.get(row);
    if (known) return known;
    const cleared = { ...row, issues: row.issues.filter((issue) => !CROSS_ROW_REPORTING.includes(issue.code)) };
    clearedRows.set(row, cleared);
    return cleared;
}

/**
 * Rows with the user's edits applied. An edited cell drops the issues the server gave it and gets the page-side check
 * instead; a cell typed back to the value the server checked keeps them. The input rows are not changed.
 */
export function rowsWithEdits(
    rows: CheckedEmployeeRow[],
    edits: RowEdits,
    options: EmployeeImportOptions,
    accountsAllowed: boolean,
): CheckedEmployeeRow[] {
    const applied = rows.map((row) => {
        const rowEdits = edits[row.line];
        if (!rowEdits) return row;
        let values = row.values;
        for (const [column, edit] of Object.entries(rowEdits) as [EmployeeImportColumnKey, CellEdit][])
            values = applyEdit(values, column, edit, options);
        return { ...row, values };
    });
    const ctx: IssueContext = { rows: applied, options, accountsAllowed };

    const judged = applied.map((row, index) => {
        const rowEdits = edits[row.line];
        if (!rowEdits) return row;
        const changed = (Object.keys(rowEdits) as EmployeeImportColumnKey[]).filter(
            (column) => valueOf(rows[index].values, column) !== valueOf(row.values, column),
        );
        // A new department re-judges the section too
        if (changed.includes('department') && !changed.includes('section')) changed.push('section');
        let issues = row.issues;
        for (const column of changed) {
            issues = issues.filter((issue) => issue.column !== column).concat(localIssues(row, column, valueOf(row.values, column), ctx));
        }
        if (changed.some((column) => ORG_COLUMNS.includes(column))) {
            issues = issues.filter((issue) => !(issue.code === 'required' && POSITION_NEEDS.includes(issue.column as EmployeeImportColumnKey)));
            issues = issues.concat(positionNeeds({ ...row, issues }, options));
        }
        return { ...row, issues };
    });
    if (reportingPicture(rows) === reportingPicture(applied)) return withDuplicateFlags(judged, accountsAllowed);
    // A moved code or manager drops the loop flags, which the import re-checks, and the missing managers now in the file
    const codes = codesInFile(applied);
    return withDuplicateFlags(
        judged.map((row) => withoutSettledReporting(row, codes)),
        accountsAllowed,
    );
}

/** Who each employee code in the file belongs to: the first row that has it. */
export type PeopleByCode = Map<string, { line: number; name: string }>;

export const fullName = (values: CheckedEmployeeValues) => `${values.first_name} ${values.last_name}`.trim();

export function peopleByCode(rows: CheckedEmployeeRow[]): PeopleByCode {
    const people: PeopleByCode = new Map();
    for (const { line, values } of rows) {
        const code = values.employee_code;
        if (code !== null && !people.has(code)) people.set(code, { line, name: fullName(values) });
    }
    return people;
}

/** The name of the row's manager when that person is another row of the file. */
export function managerNameInFile(row: CheckedEmployeeRow, people: PeopleByCode): string | undefined {
    const manager = people.get(row.values.report_to_employee_code ?? '');
    return manager === undefined || manager.line === row.line ? undefined : manager.name;
}

/** What the server refused per sheet line: its issues, the values that were sent, and every row's code and manager then. */
export type ServerIssueOverlay = Record<number, { issues: EmployeeImportIssue[]; sent: CheckedEmployeeValues; reporting: string }>;

/**
 * Rows with the server's issues laid over them. An issue stays on its cell until that cell's value differs from the
 * one sent, because the page-side checks cannot produce username_taken, exists or report_to_loop. A loop also goes once
 * any code or manager in the file moves, and a missing manager once another row has that code. A row the overlay does not change keeps its identity.
 */
export function withServerIssues(rows: CheckedEmployeeRow[], overlay: ServerIssueOverlay): CheckedEmployeeRow[] {
    let picture: string | undefined;
    let codes: Set<string> | undefined;
    return rows.map((row) => {
        const refused = overlay[row.line];
        if (!refused) return row;
        const kept = refused.issues.filter((issue) => {
            const column = issue.column as EmployeeImportColumnKey;
            if (issue.code === 'report_to_loop' && (picture ??= reportingPicture(rows)) !== refused.reporting) return false;
            if (issue.code === 'report_to_not_found' && !managerStillMissing(row, (codes ??= codesInFile(rows)))) return false;
            return (
                valueOf(row.values, column) === valueOf(refused.sent, column) &&
                !row.issues.some((own) => own.code === issue.code && own.column === issue.column)
            );
        });
        return kept.length === 0 ? row : { ...row, issues: [...row.issues, ...kept] };
    });
}

/** The overlay for a refused import: the server's issues per sheet line with the values sent for that line. Lines no longer in the rows are dropped. */
export function overlayFromRefusal(lines: { row: number; issues: EmployeeImportIssue[] }[], rows: CheckedEmployeeRow[]): ServerIssueOverlay {
    const overlay: ServerIssueOverlay = {};
    const reporting = reportingPicture(rows);
    for (const { row: line, issues } of lines) {
        const sent = rows.find((r) => r.line === line)?.values;
        if (sent) overlay[line] = { issues, sent, reporting };
    }
    return overlay;
}

/** Rows that still have at least one issue. */
export function badRowCount(rows: CheckedEmployeeRow[]): number {
    return rows.filter((row) => row.issues.length > 0).length;
}

function searchOption(option: { id: number; name: string; name_th?: string | null }): SearchOption {
    return { value: String(option.id), label: option.name, search: `${option.name} ${option.name_th ?? ''}`.trim() };
}

/** Dropdown choices for a cell, the closest name first; sections only of the row's department. */
export function optionsFor(
    column: EmployeeImportColumnKey,
    options: EmployeeImportOptions,
    row: CheckedEmployeeRow,
    closestId?: number | null,
): SearchOption[] {
    const all =
        column === 'department'
            ? options.departments
            : column === 'position'
              ? options.positions
              : column === 'section'
                ? options.sections.filter((section) => section.department_id === row.values.department_id)
                : [];
    const closest = all.find((option) => option.id === closestId);
    const rest = all.filter((option) => option !== closest);
    return (closest ? [closest, ...rest] : rest).map(searchOption);
}

function group(rows: CheckedEmployeeRow[], idOf: (row: CheckedEmployeeRow) => number | null, names: { id: number; name: string }[]): SummaryEntry[] {
    const counts = new Map<number | null, number>();
    for (const row of rows) counts.set(idOf(row), (counts.get(idOf(row)) ?? 0) + 1);
    return [...counts.entries()]
        .map(([id, count]): SummaryEntry => [id === null ? null : (names.find((n) => n.id === id)?.name ?? `#${id}`), count])
        .sort((a, b) => (a[0] === null ? 1 : b[0] === null ? -1 : b[1] - a[1] || a[0].localeCompare(b[0])));
}

/** Counts by department and position (blank last), minted versus file codes, and how many rows get a login. */
export function summaryGroups(rows: CheckedEmployeeRow[], options: EmployeeImportOptions, accountsAllowed: boolean): SummaryGroups {
    const minted = rows.filter((row) => row.values.employee_code === null).length;
    const accounts = accountsAllowed ? rows.filter((row) => row.values.username !== null).length : 0;
    return {
        departments: group(rows, (row) => row.values.department_id, options.departments),
        positions: group(rows, (row) => row.values.position_id, options.positions),
        minted,
        fromFile: rows.length - minted,
        accounts,
        noAccount: rows.length - accounts,
    };
}

/** Body rows of the import request; usernames go only when the import may create logins. */
export function importRunPayload(rows: CheckedEmployeeRow[], accountsAllowed: boolean): EmployeeImportRunRow[] {
    return rows.map(({ line, values }) => ({
        line,
        ...values,
        username: accountsAllowed && values.username !== null ? values.username.trim().toLowerCase() || null : null,
    }));
}

/** One issue in words: `emp_import_issue_<code>` filled from the issue, with column keys shown as their labels. */
export function issueText(issue: EmployeeImportIssue, t: (key: string) => string): string {
    // A login with no employee has no code to name
    const code = issue.code === 'username_taken' && issue.by === '-' ? 'username_taken_unlinked' : issue.code;
    const key = `emp_import_issue_${code}`;
    if (t(key) === key) return `${issue.column}: ${issue.code}`;
    const label = (column: string) => {
        const labelKey = `emp_import_col_${column.trim()}`;
        return t(labelKey) === labelKey ? column.trim() : t(labelKey);
    };
    const words: Record<string, string> = {};
    for (const [name, value] of Object.entries(issue)) {
        if (value !== undefined) words[name] = String(value);
    }
    words.column = label(issue.column);
    const text = fillWords(t(key), words);
    return issue.closest_name ? text + fillWords(t('emp_import_issue_closest'), { closest: issue.closest_name }) : text;
}
