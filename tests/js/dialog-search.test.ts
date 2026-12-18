// A dialog opened over a page keeps the page's query; closing it drops only the dialog and its companion params.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { dialogCloseParams, mergeDialogSearch, pageDialogClose, resolveNotificationTarget } from '../../resources/js/shared/lib/dialog-search.ts';

test('merging keeps the page query and adds the dialog params', () => {
    assert.equal(mergeDialogSearch('?tab=my&view=12', { dialog: 'profile', section: 'assets' }), '?tab=my&view=12&dialog=profile&section=assets');
});

test('merging overwrites an existing dialog param', () => {
    assert.equal(mergeDialogSearch('?dialog=password', { dialog: 'profile' }), '?dialog=profile');
});

test('closing drops dialog and its companions only', () => {
    const out = dialogCloseParams(new URLSearchParams('tab=my&dialog=profile&section=assets'), ['section']);
    assert.equal(out.toString(), 'tab=my');
});

test('a path target passes through unchanged', () => {
    assert.equal(resolveNotificationTarget('/assets', '?tab=my'), '/assets');
});

test('a query target merges into the current page query', () => {
    assert.deepEqual(resolveNotificationTarget('?dialog=profile&section=assets', '?tab=my'), { search: '?tab=my&dialog=profile&section=assets' });
});

test("a query target drops the page's own modal params", () => {
    assert.deepEqual(resolveNotificationTarget('?dialog=profile&section=assets', '?tab=my&view=12'), {
        search: '?tab=my&dialog=profile&section=assets',
    });
});

test('a record on the page already open opens over it, keeping its tab, search and page', () => {
    assert.deepEqual(resolveNotificationTarget('/tickets?view=60000', '?tab=all&page=2&search=wifi', '/tickets'), {
        search: '?tab=all&page=2&search=wifi&view=60000',
    });
    assert.deepEqual(resolveNotificationTarget('/requests?view=23853', '?tab=all', '/requests'), { search: '?tab=all&view=23853' });
});

test('a record on the page already open replaces the modal that page has open', () => {
    assert.deepEqual(resolveNotificationTarget('/tickets?view=60000', '?tab=mine&view=12', '/tickets'), { search: '?tab=mine&view=60000' });
    assert.deepEqual(resolveNotificationTarget('/tickets?view=60000', '?tab=mine&edit=12', '/tickets'), { search: '?tab=mine&view=60000' });
});

test('a record target that names the tab already open still opens over the page', () => {
    assert.deepEqual(resolveNotificationTarget('/tickets?tab=all&view=7', '?tab=all&page=3', '/tickets'), { search: '?tab=all&page=3&view=7' });
});

test('a record target that names another tab opens that tab fresh, as before', () => {
    assert.equal(resolveNotificationTarget('/tickets?tab=all&view=7', '?tab=mine&search=wifi', '/tickets'), '/tickets?tab=all&view=7');
});

test('a record on another page, or a page target with no record, passes through as before', () => {
    assert.equal(resolveNotificationTarget('/tickets?view=60000', '?tab=all', '/dashboard'), '/tickets?view=60000');
    assert.equal(resolveNotificationTarget('/assets', '?tab=my', '/assets'), '/assets');
    assert.equal(resolveNotificationTarget('/stock?tab=requests', '?tab=items', '/stock'), '/stock?tab=requests');
});

test('both bell and toast clicks pass the page they were clicked on', () => {
    const read = (rel: string) => readFileSync(new URL(`../../resources/js/app/layout/${rel}`, import.meta.url), 'utf8');
    assert.match(read('notification-display.tsx'), /resolveNotificationTarget\(notificationTarget\(n\), currentSearch, currentPath\)/);
    assert.match(read('notifications-dropdown.tsx'), /openNotificationTarget\(navigate, n, location\.search, location\.pathname\)/);
    assert.match(read('use-notification-toasts.ts'), /openNotificationTarget\(navigateRef\.current, n, searchRef\.current, pathnameRef\.current\)/);
});

test('opening over the current page still asks before dropping an unsaved form', () => {
    const display = readFileSync(new URL('../../resources/js/app/layout/notification-display.tsx', import.meta.url), 'utf8');
    assert.match(
        display,
        /else guardNavigation\(`\$\{currentPath\}\$\{resolved\.search\}`, \(\) => navigate\(resolved, \{ state: dialogPushedState\(\) \}\)\);/,
    );
});

test('closing a modal this entry pushed steps Back', () => {
    assert.equal(pageDialogClose(['view'], ['view', 'edit']), 'back');
    assert.equal(pageDialogClose(['edit'], ['edit']), 'back');
});

test('a modal opened by a link or a reload is dropped in place', () => {
    assert.equal(pageDialogClose([], ['view']), 'replace');
});

test('an entry pushed for another modal is not stepped over', () => {
    assert.equal(pageDialogClose(['view'], ['edit']), 'replace');
    assert.equal(pageDialogClose(['view', 'edit'], ['edit']), 'replace');
});
