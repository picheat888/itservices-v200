// Columns of the employee import file, in file order, as the check table shows them.
// Mirrors app/Support/EmployeeImportColumns.php.

export type EmployeeImportColumnKey =
    | 'employee_code'
    | 'first_name'
    | 'last_name'
    | 'first_name_th'
    | 'last_name_th'
    | 'username'
    | 'email'
    | 'phone'
    | 'department'
    | 'section'
    | 'position'
    | 'joined_at'
    | 'report_to_employee_code';

/** How a cell with a problem is edited in the check table. */
export type EmployeeImportEditor = 'text' | 'department' | 'section' | 'position' | 'date' | 'manager';

export interface EmployeeImportColumn {
    key: EmployeeImportColumnKey;
    labelKey: string;
    /** Tailwind min-width of the table column. */
    widthClass: string;
    editor: EmployeeImportEditor;
}

function column(key: EmployeeImportColumnKey, widthClass: string, editor: EmployeeImportEditor = 'text'): EmployeeImportColumn {
    return { key, labelKey: `emp_import_col_${key}`, widthClass, editor };
}

export const EMPLOYEE_IMPORT_COLUMNS: EmployeeImportColumn[] = [
    column('employee_code', 'min-w-32'),
    column('first_name', 'min-w-36'),
    column('last_name', 'min-w-36'),
    column('first_name_th', 'min-w-36'),
    column('last_name_th', 'min-w-36'),
    column('username', 'min-w-40'),
    column('email', 'min-w-52'),
    column('phone', 'min-w-36'),
    column('department', 'min-w-48', 'department'),
    column('section', 'min-w-44', 'section'),
    column('position', 'min-w-44', 'position'),
    column('joined_at', 'min-w-40', 'date'),
    column('report_to_employee_code', 'min-w-52', 'manager'),
];
