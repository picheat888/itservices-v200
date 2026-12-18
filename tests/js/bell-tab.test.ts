// A bell opens its record over the list it sits in: every case and contract over its All tab, a request over the scope it waits in, a device over inventory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { requestBellTab } from '../../resources/js/modules/notification/lib/bell-tab.ts';

const text = readFileSync(new URL('../../resources/js/modules/notification/lib/notification-text.ts', import.meta.url), 'utf8');

test('an approver bell opens under "Waiting for me"', () => {
    assert.equal(requestBellTab('waiting', 'pending'), 'approvals');
    assert.equal(requestBellTab('stalled', 'pending'), 'approvals');
});

test('a bell for the IT step opens under "Waiting for IT"', () => {
    assert.equal(requestBellTab('ready_to_complete', 'approved'), 'queue');
    assert.equal(requestBellTab('stalled', 'approved'), 'queue');
    assert.equal(requestBellTab('waiting', 'approved'), 'queue');
});

test('a step bell sent before it carried a status opens the whole list, which always holds the request', () => {
    assert.equal(requestBellTab('stalled', undefined), 'all');
    assert.equal(requestBellTab('stalled', null), 'all');
    assert.equal(requestBellTab('waiting', undefined), 'all');
});

test('news for the requester, a cancellation and a stuck request open the whole list', () => {
    for (const subtype of [
        'submitted',
        'approved_step',
        'approved_final',
        'rejected',
        'completed',
        'not_delivered',
        'cancelled',
        'cancelled_for_owner',
        'blocked_no_approver',
    ]) {
        assert.equal(requestBellTab(subtype, 'pending'), 'all', subtype);
    }
    assert.equal(requestBellTab(undefined, undefined), 'all');
});

test('the request target names the scope; the case target names the All tab', () => {
    assert.match(
        text,
        /if \(mod === 'requests'\) return `\/requests\?tab=\$\{requestBellTab\(n\.data\.subtype, n\.data\.request_status\)\}&view=\$\{n\.data\.service_request_id\}`;/,
    );
    assert.match(text, /if \(n\.data\.type\?\.startsWith\('ticket_'\)\) return `\/tickets\?tab=all&view=\$\{n\.data\.ticket_id\}`;/);
});

test('a contract bell opens over the All tab, where every contract is listed', () => {
    assert.match(text, /if \(mod === 'contracts'\) return `\/contracts\?tab=all&view=\$\{n\.data\.contract_id\}`;/);
});

test('a return request opens that device over the inventory tab; a leaver bell opens the devices waiting to come back', () => {
    assert.match(text, /if \(n\.data\.type === 'asset_return_requested'\) return `\/assets\?tab=inventory&view=\$\{n\.data\.asset_id\}`;/);
    assert.match(text, /if \(n\.data\.type === 'asset_offboarding'\) return '\/assets\?tab=inventory&status=pending_return';/);
});
