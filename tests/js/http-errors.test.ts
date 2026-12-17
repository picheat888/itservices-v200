// App-wide API failure rules: which failures a query retries, which error screen wins, and the inline-shown mark that stops a duplicate toast.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ACCESS_RELOAD_GAP_MS,
    formFailureText,
    isNetworkFailure,
    isRecordMissing,
    markShownInline,
    outranks,
    passwordNewlyOwed,
    queryFailureTakesScreen,
    quietPathAfterMove,
    retryAfterOf,
    serviceUnavailableKind,
    shouldReloadAccess,
    shouldRetryQuery,
    shouldShowAppError,
    showsOwnThrottle,
    wasShownInline,
} from '../../resources/js/shared/lib/http-errors.ts';

const answered = (status: number, headers: Record<string, unknown> = {}) => ({ config: { method: 'get' }, response: { status, headers } });
const dropped = { config: { method: 'get' }, code: 'ERR_NETWORK' };

test('a query retries a 5xx and a dropped connection, twice at most', () => {
    assert.equal(shouldRetryQuery(0, answered(500)), true);
    assert.equal(shouldRetryQuery(1, answered(502)), true);
    assert.equal(shouldRetryQuery(2, answered(500)), false);
    assert.equal(shouldRetryQuery(0, dropped), true);
});

test('a 503 is not retried: the server asked the reader to wait', () => {
    assert.equal(shouldRetryQuery(0, answered(503, { 'retry-after': '15' })), false);
});

test('a 503 that says server_busy is the busy kind, any other 503 is maintenance', () => {
    const busy = { config: { method: 'get' }, response: { status: 503, headers: {}, data: { message: 'server_busy' } } };
    const down = { config: { method: 'get' }, response: { status: 503, headers: {}, data: { message: 'Service Unavailable' } } };
    assert.equal(serviceUnavailableKind(busy), 'busy');
    assert.equal(serviceUnavailableKind(down), 'maintenance');
    assert.equal(serviceUnavailableKind(answered(503)), 'maintenance');
});

test('a busy server outranks a server error, maintenance outranks busy', () => {
    assert.equal(outranks('busy', 'server'), true);
    assert.equal(outranks('maintenance', 'busy'), true);
    assert.equal(outranks('server', 'busy'), false);
});

test('a query does not retry an answer that will not change', () => {
    for (const status of [401, 403, 404, 419, 422, 429]) {
        assert.equal(shouldRetryQuery(0, answered(status)), false, `status ${status}`);
    }
    assert.equal(shouldRetryQuery(0, new TypeError('x is undefined')), false);
});

test('a request the app cancelled is not a dropped connection', () => {
    assert.equal(isNetworkFailure({ config: {}, code: 'ERR_CANCELED' }), false);
    assert.equal(isNetworkFailure(dropped), true);
    assert.equal(isNetworkFailure(answered(500)), false);
});

test('Retry-After is read as whole seconds, or null when unusable', () => {
    assert.equal(retryAfterOf(answered(429, { 'retry-after': '42' })), 42);
    assert.equal(retryAfterOf(answered(503, { 'retry-after': '0' })), null);
    assert.equal(retryAfterOf(answered(429, { 'retry-after': 'soon' })), null);
    assert.equal(retryAfterOf(answered(429)), null);
});

test('the first error stays on screen unless a more serious one arrives', () => {
    assert.equal(outranks('server', null), true);
    assert.equal(outranks('server', 'server'), false);
    assert.equal(outranks('network', 'server'), false);
    assert.equal(outranks('rate-limit', 'network'), false);
    assert.equal(outranks('server', 'network'), true);
    assert.equal(outranks('maintenance', 'server'), true);
});

test('a failure a form showed is remembered, others are not', () => {
    const shown = answered(500);
    const other = answered(500);
    markShownInline(shown);
    assert.equal(wasShownInline(shown), true);
    assert.equal(wasShownInline(other), false);
    assert.equal(wasShownInline(null), false);
});

test('a closed server dialog stays quiet on the same page and comes back on another', () => {
    assert.equal(shouldShowAppError('server', null, '/assets', '/assets'), false);
    assert.equal(shouldShowAppError('server', null, '/assets', '/tickets'), true);
    assert.equal(shouldShowAppError('network', null, '/assets', '/assets'), true);
    assert.equal(shouldShowAppError('server', 'server', null, '/assets'), false);
});

test('leaving the page where the server dialog was closed re-arms it', () => {
    assert.equal(quietPathAfterMove('/assets', '/tickets'), null);
    assert.equal(quietPathAfterMove('/assets', '/assets'), '/assets');
    assert.equal(quietPathAfterMove(null, '/assets'), null);
});

test('a 429 from the sign-in form, its device dialog or the password form is left to them, any other raises the wait screen', () => {
    assert.equal(showsOwnThrottle('/login'), true);
    assert.equal(showsOwnThrottle('/login/devices/12/sign-out'), true);
    assert.equal(showsOwnThrottle('/password'), true);
    assert.equal(showsOwnThrottle('/employees/7/password'), false);
    assert.equal(showsOwnThrottle('/tickets'), false);
    assert.equal(showsOwnThrottle('/login-events'), false);
    assert.equal(showsOwnThrottle('/me/login-events'), false);
    assert.equal(showsOwnThrottle(undefined), false);
});

test('a record is missing when it never loaded or the server says 404', () => {
    assert.equal(isRecordMissing({ response: { status: 500 } }, false), true);
    assert.equal(isRecordMissing({ response: { status: 404 } }, true), true);
});

test('a failed background refresh of a record on screen is not missing', () => {
    assert.equal(isRecordMissing({ response: { status: 500 } }, true), false);
    assert.equal(isRecordMissing({ response: { status: 429 } }, true), false);
    assert.equal(isRecordMissing(null, false), false);
});

test('a failed read takes the screen only with nothing shown and no quiet mark', () => {
    const err500 = { config: {}, response: { status: 500, data: {}, headers: {} } };
    assert.equal(queryFailureTakesScreen(err500, false, false), true);
    assert.equal(queryFailureTakesScreen(err500, true, false), false);
    assert.equal(queryFailureTakesScreen(err500, false, true), false);
    assert.equal(queryFailureTakesScreen({ config: {}, response: { status: 404, data: {}, headers: {} } }, false, false), false);
    assert.equal(queryFailureTakesScreen({ config: {}, response: { status: 503, data: {}, headers: {} } }, false, false), false);
});

test('a form shows its own words for a 5xx, and the toast does not repeat it', () => {
    const crashed = { response: { status: 500, data: { message: 'SQLSTATE[42S22]: Column not found' } } };
    assert.equal(formFailureText(crashed, 'Could not change the password.'), 'Could not change the password.');
    assert.equal(wasShownInline(crashed), true);
});

test('a refusal the server worded still shows its message, else the form words', () => {
    assert.equal(
        formFailureText({ response: { status: 422, data: { message: 'The password is too short.' } } }, 'Failed.'),
        'The password is too short.',
    );
    assert.equal(formFailureText({ response: { status: 422, data: {} } }, 'Failed.'), 'Failed.');
});

test('a password that came due mid-session reloads /me once, not again while the wall is up', () => {
    assert.equal(passwordNewlyOwed({ password_expired: false, must_change_password: false }), true);
    assert.equal(passwordNewlyOwed({ password_expired: true, must_change_password: false }), false);
    assert.equal(passwordNewlyOwed({ password_expired: false, must_change_password: true }), false);
    assert.equal(passwordNewlyOwed(null), false);
    assert.equal(passwordNewlyOwed(undefined), false);
});

test('a 403 reloads /me so menus and page guards catch up with changed access, at most once per gap', () => {
    const refused = (url: string, message?: string) => ({ config: { method: 'post', url }, response: { status: 403, data: { message } } });
    assert.equal(ACCESS_RELOAD_GAP_MS, 30_000);
    assert.equal(shouldReloadAccess(refused('/tickets/5/assign'), null, 100_000), true);
    assert.equal(shouldReloadAccess(refused('/tickets/5/assign'), 100_000, 100_000 + 29_999), false);
    assert.equal(shouldReloadAccess(refused('/tickets/5/assign'), 100_000, 100_000 + 30_000), true);
    // A record-level refusal reloads too: /me comes back unchanged and nothing on screen moves
    assert.equal(shouldReloadAccess(refused('/permissions/Agent', 'own_access'), null, 0), true);
});

test('a 403 from /me itself, a password owed, or any other status never reloads /me', () => {
    assert.equal(shouldReloadAccess({ config: { url: '/me' }, response: { status: 403 } }, null, 0), false);
    assert.equal(shouldReloadAccess({ config: { url: '/me?fresh=1' }, response: { status: 403 } }, null, 0), false);
    assert.equal(
        shouldReloadAccess({ config: { url: '/tickets' }, response: { status: 403, data: { message: 'password_expired' } } }, null, 0),
        false,
    );
    for (const status of [401, 404, 419, 422, 500]) {
        assert.equal(shouldReloadAccess({ config: { url: '/tickets' }, response: { status } }, null, 0), false);
    }
    assert.equal(shouldReloadAccess(dropped, null, 0), false);
    assert.equal(shouldReloadAccess(null, null, 0), false);
});
