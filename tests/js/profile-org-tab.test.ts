// My Profile's Organization tab: any linked employee sees their manager line and department through their own endpoint.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { profile as enProfile } from '../../resources/js/lang/en/profile.ts';
import { profile as thProfile } from '../../resources/js/lang/th/profile.ts';

const root = join(import.meta.dirname, '../../resources/js/modules');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const drawer = read('profile/components/profile-drawer.tsx');
const tab = read('profile/components/my-org-tab.tsx');
const api = read('employee/api/employeeApi.ts');
const hooks = read('employee/hooks/use-employees.ts');

test('any linked employee sees the tab, and it fetches only then', () => {
    assert.match(drawer, /org: linked,/);
    assert.match(drawer, /const orgQuery = useMyOrgChart\(open && sees\.org\);/);
    assert.match(drawer, /useRefetchOnOpen\(open, empQuery, orgQuery, accessQuery, ticketsQuery, requestsQuery\);/);
    assert.match(drawer, /org: \[orgQuery\],/);
    assert.match(drawer, /org: \{ label: t\('emp_v_tab_org'\), icon: Users \},/);
});

test('the tab shows the shared pane without a profile button', () => {
    assert.match(tab, /<OrgPane/);
    assert.match(tab, /homeLabel=\{t\('profile_org_home'\)\}/);
    assert.doesNotMatch(tab, /onViewProfile/);
    assert.match(tab, /showLoadFailed\(\{ isError, hasData: chart !== undefined \}\)/);
});

test('it reads its own endpoint and sits under the org-chart key', () => {
    assert.match(api, /'\/employees\/org-chart\/mine'/);
    assert.match(hooks, /queryKey: \['org-chart', 'mine'\]/);
});

test('saving a new photo or name refreshes the tab too', () => {
    const auth = read('auth/hooks/use-auth.ts');
    const onSave = auth.slice(auth.indexOf('export function useUpdateProfile'));
    assert.match(onSave, /qc\.invalidateQueries\(\{ queryKey: \['org-chart'\] \}\);/);
});

test('the "showing only" line names your department, or your line when you have none', () => {
    assert.match(tab, /partialNote=\{/);
    assert.match(tab, /'profile_org_partial'/);
    assert.match(tab, /'profile_org_partial_line'/);
    assert.equal(thProfile.profile_org_partial, 'แสดง {n} จาก {total} คน เฉพาะคนที่เกี่ยวกับ {department}');
    assert.equal(enProfile.profile_org_partial, 'Showing {n} of {total}, only people linked to {department}');
    assert.equal(thProfile.profile_org_partial_line, 'แสดง {n} จาก {total} คน เฉพาะคนในสายของคุณ');
    assert.equal(enProfile.profile_org_partial_line, 'Showing {n} of {total}, only people in your line');
});

test('a department name is put in last and as is, so a "$" or "{n}" in it stays text', () => {
    const note = tab.slice(tab.indexOf('const partialNote'), tab.indexOf('return <OrgPane'));
    assert.match(
        note,
        /\.replaceAll\('\{n\}', \(\) => listed\)\s*\.replaceAll\('\{total\}', \(\) => total\)\s*\.replaceAll\('\{department\}', \(\) => department \?\? ''\)/,
    );
    assert.doesNotMatch(note, /\.replace\(/);
});

test("the Employees page's org chart mark watches only its own query", () =>
    assert.match(read('employee/pages/index.tsx'), /useKeyFreshness\(\['org-chart'\], \{ exact: true \}\)/));

test('the home button is worded in both languages', () => {
    assert.equal(thProfile.profile_org_home, 'กลับมาที่ตัวคุณ');
    assert.equal(enProfile.profile_org_home, 'Back to you');
});
