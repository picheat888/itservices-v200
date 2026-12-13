<?php

// Validates the employee import upload: who may send it and the file (.xlsx up to 5 MB).

namespace App\Http\Requests\Employee;

use App\Support\Refusal;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class EmployeeImportPreviewRequest extends FormRequest
{
    /** Largest upload; a bigger file is refused as import_too_large. */
    private const MAX_KILOBYTES = 5120;

    public function authorize(): bool
    {
        return (bool) $this->user()?->hasPermission('employees.import');
    }

    /** @return list<callable> */
    public function after(): array
    {
        return [function (): void {
            $file = $this->file('file');
            if ($file !== null && $file->getSize() > self::MAX_KILOBYTES * 1024) {
                Refusal::fail('import_too_large');
            }
            if ($file !== null && strtolower($file->getClientOriginalExtension()) !== 'xlsx') {
                Refusal::fail('import_unreadable');
            }
        }];
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return ['file' => ['required', 'file']];
    }
}
