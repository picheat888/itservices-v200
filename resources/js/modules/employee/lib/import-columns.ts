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
    /** Header cell of the template, as the file names it. */
    header: string;
    labelKey: string;
    /** Tailwind min-width of the table column. */
    widthClass: string;
    editor: EmployeeImportEditor;
}

function column(key: EmployeeImportColumnKey, header: string, widthClass: string, editor: EmployeeImportEditor = 'text'): EmployeeImportColumn {
    return { key, header, labelKey: `emp_import_col_${key}`, widthClass, editor };
}

export const EMPLOYEE_IMPORT_COLUMNS: EmployeeImportColumn[] = [
    column('employee_code', 'รหัสพนักงาน', 'min-w-32'),
    column('first_name', 'ชื่อ (อังกฤษ)', 'min-w-36'),
    column('last_name', 'นามสกุล (อังกฤษ)', 'min-w-36'),
    column('first_name_th', 'ชื่อ (ภาษาไทย)', 'min-w-36'),
    column('last_name_th', 'นามสกุล (ภาษาไทย)', 'min-w-36'),
    column('username', 'ชื่อผู้ใช้', 'min-w-40'),
    column('email', 'อีเมล', 'min-w-52'),
    column('phone', 'โทรศัพท์', 'min-w-36'),
    column('department', 'แผนก', 'min-w-48', 'department'),
    column('section', 'หน่วยงาน', 'min-w-44', 'section'),
    column('position', 'ตำแหน่ง', 'min-w-44', 'position'),
    column('joined_at', 'วันเริ่มงาน', 'min-w-40', 'date'),
    column('report_to_employee_code', 'รหัสหัวหน้า', 'min-w-52', 'manager'),
];
