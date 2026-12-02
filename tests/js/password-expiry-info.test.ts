// Settings → Security: an (i) beside "Password expiration" says how many days ahead sign-ins warn, with the count from the server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { notification as enNotification } from '../../resources/js/lang/en/notification.ts';
import { settings as en } from '../../resources/js/lang/en/settings.ts';
import { notification as thNotification } from '../../resources/js/lang/th/notification.ts';
import { settings as th } from '../../resources/js/lang/th/settings.ts';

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

test('the notification settings name the same warning days as the code, counting the last day itself', () => {
    const days = read('app/Models/User.php').match(/PASSWORD_EXPIRY_WARNING_DAYS = (\d+);/)![1];
    // Sign-in warns while the days left are at most the constant
    assert.match(read('app/Services/Auth/SignInService.php'), /\$remaining > User::PASSWORD_EXPIRY_WARNING_DAYS\)/);
    assert.ok(enNotification.notification_when_password_expiring.includes(`${days} days or fewer`));
    assert.ok(thNotification.notification_when_password_expiring.includes(`${days} วันหรือน้อยกว่า`));
    assert.match(read('app/Support/NotificationCatalogue.php'), new RegExp(`'trigger' => 'Signing in with ${days} days or fewer left`));
});
