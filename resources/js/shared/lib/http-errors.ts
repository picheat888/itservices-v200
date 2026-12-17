// Reads failed API calls for the app-wide handlers: which failures are worth retrying, which error screen outranks another,
// and which server failures a form already showed inline. No imports, so node tests load it as is.

interface FailureShape {
    code?: string;
    config?: { method?: string; url?: string; quietServerError?: boolean };
    response?: { status?: number; headers?: Record<string, unknown>; data?: { message?: unknown } };
}

export type AppErrorKind = 'server' | 'network' | 'rate-limit' | 'busy' | 'maintenance';

export function httpStatus(error: unknown): number | undefined {
    return (error as FailureShape | null)?.response?.status;
}

/** A record is missing when it never loaded or the server answers 404; a failed refresh of a record on screen is not. */
export function isRecordMissing(error: unknown, hasData: boolean): boolean {
    return error != null && (!hasData || httpStatus(error) === 404);
}

export function requestIdOf(error: unknown): string | null {
    const id = (error as FailureShape | null)?.response?.headers?.['x-request-id'];
    return typeof id === 'string' && id !== '' ? id : null;
}

/** Seconds from a Retry-After header, or null when it is missing or not a positive number. */
export function retryAfterOf(error: unknown): number | null {
    const seconds = Number((error as FailureShape | null)?.response?.headers?.['retry-after']);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

export function isServerFailure(error: unknown): boolean {
    const status = httpStatus(error);
    return status !== undefined && status >= 500;
}

/** Lost in transit (no response at all), not cancelled by the app. */
export function isNetworkFailure(error: unknown): boolean {
    const failure = error as FailureShape | null;
    return !!failure && typeof failure === 'object' && 'config' in failure && !failure.response && failure.code !== 'ERR_CANCELED';
}

/** A query asks again only when another try can answer differently: a 5xx (not a 503, which asks to wait) or a dropped connection, at most twice. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
    return failureCount < 2 && ((isServerFailure(error) && httpStatus(error) !== 503) || isNetworkFailure(error));
}

/** A 503 is a full or unreachable database when the server says server_busy (App\Support\DatabaseBusy), else maintenance. */
export function serviceUnavailableKind(error: unknown): 'busy' | 'maintenance' {
    return (error as FailureShape | null)?.response?.data?.message === 'server_busy' ? 'busy' : 'maintenance';
}

export function isQuietServerError(error: unknown): boolean {
    return !!(error as FailureShape | null)?.config?.quietServerError;
}

/** A read that failed after its retries takes over the screen: a 5xx (not 503) with nothing shown and no quiet mark on the call or the query. */
export function queryFailureTakesScreen(error: unknown, hasData: boolean, quiet: boolean): boolean {
    return !hasData && !quiet && isServerFailure(error) && !isQuietServerError(error) && httpStatus(error) !== 503;
}

/** The sign-in form, its device-limit dialog and the password form word their own throttle wait, so a 429 there raises no toast or wait screen. */
export function showsOwnThrottle(url: string | undefined): boolean {
    return !!url && (url.endsWith('/login') || url.includes('/login/devices/') || url === '/password');
}

/** After a 403 password_expired: true while this tab still thinks the password is fine, so /me must load again to open the wall. */
export function passwordNewlyOwed(me: { password_expired?: boolean; must_change_password?: boolean } | null | undefined): boolean {
    return !!me && !me.password_expired && !me.must_change_password;
}

/** Shortest wait between two /me reloads asked for by a 403, so a poll that keeps failing does not reload /me every round. */
export const ACCESS_RELOAD_GAP_MS = 30_000;

/**
 * After a 403: an administrator may have changed this account's permissions or role since /me loaded, so /me loads
 * again and menus, buttons and page guards follow what the server now enforces. A record-level refusal reloads too;
 * /me then comes back unchanged and nothing on screen moves. Never for a 403 from /me itself (it would loop), never
 * for password_expired (that branch reloads on its own), and not again within ACCESS_RELOAD_GAP_MS of the last reload.
 */
export function shouldReloadAccess(error: unknown, lastReloadAt: number | null, now: number): boolean {
    const failure = error as FailureShape | null;
    if (failure?.response?.status !== 403 || failure.response.data?.message === 'password_expired') return false;
    if (failure.config?.url?.split('?')[0] === '/me') return false;
    return lastReloadAt === null || now - lastReloadAt >= ACCESS_RELOAD_GAP_MS;
}

export function isReadRequest(error: unknown): boolean {
    return ((error as FailureShape | null)?.config?.method ?? 'get').toLowerCase() === 'get';
}

const RANK: Record<AppErrorKind, number> = { 'rate-limit': 1, network: 2, server: 3, busy: 4, maintenance: 5 };

/** A later error replaces the one on screen only when it is more serious, so the first 5xx keeps its reference. */
export function outranks(next: AppErrorKind, current: AppErrorKind | null): boolean {
    return current === null || RANK[next] > RANK[current];
}

/** A server error the reader closed stays quiet on that same page; every other kind, and any other page, follows `outranks`. */
export function shouldShowAppError(next: AppErrorKind, current: AppErrorKind | null, quietPath: string | null, path: string): boolean {
    if (next === 'server' && quietPath === path) return false;
    return outranks(next, current);
}

/** Moving to another page re-arms the server dialog; staying on the quiet page keeps it quiet. */
export function quietPathAfterMove(quietPath: string | null, path: string): string | null {
    return quietPath === path ? quietPath : null;
}

const shownInline = new WeakSet<object>();

/** A form put this failure in its own error banner, so no toast repeats it. */
export function markShownInline(error: unknown): void {
    if (error && typeof error === 'object') shownInline.add(error);
}

export function wasShownInline(error: unknown): boolean {
    return !!error && typeof error === 'object' && shownInline.has(error);
}

/** A form's banner text: its own words for a 5xx (no toast repeats it), else the server's message, else the same words. */
export function formFailureText(error: unknown, fallback: string): string {
    if (isServerFailure(error)) {
        markShownInline(error);
        return fallback;
    }
    const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
    return typeof message === 'string' && message !== '' ? message : fallback;
}
