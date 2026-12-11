<?php

namespace App\Http\Requests\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Enums\Request\RequestType;
use App\Models\Asset\AssetTransfer;
use App\Models\Employee\Employee;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Models\User;
use App\Services\Employee\EmployeeActionGuard;
use App\Services\Employee\EmployeeOnboardingService;
use App\Support\PhoneNumber;
use App\Support\RequestSchemas;
use Illuminate\Auth\Access\Response;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class StoreEmployeeRequest extends FormRequest
{
    /** Creating needs employees.add, editing employees.edit; an Administrator is edited by an Administrator only. */
    public function authorize(EmployeeActionGuard $guard): Response
    {
        $employee = $this->route('employee');

        return $employee ? $guard->canEdit($this->user(), $employee) : $guard->canAdd($this->user());
    }

    /** The phone as it looks on screen, so what is checked is what gets saved. */
    protected function prepareForValidation(): void
    {
        if ($this->has('phone')) {
            $this->merge(['phone' => PhoneNumber::cleanInput($this->input('phone'))]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $employeeId = $this->route('employee')?->id;

        // A normal position needs department, section and manager; a special position or none leaves them optional
        $positionId = $this->input('position_id');
        $position = $positionId ? Position::find($positionId) : null;
        $requireOrg = $position !== null && ! $position->allow_special_position;

        return [
            'first_name' => ['required', 'string', 'max:255'],
            'last_name' => ['required', 'string', 'max:255'],
            'first_name_th' => ['nullable', 'string', 'max:255'],
            'last_name_th' => ['nullable', 'string', 'max:255'],
            'department_id' => [$requireOrg ? 'required' : 'nullable', 'exists:departments,id'],
            'section_id' => [$requireOrg ? 'required' : 'nullable', 'exists:sections,id'],
            'position_id' => ['nullable', 'exists:positions,id'],
            'manager_id' => [$requireOrg ? 'required' : 'nullable', 'exists:employees,id'],
            'email' => [
                // email:filter refuses UTF-8 local parts like "สมชาย@…", as the CSV import does
                'nullable', 'email:filter', 'max:255',
                // Not on another employee, nor on a login account other than this employee's own
                Rule::unique('employees', 'email')->ignore($employeeId),
                function (string $attribute, mixed $value, \Closure $fail) use ($employeeId) {
                    $taken = User::where('email', $value)
                        ->where(fn ($q) => $q->whereNull('employee_id')->orWhere('employee_id', '!=', $employeeId ?? 0))
                        ->exists();
                    if ($taken) {
                        $fail('This email is already used by another account.');
                    }
                },
            ],
            // No username rule: it mirrors the login account, and the edit form sends null on every save
            'phone' => ['nullable', 'string', 'max:50', ...PhoneNumber::formatRules($this->route('employee')?->phone, $this->input('phone'))],
            // Required when hiring; optional on edit so an imported employee without a date stays editable
            'joined_at' => [$this->route('employee') ? 'nullable' : 'required', 'date', ...$this->notAfterLastDay()],
            // Blank on create lets the system assign one; an edit may leave it out but never empty it
            'code' => [
                ...($this->route('employee') ? ['sometimes', 'required'] : ['nullable']),
                'string', ...$this->codeFormatRules(),
                Rule::unique('employees', 'code')->ignore($employeeId),
                $this->notOnSomeoneElsesTrail($employeeId),
            ],
            'photo' => ['nullable', 'file', 'mimes:png,jpg,jpeg,webp', 'max:2048'],
            // Day-one services for a new hire (service => fields), filed on create and ignored on update
            'services' => ['sometimes', 'array', 'max:'.count(EmployeeOnboardingService::SERVICES), function (string $attribute, mixed $value, \Closure $fail) {
                $unknown = array_diff(array_keys((array) $value), EmployeeOnboardingService::SERVICES);
                if ($unknown !== []) {
                    $fail('Not a day-one service: '.implode(', ', $unknown).'.');
                }
            }],
            'onboarding_note' => ['nullable', 'string', 'max:500'],
            ...$this->serviceFieldRules(),
        ];
    }

    /**
     * A leaver's start date must stay before their last working day.
     *
     * @return list<string>
     */
    private function notAfterLastDay(): array
    {
        $lastDay = $this->route('employee')?->last_day;

        return $lastDay ? ['before:'.$lastDay->toDateString()] : [];
    }

    /**
     * Validation for the detail each ticked service asks for, borrowed wholesale from
     * the Request module's own schema so the two can never disagree about what a
     * computer request needs.
     *
     * Onboarding files its requests through RequestService::submitFor(), which skips
     * StoreServiceRequestRequest, so these rules are the only check on that detail.
     *
     * @return array<string, mixed>
     */
    private function serviceFieldRules(): array
    {
        $rules = [];

        foreach (array_keys((array) $this->input('services', [])) as $service) {
            if (! in_array($service, EmployeeOnboardingService::SERVICES, true)) {
                continue;
            }

            $prefix = "services.{$service}";
            foreach (RequestSchemas::rules(RequestType::from((string) $service)) as $key => $rule) {
                // "fields.x" sits under services.<name> here, inside rule strings too
                $rules[$prefix.'.'.substr($key, strlen('fields.'))] = array_map(
                    fn (mixed $r) => is_string($r) ? str_replace('fields.', $prefix.'.', $r) : $r,
                    (array) $rule,
                );
            }
        }

        return $rules;
    }

    /**
     * Length and character rules for a new or changed code. A stored code saved back as is
     * skips them, so an employee whose code predates the rules (or a minted EMP-1000000) stays editable.
     *
     * @return list<string>
     */
    private function codeFormatRules(): array
    {
        $stored = $this->route('employee')?->code;
        if ($stored !== null && $this->input('code') === $stored) {
            return [];
        }

        return ['max:'.Employee::CODE_MAX, 'regex:'.Employee::CODE_PATTERN];
    }

    /**
     * The transfer trail names people, warehouses and shared labels by text: a code already there belongs to someone else's rows.
     * The employee's own code in another case is still theirs, since the database matches the trail case-blind.
     */
    private function notOnSomeoneElsesTrail(?int $employeeId): \Closure
    {
        return function (string $attribute, mixed $value, \Closure $fail) use ($employeeId) {
            if (! is_string($value)) {
                return;
            }
            $current = $employeeId ? Employee::whereKey($employeeId)->value('code') : null;
            if ($current !== null && strcasecmp((string) $value, $current) === 0) {
                return;
            }
            if (AssetTransfer::where('from_owner', $value)->orWhere('to_owner', $value)->exists()) {
                $fail('This code is already used in the asset transfer history.');
            }
        };
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['manager_id.exists' => 'manager_not_found'];
    }

    /**
     * A manager must still work here (unless the edited employee has left too), and may not
     * be the employee itself nor anyone below it in the tree. Also validates that the chosen
     * section belongs to the employee's department.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $v) {
            // Validate that the chosen section belongs to the same department as the employee.
            $sectionId = $this->input('section_id');
            if (filled($sectionId)) {
                $section = Section::find($sectionId);
                if ($section && (int) $section->department_id !== (int) $this->input('department_id')) {
                    $v->errors()->add('section_id', 'The selected section is not in the chosen department.');
                }
            }

            $managerId = $this->input('manager_id');
            $manager = filled($managerId) ? Employee::find($managerId) : null;
            if (! $manager) {
                return;
            }

            $employee = $this->route('employee');
            if ($employee && ($manager->id === $employee->id || $employee->isAncestorOf($manager))) {
                $v->errors()->add('manager_id', 'manager_loop');

                return;
            }

            $employeeIsActive = ! $employee || $employee->status !== EmployeeStatus::Resigned;
            if ($employeeIsActive && $manager->status === EmployeeStatus::Resigned) {
                $v->errors()->add('manager_id', 'manager_resigned');
            }
        });
    }
}
