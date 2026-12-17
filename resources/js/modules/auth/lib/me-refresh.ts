// How often the signed-in account reloads /me, so menus, buttons and page guards follow permission changes an administrator saves.
// Pure (no React), so node tests load it as is.

/** /me reloads this often while its tab is in view, and counts as fresh for as long, so coming back to the tab after that reloads it. */
export const ME_REFRESH_MS = 30_000;

/** Signed in: reload every ME_REFRESH_MS. Signed out or still loading: no reload, so the sign-in page does not ask for /me over and over. */
export function meRefreshEvery(user: unknown): number | false {
    return user ? ME_REFRESH_MS : false;
}
