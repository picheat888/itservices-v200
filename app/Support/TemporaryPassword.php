<?php

// Random temporary passwords for new or reset login accounts; the user must change them at first sign-in.

namespace App\Support;

final class TemporaryPassword
{
    private const LOWER = 'abcdefghijkmnopqrstuvwxyz';

    private const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

    private const DIGITS = '23456789';

    private const SYMBOLS = '!@#$%&*?';

    /**
     * A password with lower case, upper case, a digit and a symbol, without look-alike characters (0 O 1 l I).
     * The first character is always a letter or digit so a CSV opened in Excel never reads it as a formula.
     */
    public static function generate(int $length = 14): string
    {
        $all = self::LOWER.self::UPPER.self::DIGITS.self::SYMBOLS;

        $rest = [self::pick(self::LOWER), self::pick(self::UPPER), self::pick(self::DIGITS), self::pick(self::SYMBOLS)];
        while (count($rest) < $length - 1) {
            $rest[] = self::pick($all);
        }

        return self::pick(self::LOWER.self::UPPER.self::DIGITS).implode('', self::shuffled($rest));
    }

    private static function pick(string $pool): string
    {
        return $pool[random_int(0, strlen($pool) - 1)];
    }

    /**
     * Fisher–Yates with random_int, so the order is as unpredictable as the characters.
     *
     * @param  list<string>  $chars
     * @return list<string>
     */
    private static function shuffled(array $chars): array
    {
        for ($i = count($chars) - 1; $i > 0; $i--) {
            $j = random_int(0, $i);
            [$chars[$i], $chars[$j]] = [$chars[$j], $chars[$i]];
        }

        return $chars;
    }
}
