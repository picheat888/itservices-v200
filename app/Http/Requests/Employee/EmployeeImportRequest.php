<?php

// Validates the employee import call: who may send it and the shape of the checked rows (the row rules run again in the service).

namespace App\Http\Requests\Employee;

use App\Support\EmployeeImportColumns;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class EmployeeImportRequest extends FormRequest
{
    public function authorize(): bool
    {
        return (bool) $this->user()?->hasPermission('employees.import');
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        $rules = [
            'rows' => ['required', 'array', 'min:1', 'max:'.EmployeeImportColumns::MAX_ROWS],
            'rows.*' => ['array'],
            'rows.*.line' => ['required', 'integer', 'distinct'],
            'rows.*.department_id' => ['nullable', 'integer'],
            'rows.*.section_id' => ['nullable', 'integer'],
            'rows.*.position_id' => ['nullable', 'integer'],
            'rows.*.joined_at' => ['nullable', 'date_format:Y-m-d'],
        ];
        foreach (['employee_code', 'first_name', 'last_name', 'first_name_th', 'last_name_th', 'username', 'email', 'phone', 'report_to_employee_code'] as $text) {
            $rules["rows.*.{$text}"] = ['nullable', 'string'];
        }

        return $rules;
    }
}
