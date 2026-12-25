<?php

// Orders a list by the column the reader picked in the table header (?sort=<key>_asc|desc).

namespace App\Support;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;

class ListSort
{
    /**
     * Orders by the chosen column, empty values last both ways; false (nothing added) when the key is not one of $columns.
     *
     * @param  array<string, string>  $columns  sort key => SQL written in code, never from the request
     */
    public static function apply(Builder $query, mixed $input, array $columns): bool
    {
        if (! is_string($input) || preg_match('/^(\w+)_(asc|desc)$/D', $input, $parts) !== 1) {
            return false;
        }
        [, $key, $direction] = $parts;
        if (! isset($columns[$key])) {
            return false;
        }
        $query->orderByRaw("({$columns[$key]}) IS NULL")->orderByRaw("{$columns[$key]} {$direction}");

        return true;
    }

    /** A text column: blank counts as empty, and Thai words sort by consonant ("เกม" under ก), which the default collation does not do. */
    public static function text(string $sql): string
    {
        return "NULLIF({$sql}, '')".(self::isSqlite() ? '' : ' COLLATE utf8mb4_thai_520_w2');
    }

    /** An IP address by its number, so 9.x comes before 10.x. */
    public static function ip(string $column): string
    {
        return self::isSqlite() ? $column : "INET6_ATON({$column})";
    }

    /** The name a master row shows in the reader's language: Thai when there is one, else the main name. */
    public static function localName(string $table): string
    {
        return App::isLocale('th') ? "COALESCE(NULLIF({$table}.name_th, ''), {$table}.name)" : "{$table}.name";
    }

    /** The name a person shows in the reader's language: the linked employee's Thai name, else the stored name. */
    public static function personName(string $storedName, string $userIdColumn): string
    {
        if (! App::isLocale('th')) {
            return $storedName;
        }
        $thaiName = self::joined('employees.first_name_th', 'employees.last_name_th');

        return "COALESCE((SELECT NULLIF({$thaiName}, '') FROM users JOIN employees ON employees.id = users.employee_id WHERE users.id = {$userIdColumn}), {$storedName})";
    }

    /** The name an employees row shows in the reader's language: Thai when there is one, else English. */
    public static function employeeName(): string
    {
        $english = self::joined('employees.first_name', 'employees.last_name');
        $thai = self::joined('employees.first_name_th', 'employees.last_name_th');

        return App::isLocale('th') ? "COALESCE(NULLIF({$thai}, ''), {$english})" : $english;
    }

    /** Two text columns read as one, with a space between; an empty one is left out. */
    public static function joined(string $first, string $second): string
    {
        $first = "COALESCE({$first}, '')";
        $second = "COALESCE({$second}, '')";

        return self::isSqlite() ? "TRIM({$first} || ' ' || {$second})" : "TRIM(CONCAT({$first}, ' ', {$second}))";
    }

    /** The place of a stored code in a fixed order, e.g. a status by its workflow. @param  list<string>  $codes */
    public static function rank(string $column, array $codes): string
    {
        $cases = array_map(fn (string $code, int $place) => "WHEN '{$code}' THEN {$place}", $codes, array_keys($codes));

        return "CASE {$column} ".implode(' ', $cases).' END';
    }

    private static function isSqlite(): bool
    {
        return DB::connection()->getDriverName() === 'sqlite';
    }
}
