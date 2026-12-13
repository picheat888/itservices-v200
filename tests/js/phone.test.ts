// The phone formats the forms accept match App\Support\PhoneNumber, and every phone box checks them the same way.
// The lists mirror tests/Unit/Support/PhoneNumberTest.php.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PHONE_PATTERN, cleanPhone, isPhoneRefused, isValidPhone } from '../../resources/js/shared/lib/phone.ts';

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const ch = (codePoint: number) => String.fromCodePoint(codePoint);

/** The code-point ranges of a PHP character class written as \x{...} escapes, e.g. PhoneNumber::SPACES. */
function codePointRanges(phpClass: string): Array<[number, number]> {
    const ranges: Array<[number, number]> = [];
    let start: number | null = null;
    for (const [, hex, dash] of phpClass.matchAll(/x\{([0-9A-Fa-f]+)\}(-?)/g)) {
        const codePoint = parseInt(hex, 16);
        if (start !== null) {
            ranges.push([start, codePoint]);
            start = null;
        } else if (dash) {
            start = codePoint;
        } else {
            ranges.push([codePoint, codePoint]);
        }
    }
    return ranges;
}
const inRanges = (ranges: Array<[number, number]>, codePoint: number) => ranges.some(([from, to]) => codePoint >= from && codePoint <= to);
const phpConstant = (php: string, name: string) => php.match(new RegExp(`const ${name} = '([^']+)';`))?.[1] ?? '';

const ACCEPTED = [
    '081-234-5678',
    '081 234 5678',
    '0812345678',
    '02-123-4567',
    '021234567',
    '+66 81 234 5678',
    '+6621234567',
    'ต่อ 1305',
    'ต่อ1305',
    'ext. 1305',
    'EXT 1305',
    '1305',
    '123',
    '0123',
    'ต่อ 123',
    '02-123-4567 ต่อ 1305',
    '02-123-4567ต่อ1305',
    '+66 2 123 4567 ext. 123',
];

const REFUSED = [
    '12',
    '12345',
    'ต่อ 12',
    'ต่อ 12345',
    '02-123-4567 1305',
    '13 05',
    'ต่อ',
    '81-234-5678',
    '02-123-45',
    '081-234-56789',
    'โทร 02-123-4567',
    '+66',
    'ต่อ 1',
    'ต่อ 1234567',
    '081--234-5678',
    '081.234.5678',
    '+1 (555) 123-4567',
    '๐๘๑-๒๓๔-๕๖๗๘',
    'n/a',
];

test('the form pattern is built from the same parts as the server pattern', () => {
    const php = read('app/Support/PhoneNumber.php');
    const part = (name: string) => php.match(new RegExp(`private const ${name} = '(.+)';`))?.[1];
    const [thai, international, extension, word] = [part('THAI'), part('INTERNATIONAL'), part('EXTENSION'), part('EXTENSION_WORD')];
    assert.ok(thai && international && extension && word);
    assert.equal(PHONE_PATTERN.source, `^(?:(?:${thai}|${international})(?: *${word}${extension})?|(?:${word})?${extension})$`);
    assert.ok(
        php.includes(
            "public const PATTERN = '/^(?:(?:'.self::THAI.'|'.self::INTERNATIONAL.')(?: *'.self::EXTENSION_WORD.self::EXTENSION.')?|(?:'.self::EXTENSION_WORD.')?'.self::EXTENSION.')$/iuD';",
        ),
    );
});

test('a Thai number, an international number, an extension, or a number with an extension passes', () => {
    for (const phone of ACCEPTED) assert.equal(isValidPhone(phone), true, phone);
});

test('anything else is refused', () => {
    for (const phone of REFUSED) assert.equal(isValidPhone(phone), false, phone);
});

test('spaces around the phone are trimmed, as the server does on save', () => {
    assert.equal(isValidPhone('  081-234-5678 \n'), true);
});

test('cleaning drops, spaces and dashes the same characters as the server, over every code point', () => {
    const php = read('app/Support/PhoneNumber.php');
    const [invisible, spaces, dashes] = ['INVISIBLE', 'SPACES', 'DASHES'].map((name) => codePointRanges(phpConstant(php, name)));
    assert.ok(invisible.length > 10 && spaces.length > 5 && dashes.length > 3, 'PhoneNumber character classes not found');
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
        if (codePoint >= 0xd800 && codePoint <= 0xdfff) continue;
        const c = ch(codePoint);
        const expected = inRanges(invisible, codePoint) ? '' : inRanges(spaces, codePoint) ? ' ' : inRanges(dashes, codePoint) ? '-' : c;
        if (cleanPhone(`1${c}2`) !== `1${expected}2`) assert.fail(`U+${codePoint.toString(16).toUpperCase()} is cleaned differently`);
    }
});

test("the unseen characters cover Laravel's Str::INVISIBLE_CHARACTERS, so nothing TrimStrings would drop at an end survives inside", () => {
    const php = read('app/Support/PhoneNumber.php');
    const laravel = read('vendor/laravel/framework/src/Illuminate/Support/Str.php');
    const covered = [
        ...codePointRanges(phpConstant(php, 'INVISIBLE')),
        ...codePointRanges(phpConstant(php, 'SPACES')),
        [0x20, 0x20] as [number, number],
    ];
    const listed = codePointRanges(phpConstant(laravel, 'INVISIBLE_CHARACTERS'));
    assert.ok(listed.length > 40, 'Str::INVISIBLE_CHARACTERS not found');
    for (const [codePoint] of listed) assert.ok(inRanges(covered, codePoint), `U+${codePoint.toString(16).toUpperCase()} is not cleaned`);
});

test('a number copied with unseen characters, other spaces or look-alike dashes passes, as on the server', () => {
    const copied = [
        `${ch(0x202a)}+66 81 234 5678${ch(0x202c)}`,
        `0812345678${ch(0x200e)}`,
        `081-${ch(0x200b)}234-5678`,
        `081${ch(0xa0)}234${ch(0xa0)}5678`,
        `02${ch(0x2013)}123${ch(0x2013)}4567`,
        `081${ch(0x2011)}234${ch(0x2011)}5678`,
        `081-234-5678${ch(10)}`,
        '081  234 5678',
    ];
    for (const phone of copied) assert.equal(isValidPhone(phone), true, JSON.stringify(phone));
    assert.equal(cleanPhone(`${ch(0x202a)}+66 81 234 5678${ch(0x202c)}`), '+66 81 234 5678');
    assert.equal(cleanPhone('02-123-4567 ต่อ 1305'), '02-123-4567 ต่อ 1305');
    assert.equal(isValidPhone(`0812345678${ch(10)}0898765432`), false);
    assert.equal(cleanPhone(`${ch(0x202a)}${ch(0x202c)}`), '');
});

test('a blank box and the stored phone saved back unchanged show no error', () => {
    assert.equal(isPhoneRefused(`${ch(0x200b)}${ch(0xa0)}`), false);
    assert.equal(isPhoneRefused('12345', `${ch(0x202a)}12345${ch(0x202c)}`), false);
    assert.equal(isPhoneRefused(`${ch(0x202a)}12345${ch(0x202c)}`, '12345'), false);
    assert.equal(isPhoneRefused(''), false);
    assert.equal(isPhoneRefused('   '), false);
    assert.equal(isPhoneRefused('12345', '12345'), false);
    assert.equal(isPhoneRefused(' 12345 ', '12345'), false);
    assert.equal(isPhoneRefused('12346', '12345'), true);
    assert.equal(isPhoneRefused('12345'), true);
    assert.equal(isPhoneRefused('1305'), false);
    assert.equal(isPhoneRefused('ต่อ 1305'), false);
});

test('every phone box checks with isPhoneRefused, the edit forms against the stored phone', () => {
    const boxes: Record<string, string> = {
        'resources/js/modules/employee/components/add-employee-drawer.tsx': 'isPhoneRefused(form.phone)',
        'resources/js/modules/employee/components/edit-employee-dialog.tsx': 'isPhoneRefused(form.phone, base.phone)',
        'resources/js/modules/ticket/components/create-ticket-drawer.tsx': 'isPhoneRefused(phone)',
        'resources/js/modules/ticket/components/edit-ticket-drawer.tsx': 'isPhoneRefused(phone, base.phone)',
        'resources/js/modules/profile/components/profile-drawer.tsx': 'isPhoneRefused(phone, base.phone)',
    };
    for (const [file, call] of Object.entries(boxes)) {
        const source = read(file);
        assert.ok(source.includes(call), `${file} uses ${call}`);
        assert.doesNotMatch(source, /replace\(\/\\D\/g, ''\)\.length < 3/, `${file} still counts digits`);
    }
});

test('a callback phone of only unseen characters counts as blank, as the server makes it', () => {
    for (const file of ['create-ticket-drawer.tsx', 'edit-ticket-drawer.tsx']) {
        const source = read(`resources/js/modules/ticket/components/${file}`);
        assert.ok(source.includes("if (!cleanPhone(phone)) e.phone = t('ticket_err_phone');"), file);
    }
});
