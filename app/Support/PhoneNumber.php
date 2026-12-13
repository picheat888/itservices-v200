<?php

// The phone formats the app accepts: an employee's phone (form, profile, import) and a ticket's callback phone.

namespace App\Support;

final class PhoneNumber
{
    /** A Thai number: 0 and 8–9 more digits, e.g. 02-123-4567 or 081-234-5678. */
    private const THAI = '0(?:[ -]?[0-9]){8,9}';

    /** An international number: + and 8–15 digits, e.g. +66 81 234 5678. */
    private const INTERNATIONAL = '\+[0-9](?:[ -]?[0-9]){7,14}';

    /** An internal extension: 3–4 digits, e.g. 1305. */
    private const EXTENSION = '[0-9]{3,4}';

    /** The word before an extension: ต่อ, ext or ext. */
    private const EXTENSION_WORD = '(?:ต่อ|ext\.?) *';

    /**
     * A Thai or international number, optionally followed by the word and an extension
     * (02-123-4567 ต่อ 1305), or an extension alone, with or without the word (1305, ต่อ 1305).
     * Digits may be grouped with single spaces or hyphens. Mirrored in resources/js/shared/lib/phone.ts.
     */
    public const PATTERN = '/^(?:(?:'.self::THAI.'|'.self::INTERNATIONAL.')(?: *'.self::EXTENSION_WORD.self::EXTENSION.')?|(?:'.self::EXTENSION_WORD.')?'.self::EXTENSION.')$/iuD';

    /**
     * Characters a copied number brings along unseen: soft hyphen, zero-width characters, direction
     * marks and isolates (Outlook and Teams wrap numbers in them), BOM, fillers and tags. Covers the
     * non-space part of Str::INVISIBLE_CHARACTERS.
     */
    private const INVISIBLE = '\x{00AD}\x{034F}\x{061C}\x{115F}\x{1160}\x{17B4}\x{17B5}\x{180E}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{206F}\x{2800}\x{3164}\x{FEFF}\x{FFA0}\x{1D159}\x{1D173}-\x{1D17A}\x{E0000}-\x{E007F}';

    /** Spaces other than the plain one: tabs, line breaks, no-break and typographic spaces. */
    private const SPACES = '\x{0009}-\x{000D}\x{0085}\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}';

    /** Dashes that look like a hyphen: Word's en dash, Outlook's non-breaking hyphen, minus and the like. */
    private const DASHES = '\x{2010}-\x{2015}\x{2212}\x{FE58}\x{FE63}\x{FF0D}';

    /**
     * A phone as it looks on screen: unseen characters dropped, other spaces and dashes made plain,
     * runs of spaces made one, ends trimmed. Null when nothing is left.
     */
    public static function clean(?string $phone): ?string
    {
        if ($phone === null) {
            return null;
        }

        $phone = preg_replace('/['.self::INVISIBLE.']/u', '', $phone) ?? $phone;
        $phone = preg_replace('/['.self::SPACES.']/u', ' ', $phone) ?? $phone;
        $phone = preg_replace('/['.self::DASHES.']/u', '-', $phone) ?? $phone;
        $phone = trim(preg_replace('/ {2,}/', ' ', $phone) ?? $phone, ' ');

        return $phone === '' ? null : $phone;
    }

    /** Whether a phone, once cleaned, is in one of the accepted formats. */
    public static function isValid(string $phone): bool
    {
        return preg_match(self::PATTERN, self::clean($phone) ?? '') === 1;
    }

    /**
     * The format rule for a phone field whose input is already cleaned. The stored phone sent back
     * looking the same skips it, so a record saved before the rule existed stays editable.
     *
     * @return list<string>
     */
    public static function formatRules(?string $stored, mixed $sent): array
    {
        if ($stored !== null && self::clean($stored) === $sent) {
            return [];
        }

        return ['regex:'.self::PATTERN];
    }

    /** The cleaned phone to merge into a request before validation; other input is left for the rules. */
    public static function cleanInput(mixed $phone): mixed
    {
        return is_string($phone) ? self::clean($phone) : $phone;
    }
}
