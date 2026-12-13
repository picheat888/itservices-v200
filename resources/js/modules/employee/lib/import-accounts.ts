// The new logins after an employee import as text: tab-separated for "copy all" and a .csv Excel opens as Thai text.
import type { ImportedAccount } from '../api/employeeImportApi';

const FIELDS: (keyof ImportedAccount)[] = ['employee_code', 'name', 'username', 'password'];

/** Header line, then one tab-separated line per account, for pasting into a sheet or a message. */
export function accountsTsv(accounts: ImportedAccount[], headers: string[]): string {
    const clean = (text: string) => text.replace(/[\t\r\n]+/g, ' ');
    return [headers.map(clean).join('\t'), ...accounts.map((account) => FIELDS.map((field) => clean(account[field])).join('\t'))].join('\n');
}

/** A cell Excel reads as text: a leading = + - @ gets a quote mark, and commas, quotes or line breaks are quoted. */
function csvCell(text: string): string {
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** UTF-8 BOM so Excel shows Thai, CRLF line ends, header first. */
export function accountsCsv(accounts: ImportedAccount[], headers: string[]): string {
    const lines = [headers.map(csvCell).join(','), ...accounts.map((account) => FIELDS.map((field) => csvCell(account[field])).join(','))];
    return `\uFEFF${lines.join('\r\n')}`;
}

/** Name of the downloaded accounts file, dated by the user's own day. */
export function accountsFileName(day: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `employee-accounts-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}.csv`;
}
