<?php

// Which phone formats PhoneNumber accepts; tests/js/phone.test.ts checks the same lists against the form copy.

namespace Tests\Unit\Support;

use App\Support\PhoneNumber;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PhoneNumberTest extends TestCase
{
    /** @return iterable<string, array{string}> */
    public static function acceptedPhones(): iterable
    {
        yield 'thai mobile with hyphens' => ['081-234-5678'];
        yield 'thai mobile with spaces' => ['081 234 5678'];
        yield 'thai mobile run together' => ['0812345678'];
        yield 'bangkok landline' => ['02-123-4567'];
        yield 'landline run together' => ['021234567'];
        yield 'international' => ['+66 81 234 5678'];
        yield 'international run together' => ['+6621234567'];
        yield 'thai extension' => ['ต่อ 1305'];
        yield 'thai extension without a space' => ['ต่อ1305'];
        yield 'english extension' => ['ext. 1305'];
        yield 'extension in capitals without a dot' => ['EXT 1305'];
        yield 'bare four-digit extension' => ['1305'];
        yield 'bare three-digit extension' => ['123'];
        yield 'bare extension starting with zero' => ['0123'];
        yield 'three-digit extension after the word' => ['ต่อ 123'];
        yield 'landline with a thai extension' => ['02-123-4567 ต่อ 1305'];
        yield 'landline with an extension, no spaces' => ['02-123-4567ต่อ1305'];
        yield 'international with an extension' => ['+66 2 123 4567 ext. 123'];
        yield 'copied from outlook, wrapped in direction marks' => ["\u{202A}+66 81 234 5678\u{202C}"];
        yield 'copied from a chat, trailing left-to-right mark' => ["0812345678\u{200E}"];
        yield 'zero-width space inside' => ["081-\u{200B}234-5678"];
        yield 'no-break spaces between groups' => ["081\u{00A0}234\u{00A0}5678"];
        yield 'en dashes from word' => ['02–123–4567'];
        yield 'non-breaking hyphens from outlook' => ["081\u{2011}234\u{2011}5678"];
        yield 'trailing line break' => ["081-234-5678\n"];
        yield 'two spaces between groups' => ['081  234 5678'];
    }

    /** @return iterable<string, array{string}> */
    public static function refusedPhones(): iterable
    {
        yield 'two digits' => ['12'];
        yield 'five digits' => ['12345'];
        yield 'two-digit extension after the word' => ['ต่อ 12'];
        yield 'five-digit extension after the word' => ['ต่อ 12345'];
        yield 'number and extension without the word' => ['02-123-4567 1305'];
        yield 'grouped extension' => ['13 05'];
        yield 'the word alone' => ['ต่อ'];
        yield 'no leading zero' => ['81-234-5678'];
        yield 'too few digits' => ['02-123-45'];
        yield 'too many digits' => ['081-234-56789'];
        yield 'a word in front' => ['โทร 02-123-4567'];
        yield 'plus sign only' => ['+66'];
        yield 'one-digit extension' => ['ต่อ 1'];
        yield 'seven-digit extension' => ['ต่อ 1234567'];
        yield 'double hyphen' => ['081--234-5678'];
        yield 'dots' => ['081.234.5678'];
        yield 'brackets' => ['+1 (555) 123-4567'];
        yield 'thai digits' => ['๐๘๑-๒๓๔-๕๖๗๘'];
        yield 'not a number' => ['n/a'];
        yield 'two numbers pasted from a column' => ["0812345678\n0898765432"];
        yield 'only unseen characters' => ["\u{202A}\u{202C}"];
    }

    #[DataProvider('acceptedPhones')]
    public function test_accepts_the_app_formats(string $phone): void
    {
        $this->assertTrue(PhoneNumber::isValid($phone));
    }

    #[DataProvider('refusedPhones')]
    public function test_refuses_anything_else(string $phone): void
    {
        $this->assertFalse(PhoneNumber::isValid($phone));
    }

    public function test_clean_drops_unseen_characters_and_makes_spaces_and_dashes_plain(): void
    {
        $this->assertSame('+66 81 234 5678', PhoneNumber::clean("\u{202A}+66 81 234 5678\u{202C}"));
        $this->assertSame('081-234-5678', PhoneNumber::clean("\u{FEFF}081\u{2013}234\u{2212}5678\u{2069}"));
        $this->assertSame('081 234 5678', PhoneNumber::clean("\t081\u{00A0}\u{00A0}234\u{3000}5678 "));
        $this->assertSame('02-123-4567 ต่อ 1305', PhoneNumber::clean('02-123-4567 ต่อ 1305'));
        $this->assertNull(PhoneNumber::clean("\u{200B}\u{00A0}"));
        $this->assertNull(PhoneNumber::clean(null));
    }

    public function test_the_stored_phone_sent_back_unchanged_skips_the_format_rule(): void
    {
        $this->assertSame([], PhoneNumber::formatRules('12345', '12345'));
        $this->assertSame([], PhoneNumber::formatRules("\u{202A}12345\u{202C}", '12345'));
        $this->assertSame(['regex:'.PhoneNumber::PATTERN], PhoneNumber::formatRules('12345', '12346'));
        $this->assertSame(['regex:'.PhoneNumber::PATTERN], PhoneNumber::formatRules(null, '12345'));
    }
}
