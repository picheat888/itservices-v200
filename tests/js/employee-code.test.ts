// An employee code holds up to 10 English letters, digits or hyphens: the forms stop or flag the rest, as the server and the import refuse them.
// A stored code saved back as is passes, and a pasted code too long for the box stays whole so the form can flag it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { employee as en } from '../../resources/js/lang/en/employee.ts';
import { employee as th } from '../../resources/js/lang/th/employee.ts';
import {
    EMPLOYEE_CODE_ERROR,
    EMPLOYEE_CODE_MAX,
    EMPLOYEE_CODE_PATTERN,
    employeeCodeProblem,
    isValidEmployeeCode,
    pastedCode,
} from '../../resources/js/modules/employee/lib/employee-code.ts';

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const model = read('app/Models/Employee/Employee.php');
const COMPONENTS = 'resources/js/modules/employee/components';
const FORMS = ['add-employee-drawer.tsx', 'edit-employee-dialog.tsx'];

test('the code limit is 10 and matches the server', () => {
    assert.equal(EMPLOYEE_CODE_MAX, 10);
    assert.match(model, new RegExp(`public const CODE_MAX = ${EMPLOYEE_CODE_MAX};`));
});

test('a code takes English letters, digits and hyphens, with at least one letter or digit, as the server does', () => {
    for (const code of ['640908', 'IN5138', 'in5138', 'EMP-2359', '-A1-']) assert.equal(isValidEmployeeCode(code), true, code);
    for (const code of ['', '-', '--', 'IN 5138', 'IN_5138', 'IN.5138', 'A/B', 'รหัส01', 'ІN5138']) {
        assert.equal(isValidEmployeeCode(code), false, code);
    }
    assert.ok(model.includes(`public const CODE_PATTERN = '/${EMPLOYEE_CODE_PATTERN.source}/D';`));
});

test('a typed code is too long or has a wrong character; blank, spaces at the ends and the stored code saved back pass', () => {
    assert.equal(employeeCodeProblem(''), null);
    assert.equal(employeeCodeProblem('  IN5138 '), null);
    assert.equal(employeeCodeProblem('IN-'), null);
    assert.equal(employeeCodeProblem('ABCDEFGHIJ'), null);
    assert.equal(employeeCodeProblem('ABCDEFGHIJK'), 'too_long');
    assert.equal(employeeCodeProblem('IN 5138'), 'chars');
    assert.equal(employeeCodeProblem('-'), 'chars');
    assert.equal(employeeCodeProblem('EMP-1000000', 'EMP-1000000'), null);
    assert.equal(employeeCodeProblem('IN 5138', 'IN 5138'), null);
    assert.equal(employeeCodeProblem('EMP-1000001', 'EMP-1000000'), 'too_long');
    assert.equal(employeeCodeProblem('in 5138', 'IN 5138'), 'chars');
});

test('a paste drops line breaks and trims the ends, as a copied Excel cell brings both', () => {
    assert.equal(pastedCode('', 0, 0, 'EMP-000123\r\n'), 'EMP-000123');
    assert.equal(pastedCode('', 0, 0, ' EMP-00012345 '), 'EMP-00012345');
    assert.equal(pastedCode('AB', 1, 1, 'XYZ'), 'AXYZB');
    assert.equal(pastedCode('ABCD', 1, 3, 'X'), 'AXD');
});

test('the code box stops typing at the limit and keeps a longer paste whole', () => {
    const source = read(`${COMPONENTS}/employee-code-input.tsx`);
    assert.match(source, /maxLength=\{EMPLOYEE_CODE_MAX\}/);
    assert.match(source, /e\.preventDefault\(\);\s*onValueChange\(pastedCode\(/);
});

test('both employee forms use the code box and flag a problem as it is typed and on save', () => {
    for (const file of FORMS) {
        const source = read(`${COMPONENTS}/${file}`);
        const stored = file.startsWith('edit') ? ', base.code' : '';
        assert.match(source, /<EmployeeCodeInput value=\{form\.code\} onValueChange=\{setCode\} \/>/, file);
        assert.ok(source.includes(`const problem = employeeCodeProblem(v${stored});`), file);
        assert.ok(source.includes('if (problem) setErrors((prev) => ({ ...prev, code: t(EMPLOYEE_CODE_ERROR[problem]) }));'), file);
        assert.ok(source.includes(`const codeProblem = employeeCodeProblem(form.code${stored});`), file);
        assert.ok(source.includes('if (codeProblem) e.code = t(EMPLOYEE_CODE_ERROR[codeProblem]);'), file);
    }
});

test('the wording names the rule in both languages', () => {
    for (const key of Object.values(EMPLOYEE_CODE_ERROR)) assert.ok(th[key] && en[key], key);
    assert.equal(th.emp_err_code_too_long, `ยาวเกิน ${EMPLOYEE_CODE_MAX} ตัวอักษร`);
    assert.equal(en.emp_err_code_too_long, `Longer than ${EMPLOYEE_CODE_MAX} characters`);
    assert.equal(th.emp_id_help, `ไม่เกิน ${EMPLOYEE_CODE_MAX} ตัว เว้นว่างเพื่อสร้างอัตโนมัติ`);
    assert.equal(en.emp_id_help, `Up to ${EMPLOYEE_CODE_MAX} characters. Leave blank to auto-generate.`);
    assert.equal(th.emp_err_code_chars, 'ใช้ได้แค่ A-Z, a-z, 0-9 และ -');
    assert.equal(en.emp_err_code_chars, 'Use A-Z, a-z, 0-9 and - only');
    assert.equal(th.import_err_code_chars, "{column} '{value}' ใช้ได้แค่ A-Z, a-z, 0-9 และ -");
    assert.equal(en.import_err_code_chars, "{column} '{value}' may only use A-Z, a-z, 0-9 and -");
    assert.equal(
        th.import_col_help_code,
        `เว้นว่าง = ระบบออกรหัสให้อัตโนมัติ ถ้ามีรหัสเดิม กรอกได้ไม่เกิน ${EMPLOYEE_CODE_MAX} ตัว ใช้ A-Z, a-z, 0-9 และ -`,
    );
    assert.equal(
        en.import_col_help_code,
        `Blank to get a code automatically. If you have an existing code, enter up to ${EMPLOYEE_CODE_MAX} characters: A-Z, a-z, 0-9 or -.`,
    );
});
