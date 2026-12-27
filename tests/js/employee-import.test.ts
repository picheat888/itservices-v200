// Employee import dialog logic: typing checks, dropdown options, summary, payload, the accounts copy and .csv, the steps.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { employee as en } from '../../resources/js/lang/en/employee.ts';
import { permission as enPermission } from '../../resources/js/lang/en/permission.ts';
import { employee as th } from '../../resources/js/lang/th/employee.ts';
import { permission as thPermission } from '../../resources/js/lang/th/permission.ts';
import type {
    CheckedEmployeeRow,
    CheckedEmployeeValues,
    EmployeeImportIssue,
    EmployeeImportOptions,
} from '../../resources/js/modules/employee/api/employeeImportApi.ts';
import { accountsCsv, accountsFileName, accountsTsv } from '../../resources/js/modules/employee/lib/import-accounts.ts';
import { EMPLOYEE_IMPORT_COLUMNS } from '../../resources/js/modules/employee/lib/import-columns.ts';
import {
    badRowCount,
    importRunPayload,
    issueText,
    localIssues,
    managerNameInFile,
    optionsFor,
    overlayFromRefusal,
    peopleByCode,
    rowsWithEdits,
    summaryGroups,
    withServerIssues,
} from '../../resources/js/modules/employee/lib/import-rows.ts';
import { canLeaveStep, stepAfterRefusal } from '../../resources/js/modules/employee/lib/import-wizard.ts';

const options: EmployeeImportOptions = {
    departments: [
        { id: 1, name: 'Information Technology', name_th: 'ฝ่ายเทคโนโลยีสารสนเทศ' },
        { id: 2, name: 'Quality Control', name_th: null },
        { id: 3, name: 'Sales', name_th: null },
        { id: 4, name: 'Human Resources', name_th: null },
        { id: 5, name: 'Finance', name_th: null },
    ],
    sections: [
        { id: 11, name: 'Support', name_th: null, department_id: 1 },
        { id: 12, name: 'Network', name_th: null, department_id: 1 },
        { id: 21, name: 'Lab', name_th: null, department_id: 2 },
    ],
    positions: [
        { id: 7, name: 'Staff/Officer', special: false },
        { id: 8, name: 'Vice President', special: true },
    ],
};

function row(line: number, over: Partial<CheckedEmployeeValues> = {}, issues: EmployeeImportIssue[] = []): CheckedEmployeeRow {
    return {
        line,
        cells: {},
        values: {
            employee_code: null,
            first_name: `Name${line}`,
            last_name: 'Jaidee',
            first_name_th: null,
            last_name_th: null,
            username: null,
            email: null,
            phone: null,
            department_id: 1,
            section_id: 11,
            position_id: 7,
            joined_at: null,
            report_to_employee_code: 'EMP-1005',
            ...over,
        },
        report_to_label: null,
        issues,
    };
}

const codes = (issues: EmployeeImportIssue[]) => issues.map((issue) => `${issue.code}:${issue.column}`);

test('a username against the login rules or repeated in the file is caught while typing', () => {
    const rows = [row(2, { username: 'somchai_k' }), row(3)];
    const ctx = { rows, options, accountsAllowed: true };

    assert.deepEqual(codes(localIssues(rows[1], 'username', '1somchai', ctx)), ['username_format:username']);
    assert.deepEqual(codes(localIssues(rows[1], 'username', 'somchai.', ctx)), ['username_format:username']);
    assert.deepEqual(codes(localIssues(rows[1], 'username', 'x'.repeat(31), ctx)), ['too_long:username']);
    assert.deepEqual(codes(localIssues(rows[1], 'username', ' Somchai_K ', ctx)), ['dup_in_file:username']);
    assert.deepEqual(localIssues(rows[1], 'username', 'somchai.kd', ctx), []);
    assert.deepEqual(localIssues(rows[1], 'username', '', ctx), [], 'blank means no account');
});

test('usernames are not checked when accounts cannot be created', () => {
    const rows = [row(2, { username: 'somchai_k' }), row(3)];

    assert.deepEqual(localIssues(rows[1], 'username', '1bad', { rows, options, accountsAllowed: false }), []);
});

test('a section of another department and a normal position without a department are caught while typing', () => {
    const rows = [row(2), row(3, { department_id: 2, section_id: 21 })];
    const edited = rowsWithEdits(rows, { 3: { section: 11 } }, options, true);
    assert.deepEqual(codes(edited[1].issues), ['section_not_in_department:section']);
    assert.equal(edited[1].issues[0].department, 'Quality Control');

    const noDepartment = rowsWithEdits(rows, { 2: { department: null, section: null } }, options, true);
    assert.deepEqual(codes(noDepartment[0].issues), ['required:department', 'required:section']);

    const special = rowsWithEdits(rows, { 2: { department: null, section: null, position: 8, report_to_employee_code: '' } }, options, true);
    assert.deepEqual(special[0].issues, [], 'a special position may leave the org chart blank');
});

test('a new department drops the section that is not in it', () => {
    const edited = rowsWithEdits([row(2)], { 2: { department: 2 } }, options, true);

    assert.equal(edited[0].values.section_id, null);
    assert.deepEqual(codes(edited[0].issues), ['required:section']);
});

test('clearing a taken username drops its issue and the bad-row count follows', () => {
    const taken = row(2, { username: 'somchai_k' }, [{ code: 'username_taken', column: 'username', value: 'somchai_k', by: 'EMP-1001' }]);
    const rows = [taken, row(3)];
    assert.equal(badRowCount(rows), 1);

    const cleared = rowsWithEdits(rows, { 2: { username: '' } }, options, true);
    assert.deepEqual(cleared[0].issues, []);
    assert.equal(cleared[0].values.username, null);
    assert.equal(badRowCount(cleared), 0);

    const back = rowsWithEdits(rows, { 2: { username: 'Somchai_K' } }, options, true);
    assert.deepEqual(codes(back[0].issues), ['username_taken:username'], 'the checked name typed again keeps the server issue');
});

test('required names, code characters, email, phone and dates are caught while typing', () => {
    const rows = [row(2, { email: 'a@b.co' }), row(3)];
    const ctx = { rows, options, accountsAllowed: true };

    assert.deepEqual(codes(localIssues(rows[1], 'first_name', '  ', ctx)), ['required:first_name']);
    assert.deepEqual(codes(localIssues(rows[1], 'employee_code', 'EMP 1', ctx)), ['code_chars:employee_code']);
    assert.deepEqual(codes(localIssues(rows[1], 'employee_code', 'EMP-12345678', ctx)), ['too_long:employee_code']);
    assert.deepEqual(localIssues(rows[1], 'employee_code', '---', ctx), [], 'hyphens only means a minted code');
    assert.deepEqual(codes(localIssues(rows[1], 'email', 'not-an-email', ctx)), ['email_invalid:email']);
    assert.deepEqual(codes(localIssues(rows[1], 'email', 'A@B.co', ctx)), ['dup_in_file:email']);
    assert.deepEqual(codes(localIssues(rows[1], 'phone', '12', ctx)), ['phone_format:phone']);
    assert.deepEqual(localIssues(rows[1], 'phone', '081-234-5678', ctx), []);
    assert.deepEqual(codes(localIssues(rows[1], 'joined_at', '2026-02-30', ctx)), ['date_format:joined_at']);
    assert.deepEqual(localIssues(rows[1], 'joined_at', '2026-02-28', ctx), []);
    const coded = row(3, { employee_code: 'EMP-9' });
    assert.deepEqual(codes(localIssues(coded, 'report_to_employee_code', 'emp-9', { ...ctx, rows: [rows[0], coded] })), [
        'report_to_self:report_to_employee_code',
    ]);
});

test('the section dropdown offers only the row department, the closest first', () => {
    const sections = optionsFor('section', options, row(2), 12);
    assert.deepEqual(
        sections.map((option) => option.value),
        ['12', '11'],
    );

    assert.deepEqual(optionsFor('section', options, row(2, { department_id: null })), []);
    assert.equal(optionsFor('department', options, row(2), 3)[0].value, '3');
    assert.match(optionsFor('department', options, row(2))[0].search ?? '', /ฝ่ายเทคโนโลยีสารสนเทศ/);
    assert.equal(optionsFor('position', options, row(2)).length, 2);
});

test('the payload sends usernames trimmed and lower-cased only when accounts can be created', () => {
    const rows = [row(2, { username: ' Somchai_K ', employee_code: 'IN-1' }), row(3)];

    const withAccounts = importRunPayload(rows, true);
    assert.equal(withAccounts[0].username, 'somchai_k');
    assert.equal(withAccounts[0].line, 2);
    assert.equal(withAccounts[0].employee_code, 'IN-1');
    assert.equal(withAccounts[0].department_id, 1);
    assert.equal(withAccounts[1].username, null);

    assert.ok(importRunPayload(rows, false).every((sent) => sent.username === null));
});

test('the summary counts 24 sample rows by department, minted codes and accounts', () => {
    const spread = [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 5];
    const rows = spread.map((department, i) =>
        row(i + 2, {
            department_id: department,
            section_id: null,
            employee_code: i < 3 ? `IN-${i}` : null,
            username: i < 20 ? `user${i}` : null,
            position_id: i === 23 ? 8 : 7,
        }),
    );

    const summary = summaryGroups(rows, options, true);
    assert.deepEqual(
        summary.departments.map(([, count]) => count),
        [9, 6, 5, 3, 1],
    );
    assert.equal(summary.departments[0][0], 'Information Technology');
    assert.deepEqual(summary.positions, [
        ['Staff/Officer', 23],
        ['Vice President', 1],
    ]);
    assert.equal(summary.minted, 21);
    assert.equal(summary.fromFile, 3);
    assert.equal(summary.accounts, 20);
    assert.equal(summary.noAccount, 4);

    const refused = summaryGroups(rows, options, false);
    assert.equal(refused.accounts, 0);
    assert.equal(refused.noAccount, 24);
});

test('rows without a department or position are counted under a null label, listed last', () => {
    const summary = summaryGroups([row(2, { department_id: null, position_id: null }), row(3)], options, true);

    assert.deepEqual(summary.departments, [
        ['Information Technology', 1],
        [null, 1],
    ]);
    assert.deepEqual(summary.positions, [
        ['Staff/Officer', 1],
        [null, 1],
    ]);
});

const accounts = [
    { employee_code: 'EMP-1041', name: 'Somchai Jaidee', username: 'somchai_k', password: 'Ab3$kLm9pQr2xZ' },
    { employee_code: 'EMP-1042', name: '=SUM(1)', username: 'evil', password: 'Kq7!mNp2rS4tUv' },
    { employee_code: 'EMP-1043', name: 'Lee, "Jr"', username: 'lee', password: 'Zx9?aB3cD5eF7g' },
];
const headers = ['Employee code', 'Name', 'Username', 'Temporary password'];

test('the .csv opens in Excel as Thai text, quotes commas and never runs a formula', () => {
    const csv = accountsCsv(accounts, headers);

    assert.ok(csv.startsWith('\uFEFF'));
    const lines = csv.slice(1).split('\r\n');
    assert.equal(lines[0], 'Employee code,Name,Username,Temporary password');
    assert.equal(lines[1], 'EMP-1041,Somchai Jaidee,somchai_k,Ab3$kLm9pQr2xZ');
    assert.equal(lines[2], "EMP-1042,'=SUM(1),evil,Kq7!mNp2rS4tUv");
    assert.equal(lines[3], 'EMP-1043,"Lee, ""Jr""",lee,Zx9?aB3cD5eF7g');
    for (const lead of ['+', '-', '@']) {
        assert.ok(accountsCsv([{ ...accounts[0], name: `${lead}cmd` }], headers).includes(`,'${lead}cmd,`));
    }
});

test('copy all gives one header line then one tab-separated line per account', () => {
    const tsv = accountsTsv(accounts.slice(0, 2), headers);

    assert.deepEqual(tsv.split('\n'), [
        'Employee code\tName\tUsername\tTemporary password',
        'EMP-1041\tSomchai Jaidee\tsomchai_k\tAb3$kLm9pQr2xZ',
        'EMP-1042\t=SUM(1)\tevil\tKq7!mNp2rS4tUv',
    ]);
});

test('the check step waits for every row to be clean; refusals send the user back to it', () => {
    const state = { file: null, rows: [row(2, {}, [{ code: 'required', column: 'first_name' }])] };
    assert.equal(canLeaveStep('upload', state), false);
    assert.equal(canLeaveStep('check', state), false);
    assert.equal(canLeaveStep('check', { ...state, rows: [row(2)] }), true);

    assert.equal(stepAfterRefusal('import_rows_invalid'), 'check');
    assert.equal(stepAfterRefusal('import_conflict'), 'check');
    assert.equal(stepAfterRefusal('import_too_large'), 'summary');
});

test('a refused import lays the server issues over the rows until the cell changes', () => {
    const rows = [row(2, { username: 'somchai_k' }), row(3)];
    const overlay = overlayFromRefusal(
        [
            { row: 2, issues: [{ code: 'username_taken', column: 'username', by: '-' }] },
            { row: 99, issues: [] },
        ],
        rows,
    );
    assert.deepEqual(Object.keys(overlay), ['2']);

    const laid = withServerIssues(rows, overlay);
    assert.deepEqual(codes(laid[0].issues), ['username_taken:username']);
    assert.equal(laid[1], rows[1]);

    const changed = withServerIssues(rowsWithEdits(rows, { 2: { username: 'somchai_x' } }, options, true), overlay);
    assert.deepEqual(changed[0].issues, []);
});

const dict: Record<string, string> = {
    emp_import_col_first_name: 'First name',
    emp_import_col_department: 'Department',
    emp_import_col_section: 'Section',
    emp_import_col_position: 'Position',
    emp_import_issue_required: '{column} is empty',
    emp_import_issue_too_long: '{column} is longer than {max} characters',
    emp_import_issue_not_found: "{column} '{value}' was not found",
    emp_import_issue_closest: " (closest: '{closest}')",
    emp_import_issue_username_taken: '{by} already uses this username',
};
const t = (key: string) => dict[key] ?? key;

test('an issue is worded with its column label, value and figures', () => {
    assert.equal(issueText({ code: 'required', column: 'first_name' }, t), 'First name is empty');
    assert.equal(issueText({ code: 'too_long', column: 'first_name', max: 255 }, t), 'First name is longer than 255 characters');
    assert.equal(issueText({ code: 'username_taken', column: 'username', by: 'EMP-1001' }, t), 'EMP-1001 already uses this username');
    assert.equal(issueText({ code: 'required', column: 'position' }, t), 'Position is empty');
});

test('a near miss names the closest real value', () => {
    const issue = { code: 'not_found', column: 'department', value: 'Information Technolgy', closest: 1, closest_name: 'Information Technology' };
    assert.equal(issueText(issue, t), "Department 'Information Technolgy' was not found (closest: 'Information Technology')");
    assert.equal(issueText({ code: 'not_found', column: 'department', value: 'zzz' }, t), "Department 'zzz' was not found");
});

test('a code with no words yet still says which column and code', () => {
    assert.equal(issueText({ code: 'brand_new', column: 'email' }, t), 'email: brand_new');
});

test('the table lists the 13 template columns in file order', () => {
    assert.deepEqual(
        EMPLOYEE_IMPORT_COLUMNS.map((column) => column.key),
        [
            'employee_code',
            'first_name',
            'last_name',
            'first_name_th',
            'last_name_th',
            'username',
            'email',
            'phone',
            'department',
            'section',
            'position',
            'joined_at',
            'report_to_employee_code',
        ],
    );
    assert.ok(EMPLOYEE_IMPORT_COLUMNS.every((column) => column.labelKey === `emp_import_col_${column.key}`));
    assert.ok(EMPLOYEE_IMPORT_COLUMNS.every((column) => /^min-w-/.test(column.widthClass)));
});

test('a username taken by an account with no employee says so without a code', () => {
    const words = { ...dict, emp_import_issue_username_taken_unlinked: 'Another login already uses this username' };
    assert.equal(
        issueText({ code: 'username_taken', column: 'username', by: '-' }, (key) => words[key] ?? key),
        'Another login already uses this username',
    );
});

test('the column headers match the template the server builds', () => {
    const php = readFileSync(join(import.meta.dirname, '../../app/Support/EmployeeImportColumns.php'), 'utf8');
    for (const column of EMPLOYEE_IMPORT_COLUMNS) {
        assert.ok(php.includes(`['key' => '${column.key}', 'header' => '${column.header}'`), column.key);
    }
});

const root = join(import.meta.dirname, '../../resources/js');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const DIALOG = 'modules/employee/components/import/employee-import-dialog.tsx';

function sourceFiles(dir: string): string[] {
    return readdirSync(join(root, dir)).flatMap((name) => {
        const rel = `${dir}/${name}`;
        if (statSync(join(root, rel)).isDirectory()) return sourceFiles(rel);
        return /\.tsx?$/.test(name) ? [rel] : [];
    });
}

test('the import button opens ?dialog=import in a focus dialog that guards a chosen file', () => {
    const dialog = read(DIALOG);
    assert.match(dialog, /useDialogParam\(\[\s*'import'\s*\]/);
    assert.match(dialog, /focusDialogContentClass/);
    assert.match(dialog, /useDiscardGuard\(open && /);
    assert.match(dialog, /eyebrow=\{t\('employees'\)\}/);
    assert.match(dialog, /<ImportStepper/);
    const page = read('modules/employee/pages/index.tsx');
    assert.match(page, /onClick=\{importDialog\.openImport\}/);
    assert.match(page, /open=\{canImport && importDialog\.open\}/);
    assert.doesNotMatch(page, /importOpen/);
});

test('the old CSV import dialog and its parts are gone', () => {
    for (const rel of [
        'shared/components/import-dialog.tsx',
        'modules/employee/components/import-employee-dialog.tsx',
        'modules/employee/components/import-preview-table.tsx',
        'modules/employee/components/import-guide.tsx',
        'modules/employee/lib/import-issue.ts',
    ]) {
        assert.equal(existsSync(join(root, rel)), false, rel);
    }
    for (const rel of sourceFiles('.')) assert.doesNotMatch(read(rel), /components\/import-dialog'|lib\/import-issue'/, rel);
    const api = read('modules/employee/api/employeeApi.ts');
    for (const gone of ['downloadImportTemplate', 'downloadImportReference', 'previewImport', 'import-reference'])
        assert.ok(!api.includes(gone), gone);
});

test('the upload step takes one .xlsx and says the account rule', () => {
    const upload = read('modules/employee/components/import/import-upload-step.tsx');
    assert.match(upload, /accept=\{\['xlsx'\]\}/);
    assert.match(upload, /accept="\.xlsx"/);
    assert.match(upload, /<KeyRound/);
    assert.match(upload, /emp_import_accounts_rule/);
    assert.match(read('modules/employee/components/import/import-column-guide.tsx'), /<InfoPopover/);
});

test('a finished import pins at most 20 new rows and the result is never cached', () => {
    const hook = read('modules/employee/hooks/use-employee-import.ts');
    assert.match(hook, /gcTime: 0/);
    assert.match(hook, /markNew\('employees', \[\.\.\.result\.ids\]\.sort\(\(a, b\) => b - a\)\.slice\(0, PIN_LIMIT\)\)/);
    assert.match(hook, /const PIN_LIMIT = 20;/);
});

test('both languages carry the same employee import keys and no old CSV keys', () => {
    const importKeys = (dict: Record<string, string>) =>
        Object.keys(dict)
            .filter((key) => key.startsWith('emp_import_') || key.startsWith('emp_refusal_import_'))
            .sort();
    assert.deepEqual(importKeys(th), importKeys(en));
    for (const dict of [th, en]) {
        assert.equal(Object.keys(dict).filter((key) => /^import_(err|col_help|guide|req|desc|hint)/.test(key)).length, 0);
        for (const column of EMPLOYEE_IMPORT_COLUMNS) {
            assert.ok(dict[column.labelKey], column.labelKey);
            assert.ok(dict[`emp_import_how_${column.key}`], `emp_import_how_${column.key}`);
        }
        for (const code of [
            'required',
            'code_chars',
            'exists',
            'dup_in_file',
            'email_invalid',
            'email_taken_by_account',
            'not_found',
            'ambiguous',
            'section_needs_department',
            'section_not_in_department',
            'report_to_self',
            'report_to_not_found',
            'report_to_resigned',
            'report_to_loop',
            'date_format',
            'too_long',
            'phone_format',
            'username_format',
            'username_taken',
            'username_taken_unlinked',
            'accounts_over_limit',
            'closest',
        ]) {
            assert.ok(dict[`emp_import_issue_${code}`], `emp_import_issue_${code}`);
        }
        for (const code of [
            'unreadable',
            'too_large',
            'header_missing',
            'wrong_template',
            'missing_columns',
            'too_many_rows',
            'empty',
            'rows_invalid',
            'conflict',
        ]) {
            assert.ok(dict[`emp_refusal_import_${code}`], `emp_refusal_import_${code}`);
        }
    }
});

test('the check table pins the row and result columns and turns cells with a problem or an edit into inputs', () => {
    const table = read('modules/employee/components/import/import-check-table.tsx');
    assert.match(table, /sticky left-0/);
    assert.match(table, /sticky left-16/);
    assert.match(table, /issues\.length > 0 \|\| edited \|\|/);
    assert.match(table, /<Input\b/);
    assert.match(table, /<SearchableSelect\b/);
    assert.match(table, /<DateInput\b/);
    assert.match(table, /emp_import_no_account/);
    assert.match(table, /emp_import_auto_code/);
});

test('the manager choices list people in the file first, then active employees found by search', () => {
    const table = read('modules/employee/components/import/import-check-table.tsx');
    assert.match(table, /useEmployeePicker\(\{ status: 'active' \}\)/);
    assert.match(table, /\[\.\.\.inFile, \.\.\.found\]/);
});

test('the check step says why no login is made and offers both row filters', () => {
    const step = read('modules/employee/components/import/import-check-step.tsx');
    assert.match(step, /emp_import_accounts_refused_\$\{/);
    assert.match(step, /text-amber-700 dark:text-amber-400/);
    assert.match(step, /emp_import_show_all/);
    assert.match(step, /emp_import_show_bad/);
    assert.match(step, /emp_import_check_note/);
    for (const dict of [th, en]) {
        for (const key of [
            'emp_import_accounts_refused_no_permission',
            'emp_import_accounts_refused_no_default_group',
            'emp_import_no_account',
            'emp_import_auto_code',
            'emp_import_fix_column',
            'emp_import_next_blocked',
        ]) {
            assert.ok(dict[key], key);
        }
    }
    const dialog = read(DIALOG);
    assert.match(dialog, /<ImportCheckStep/);
    assert.match(dialog, /aria-describedby=\{step === 'check' && !canLeaveStep\(step, wizard\) \? NEXT_BLOCKED_ID : undefined\}/);
    assert.match(dialog, /rowsWithEdits\(state\.preview\.rows, state\.edits, state\.preview\.options, accountsAllowed\)/);
});

test('the accounts file is named after the local day', () => {
    assert.equal(accountsFileName(new Date(2026, 11, 3, 23, 59)), 'employee-accounts-2026-12-03.csv');
    assert.equal(accountsFileName(new Date(2027, 0, 15, 0, 1)), 'employee-accounts-2027-01-15.csv');
});

test('the temporary passwords live only in the dialog and are forgotten once it has closed', () => {
    const files = [
        DIALOG,
        'modules/employee/components/import/import-done.tsx',
        'modules/employee/components/import/import-summary-step.tsx',
        'modules/employee/hooks/use-employee-import.ts',
    ];
    for (const file of files) {
        const source = read(file);
        assert.doesNotMatch(source, /localStorage|sessionStorage|setQueryData/, file);
    }
    const dialog = read(DIALOG);
    assert.match(dialog, /onCloseAutoFocus=\{forgetResult\}/);
    assert.match(dialog, /const forgetResult = \(\) => \{[\s\S]*?dispatch\(\{ type: 'reset' \}\);[\s\S]*?run\.reset\(\);/);
});

test('the done screen copies a row, copies all, and downloads a .csv; its table scrolls inside', () => {
    const done = read('modules/employee/components/import/import-done.tsx');
    assert.match(done, /`Username: \$\{account\.username\}\\nPassword: \$\{account\.password\}`/);
    assert.match(done, /aria-live="polite"/);
    assert.match(done, /accountsTsv\(/);
    assert.match(done, /downloadBlob\(new Blob\(\[accountsCsv\(/);
    assert.match(done, /accountsFileName\(new Date\(\)\)/);
    assert.match(done, /min-h-0 flex-1 overflow-auto/);
    assert.match(done, /onClick=\{onShowImported\}/);
});

test('closing with passwords not yet copied or downloaded asks first', () => {
    const dialog = read(DIALOG);
    assert.match(dialog, /variant: 'warn',\s*title: t\('emp_import_close_title'\)/);
    assert.match(dialog, /await confirm\(closeOptions\(unsaved\)\)/);
    assert.match(dialog, /onShowImported=\{\(\) => leave\(onShowImported\)\}/);
    assert.match(dialog, /!next && !run\.isPending && requestClose\(\)/);
});

test('a refused import goes back to the step that can fix it with the server problems on the cells', () => {
    const dialog = read(DIALOG);
    assert.match(dialog, /code === 'import_rows_invalid' \? overlayFromRefusal\(lines, rows\) : null/);
    assert.match(dialog, /step: stepAfterRefusal\(code\)/);
    assert.match(dialog, /importRunPayload\(rows, accountsAllowed\)/);
});

test('the import button locks the summary while it runs', () => {
    const summary = read('modules/employee/components/import/import-summary-step.tsx');
    assert.match(summary, /useSavingLock\(running\)/);
    assert.match(summary, /loadingLabel=\{t\('emp_import_running'\)\}/);
});

test('show imported waits for the dialog to close, then lists the directory unfiltered in one URL write', () => {
    const page = read('modules/employee/pages/index.tsx');
    assert.match(page, /onShowImported=\{\(\) => setShowImportedNext\(true\)\}/);
    assert.match(page, /if \(!showImportedNext \|\| importDialog\.open\) return;/);
    assert.match(page, /clearListKeys\(next\);\s*next\.set\('tab', 'directory'\);/);
});

test('summary, done and close words exist in both languages', () => {
    const keys = [
        'emp_import_summary_heading',
        'emp_import_summary_lead',
        'emp_import_summary_status',
        'emp_import_summary_minted',
        'emp_import_summary_from_file',
        'emp_import_summary_all_from_file',
        'emp_import_summary_accounts',
        'emp_import_summary_password_note',
        'emp_import_summary_no_username',
        'emp_import_summary_no_accounts',
        'emp_import_summary_unset',
        'emp_import_by_department',
        'emp_import_by_position',
        'emp_import_count',
        'emp_import_total',
        'emp_import_more',
        'emp_import_run',
        'emp_import_running',
        'emp_import_done_title',
        'emp_import_done_codes',
        'emp_import_done_accounts',
        'emp_import_copy_all',
        'emp_import_copied',
        'emp_import_copy_row',
        'emp_import_download_csv',
        'emp_import_done_once_note',
        'emp_import_done_col_password',
        'emp_import_done_no_username',
        'emp_import_done_none_title',
        'emp_import_done_none_sub',
        'emp_import_done_show_imported',
        'emp_import_done_close',
        'emp_import_close_title',
        'emp_import_close_desc',
        'emp_import_close_back',
        'emp_import_close_confirm',
    ];
    for (const dict of [th, en]) {
        for (const key of keys) assert.ok(dict[key], key);
    }
});

test('a reporting loop the server found clears once any code or manager in the file changes', () => {
    const loop = (column: 'report_to_employee_code', value: string) => [{ code: 'report_to_loop', column, value }];
    const rows = [
        row(2, { employee_code: 'A1', report_to_employee_code: 'B1' }, loop('report_to_employee_code', 'B1')),
        row(3, { employee_code: 'B1', report_to_employee_code: 'A1' }, loop('report_to_employee_code', 'A1')),
    ];
    const untouched = rowsWithEdits(rows, { 2: { first_name: 'Anan' } }, options, false);
    assert.deepEqual(codes(untouched[1].issues), ['report_to_loop:report_to_employee_code']);

    const repointed = rowsWithEdits(rows, { 2: { report_to_employee_code: 'EMP-1005' } }, options, false);
    assert.deepEqual(codes(repointed[0].issues), []);
    assert.deepEqual(codes(repointed[1].issues), []);
    // The row nobody edited is the same object on the next key typed, so it is not drawn again
    const typedOn = rowsWithEdits(rows, { 2: { report_to_employee_code: 'EMP-1005', first_name: 'Anan' } }, options, false);
    assert.equal(typedOn[1], repointed[1]);
});

test('a missing manager stays flagged when another row is fixed, until someone in the file has that code', () => {
    const missing = (value: string) => [{ code: 'report_to_not_found', column: 'report_to_employee_code', value }];
    const flag = ['report_to_not_found:report_to_employee_code'];
    const rows = [
        row(2, { employee_code: 'C1', report_to_employee_code: 'C9' }, missing('C9')),
        row(3, { employee_code: 'C2', report_to_employee_code: 'C9' }, missing('C9')),
        row(4, { employee_code: 'C8' }),
    ];
    const oneFixed = rowsWithEdits(rows, { 2: { report_to_employee_code: 'C8' } }, options, false);
    assert.deepEqual(codes(oneFixed[0].issues), []);
    assert.equal(oneFixed[1], rows[1], 'the row nobody edited is still wrong and is not drawn again');

    const recoded = rowsWithEdits(rows, { 4: { employee_code: 'c9' } }, options, false);
    assert.deepEqual([codes(recoded[0].issues), codes(recoded[1].issues)], [[], []], 'codes match in any case');
    const typedOn = rowsWithEdits(rows, { 4: { employee_code: 'c9', first_name: 'Anan' } }, options, false);
    assert.equal(typedOn[1], recoded[1]);

    const ownCode = rowsWithEdits(rows, { 2: { employee_code: 'C9' } }, options, false);
    assert.deepEqual(codes(ownCode[0].issues), flag, 'the row itself is not its manager');
    assert.deepEqual(codes(ownCode[1].issues), []);
});

test('a missing manager from a refused import also stays until someone in the file has that code', () => {
    const rows = [
        row(2, { employee_code: 'C1', report_to_employee_code: 'C9' }),
        row(3, { employee_code: 'C2', report_to_employee_code: 'C9' }),
        row(4, { employee_code: 'C8' }),
    ];
    const refused = (line: number) => ({ row: line, issues: [{ code: 'report_to_not_found', column: 'report_to_employee_code', value: 'C9' }] });
    const overlay = overlayFromRefusal([refused(2), refused(3)], rows);

    const oneFixed = withServerIssues(rowsWithEdits(rows, { 2: { report_to_employee_code: 'C8' } }, options, false), overlay);
    assert.deepEqual([codes(oneFixed[0].issues), codes(oneFixed[1].issues)], [[], ['report_to_not_found:report_to_employee_code']]);

    const recoded = withServerIssues(rowsWithEdits(rows, { 4: { employee_code: 'C9' } }, options, false), overlay);
    assert.deepEqual([codes(recoded[0].issues), codes(recoded[1].issues)], [[], []]);
});

test('a reporting loop from a refused import clears on every row once a manager changes', () => {
    const rows = [row(2, { employee_code: 'A1', report_to_employee_code: 'B1' }), row(3, { employee_code: 'B1', report_to_employee_code: 'A1' })];
    const overlay = overlayFromRefusal(
        [
            { row: 2, issues: [{ code: 'report_to_loop', column: 'report_to_employee_code', value: 'B1' }] },
            { row: 3, issues: [{ code: 'report_to_loop', column: 'report_to_employee_code', value: 'A1' }] },
        ],
        rows,
    );
    assert.deepEqual(codes(withServerIssues(rows, overlay)[1].issues), ['report_to_loop:report_to_employee_code']);

    const fixed = withServerIssues(rowsWithEdits(rows, { 2: { report_to_employee_code: 'EMP-1005' } }, options, false), overlay);
    assert.deepEqual(codes(fixed[0].issues), []);
    assert.deepEqual(codes(fixed[1].issues), []);
});

test('back, swipe-back, a link or reload asks before the passwords are lost, and waits while the import runs', () => {
    const dialog = read(DIALOG);
    assert.match(
        dialog,
        /useNavigationGuard\(open && \(run\.isPending \|\| unsaved > 0\), \['dialog'\], undefined, run\.isPending \? waitForImport : askClose\)/,
    );
    assert.match(dialog, /addEventListener\('beforeunload', warn\)/);
    assert.match(dialog, /hideCancel: true/);
    assert.match(dialog, /useDiscardGuard\(open && state\.file !== null && state\.result === null && !run\.isPending\)/);
    assert.match(dialog, /resetRun\(\);/);
    const guard = read('shared/hooks/use-navigation-guard.ts');
    assert.match(
        guard,
        /export function useNavigationGuard\(active: boolean, watchParams: readonly string\[\] = \[\], title\?: string, ask\?: \(\) => Promise<boolean>\)/,
    );
    for (const dict of [th, en]) {
        assert.ok(dict.emp_import_wait_desc);
    }
});

test('no screen still says the employee import takes CSV', () => {
    for (const dict of [th, en]) assert.doesNotMatch(dict.emp_empty_directory_hint, /CSV/);
    for (const dict of [thPermission, enPermission]) assert.doesNotMatch(dict['perm_act_employees.import'], /CSV/);
});

test('every row needs a position, and a normal position needs its manager on the manager cell', () => {
    const rows = [row(2), row(3, { report_to_employee_code: null, department_id: null, section_id: null, position_id: 8 })];
    const noPosition = rowsWithEdits(rows, { 2: { position: null } }, options, true);
    assert.deepEqual(codes(noPosition[0].issues), ['required:position']);

    const noManager = rowsWithEdits(rows, { 2: { report_to_employee_code: '' } }, options, true);
    assert.deepEqual(codes(noManager[0].issues), ['required:report_to_employee_code']);

    const normal = rowsWithEdits(rows, { 3: { position: 7 } }, options, true);
    assert.deepEqual(codes(normal[1].issues), ['required:department', 'required:section', 'required:report_to_employee_code']);

    const backToSpecial = rowsWithEdits(normal, { 3: { position: 8 } }, options, true);
    assert.deepEqual(backToSpecial[1].issues, [], 'a special position may leave the org chart blank');
});

test('the column guide marks the position as always required', () => {
    assert.match(read('modules/employee/components/import/import-column-guide.tsx'), /position: 'always',/);
});

test('the start date is a calendar on every row, so a blank or right date can be set or changed too', () => {
    const table = read('modules/employee/components/import/import-check-table.tsx');
    assert.match(table, /issues\.length > 0 \|\| edited \|\| column\.editor === 'date' \?/);
});

test('the manager shown on a row is the name now typed in the file, never the row itself', () => {
    const person = (line: number, code: string | null, first: string, manager: string | null) =>
        ({ line, values: { employee_code: code, first_name: first, last_name: 'S', report_to_employee_code: manager } }) as never;
    const rows = [person(2, 'A-1', 'Ann', 'A-1'), person(3, 'A-2', 'Bo', 'A-1'), person(4, null, 'Cy', 'Z-9'), person(5, null, 'Di', null)];
    const names = (list: never[]) => list.map((row) => managerNameInFile(row, peopleByCode(list)));
    assert.deepEqual(names(rows), [undefined, 'Ann S', undefined, undefined]);
    assert.equal(names([person(2, 'A-1', 'Anna', null), ...rows.slice(1)])[1], 'Anna S');
});

test('typing in one cell leaves the other rows alone: no row is handed the whole file', () => {
    const table = read('modules/employee/components/import/import-check-table.tsx');
    assert.doesNotMatch(table.slice(table.indexOf('<CheckRow'), table.indexOf('</tbody>')), /allRows=/);
    assert.match(table, /const readAllRows = useCallback\(\(\) => latestRows\.current, \[\]\);/);
});
