// Which administrator wording a bell line uses, and the password bell's day count on the day it is read.
// Pure, with no runtime imports, so the tray, the service worker and node tests share it.
import type { Lang } from '@/lang/types';

/** Administrator wording per bell key and language, as the tray and the service worker hold it. */
export type BellOverrides = Record<string, { en?: string; th?: string }>;

/** The today / tomorrow lines reword notif_password_expiring, so an administrator's wording of that bell covers them too. */
const REWORDING_OF: Record<string, string> = {
    notif_password_expiring_today: 'notif_password_expiring',
    notif_password_expiring_tomorrow: 'notif_password_expiring',
};

/**
 * The administrator's wording for a key in one language, or undefined when the bundled text applies.
 * A today / tomorrow line takes its bell's stored wording only once it differs from `bundled` (the
 * bundled text in the same language): every bell has a stored row, and an untouched one holds the standard text.
 */
export function bellOverride(overrides: BellOverrides | undefined, key: string, lang: Lang, bundled: (key: string) => string): string | undefined {
    const own = overrides?.[key]?.[lang];
    if (own !== undefined) return own;

    const base = REWORDING_OF[key];
    const stored = base ? overrides?.[base]?.[lang] : undefined;

    return stored !== undefined && stored !== bundled(base) ? stored : undefined;
}

/**
 * Days left on the password today: the count sent at sign-in less the calendar days since, never below 0.
 * A bell with no readable send time (a push that just arrived) keeps the count it was sent with.
 */
export function passwordDaysLeft(daysAtSend: number, sentAt: string | undefined, now: Date = new Date()): number {
    const sent = sentAt ? new Date(sentAt) : null;
    if (!sent || Number.isNaN(sent.getTime())) return Math.max(0, daysAtSend);

    const dayOf = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const elapsed = Math.max(0, Math.round((dayOf(now) - dayOf(sent)) / 86_400_000));

    return Math.max(0, daysAtSend - elapsed);
}
