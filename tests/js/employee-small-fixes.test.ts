// Employee module small fixes: the special-position switch follows the permission (EMP-8), a failed org chart
// is not an empty one (EMP-13), the cancel-resignation confirm names the person (EMP-17), member counts carry commas (EMP-18),
// the unit tables are not empty while loading or after a failed load, the create-login warning follows the employee's own group.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../../resources/js/modules/employee/${path}`, import.meta.url), 'utf8');

test('the position dialog switch is disabled without employees.position_special', () => {
    assert.match(read('components/position-modal.tsx'), /<Switch checked=\{allowSpecial\} onChange=\{toggleSpecial\} disabled=\{!canSpecial\}/);
    assert.match(read('pages/index.tsx'), /<PositionModal [\s\S]*?canSpecial=\{canPosSpecial\} \/>/);
});

test('a failed org chart load shows the retry panel before the empty state', () => {
    const tab = read('components/org-chart/org-chart-tab.tsx');
    const failed = tab.indexOf('<LoadFailedPanel onRetry={retry} />');
    const empty = tab.indexOf("title={t('emp_empty_org_chart')}");
    assert.ok(failed > 0 && empty > failed);
});

test('both cancel-resignation entry points use the one confirm that names the employee', () => {
    const page = read('pages/index.tsx');
    const confirms = page.split("description: t('cancel_resign_confirm')").slice(1);
    assert.equal(confirms.length, 1);
    assert.match(confirms[0].slice(0, 120), /entity: \{ name: localName\(e, lang\), sub: e\.code \}/);
    assert.match(page, /onCancelResign=\{\(e\) => confirmCancelResign\(e\)\}/);
    assert.match(page, /onCancelResign=\{\(e\) => confirmCancelResign\(e, closeEmp\)\}/);
});

test('the positions, departments and sections tables load with a skeleton and say so when the load fails', () => {
    const page = read('pages/index.tsx');
    for (const query of ['positionsQuery', 'departmentsQuery']) {
        assert.match(page, new RegExp(`loading=\\{${query}\\.isLoading\\}`), query);
        assert.match(
            page,
            new RegExp(`${query}\\.isError && !${query}\\.data \\? \\(?\\s*<LoadFailed onRetry=\\{\\(\\) => void ${query}\\.refetch\\(\\)\\} />`),
            query,
        );
    }
    const sections = read('components/sections-tab.tsx');
    assert.match(sections, /loading=\{isLoading\}/);
    assert.match(sections, /sectionsQuery\.isError && !sectionsQuery\.data \? <LoadFailed onRetry=\{\(\) => void sectionsQuery\.refetch\(\)\} \/>/);
});

test('member counts in the three member dialogs go through fmtN', () => {
    assert.match(read('components/member-count.tsx'), /fmtN\(counts\.active\)/);
    assert.match(read('components/member-count.tsx'), /fmtN\(counts\.left\)/);
    for (const name of ['department', 'position', 'section']) {
        const dialog = read(`components/${name}-members-dialog.tsx`);
        assert.match(dialog, /<MemberCount/, name);
        assert.doesNotMatch(dialog, /members\.length\}/, name);
    }
});

test('the create-login warning asks the server about this employee each time the dialog opens', () => {
    const modal = read('components/set-credentials-modal.tsx');
    // Keyed to the employee on screen and asked again on opening, like the view drawer's queries
    assert.match(modal, /const current = employee \?\? shown;/);
    assert.match(modal, /useLoginReadiness\(current\?\.id \?\? null, open\)/);
    assert.match(modal, /useRefetchOnOpen\(open, readiness\)/);
    // Not hidden while a refetch runs, so returning to the tab does not blink it
    assert.match(modal, /const noRoleForAccount = readiness\.data\?\.can_create === false;/);
    // A late answer fades in rather than snapping
    assert.match(modal, /\{noRoleForAccount && \(\s*<div className="motion-content-in /);
    // The install-wide default alone is wrong for an employee who is already in a group
    assert.doesNotMatch(modal, /default_employee_role_label/);
    const hooks = read('hooks/use-employees.ts');
    const readiness = hooks.slice(hooks.indexOf('export const useLoginReadiness'));
    assert.match(readiness, /queryKey: \['employee-login-readiness', id\]/);
    assert.match(readiness, /enabled: id != null && enabled/);
    assert.doesNotMatch(readiness.slice(0, readiness.indexOf('export function usePrefetchLoginReadiness')), /gcTime/);
    assert.match(read('api/employeeApi.ts'), /http\.get<ApiEnvelope<\{ can_create: boolean \}>>\(`\/employees\/\$\{id\}\/credentials`\)/);
});

test('both ways into the create-login dialog ask its question first, so the warning is there on the first frame', () => {
    const hooks = read('hooks/use-employees.ts');
    const prefetch = hooks.slice(hooks.indexOf('export function usePrefetchLoginReadiness'));
    // Same key as the dialog's query, fresh for five seconds
    assert.match(prefetch, /queryKey: \['employee-login-readiness', id\]/);
    assert.match(prefetch, /staleTime: FRESH_MS/);
    const page = read('pages/index.tsx');
    assert.match(page, /<DropdownMenu onOpenChange=\{onRowMenu\(e\)\}>/);
    assert.match(page, /if \(open && offersLogin\(e\)\) prefetchLoginReadiness\(e\.id\);/);
    assert.match(page, /\{offersLogin\(e\) && \(\s*<DropdownMenuItem onClick=\{\(\) => onSetCredentials\(e\)\}>/);
    const drawer = read('components/employee-view-drawer.tsx');
    assert.match(drawer, /if \(loginOfferedFor !== null\) prefetchLoginReadiness\(loginOfferedFor\);/);
});
