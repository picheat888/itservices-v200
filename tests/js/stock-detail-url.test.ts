// A stock request (?request=<id>) and a stock movement (?movement=<id>) open from the URL, so Back closes them and a reload, a link or a bell reopens them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { requestOnView } from '../../resources/js/modules/stock/lib/request-detail.ts';
import { PAGE_DIALOG_PARAMS, resolveNotificationTarget } from '../../resources/js/shared/lib/dialog-search.ts';

const read = (rel: string) => readFileSync(new URL(`../../resources/js/${rel}`, import.meta.url), 'utf8');
const requestsTab = read('modules/stock/pages/tabs/requests-tab.tsx');
const requestDialog = read('modules/stock/components/request-detail-dialog.tsx');
const movementsTab = read('modules/stock/pages/tabs/movements-tab.tsx');
const stockPage = read('modules/stock/pages/index.tsx');
const hooks = read('modules/stock/hooks/use-stock.ts');
const bellText = read('modules/notification/lib/notification-text.ts');

test('a request opened from its row shows the row until a fresher read of it lands', () => {
    const row = { id: 7, status: 'approved' };
    assert.equal(requestOnView(7, row, 2000, undefined, 0), row);
    assert.equal(requestOnView(7, row, 2000, { id: 7, status: 'approved' }, 1000), row, 'an older cached copy never overrides the row');
    assert.equal(requestOnView(7, row, 2000, { id: 7, status: 'fulfilled' }, 3000)?.status, 'fulfilled');
});

test('a request opened by a link, a reload or a bell has no row: it shows the read, and nothing until it lands', () => {
    assert.deepEqual(requestOnView(9, null, 0, { id: 9, status: 'pending' }, 1000), { id: 9, status: 'pending' });
    assert.equal(requestOnView(9, null, 0, undefined, 0), null);
});

test('a row or a read of another request never shows under the id in the URL', () => {
    const row = { id: 7, status: 'approved' };
    assert.deepEqual(requestOnView(9, row, 2000, { id: 9, status: 'pending' }, 1000), { id: 9, status: 'pending' });
    assert.equal(requestOnView(9, row, 2000, { id: 7, status: 'approved' }, 3000), null);
    assert.equal(requestOnView(null, row, 2000, { id: 7, status: 'approved' }, 3000), null);
});

test('the stock request and movement details, the count sheet, and the fulfil and return forms are page modals', () => {
    for (const key of ['request', 'movement', 'count', 'fulfil', 'return']) assert.ok(PAGE_DIALOG_PARAMS.includes(key as never), key);
});

test('a stock request bell opens the request over the Requests tab, keeping its filter and page', () => {
    assert.match(bellText, /if \(n\.data\.type === 'stock_request'\) return `\/stock\?tab=requests&request=\$\{n\.data\.stock_request_id\}`;/);
    assert.deepEqual(resolveNotificationTarget('/stock?tab=requests&request=7', '?tab=requests&status=pending&page=2', '/stock'), {
        search: '?tab=requests&status=pending&page=2&request=7',
    });
    // Another request open there is replaced
    assert.deepEqual(resolveNotificationTarget('/stock?tab=requests&request=7', '?tab=requests&request=3', '/stock'), {
        search: '?tab=requests&request=7',
    });
    // From another tab it opens the Requests tab fresh
    assert.equal(resolveNotificationTarget('/stock?tab=requests&request=7', '?tab=items&cat=2', '/stock'), '/stock?tab=requests&request=7');
});

test('a count bell clicked on the counting tab keeps its page too', () => {
    assert.deepEqual(resolveNotificationTarget('/stock?tab=audit&count=4', '?tab=audit&page=2', '/stock'), { search: '?tab=audit&page=2&count=4' });
});

test('the Requests tab holds its open request in ?request=, opening pushes and closing steps back', () => {
    assert.match(requestsTab, /const detailId = toRecordId\(list\.get\('request'\) \|\| null\);/);
    assert.match(requestsTab, /dialogs\.open\(\{ request: String\(r\.id\) \}\)/);
    assert.match(requestsTab, /dialogs\.close\(\['request'\]\)/);
    assert.doesNotMatch(requestsTab, /setDetailOpen|detailOpen/, 'no local open state left');
    assert.match(
        requestsTab,
        /<RequestDetailDialog\s+requestId=\{detailId\}\s+row=\{detailReq\}\s+readAt=\{detailReadAt\}\s+onClose=\{closeDetail\}/,
    );
});

test('the request detail reads its request by id, keeps it through the close and says when it is gone', () => {
    assert.match(requestDialog, /const open = requestId !== null;/);
    assert.match(requestDialog, /useStockRequest\(requestId, open\)/);
    assert.match(requestDialog, /useRecordView\(requestId, live\)/);
    assert.match(requestDialog, /requestOnView\(requestId, row, readAt, freshQuery\.data, freshQuery\.dataUpdatedAt\)/);
    assert.match(requestDialog, /isRecordMissing\(freshQuery\.error, live !== null\)/);
    assert.match(requestDialog, /<RecordMissing onClose=\{onClose\} \/>/);
    assert.match(requestDialog, /<RequestDetailLoading \/>/);
});

test('the Movements tab holds its open movement in ?movement=, read by id when no row opened it', () => {
    assert.match(movementsTab, /const moveId = toRecordId\(list\.get\('movement'\) \|\| null\);/);
    assert.match(movementsTab, /const moveOpen = moveId !== null;/);
    assert.match(movementsTab, /dialogs\.open\(\{ movement: String\(m\.id\) \}\)/);
    assert.match(movementsTab, /dialogs\.close\(\['movement'\]\)/);
    assert.match(movementsTab, /useStockMovement\(moveId, moveOpen && !seed\)/);
    assert.match(movementsTab, /useRecordView\(moveId, seed \?\? moveQuery\.data\)/);
    assert.match(movementsTab, /<RecordMissing onClose=\{closeMove\} \/>/);
    assert.doesNotMatch(movementsTab, /setMoveOpen/, 'no local open state left');
    assert.match(hooks, /export const useStockMovement = \(id: number \| null, enabled = true\) =>/);
    assert.match(hooks, /queryKey: NEW_MOVEMENT_DETAIL\.key\(id \?\? 0\)/);
});

test('changing tab closes an open request or movement', () => {
    const keys = stockPage.match(/const LIST_KEYS = \[([^\]]*)\]/)?.[1] ?? '';
    assert.match(keys, /'request'/);
    assert.match(keys, /'movement'/);
    assert.match(keys, /'fulfil'/);
    assert.match(keys, /'return'/);
});

test('fulfilling and returning open over the request detail, so closing them lands back on it', () => {
    const body = (name: string) => requestsTab.match(new RegExp(`const ${name} = [\\s\\S]*?\\n {4}\\};`))?.[0] ?? '';
    for (const name of ['openFulfil', 'returnFrom']) {
        assert.notEqual(body(name), '', name);
        assert.doesNotMatch(body(name), /closeDetail/, `${name} leaves the detail open`);
    }
    assert.match(body('openFulfil'), /dialogs\.open\(\{ fulfil: String\(r\.id\) \}\)/);
    assert.match(requestsTab, /dialogs\.close\(\['fulfil'\]\)/);
    assert.match(stockPage, /dialogs\.open\(\{ return: String\(requestId\) \}\)/);
    assert.match(stockPage, /dialogs\.close\(\['return'\]\)/);
    assert.doesNotMatch(requestsTab, /setFulfillOpen/, 'no local open state left');
});

test('the issued screen shows only on the request that was issued', () => {
    assert.match(requestsTab, /lastFulfil\.requestId === fulfillReq\?\.id \? lastFulfil : null/);
    assert.match(requestsTab, /setLastFulfil\(\{\s+requestId: fulfillReq\.id,/);
});

test('a return form held in the URL is closed by Back itself, not once more by the discard guard', () => {
    const drawer = read('modules/stock/components/movement-drawer.tsx');
    assert.match(drawer, /if \(open && baseline === null && !seedLanding\)/, 'a form filled from the request is not an edited one');
    assert.match(drawer, /onDiscard: initialRequestId === undefined \? onClose : undefined/);
});
