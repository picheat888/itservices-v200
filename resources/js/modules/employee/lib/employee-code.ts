// Employee code rules for the add and edit forms, mirrored from Employee::CODE_MAX and Employee::CODE_PATTERN.
export const EMPLOYEE_CODE_MAX = 10;
export const EMPLOYEE_CODE_PATTERN = /^(?=.*[A-Za-z0-9])[A-Za-z0-9-]+$/;

/** What can be wrong with a typed code. */
export type EmployeeCodeProblem = 'too_long' | 'chars';

/** The message each problem shows under the code box. */
export const EMPLOYEE_CODE_ERROR = {
    too_long: 'emp_err_code_too_long',
    chars: 'emp_err_code_chars',
} as const satisfies Record<EmployeeCodeProblem, string>;

/** Whether a code uses English letters, digits and hyphens only, with at least one letter or digit. */
export function isValidEmployeeCode(code: string): boolean {
    return EMPLOYEE_CODE_PATTERN.test(code);
}

/**
 * What the server would refuse in a typed code, or null. Blank (the system assigns one), spaces at
 * the ends (trimmed on save) and the stored code saved back as is all pass, as they do on the server.
 */
export function employeeCodeProblem(code: string, stored?: string | null): EmployeeCodeProblem | null {
    const trimmed = code.trim();
    if (trimmed === '' || trimmed === stored) return null;
    if (trimmed.length > EMPLOYEE_CODE_MAX) return 'too_long';
    return isValidEmployeeCode(trimmed) ? null : 'chars';
}

/** The code box after a paste: line breaks dropped and the ends trimmed, since a copied Excel cell brings both. */
export function pastedCode(current: string, start: number, end: number, pasted: string): string {
    return (current.slice(0, start) + pasted.replace(/[\r\n]+/g, '') + current.slice(end)).trim();
}
