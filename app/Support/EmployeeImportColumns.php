<?php

// Column catalogue of the employee import file: order, Thai headers, text and date columns, dropdown lists, limits.
// Shared by the .xlsx template, the reader and the checker so all three read the same names.

namespace App\Support;

final class EmployeeImportColumns
{
    public const DATA_SHEET = 'พนักงาน';

    public const LISTS_SHEET = 'รายการที่ใช้ได้';

    public const MAX_ROWS = 500;

    /** Login accounts one import may create: each password hash takes about 0.2 s, and the request must finish well inside the tunnel's 100 s. */
    public const MAX_ACCOUNTS = 50;

    /**
     * Columns in file order (A to M).
     *
     * @var list<array{key:string, header:string, text?:bool, date?:bool, list?:string}>
     */
    public const COLUMNS = [
        ['key' => 'employee_code', 'header' => 'รหัสพนักงาน', 'text' => true],
        ['key' => 'first_name', 'header' => 'ชื่อ (อังกฤษ)'],
        ['key' => 'last_name', 'header' => 'นามสกุล (อังกฤษ)'],
        ['key' => 'first_name_th', 'header' => 'ชื่อ (ภาษาไทย)'],
        ['key' => 'last_name_th', 'header' => 'นามสกุล (ภาษาไทย)'],
        ['key' => 'username', 'header' => 'ชื่อผู้ใช้', 'text' => true],
        ['key' => 'email', 'header' => 'อีเมล'],
        ['key' => 'phone', 'header' => 'โทรศัพท์', 'text' => true],
        ['key' => 'department', 'header' => 'แผนก', 'list' => 'departments'],
        ['key' => 'section', 'header' => 'หน่วยงาน', 'list' => 'sections'],
        ['key' => 'position', 'header' => 'ตำแหน่ง', 'list' => 'positions'],
        ['key' => 'joined_at', 'header' => 'วันเริ่มงาน', 'date' => true],
        ['key' => 'report_to_employee_code', 'header' => 'รหัสหัวหน้า', 'text' => true],
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_column(self::COLUMNS, 'key');
    }

    public static function header(string $key): string
    {
        foreach (self::COLUMNS as $column) {
            if ($column['key'] === $key) {
                return $column['header'];
            }
        }

        throw new \InvalidArgumentException("Unknown employee import column {$key}");
    }

    /** Key of the column a header cell names, ignoring case and extra spaces, or null. */
    public static function matchHeader(string $cell): ?string
    {
        $needle = self::normalise($cell);
        if ($needle === '') {
            return null;
        }

        foreach (self::COLUMNS as $column) {
            if (self::normalise($column['header']) === $needle) {
                return $column['key'];
            }
        }

        return null;
    }

    private static function normalise(string $text): string
    {
        return mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $text)));
    }
}
