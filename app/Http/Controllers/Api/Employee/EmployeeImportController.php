<?php

// Employee import endpoints: template download, the row-by-row check of an uploaded file and the import of the checked rows.

namespace App\Http\Controllers\Api\Employee;

use App\Exports\Employee\EmployeeImportTemplate;
use App\Http\Controllers\Controller;
use App\Services\Employee\EmployeeActionGuard;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EmployeeImportController extends Controller
{
    public function template(Request $request, EmployeeActionGuard $guard, EmployeeImportTemplate $template): StreamedResponse
    {
        $guard->canImport($request->user())->authorize();

        return $template->download();
    }
}
