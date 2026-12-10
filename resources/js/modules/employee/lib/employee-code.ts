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

/**
 * Spaces plus Laravel's Str::INVISIBLE_CHARACTERS and NUL: the server trims these off both ends. The
 * combining marks sit outside the brackets, where lint allows them.
 */
const BLANK =
    '(?:[\\s\\0\\u00AD\\u061C\\u115F\\u1160\\u180E\\u200B-\\u200F\\u2060-\\u2065\\u206A-\\u206F' +
    '\\u2800\\u3164\\uFFA0\\u{1D173}-\\u{1D17A}\\u{E0020}]|\\u034F|\\u17B4|\\u17B5|\\u{1D159})';
const EDGE_BLANKS = new RegExp(`^${BLANK}+|${BLANK}+$`, 'gu');
const LEADING_BLANKS = new RegExp(`^${BLANK}+`, 'u');

/** A code with spaces and invisible characters cut off both ends, as the server's TrimStrings does on save. */
export function trimEmployeeCode(code: string): string {
    return code.replace(EDGE_BLANKS, '');
}

/** Whether a code uses English letters, digits and hyphens only, with at least one letter or digit. */
export function isValidEmployeeCode(code: string): boolean {
    return EMPLOYEE_CODE_PATTERN.test(code);
}

/**
 * What the server would refuse in a typed code, or null. Blank (the system assigns one), spaces or
 * invisible characters at the ends (trimmed on save) and the stored code saved back as is all pass,
 * as they do on the server.
 */
export function employeeCodeProblem(code: string, stored?: string | null): EmployeeCodeProblem | null {
    const trimmed = trimEmployeeCode(code);
    if (trimmed === '' || trimmed === stored) return null;
    if (trimmed.length > EMPLOYEE_CODE_MAX) return 'too_long';
    return isValidEmployeeCode(trimmed) ? null : 'chars';
}

/**
 * Clipboard text as it goes into the code box. The line breaks around a copied Excel cell are dropped;
 * breaks inside the paste become spaces, so cells copied from a column show as an error instead of
 * joining into one code.
 */
function pastedCell(pasted: string): string {
    return pasted.replace(/^[\r\n]+|[\r\n]+$/g, '').replace(/[\r\n]+/g, ' ');
}

/** The code box after a paste, with the ends trimmed. */
export function pastedCode(current: string, start: number, end: number, pasted: string): string {
    return trimEmployeeCode(current.slice(0, start) + pastedCell(pasted) + current.slice(end));
}

/** Where the caret goes after pastedCode: right after the pasted text, counted in the trimmed code. */
export function caretAfterPaste(current: string, start: number, end: number, pasted: string): number {
    const upToCaret = (current.slice(0, start) + pastedCell(pasted)).replace(LEADING_BLANKS, '');
    return Math.min(upToCaret.length, pastedCode(current, start, end, pasted).length);
}
