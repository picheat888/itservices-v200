// Settings → Security: an (i) beside "Password expiration" says how many days ahead sign-ins warn, with the count from the server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { notification as enNotification } from '../../resources/js/lang/en/notification.ts';
import { settings as en } from '../../resources/js/lang/en/settings.ts';
import { notification as thNotification } from '../../resources/js/lang/th/notification.ts';
import { settings as th } from '../../resources/js/lang/th/settings.ts';
import { bellOverride, passwordDaysLeft } from '../../resources/js/modules/notification/lib/bell-wording.ts';

const root = join(import.meta.dirname, '../..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

test('the expiry row shows the note only while the policy is on, never counting more days than the policy has', () => {
    const page = read('resources/js/modules/settings/pages/index.tsx');
    assert.match(
        page,
        /info=\{\s*form\.password_expiry_days > 0\s*\? t\('set_password_expiry_info'\)\.replace\(\s*'\{n\}',\s*String\(Math\.min\(form\.password_expiry_days, form\.password_expiry_warning_days\)\),?\s*\)\s*: undefined\s*\}/,
    );
    // The shared (i), beside the label but outside the element the Select is labelled by
    assert.match(page, /<div id=\{labelId\} className="text-sm font-semibold">\s*\{label\}\s*<\/div>\s*\{info && <InfoHint text=\{info\} \/>\}/);
});

test('the warning days are read-only: never sent back on save', () => {
    const api = read('resources/js/modules/settings/api/settingsApi.ts');
    assert.match(api, /password_expiry_warning_days: number;/);
    assert.match(api, /'session_timeout_effective_minutes' \| 'password_expiry_warning_days'/);
    const payloadOf = api.slice(api.indexOf('const securityPayloadOf'), api.indexOf('});', api.indexOf('const securityPayloadOf')));
    assert.doesNotMatch(payloadOf, /password_expiry_warning_days/);
    assert.match(read('app/Services/Settings/SecuritySettingsService.php'), /'password_expiry_warning_days' => User::PASSWORD_EXPIRY_WARNING_DAYS,/);
});

test('the note reads in both languages and carries the day count', () => {
    for (const text of [th.set_password_expiry_info, en.set_password_expiry_info]) {
        assert.ok(text.includes('{n}'));
        assert.doesNotMatch(text, / · /);
    }
    assert.match(th.set_password_expiry_info, /กระดิ่ง/);
    assert.match(en.set_password_expiry_info, /bell/);
});

test('the bell says today and tomorrow instead of 0 and 1 days', () => {
    const text = read('resources/js/modules/notification/lib/notification-text.ts');
    assert.match(
        text,
        /days === 0 \? 'notif_password_expiring_today' : days === 1 \? 'notif_password_expiring_tomorrow' : 'notif_password_expiring'/,
    );
    assert.equal(
        enNotification.notif_password_expiring_today,
        'Your password expires today. Change it now, or you will be asked to set a new one when you sign in.',
    );
    assert.equal(
        enNotification.notif_password_expiring_tomorrow,
        'Your password expires tomorrow. Change it before then, or you will be asked to set a new one when you sign in.',
    );
    assert.equal(
        thNotification.notif_password_expiring_today,
        'รหัสผ่านจะหมดอายุวันนี้ เปลี่ยนรหัสผ่านตอนนี้เลย ถ้าหมดอายุแล้ว ระบบจะให้ตั้งรหัสใหม่ตอนเข้าสู่ระบบ',
    );
    assert.equal(
        thNotification.notif_password_expiring_tomorrow,
        'รหัสผ่านจะหมดอายุพรุ่งนี้ เปลี่ยนรหัสผ่านก่อนหมดอายุ ถ้าหมดอายุแล้ว ระบบจะให้ตั้งรหัสใหม่ตอนเข้าสู่ระบบ',
    );
});

const bundledTh = (key: string) => (thNotification as Record<string, string>)[key] ?? key;
const bundledEn = (key: string) => (enNotification as Record<string, string>)[key] ?? key;

test("an administrator's wording of the password bell covers its today and tomorrow lines, in that language only", () => {
    const overrides = { notif_password_expiring: { th: 'รหัสผ่านเหลือ {days} วัน' }, notif_sla_holidays_missing: { en: 'Holidays!' } };
    assert.equal(bellOverride(overrides, 'notif_password_expiring_today', 'th', bundledTh), 'รหัสผ่านเหลือ {days} วัน');
    assert.equal(bellOverride(overrides, 'notif_password_expiring_tomorrow', 'th', bundledTh), 'รหัสผ่านเหลือ {days} วัน');
    assert.equal(bellOverride(overrides, 'notif_password_expiring_today', 'en', bundledEn), undefined);
    assert.equal(bellOverride(overrides, 'notif_password_expiring', 'th', bundledTh), 'รหัสผ่านเหลือ {days} วัน');
    // The January holiday line says something else, so it keeps its own wording
    assert.equal(bellOverride(overrides, 'notif_sla_holidays_started', 'en', bundledEn), undefined);
    assert.equal(
        bellOverride(
            { notif_password_expiring_today: { en: 'Own' }, notif_password_expiring: { en: 'Base' } },
            'notif_password_expiring_today',
            'en',
            bundledEn,
        ),
        'Own',
    );
    assert.equal(bellOverride(undefined, 'notif_password_expiring_today', 'en', bundledEn), undefined);
});

test('a stored row still holding the standard wording leaves the today and tomorrow lines as bundled', () => {
    // The seeder stores every bell with its standard wording, so a row alone does not mean anybody reworded it
    const seeded = { notif_password_expiring: { en: enNotification.notif_password_expiring, th: thNotification.notif_password_expiring } };
    for (const key of ['notif_password_expiring_today', 'notif_password_expiring_tomorrow']) {
        assert.equal(bellOverride(seeded, key, 'en', bundledEn), undefined, key);
        assert.equal(bellOverride(seeded, key, 'th', bundledTh), undefined, key);
    }
    // Reworded in Thai only: the English lines stay bundled
    const thaiOnly = { notif_password_expiring: { en: enNotification.notif_password_expiring, th: 'รหัสผ่านเหลือ {days} วัน' } };
    assert.equal(bellOverride(thaiOnly, 'notif_password_expiring_today', 'en', bundledEn), undefined);
    assert.equal(bellOverride(thaiOnly, 'notif_password_expiring_today', 'th', bundledTh), 'รหัสผ่านเหลือ {days} วัน');
});

test('the tray and the service worker both look up wording through bellOverride', () => {
    assert.match(
        read('resources/js/modules/notification/hooks/use-notifications.ts'),
        /useCallback\(\(key: string\) => bellOverride\(overrides, key, lang, t\) \?\? t\(key\), \[overrides, lang, t\]\)/,
    );
    assert.match(
        read('resources/js/sw/sw.ts'),
        /const t: Translate = \(key\) => bellOverride\(wording, key, lang, \(base\) => translate\(lang, base\)\) \?\? translate\(lang, key\);/,
    );
});

test('the bell counts the days left on the day it is read, not the day it was sent', () => {
    const sentAt = new Date(2026, 11, 3, 23, 30).toISOString();
    const on = (d: number, h = 9) => new Date(2026, 11, d, h);
    assert.equal(passwordDaysLeft(1, sentAt, on(3, 23)), 1);
    // Past midnight is the next day
    assert.equal(passwordDaysLeft(1, sentAt, on(4, 0)), 0);
    assert.equal(passwordDaysLeft(5, sentAt, on(6)), 2);
    assert.equal(passwordDaysLeft(1, sentAt, on(9)), 0);
    // No send time (a fresh push): the count as sent
    assert.equal(passwordDaysLeft(3, undefined, on(9)), 3);
    assert.equal(passwordDaysLeft(3, 'not a date', on(9)), 3);
    assert.match(
        read('resources/js/modules/notification/lib/notification-text.ts'),
        /const days = passwordDaysLeft\(n\.data\.days_remaining \?\? 0, n\.created_at_iso\);/,
    );
});

test('the notification settings name the same warning days as the code, counting the last day itself', () => {
    const days = read('app/Models/User.php').match(/PASSWORD_EXPIRY_WARNING_DAYS = (\d+);/)![1];
    // Sign-in warns while the days left are at most the constant
    assert.match(read('app/Services/Auth/SignInService.php'), /\$remaining > User::PASSWORD_EXPIRY_WARNING_DAYS\)/);
    assert.ok(enNotification.notification_when_password_expiring.includes(`${days} days or fewer`));
    assert.ok(thNotification.notification_when_password_expiring.includes(`${days} วันหรือน้อยกว่า`));
    assert.match(read('app/Support/NotificationCatalogue.php'), new RegExp(`'trigger' => 'Signing in with ${days} days or fewer left`));
});

test('saving a new password refreshes the tray, so the cleared expiry bell leaves at once', () => {
    const form = read('resources/js/modules/auth/components/password-form.tsx');
    const onSuccess = form.slice(form.indexOf('const change = useMutation'), form.indexOf('const edit ='));
    assert.match(onSuccess, /void qc\.invalidateQueries\(\{ queryKey: \['notifications'\] \}\);/);
});

test("a new expiry period or a switched-off bell refreshes the saving admin's tray, so the withdrawn bell leaves at once", () => {
    const page = read('resources/js/modules/settings/pages/index.tsx');
    const securitySave = page.slice(page.indexOf('settingsApi.updateSecurity(payload)'), page.indexOf('const setVal ='));
    assert.match(securitySave, /void qc\.invalidateQueries\(\{ queryKey: \['notifications'\] \}\);/);

    const hooks = read('resources/js/modules/notification/hooks/use-notifications.ts');
    const invalidate = hooks.slice(hooks.indexOf('const invalidate = () =>'), hooks.indexOf('return {', hooks.indexOf('const invalidate = () =>')));
    assert.match(invalidate, /qc\.invalidateQueries\(\{ queryKey: KEY \}\)/);
});
