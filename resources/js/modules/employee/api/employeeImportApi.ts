// Employee import calls: the .xlsx template, the whole-file check (nothing written) and the all-or-nothing import.
// Also holds the shapes the import dialog shares with the server (App\Services\Employee\EmployeeImportChecker).
import { ensureCsrf, http } from '@/shared/lib/http';
import type { ApiEnvelope } from '@/shared/types';

/** One cell-level problem, worded in the UI by `emp_import_issue_<code>`; extra figures fill its placeholders. */
export interface EmployeeImportIssue {
    code: string;
    column: string;
    value?: string;
    /** Id of the closest real name, for a name that was not found. */
    closest?: number;
    closest_name?: string;
    [figure: string]: string | number | undefined;
}

/** Matched values of a row: master data ids, text trimmed, username lower-cased, joined_at as Y-m-d. */
export interface CheckedEmployeeValues {
    employee_code: string | null;
    first_name: string;
    last_name: string;
    first_name_th: string | null;
    last_name_th: string | null;
    username: string | null;
    email: string | null;
    phone: string | null;
    department_id: number | null;
    section_id: number | null;
    position_id: number | null;
    joined_at: string | null;
    report_to_employee_code: string | null;
}

/** One data row of the file after the server matched and checked it; `line` is the sheet row number. */
export interface CheckedEmployeeRow {
    line: number;
    cells: Record<string, string>;
    values: CheckedEmployeeValues;
    /** "CODE First Last" of the manager, from the file or the system. */
    report_to_label: string | null;
    issues: EmployeeImportIssue[];
}

export interface EmployeeImportOptions {
    departments: { id: number; name: string; name_th: string | null }[];
    sections: { id: number; name: string; name_th: string | null; department_id: number }[];
    positions: { id: number; name: string; special: boolean }[];
}

/** Why the import cannot create login accounts: the importer lacks employees.set_credentials, or no default group is set. */
export type AccountsRefusal = 'no_permission' | 'no_default_group';

export interface EmployeeImportPreview {
    rows: CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    meta: {
        total: number;
        valid: number;
        invalid: number;
        ignored_columns: string[];
        accounts: { refusal: AccountsRefusal | null; group: string | null; max: number };
    };
}

/** One row of the import request: the checked values with their sheet line. */
export type EmployeeImportRunRow = CheckedEmployeeValues & { line: number };

/** A new login with its temporary password; shown once, never stored by the page. */
export interface ImportedAccount {
    employee_code: string;
    name: string;
    username: string;
    password: string;
}

export interface EmployeeImportResult {
    imported: number;
    ids: number[];
    first_code: string | null;
    last_code: string | null;
    minted: number;
    accounts: ImportedAccount[];
}

/** File name the server gives the template. */
export const EMPLOYEE_IMPORT_TEMPLATE_FILE = 'employee-import-template.xlsx';

export const employeeImportApi = {
    downloadTemplate: () => http.get('/employees/import-template', { responseType: 'blob' }).then((r) => r.data as Blob),
    // Whole-file check with the real rules; nothing is written
    preview: async (file: File) => {
        await ensureCsrf();
        const fd = new FormData();
        fd.append('file', file);
        const { data } = await http.post<ApiEnvelope<EmployeeImportPreview>>('/employees/import/preview', fd);
        return data.data;
    },
    run: async (rows: EmployeeImportRunRow[]) => {
        await ensureCsrf();
        const { data } = await http.post<ApiEnvelope<EmployeeImportResult>>('/employees/import', { rows });
        return data.data;
    },
};
