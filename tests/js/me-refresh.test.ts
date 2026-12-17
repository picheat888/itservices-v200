// The signed-in account reloads /me every 30 seconds, so a permission change shows without a page reload.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ME_REFRESH_MS, meRefreshEvery } from '../../resources/js/modules/auth/lib/me-refresh.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');
const auth = read('modules/auth/hooks/use-auth.ts');
const between = (source: string, from: string, to: string) =>
    source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from) + from.length));
const useAuthBody = between(auth, 'export function useAuth()', 'export function');
const refreshBody = between(auth, 'export function useMeRefresh(', 'export function');

test('a signed-in account reloads /me every 30 seconds; signed out or still loading never polls', () => {
    assert.equal(ME_REFRESH_MS, 30_000);
    assert.equal(meRefreshEvery({ id: 1 }), 30_000);
    assert.equal(meRefreshEvery(null), false);
    assert.equal(meRefreshEvery(undefined), false);
});

test('one observer holds the timer: useMeRefresh polls, useAuth keeps its own settings', () => {
    assert.match(refreshBody, /queryKey: ME_KEY,\s*queryFn: fetchMe,\s*enabled,/);
    assert.match(refreshBody, /refetchInterval: \(q\) => meRefreshEvery\(q\.state\.data\),/);
    // Fresh for as long as one round, so mounting the shell right after the first /me does not ask again
    assert.match(refreshBody, /staleTime: ME_REFRESH_MS,/);
    assert.match(useAuthBody, /queryKey: ME_KEY,\s*queryFn: fetchMe,\s*staleTime: 5 \* 60 \* 1000,/);
    assert.doesNotMatch(useAuthBody, /refetchInterval/);
});

test('a hidden tab does not poll, and coming back to the tab is left to the account-switch check', () => {
    assert.doesNotMatch(auth, /refetchIntervalInBackground/);
    assert.doesNotMatch(auth, /refetchOnWindowFocus/);
});

test('the signed-in shell mounts the timer once, off while another account holds the session', () => {
    const shell = read('app/layout/app-shell.tsx');
    assert.match(shell, /const switchedTo = useAccountSync\(user\);\s*useMeRefresh\(!switchedTo\);/);
    assert.equal(shell.split('useMeRefresh(').length - 1, 1);
});

test('a different account arriving through /me opens the account-switch block instead of quietly redrawing as it', () => {
    const sync = read('modules/auth/hooks/use-account-sync.ts');
    assert.match(
        sync,
        /if \(switchedRef\.current\) return;\s*if \(user && isOtherAccount\(shownIdRef\.current, user\.id\)\) \{\s*switchedRef\.current = true;\s*setSwitchedTo\(user\);\s*return;\s*\}\s*shownIdRef\.current = user\?\.id \?\? null;\s*\}, \[user\]\);/,
    );
    assert.doesNotMatch(sync, /if \(!switchedRef\.current\) shownIdRef\.current = user\?\.id \?\? null;/);
});
