<?php

// Imports a checked batch of employees all or nothing: re-check, hash the new passwords, then one transaction for
// employees, default group, managers and login accounts. Plain passwords leave only in the result, shown once.

namespace App\Services\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\AuditLog;
use App\Models\Employee\Employee;
use App\Models\Permission\GroupRole;
use App\Models\User;
use App\Support\Refusal;
use App\Support\TemporaryPassword;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class EmployeeImportService
{
    public function __construct(
        private readonly EmployeeImportChecker $checker,
        private readonly EmployeeService $employees,
    ) {}

    /**
     * @param  list<array<string, mixed>>  $rows  values as the check handed them out, each with its line
     * @return array{imported:int, ids:list<int>, first_code:?string, last_code:?string, minted:int, accounts: list<array{employee_code:string, name:string, username:string, password:string}>}
     */
    public function run(array $rows, User $by): array
    {
        $this->refuseInvalidRows($rows, $by);

        $values = $this->checkedValues($rows);
        $withAccounts = $this->checker->accountsRefusal($by) === null;
        $passwords = [];
        $hashes = [];
        foreach ($values as $index => $row) {
            if ($withAccounts && $row['username'] !== null) {
                $passwords[$index] = TemporaryPassword::generate();
                $hashes[$index] = Hash::make($passwords[$index]);
            }
        }

        try {
            $created = DB::transaction(fn (): array => $this->persist($values, $hashes));
        } catch (UniqueConstraintViolationException) {
            Refusal::fail('import_conflict');
        }

        return $this->result($created, $passwords);
    }

    /** @param  list<array<string, mixed>>  $rows */
    private function refuseInvalidRows(array $rows, User $by): void
    {
        $invalid = $this->checker->recheck($rows, $by);
        if ($invalid !== []) {
            $errors = array_map(fn (array $row): array => ['row' => $row['line'], 'issues' => $row['issues']], $invalid);
            Refusal::fail('import_rows_invalid', ['errors' => $errors]);
        }
    }

    /**
     * The rows cleaned the way the check cleans them (it passed them, so only trimming and casing are left).
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function checkedValues(array $rows): array
    {
        $text = fn (mixed $value): ?string => ($value = trim((string) $value)) === '' ? null : $value;

        return array_map(fn (array $row): array => [
            'code' => ($code = $text($row['employee_code'] ?? null)) === null || trim($code, '-') === '' ? null : $code,
            'first_name' => trim((string) ($row['first_name'] ?? '')),
            'last_name' => trim((string) ($row['last_name'] ?? '')),
            'first_name_th' => $text($row['first_name_th'] ?? null),
            'last_name_th' => $text($row['last_name_th'] ?? null),
            'email' => $text($row['email'] ?? null),
            'phone' => $text($row['phone'] ?? null),
            'department_id' => $row['department_id'] ?? null,
            'section_id' => $row['section_id'] ?? null,
            'position_id' => $row['position_id'] ?? null,
            'joined_at' => $text($row['joined_at'] ?? null),
            'report_to' => $text($row['report_to_employee_code'] ?? null),
            'username' => ($username = $text($row['username'] ?? null)) === null ? null : strtolower($username),
        ], array_values($rows));
    }

    /**
     * Creates the employees, the group membership, the reporting lines and the accounts. Runs inside the transaction.
     *
     * @param  list<array<string, mixed>>  $values
     * @param  array<int, string>  $hashes  row index => password hash
     * @return list<array{employee: Employee, minted: bool, username: ?string}>
     */
    private function persist(array $values, array $hashes): array
    {
        // Reserve the file's own codes before minting codes for blank rows
        $reserved = [];
        foreach ($values as $row) {
            if ($row['code'] !== null) {
                $reserved[strtoupper($row['code'])] = true;
            }
        }
        $minted = Employee::nextFreeCodes(count(array_filter($values, fn (array $row): bool => $row['code'] === null)), $reserved);

        $created = [];
        $idByCode = [];
        foreach ($values as $row) {
            $employee = Employee::create([
                'code' => $row['code'] ?? array_shift($minted),
                'status' => EmployeeStatus::Active,
            ] + array_intersect_key($row, array_flip([
                'first_name', 'last_name', 'first_name_th', 'last_name_th', 'email', 'phone', 'department_id', 'section_id', 'position_id', 'joined_at',
            ])));
            $idByCode[strtoupper($employee->code)] = $employee->id;
            $created[] = ['employee' => $employee, 'minted' => $row['code'] === null, 'username' => null];
        }

        GroupRole::defaultForNewEmployees()?->employees()->syncWithoutDetaching(array_map(fn (array $entry): int => $entry['employee']->id, $created));
        $this->linkManagers($values, $created, $idByCode);

        foreach ($hashes as $index => $hash) {
            $employee = $created[$index]['employee'];
            $this->employees->createUserWithPasswordHash($employee, $values[$index]['username'], $hash, mustChangePassword: true);
            $created[$index]['username'] = $values[$index]['username'];
            AuditLog::record('Created user account', "{$employee->name} ({$employee->code})", subject: $employee);
        }

        AuditLog::record('Imported employees', count($created).' employees');

        return $created;
    }

    /**
     * Reporting lines in a second pass, so a row may report to a manager listed below it.
     *
     * @param  list<array<string, mixed>>  $values
     * @param  list<array{employee: Employee, minted: bool, username: ?string}>  $created
     * @param  array<string, int>  $idByCode  upper-cased code => id of the rows just created
     */
    private function linkManagers(array $values, array $created, array $idByCode): void
    {
        $codes = array_values(array_unique(array_map('strtoupper', array_filter(array_column($values, 'report_to')))));
        if ($codes === []) {
            return;
        }
        $existing = Employee::query()->whereIn(DB::raw('UPPER(code)'), $codes)->pluck('id', 'code')
            ->mapWithKeys(fn (int $id, string $code): array => [strtoupper($code) => $id])->all();

        foreach ($values as $index => $row) {
            $managerId = $row['report_to'] === null ? null : ($idByCode[strtoupper($row['report_to'])] ?? $existing[strtoupper($row['report_to'])] ?? null);
            if ($managerId !== null) {
                Employee::whereKey($created[$index]['employee']->id)->update(['manager_id' => $managerId, 'updated_by' => Auth::id()]);
            }
        }
    }

    /**
     * @param  list<array{employee: Employee, minted: bool, username: ?string}>  $created
     * @param  array<int, string>  $passwords  row index => plain password
     * @return array{imported:int, ids:list<int>, first_code:?string, last_code:?string, minted:int, accounts: list<array{employee_code:string, name:string, username:string, password:string}>}
     */
    private function result(array $created, array $passwords): array
    {
        $mintedCodes = array_values(array_map(fn (array $entry): string => $entry['employee']->code, array_filter($created, fn (array $entry): bool => $entry['minted'])));

        $accounts = [];
        foreach ($passwords as $index => $password) {
            $employee = $created[$index]['employee'];
            $accounts[] = ['employee_code' => $employee->code, 'name' => $employee->name, 'username' => $created[$index]['username'], 'password' => $password];
        }

        return [
            'imported' => count($created),
            'ids' => array_map(fn (array $entry): int => $entry['employee']->id, $created),
            'first_code' => $mintedCodes[0] ?? null,
            'last_code' => $mintedCodes === [] ? null : $mintedCodes[count($mintedCodes) - 1],
            'minted' => count($mintedCodes),
            'accounts' => $accounts,
        ];
    }
}
