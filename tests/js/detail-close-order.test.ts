// A confirm opened from a detail dialog shows its tick over that dialog, then both leave together: the detail closes only after the confirm answers yes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../resources/js', path), 'utf8');
const assetDrawer = read('modules/asset/components/asset-detail-drawer.tsx');
const contractActions = read('modules/contract/hooks/use-contract-actions.tsx');
const contractHooks = read('modules/contract/hooks/use-contracts.ts');
const employeePage = read('modules/employee/pages/index.tsx');
const employeeHooks = read('modules/employee/hooks/use-employees.ts');

/** The source of one handler declared inside a component or hook, up to its closing `};`. */
const fnBody = (source: string, name: string) => {
    const start = source.indexOf(`const ${name} = `);
    assert.notEqual(start, -1, `${name} not found`);
    const end = source.indexOf('\n    };', start);
    assert.notEqual(end, -1, `${name} has no end`);
    return source.slice(start, end);
};

const CASES: { label: string; source: string; fn: string; close: string }[] = [
    { label: 'asset cancel write-off / return', source: assetDrawer, fn: 'askCancelWriteoff', close: 'onClose' },
    { label: 'asset delete', source: assetDrawer, fn: 'askDelete', close: 'onClose' },
    { label: 'contract expire', source: contractActions, fn: 'startExpire', close: 'onDone' },
    { label: 'contract reactivate', source: contractActions, fn: 'startReactivate', close: 'onDone' },
    { label: 'contract delete', source: contractActions, fn: 'startDelete', close: 'onDone' },
    { label: 'employee delete', source: employeePage, fn: 'askDeleteEmployee', close: 'closeEmp' },
];

for (const c of CASES) {
    test(`${c.label}: the detail closes after the confirm's tick, not inside its action`, () => {
        const body = fnBody(c.source, c.fn);
        assert.match(body, new RegExp(`const ok = await confirm\\(\\{[\\s\\S]*?\\n {8}\\}\\);[\\s\\S]*?if \\(ok\\) ${c.close}\\(\\);$`));
        const options = body.slice(body.indexOf('await confirm({'), body.indexOf('\n        });'));
        assert.match(options, /action: \(\) => [\w.]+\.mutateAsync\([\w.]+\),/, 'the action only runs the change');
        assert.doesNotMatch(options, new RegExp(`${c.close}\\(\\)`), 'the detail is not closed inside the confirm');
    });
}

test('ending a contract says saving and saved, as it is not a delete', () => {
    const body = fnBody(contractActions, 'startExpire');
    assert.match(body, /busyText: t\('saving'\)/);
    assert.match(body, /doneText: t\('saved'\)/);
});

test('a contract delete leaves the deleted contract read alone, as its drawer stays open under the tick', () => {
    assert.match(
        contractHooks,
        /qc\.invalidateQueries\(\{ queryKey: \['contract'\], predicate: \(query\) => goneId === undefined \|\| query\.queryKey\[1\] !== goneId \}\)/,
    );
    assert.match(contractHooks, /remove: useMutation\(\{[\s\S]*?onSuccess: \(_, id\) => \{\s*dropNew\('contracts', id\);\s*refresh\(id\);\s*\},/);
    assert.match(contractHooks, /const invalidate = \(\) => refresh\(\);/);
});

test('an employee delete leaves every read of that person alone, as their drawer stays open under the tick', () => {
    for (const key of ['employee', 'employee-access', 'employee-assets', 'employee-tickets', 'employee-requests', 'approval-chain']) {
        assert.match(employeeHooks, new RegExp(`'${key}'[,\\]]`), `${key} must stay refreshed`);
    }
    assert.match(
        employeeHooks,
        /qc\.invalidateQueries\(\{ queryKey: \[key\], predicate: \(query\) => goneId === undefined \|\| query\.queryKey\[1\] !== goneId \}\)/,
    );
    assert.match(
        employeeHooks,
        /remove: useMutation\(\{[\s\S]*?onSuccess: \(_, id\) => \{\s*dropNew\('employees', id\);\s*return refresh\(id\);\s*\},/,
    );
    assert.match(employeeHooks, /const invalidate = \(\) => refresh\(\);/);
});
