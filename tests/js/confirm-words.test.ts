// Words of the confirm window: shared keys live in common.ts, a non-delete never reads as a delete, refusals say why.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '../../resources/js');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const tsxFiles = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? tsxFiles(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
    );

test('the shared confirm words live in common.ts only', () => {
    for (const lang of ['th', 'en']) {
        assert.match(read(`lang/${lang}/common.ts`), /cd_working:/);
        for (const file of readdirSync(join(root, 'lang', lang))) {
            if (file !== 'common.ts') assert.doesNotMatch(read(`lang/${lang}/${file}`), /^\s+cd_\w+:/m, `${lang}/${file}`);
        }
    }
});

test('a prompt with nothing to add shows no line under its title', () => {
    const src = read('shared/ui/confirm-dialog.tsx');
    assert.match(src, /edit: \{[^}]*description: undefined/);
    assert.match(src, /warn: \{[^}]*description: undefined/);
    assert.match(src, /whitespace-pre-line empty:hidden/);
});

test('a red confirm that is not a delete names its own progress and result', () => {
    const NOT_A_DELETE = /access_revoke|rep_manage_remove_confirm|set_monitor_unpair|contract_expire'|stock_cancel_request/;
    let checked = 0;
    for (const rel of tsxFiles('modules')) {
        for (const call of read(rel).match(/confirm\(\{[\s\S]*?\n\s*\}\)/g) ?? []) {
            const confirmText = call.match(/confirmText: .*/)?.[0] ?? '';
            if (!/variant: .*'danger'/.test(call) || !NOT_A_DELETE.test(confirmText)) continue;
            checked += 1;
            assert.match(call, /busyText:/, `${rel}: busyText`);
            assert.match(call, /doneText:/, `${rel}: doneText`);
        }
    }
    assert.equal(checked, 6);
});

test('removing a member asks about the access, not a permanent delete', () => {
    const src = read('modules/access/components/members-drawer.tsx');
    const ask = src.slice(src.indexOf('const askRemove'), src.indexOf('const askDeleteResource'));
    assert.match(ask, /access_revoke_confirm_title/);
    assert.match(ask, /access_revoke_confirm_desc/);
});

test('the special position confirm has a title for each direction', () => {
    for (const rel of ['pages/index.tsx', 'components/position-modal.tsx']) {
        assert.match(read(`modules/employee/${rel}`), /title: t\(next \? 'pos_allow_special_title_on' : 'pos_allow_special_title_off'\)/, rel);
    }
});

test('a delete refused because someone joined meanwhile says why', () => {
    const page = read('modules/employee/pages/index.tsx');
    assert.match(page, /'position_has_employees' \? t\('pos_del_blocked_desc'\)/);
    assert.match(page, /'department_not_empty' \? t\('dept_del_blocked_desc'\)/);
    assert.match(read('modules/employee/components/sections-tab.tsx'), /'section_has_employees' \? t\('section_del_blocked_desc'\)/);
    assert.match(read('modules/permission/pages/index.tsx'), /errorMessage: \(err\) => permissionRefusalText\(err, t\)/);
});

test('a taken username is said in the confirm window too', () => {
    const src = read('modules/employee/components/manage-credentials-modal.tsx');
    assert.match(src, /errorMessage: \(e\) => confirmError\(e, 'username', t\('cred_err_username_taken'\)\)/);
    assert.match(src, /errorMessage: \(e\) => confirmError\(e, 'password', t\('cred_err_password_policy'\)\)/);
});
