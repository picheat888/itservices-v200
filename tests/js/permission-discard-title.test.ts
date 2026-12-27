// UAT PRM-04-05: leaving unsaved role permissions (another role, another tab, another page) asks "ทิ้งสิทธิ์ที่ยังไม่บันทึก?".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { permission as th } from '../../resources/js/lang/th/permission.ts';
import { discardConfirmOptions } from '../../resources/js/shared/lib/discard-confirm.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');
const t = (key: string) => `<${key}>`;

test('the discard prompt takes a page title and keeps the shared words otherwise', () => {
    assert.equal(discardConfirmOptions(t).title, '<discard_title>');
    const own = discardConfirmOptions(t, 'ทิ้งสิทธิ์ที่ยังไม่บันทึก?');
    assert.equal(own.title, 'ทิ้งสิทธิ์ที่ยังไม่บันทึก?');
    assert.equal(own.description, '<discard_text>');
    assert.equal(own.confirmText, '<discard_confirm>');
});

test('both guards pass the title on, the close guard to its Back/link guard too', () => {
    const close = read('shared/hooks/use-discard-guard.ts');
    assert.match(close, /export function useDiscardGuard\(isDirty: boolean, title\?: string, \{ watch, onDiscard \}: DiscardOptions = \{\}\)/);
    assert.match(close, /useNavigationGuard\(isDirty, formWatchParams\(watch\), title, async/);
    assert.match(close, /confirm\(discardConfirmOptions\(t, title\)\)/);
    const nav = read('shared/hooks/use-navigation-guard.ts');
    assert.match(
        nav,
        /export function useNavigationGuard\(active: boolean, watchParams: readonly string\[\] = \[\], title\?: string, ask\?: \(\) => Promise<boolean>\)/,
    );
    assert.match(nav, /askRef\.current = ask \?\? \(\(\) => confirm\(discardConfirmOptions\(t, title\)\)\);/);
});

test('the permissions page asks with its own title on a role switch, a tab switch and a page leave', () => {
    const page = read('modules/permission/pages/index.tsx');
    assert.match(page, /useDiscardGuard\(tab === 'templates' && rolesDirty, t\('perm_discard_title'\), \{ watch: \['role'\] \}\)/);
    assert.match(page, /useDiscardGuard\(dirty, t\('perm_discard_title'\)\)/);
    assert.match(page, /useNavigationGuard\(dirty, \['tab', 'role'\], t\('perm_discard_title'\)\)/);
    assert.equal(th.perm_discard_title, 'ทิ้งสิทธิ์ที่ยังไม่บันทึก?');
});

test('Back with an unsaved draft asks whichever guard is newest: the page guard watches the tab and the role too', () => {
    // The page's guard turns on after RolesTab's (rolesDirty comes from RolesTab's effect), so it is the newest and the one that asks
    const page = read('modules/permission/pages/index.tsx');
    const pageGuard = page.indexOf("useDiscardGuard(tab === 'templates' && rolesDirty");
    const rolesTab = page.indexOf('function RolesTab(');
    assert.ok(pageGuard > 0 && rolesTab > pageGuard, 'the page guard lives in the page, above RolesTab');
    assert.match(
        read('shared/lib/navigation-guard.ts'),
        /const MODAL_PARAMS = \['view', 'edit', 'add', 'count', 'fulfil', 'return', 'action', 'dialog'\] as const;/,
    );
});

test('a form that lives above the tabs closes when Back is agreed to, instead of staying open over the next tab', () => {
    assert.match(read('shared/hooks/use-discard-guard.ts'), /if \(discard\) onDiscard\?\.\(\);/);
    const forms = [
        ...['link-contract', 'location'].map((name) => `asset/components/asset-${name}-dialog`),
        ...['resign', 'manage-credentials', 'set-credentials', 'position', 'department'].map((name) => `employee/components/${name}-modal`),
        'contract/components/contract-cancel-dialog',
        ...['take-case', 'assign-ticket', 'forward-ticket', 'ticket-update', 'resolve-ticket'].map((name) => `ticket/components/${name}-modal`),
        'request/components/decision-dialog',
        'stock/components/request-drawer',
    ];
    for (const form of forms) {
        assert.match(read(`modules/${form}.tsx`), /useDiscardGuard\(.+, undefined, \{ onDiscard: onClose \}\)/, form);
    }
    // One asset's form is in the URL and Back closes it; the bulk one is not
    const bulkOnly = {
        transfer: /onDiscard: isBulk \? onClose : undefined/,
        'return-to-vendor': /onDiscard: asset === undefined \? onClose : undefined/,
        writeoff: /onDiscard: asset === undefined \? onClose : undefined/,
    };
    for (const [name, rule] of Object.entries(bulkOnly)) assert.match(read(`modules/asset/components/asset-${name}-dialog.tsx`), rule, name);
    // The return form opened from a request is in the URL, so Back closes that one itself
    assert.match(read('modules/stock/components/movement-drawer.tsx'), /onDiscard: initialRequestId === undefined \? onClose : undefined/);
});

test('every Settings section asks on a switch, and discarding puts the company and brand fields back', () => {
    const page = read('modules/settings/pages/index.tsx');
    assert.match(page, /useDiscardGuard\(sectionDirty \|\| companyDirty \|\| brandingFormDirty, undefined, \{ onDiscard: resetForm \}\)/);
    assert.match(page, /guardSwitch\(\(\) => \{\s+resetForm\(\);\s+changeSection\(next/);
});
