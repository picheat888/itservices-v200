// A low-stock bell opens the item's detail, and a leaver's access bell opens the overview's issues list (?issues=1).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PAGE_DIALOG_PARAMS, resolveNotificationTarget } from '../../resources/js/shared/lib/dialog-search.ts';

const read = (rel: string) => readFileSync(new URL(`../../resources/js/${rel}`, import.meta.url), 'utf8');
const bellText = read('modules/notification/lib/notification-text.ts');
const pageDialogs = read('shared/hooks/use-page-dialogs.ts');
const accessOverview = read('modules/access/components/access-overview.tsx');
const accessPage = read('modules/access/pages/index.tsx');

test('a stock alert bell opens the item over the Items tab, keeping its filter and page', () => {
    assert.match(
        bellText,
        /if \(n\.data\.type === 'stock_alert' && n\.data\.stock_item_id\) return `\/stock\?tab=items&view=\$\{n\.data\.stock_item_id\}`;/,
    );
    // A bell without an item id still lands on the Items tab
    assert.match(bellText, /return '\/stock\?tab=items';/);
    assert.deepEqual(resolveNotificationTarget('/stock?tab=items&view=5', '?tab=items&status=alerts&page=2', '/stock'), {
        search: '?tab=items&status=alerts&page=2&view=5',
    });
    assert.equal(resolveNotificationTarget('/stock?tab=items&view=5', '?tab=overview', '/stock'), '/stock?tab=items&view=5');
});

test('an access bell opens the issues list on the Access overview', () => {
    assert.match(bellText, /if \(n\.data\.type === 'access_offboarding'\) return '\/access\?tab=overview&issues=1';/);
    assert.ok(PAGE_DIALOG_PARAMS.includes('issues' as never));
    assert.deepEqual(resolveNotificationTarget('/access?tab=overview&issues=1', '?tab=overview&range=month', '/access'), {
        search: '?tab=overview&range=month&issues=1',
    });
    // From a registry tab, or the overview reached without ?tab, the overview opens fresh
    assert.equal(resolveNotificationTarget('/access?tab=overview&issues=1', '?tab=software&view=3', '/access'), '/access?tab=overview&issues=1');
    assert.equal(resolveNotificationTarget('/access?tab=overview&issues=1', '', '/access'), '/access?tab=overview&issues=1');
});

test('opening a page modal can drop other modal params in the same history entry', () => {
    assert.match(pageDialogs, /const open = \(values: Record<string, string>, drop: readonly string\[\] = \[\]\) =>/);
    assert.match(pageDialogs, /drop\.forEach\(\(key\) => next\.delete\(key\)\);\s*Object\.entries\(values\)/);
    // The entry records only what it opened, so Back from it returns to the list it came from
    assert.match(pageDialogs, /state: \{ pageDialog: Object\.keys\(values\) \}/);
});

test('the issues list is held in ?issues=, opening pushes and closing steps back', () => {
    assert.match(accessOverview, /const issuesOpen = searchParams\.get\('issues'\) != null;/);
    assert.match(accessOverview, /const openIssues = \(\) => dialogs\.open\(\{ issues: '1' \}\);/);
    assert.match(accessOverview, /onClose=\{\(\) => dialogs\.close\(\['issues'\]\)\}/);
    assert.doesNotMatch(accessOverview, /setIssuesOpen|useState\(false\)/, 'no local open state left');
    assert.equal(accessOverview.split('onClick={openIssues}').length - 1, 3);
});

test('a row in the issues list opens its resource in one history entry that drops ?issues', () => {
    // No close-then-open: a Back step and a push in one click would race
    assert.match(accessOverview, /onPick=\{onOpenResource\}/);
    assert.doesNotMatch(accessOverview, /const pick = /);
    assert.match(accessPage, /dialogs\.open\(kind === tab \? \{ view: String\(id\) \} : \{ tab: kind, view: String\(id\) \}, \['issues'\]\)/);
    // A tab press never carries the issues list to the overview
    assert.match(accessPage, /p\.delete\('view'\);\s*p\.delete\('add'\);\s*p\.delete\('issues'\);/);
});
