<?php

// Checks the rows of an employee import: matches names to ids, checks every cell and username, and offers the closest name.
// Rows read from the file (check) and rows the dialog sends back with ids (recheck) go through the same row rules.

namespace App\Services\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Http\Requests\Employee\EmployeeCredentialsRequest;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\Permission\GroupRole;
use App\Models\User;
use App\Support\EmployeeImportColumns;
use App\Support\PhoneNumber;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EmployeeImportChecker
{
    private const SUGGEST_MIN_SIMILARITY = 65.0;

    /** Same limits as the employee form (StoreEmployeeRequest). */
    private const TEXT_LIMITS = ['first_name' => 255, 'last_name' => 255, 'first_name_th' => 255, 'last_name_th' => 255, 'email' => 255, 'phone' => 50];

    /** @var Collection<int, Department> */
    private Collection $departments;

    /** @var Collection<int, Section> */
    private Collection $sections;

    /** @var Collection<int, Position> */
    private Collection $positions;

    /** @var array<string, list<int>> */
    private array $departmentIndex = [];

    /** @var array<string, list<int>> keyed "departmentId|name" */
    private array $sectionIndex = [];

    /** @var array<string, list<int>> */
    private array $positionIndex = [];

    /**
     * @param  list<array{line:int, cells: array<string,string>}>  $rows
     * @param  list<string>  $ignoredColumns
     * @return array{rows: list<array<string, mixed>>, options: array<string, list<array<string, mixed>>>, meta: array<string, mixed>}
     */
    public function check(array $rows, array $ignoredColumns, User $actor): array
    {
        $this->loadMaster();
        $refusal = $this->accountsRefusal($actor);

        $entries = array_map(fn (array $row): array => $this->fromCells($row['line'], $row['cells']), $rows);
        $entries = $this->withRowRules($entries, $refusal === null);
        $invalid = count(array_filter($entries, fn (array $entry): bool => $entry['issues'] !== []));

        return [
            'rows' => $entries,
            'options' => $this->options(),
            'meta' => [
                'total' => count($entries),
                'valid' => count($entries) - $invalid,
                'invalid' => $invalid,
                'ignored_columns' => $ignoredColumns,
                'accounts' => [
                    'refusal' => $refusal,
                    'group' => GroupRole::defaultForNewEmployees()?->name,
                    'max' => EmployeeImportColumns::MAX_ACCOUNTS,
                ],
            ],
        ];
    }

    /**
     * Re-checks rows already matched to ids (the import step, after the dialog may have edited them).
     * Returns only the rows that have issues, with the same issue codes as check().
     *
     * @param  list<array<string, mixed>>  $runRows
     * @return list<array{line:int, issues: list<array<string, mixed>>}>
     */
    public function recheck(array $runRows, User $actor): array
    {
        $this->loadMaster();
        $entries = array_map(fn (array $row): array => $this->fromValues($row), $runRows);
        $entries = $this->withRowRules($entries, $this->accountsRefusal($actor) === null);

        $result = [];
        foreach ($entries as $entry) {
            if ($entry['issues'] !== []) {
                $result[] = ['line' => $entry['line'], 'issues' => $entry['issues']];
            }
        }

        return $result;
    }

    /** Why this person's import cannot create login accounts, or null when it can. */
    public function accountsRefusal(User $actor): ?string
    {
        return match (true) {
            ! $actor->hasPermission('employees.set_credentials') => 'no_permission',
            GroupRole::defaultForNewEmployees() === null => 'no_default_group',
            default => null,
        };
    }

    private function loadMaster(): void
    {
        $this->departments = Department::query()->orderBy('name')->get(['id', 'code', 'tag', 'name', 'name_th'])->keyBy('id');
        $this->sections = Section::query()->orderBy('name')->get(['id', 'department_id', 'code', 'name', 'name_th'])->keyBy('id');
        $this->positions = Position::query()->orderBy('title')->get(['id', 'code', 'title', 'allow_special_position'])->keyBy('id');

        $this->departmentIndex = $this->sectionIndex = $this->positionIndex = [];
        foreach ($this->departments as $department) {
            foreach ([$department->tag, $department->code, $department->name, $department->name_th] as $text) {
                $this->index($this->departmentIndex, $text, $department->id);
            }
        }
        // Sections are indexed per department, so two departments may share a section name
        foreach ($this->sections as $section) {
            foreach ([$section->code, $section->name, $section->name_th] as $text) {
                $this->index($this->sectionIndex, $text, $section->id, $section->department_id.'|');
            }
        }
        foreach ($this->positions as $position) {
            foreach ([$position->code, $position->title] as $text) {
                $this->index($this->positionIndex, $text, $position->id);
            }
        }
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function options(): array
    {
        return [
            'departments' => $this->departments->map(fn (Department $d): array => ['id' => $d->id, 'name' => $d->name, 'name_th' => $d->name_th])->values()->all(),
            'sections' => $this->sections->map(fn (Section $s): array => ['id' => $s->id, 'name' => $s->name, 'name_th' => $s->name_th, 'department_id' => (int) $s->department_id])->values()->all(),
            'positions' => $this->positions->map(fn (Position $p): array => ['id' => $p->id, 'name' => $p->title, 'special' => (bool) $p->allow_special_position])->values()->all(),
        ];
    }

    /**
     * A file row: text cleaned as the employee form cleans it, names matched to ids.
     *
     * @param  array<string, string>  $cells
     * @return array<string, mixed>
     */
    private function fromCells(int $line, array $cells): array
    {
        $cell = fn (string $key): string => Str::trim((string) ($cells[$key] ?? ''));
        $issues = [];

        $departmentId = $this->matchDepartment($cell('department'), $issues);
        $values = $this->textValues($cell) + [
            'department_id' => $departmentId,
            'section_id' => $this->matchSection($cell('section'), $departmentId, $issues),
            'position_id' => $this->matchPosition($cell('position'), $issues),
            'joined_at' => null,
        ];

        $joined = $cell('joined_at');
        if ($joined !== '') {
            $values['joined_at'] = $this->dateFromCell($joined);
            if ($values['joined_at'] === null) {
                $issues[] = self::issue('date_format', 'joined_at', $joined);
            }
        }

        return ['line' => $line, 'cells' => $cells, 'values' => $values, 'report_to_label' => null, 'issues' => $issues];
    }

    /**
     * A row the dialog sends back: the same text cleaning, ids checked against the master data.
     *
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    private function fromValues(array $row): array
    {
        $cell = fn (string $key): string => Str::trim((string) ($row[$key] ?? ''));
        $id = fn (string $key): ?int => is_numeric($row[$key] ?? null) ? (int) $row[$key] : null;
        $issues = [];

        $departmentId = $id('department_id');
        $sectionId = $id('section_id');
        $positionId = $id('position_id');
        if ($departmentId !== null && ! $this->departments->has($departmentId)) {
            $issues[] = self::issue('not_found', 'department', (string) $departmentId);
            $departmentId = null;
        }
        if ($positionId !== null && ! $this->positions->has($positionId)) {
            $issues[] = self::issue('not_found', 'position', (string) $positionId);
            $positionId = null;
        }
        if ($sectionId !== null) {
            $section = $this->sections->get($sectionId);
            if ($section === null) {
                $issues[] = self::issue('not_found', 'section', (string) $sectionId);
            } elseif ($departmentId === null) {
                $issues[] = self::issue('section_needs_department', 'section', $section->name);
            } elseif ((int) $section->department_id !== $departmentId) {
                $issues[] = self::issue('section_not_in_department', 'section', $section->name, ['department' => $this->departments[$departmentId]->name]);
            }
            if ($section === null || (int) $section->department_id !== $departmentId) {
                $sectionId = null;
            }
        }

        $joined = $cell('joined_at');
        if ($joined !== '' && \DateTime::createFromFormat('!Y-m-d', $joined)?->format('Y-m-d') !== $joined) {
            $issues[] = self::issue('date_format', 'joined_at', $joined);
        }

        $values = $this->textValues($cell) + [
            'department_id' => $departmentId,
            'section_id' => $sectionId,
            'position_id' => $positionId,
            'joined_at' => $joined === '' ? null : $joined,
        ];

        return ['line' => (int) ($row['line'] ?? 0), 'cells' => [], 'values' => $values, 'report_to_label' => null, 'issues' => $issues];
    }

    /**
     * The free-text values of a row, cleaned: hyphen-only code = blank, username lower-cased, phone as the form keeps it.
     *
     * @param  callable(string): string  $cell
     * @return array<string, ?string>
     */
    private function textValues(callable $cell): array
    {
        $code = $cell('employee_code');
        $username = Str::lower($cell('username'));
        $phone = PhoneNumber::clean($cell('phone')) ?? '';
        $orNull = fn (string $text): ?string => $text === '' ? null : $text;

        return [
            'employee_code' => trim($code, '-') === '' ? null : $code,
            'first_name' => $cell('first_name'),
            'last_name' => $cell('last_name'),
            'first_name_th' => $orNull($cell('first_name_th')),
            'last_name_th' => $orNull($cell('last_name_th')),
            'username' => $orNull($username),
            'email' => $orNull($cell('email')),
            'phone' => $orNull($phone),
            'report_to_employee_code' => $orNull($cell('report_to_employee_code')),
        ];
    }

    /** @param  list<array<string, mixed>>  $issues */
    private function matchDepartment(string $typed, array &$issues): ?int
    {
        if ($typed === '') {
            return null;
        }

        $matches = $this->departmentIndex[$this->normalize($typed)] ?? [];

        return $this->single('department', $typed, $matches, $this->departments->all(), $issues);
    }

    /** @param  list<array<string, mixed>>  $issues */
    private function matchSection(string $typed, ?int $departmentId, array &$issues): ?int
    {
        if ($typed === '') {
            return null;
        }
        if ($departmentId === null) {
            $issues[] = self::issue('section_needs_department', 'section', $typed);

            return null;
        }

        $matches = $this->sectionIndex[$departmentId.'|'.$this->normalize($typed)] ?? [];
        if ($matches === []) {
            // Only this department's sections are candidates, as in the match itself
            $issue = self::issue('section_not_in_department', 'section', $typed, ['department' => $this->departments[$departmentId]->name]);
            $issues[] = $issue + $this->closest($typed, $this->sections->where('department_id', $departmentId)->all());

            return null;
        }

        return $this->single('section', $typed, $matches, [], $issues);
    }

    /** @param  list<array<string, mixed>>  $issues */
    private function matchPosition(string $typed, array &$issues): ?int
    {
        if ($typed === '') {
            return null;
        }

        $matches = $this->positionIndex[$this->normalize($typed)] ?? [];

        return $this->single('position', $typed, $matches, $this->positions->all(), $issues);
    }

    /**
     * The one id a typed name matched, or the not_found / ambiguous issue.
     *
     * @param  list<int>  $matches
     * @param  array<int, Department|Section|Position>  $pool  candidates for the closest name
     * @param  list<array<string, mixed>>  $issues
     */
    private function single(string $column, string $typed, array $matches, array $pool, array &$issues): ?int
    {
        if (count($matches) === 1) {
            return $matches[0];
        }

        $issues[] = count($matches) === 0
            ? self::issue('not_found', $column, $typed) + $this->closest($typed, $pool)
            : self::issue('ambiguous', $column, $typed);

        return null;
    }

    /**
     * Rules that need the whole file or the database: required names, codes, emails, managers, the org chart a position
     * needs, limits, phone format, usernames, the account limit and reporting loops.
     *
     * @param  list<array<string, mixed>>  $entries
     * @return list<array<string, mixed>>
     */
    private function withRowRules(array $entries, bool $accountsAllowed): array
    {
        $known = $this->knownRecords($entries);
        $codesInFile = [];
        foreach ($entries as $index => $entry) {
            if ($entry['values']['employee_code'] !== null) {
                $codesInFile[strtoupper($entry['values']['employee_code'])] ??= $index;
            }
        }

        $seen = ['code' => [], 'email' => [], 'username' => []];
        $accounts = 0;
        foreach ($entries as $index => $entry) {
            $values = $entry['values'];
            $issues = $entry['issues'];

            foreach (['first_name', 'last_name'] as $required) {
                if ($values[$required] === '') {
                    $issues[] = self::issue('required', $required);
                }
            }
            $this->codeRules($values['employee_code'], $known, $seen, $issues);
            $this->emailRules($values['email'], $known, $seen, $issues);
            $this->reportToRules($values, $known, $codesInFile, $issues);
            $this->positionNeeds($values, $issues);
            $this->limitRules($values, $issues);
            if ($accountsAllowed && $values['username'] !== null) {
                $this->usernameRules($values['username'], $known, $seen, $issues);
                if (++$accounts > EmployeeImportColumns::MAX_ACCOUNTS) {
                    $issues[] = self::issue('accounts_over_limit', 'username', null, ['max' => EmployeeImportColumns::MAX_ACCOUNTS]);
                }
            }

            $entries[$index]['issues'] = $issues;
            $entries[$index]['report_to_label'] = $this->reportToLabel($values['report_to_employee_code'], $known, $entries, $codesInFile);
        }

        foreach ($this->reportingLoops($entries) as $index) {
            $entries[$index]['issues'][] = self::issue('report_to_loop', 'report_to_employee_code', $entries[$index]['values']['report_to_employee_code']);
        }

        return $entries;
    }

    /**
     * What the database already holds for the codes, emails and usernames in these rows (one query each).
     *
     * @param  list<array<string, mixed>>  $entries
     * @return array{employees: array<string, object>, employeeEmails: array<string, true>, userEmails: array<string, true>, usernames: array<string, string>}
     */
    private function knownRecords(array $entries): array
    {
        $values = array_column($entries, 'values');
        $codes = array_values(array_unique(array_map('strtoupper', array_filter([
            ...array_column($values, 'employee_code'), ...array_column($values, 'report_to_employee_code'),
        ]))));
        $emails = array_values(array_unique(array_map('strtolower', array_filter(array_column($values, 'email')))));
        $usernames = array_values(array_unique(array_filter(array_column($values, 'username'))));

        $employees = $codes === [] ? [] : Employee::query()->toBase()
            ->whereIn(DB::raw('UPPER(code)'), $codes)
            ->get(['id', 'code', 'status', 'first_name', 'last_name'])
            ->keyBy(fn (object $employee): string => strtoupper($employee->code))->all();

        return [
            'employees' => $employees,
            'employeeEmails' => $this->lowerSet(Employee::class, 'email', $emails),
            // Imported rows never own a login account yet, so any account's email is a clash
            'userEmails' => $this->lowerSet(User::class, 'email', $emails),
            'usernames' => $this->usernameOwners($usernames),
        ];
    }

    /**
     * @param  class-string<Employee|User>  $model
     * @param  list<string>  $lowered
     * @return array<string, true>
     */
    private function lowerSet(string $model, string $column, array $lowered): array
    {
        if ($lowered === []) {
            return [];
        }

        return $model::query()->whereIn(DB::raw("LOWER({$column})"), $lowered)->pluck($column)
            ->mapWithKeys(fn (string $value): array => [strtolower($value) => true])->all();
    }

    /**
     * Usernames already used by a login account or mirrored on an employee, each with the owner's employee code ("-" for none).
     *
     * @param  list<string>  $usernames  lower-cased
     * @return array<string, string>
     */
    private function usernameOwners(array $usernames): array
    {
        if ($usernames === []) {
            return [];
        }

        $owners = [];
        $mirrors = Employee::query()->whereIn(DB::raw('LOWER(username)'), $usernames)->get(['id', 'code', 'username']);
        foreach ($mirrors as $employee) {
            $owners[Str::lower($employee->username)] = $employee->code ?: '-';
        }
        $accounts = User::query()->with('employee:id,code')->whereIn(DB::raw('LOWER(username)'), $usernames)->get(['id', 'username', 'employee_id']);
        foreach ($accounts as $user) {
            $owners[Str::lower($user->username)] = $user->employee?->code ?: ($owners[Str::lower($user->username)] ?? '-');
        }

        return $owners;
    }

    /**
     * @param  array<string, mixed>  $known
     * @param  array<string, array<string, true>>  $seen
     * @param  list<array<string, mixed>>  $issues
     */
    private function codeRules(?string $code, array $known, array &$seen, array &$issues): void
    {
        if ($code === null) {
            return;
        }

        $key = strtoupper($code);
        if (! preg_match(Employee::CODE_PATTERN, $code)) {
            $issues[] = self::issue('code_chars', 'employee_code', $code);
        }
        if (isset($known['employees'][$key])) {
            $issues[] = self::issue('exists', 'employee_code', $code);
        }
        if (isset($seen['code'][$key])) {
            $issues[] = self::issue('dup_in_file', 'employee_code', $code);
        }
        $seen['code'][$key] = true;
    }

    /**
     * @param  array<string, mixed>  $known
     * @param  array<string, array<string, true>>  $seen
     * @param  list<array<string, mixed>>  $issues
     */
    private function emailRules(?string $email, array $known, array &$seen, array &$issues): void
    {
        if ($email === null) {
            return;
        }

        $key = strtolower($email);
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $issues[] = self::issue('email_invalid', 'email', $email);
        }
        if (isset($known['employeeEmails'][$key])) {
            $issues[] = self::issue('exists', 'email', $email);
        }
        if (isset($known['userEmails'][$key])) {
            $issues[] = self::issue('email_taken_by_account', 'email', $email);
        }
        if (isset($seen['email'][$key])) {
            $issues[] = self::issue('dup_in_file', 'email', $email);
        }
        $seen['email'][$key] = true;
    }

    /**
     * @param  array<string, mixed>  $values
     * @param  array<string, mixed>  $known
     * @param  array<string, int>  $codesInFile
     * @param  list<array<string, mixed>>  $issues
     */
    private function reportToRules(array $values, array $known, array $codesInFile, array &$issues): void
    {
        $reportTo = $values['report_to_employee_code'];
        if ($reportTo === null) {
            return;
        }

        $key = strtoupper($reportTo);
        $manager = $known['employees'][$key] ?? null;
        if ($values['employee_code'] !== null && $key === strtoupper($values['employee_code'])) {
            $issues[] = self::issue('report_to_self', 'report_to_employee_code', $reportTo);
        } elseif ($manager === null && ! isset($codesInFile[$key])) {
            $issues[] = self::issue('report_to_not_found', 'report_to_employee_code', $reportTo);
        } elseif ($manager !== null && $manager->status === EmployeeStatus::Resigned->value) {
            $issues[] = self::issue('report_to_resigned', 'report_to_employee_code', $reportTo);
        }
    }

    /**
     * As in the employee form, only a special position may skip department, section and manager.
     * A column that already has an issue (a name not found) is not also reported missing.
     *
     * @param  array<string, mixed>  $values
     * @param  list<array<string, mixed>>  $issues
     */
    private function positionNeeds(array $values, array &$issues): void
    {
        $position = $values['position_id'] !== null ? $this->positions->get($values['position_id']) : null;
        if ($position === null || $position->allow_special_position) {
            return;
        }

        $flagged = array_column($issues, 'column');
        $missing = [];
        if ($values['department_id'] === null && ! in_array('department', $flagged, true)) {
            $missing[] = 'department';
        }
        if ($values['section_id'] === null && ! in_array('section', $flagged, true)) {
            $missing[] = 'section';
        }
        if ($values['report_to_employee_code'] === null) {
            $missing[] = 'report_to_employee_code';
        }
        if ($missing !== []) {
            $issues[] = self::issue('position_needs', 'position', null, ['position' => $position->title, 'fields' => implode(', ', $missing)]);
        }
    }

    /**
     * @param  array<string, mixed>  $values
     * @param  list<array<string, mixed>>  $issues
     */
    private function limitRules(array $values, array &$issues): void
    {
        foreach (['employee_code' => Employee::CODE_MAX] + self::TEXT_LIMITS as $column => $max) {
            if (mb_strlen((string) $values[$column]) > $max) {
                $issues[] = self::issue('too_long', $column, null, ['max' => $max]);
            }
        }
        if ($values['phone'] !== null && ! PhoneNumber::isValid($values['phone'])) {
            $issues[] = self::issue('phone_format', 'phone', $values['phone']);
        }
    }

    /**
     * The same rules as the create-login form, plus no clash inside the file.
     *
     * @param  array<string, mixed>  $known
     * @param  array<string, array<string, true>>  $seen
     * @param  list<array<string, mixed>>  $issues
     */
    private function usernameRules(string $username, array $known, array &$seen, array &$issues): void
    {
        if (mb_strlen($username) > EmployeeCredentialsRequest::USERNAME_MAX) {
            $issues[] = self::issue('too_long', 'username', null, ['max' => EmployeeCredentialsRequest::USERNAME_MAX]);

            return;
        }
        if (! preg_match(EmployeeCredentialsRequest::USERNAME_PATTERN, $username)) {
            $issues[] = self::issue('username_format', 'username', $username);

            return;
        }
        if (isset($seen['username'][$username])) {
            $issues[] = self::issue('dup_in_file', 'username', $username);
        } elseif (isset($known['usernames'][$username])) {
            $issues[] = self::issue('username_taken', 'username', $username, ['by' => $known['usernames'][$username]]);
        }
        $seen['username'][$username] = true;
    }

    /**
     * "CODE First Last" of the manager a row reports to: a row in the file, else an employee in the system.
     *
     * @param  array<string, mixed>  $known
     * @param  list<array<string, mixed>>  $entries
     * @param  array<string, int>  $codesInFile
     */
    private function reportToLabel(?string $reportTo, array $known, array $entries, array $codesInFile): ?string
    {
        if ($reportTo === null) {
            return null;
        }

        $key = strtoupper($reportTo);
        if (isset($codesInFile[$key])) {
            $values = $entries[$codesInFile[$key]]['values'];

            return trim("{$values['employee_code']} {$values['first_name']} {$values['last_name']}");
        }
        $manager = $known['employees'][$key] ?? null;

        return $manager === null ? null : trim("{$manager->code} {$manager->first_name} {$manager->last_name}");
    }

    /**
     * Indexes of the rows, among those still without issues, whose reporting line loops back to them.
     *
     * @param  list<array<string, mixed>>  $entries
     * @return list<int>
     */
    private function reportingLoops(array $entries): array
    {
        $parentByCode = [];
        foreach ($entries as $entry) {
            $values = $entry['values'];
            if ($entry['issues'] === [] && $values['employee_code'] !== null && $values['report_to_employee_code'] !== null) {
                $parentByCode[strtoupper($values['employee_code'])] = strtoupper($values['report_to_employee_code']);
            }
        }

        $loops = [];
        foreach ($entries as $index => $entry) {
            $code = $entry['values']['employee_code'];
            if ($code === null || ! isset($parentByCode[strtoupper($code)])) {
                continue;
            }

            $start = strtoupper($code);
            $cursor = $start;
            $visited = [];
            while (isset($parentByCode[$cursor])) {
                $cursor = $parentByCode[$cursor];
                if ($cursor === $start) {
                    $loops[] = $index;
                    break;
                }
                // A loop further up the chain is another row's problem
                if (isset($visited[$cursor])) {
                    break;
                }
                $visited[$cursor] = true;
            }
        }

        return $loops;
    }

    /** Y-m-d (a date cell) or a typed day-first d/m/Y or d-m-Y; a Buddhist year (over 2400) is turned into its Gregorian year. */
    private function dateFromCell(string $text): ?string
    {
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})$/', $text, $m)) {
            [$year, $month, $day] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } elseif (preg_match('/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/', $text, $m)) {
            [$year, $month, $day] = [(int) $m[3], (int) $m[2], (int) $m[1]];
        } else {
            return null;
        }
        if ($year > 2400) {
            $year -= 543;
        }

        return $year >= 1900 && checkdate($month, $day, $year) ? sprintf('%04d-%02d-%02d', $year, $month, $day) : null;
    }

    /**
     * Adds one spelling to a lookup index, keeping every id it points at so ambiguity shows.
     *
     * @param  array<string, list<int>>  $index
     */
    private function index(array &$index, ?string $text, int $id, string $prefix = ''): void
    {
        $key = $this->normalize((string) $text);
        if ($key === '') {
            return;
        }

        $key = $prefix.$key;
        if (! in_array($id, $index[$key] ?? [], true)) {
            $index[$key][] = $id;
        }
    }

    /** Lower-cases, trims, and collapses inner whitespace so "  Staff/Officer " matches "staff/officer". */
    private function normalize(string $text): string
    {
        return mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $text)));
    }

    /**
     * The closest record by display name (English or Thai) as closest + closest_name, or nothing when none is close enough.
     *
     * @param  array<int, Department|Section|Position>  $pool
     * @return array{closest?: int, closest_name?: string}
     */
    private function closest(string $typed, array $pool): array
    {
        $best = null;
        $bestScore = 0.0;
        $needle = $this->normalize($typed);

        foreach ($pool as $record) {
            $name = $record instanceof Position ? $record->title : $record->name;
            foreach ([$name, $record instanceof Position ? null : $record->name_th] as $candidate) {
                if ($candidate === null || $candidate === '') {
                    continue;
                }
                similar_text($needle, $this->normalize($candidate), $percent);
                if ($percent > $bestScore) {
                    $bestScore = $percent;
                    $best = ['closest' => $record->id, 'closest_name' => $name];
                }
            }
        }

        return $bestScore >= self::SUGGEST_MIN_SIMILARITY ? (array) $best : [];
    }

    /**
     * One problem on a row as a code the dialog words: the column, the value typed, and any figures it quotes.
     *
     * @param  array<string, string|int|null>  $extra
     * @return array<string, string|int>
     */
    private static function issue(string $code, string $column, ?string $value = null, array $extra = []): array
    {
        return array_filter(['code' => $code, 'column' => $column, 'value' => $value, ...$extra], fn ($v) => $v !== null);
    }
}
