// Phone formats for the employee forms, the profile and a ticket's callback phone, mirrored from App\Support\PhoneNumber.
const THAI = '0(?:[ -]?[0-9]){8,9}';
const INTERNATIONAL = '\\+[0-9](?:[ -]?[0-9]){7,14}';
const EXTENSION = '[0-9]{3,4}';
const EXTENSION_WORD = '(?:ต่อ|ext\\.?) *';

/** A Thai or international number, optionally followed by the word and an extension, or an extension alone, with or without the word. */
export const PHONE_PATTERN = new RegExp(
    `^(?:(?:${THAI}|${INTERNATIONAL})(?: *${EXTENSION_WORD}${EXTENSION})?|(?:${EXTENSION_WORD})?${EXTENSION})$`,
    'i',
);

/**
 * Characters a copied number brings along unseen (PhoneNumber::INVISIBLE). The combining marks sit
 * outside the brackets, where lint allows them.
 */
const INVISIBLE = new RegExp(
    '[\\u00AD\\u061C\\u115F\\u1160\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u2800\\u3164\\uFEFF\\uFFA0' +
        '\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E007F}]|\\u034F|\\u17B4|\\u17B5|\\u{1D159}',
    'gu',
);

/** Spaces other than the plain one (PhoneNumber::SPACES). */
const SPACES = /[\t-\r\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/gu;

/** Dashes that look like a hyphen (PhoneNumber::DASHES). */
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/gu;

/** A phone as it looks on screen, cleaned the way the server cleans it before checking and saving. */
export function cleanPhone(phone: string): string {
    return phone.replace(INVISIBLE, '').replace(SPACES, ' ').replace(DASHES, '-').replace(/ {2,}/g, ' ').replace(/^ | $/g, '');
}

/** Whether a phone, once cleaned, is in one of the accepted formats. */
export function isValidPhone(phone: string): boolean {
    return PHONE_PATTERN.test(cleanPhone(phone));
}

/**
 * Whether a phone box should show its format error. Blank passes (a required box checks that itself),
 * and so does the stored phone saved back looking the same, as on the server.
 */
export function isPhoneRefused(phone: string, stored?: string | null): boolean {
    const cleaned = cleanPhone(phone);
    if (cleaned === '' || cleaned === cleanPhone(stored ?? '')) return false;
    return !PHONE_PATTERN.test(cleaned);
}
