<?php

// Employee import endpoints: template download, the row-by-row check of an uploaded file and the import of the checked rows.

namespace App\Http\Controllers\Api\Employee;

use App\Exports\Employee\EmployeeImportTemplate;
use App\Http\Controllers\Controller;
use App\Http\Requests\Employee\EmployeeImportPreviewRequest;
use App\Http\Requests\Employee\EmployeeImportRequest;
use App\Services\Employee\EmployeeActionGuard;
use App\Services\Employee\EmployeeImportChecker;
use App\Services\Employee\EmployeeImportReader;
use App\Services\Employee\EmployeeImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EmployeeImportController extends Controller
{
    public function template(Request $request, EmployeeActionGuard $guard, EmployeeImportTemplate $template): StreamedResponse
    {
        $guard->canImport($request->user())->authorize();

        return $template->download();
    }

    public function preview(EmployeeImportPreviewRequest $request, EmployeeImportReader $reader, EmployeeImportChecker $checker): JsonResponse
    {
        $read = $reader->read($request->file('file'));

        return response()->json(['data' => $checker->check($read['rows'], $read['ignored'], $request->user()), 'message' => 'success']);
    }

    /** The answer carries the one-time passwords, so no browser or proxy may keep it. */
    public function import(EmployeeImportRequest $request, EmployeeImportService $importer): JsonResponse
    {
        $result = $importer->run($request->validated('rows'), $request->user());

        return response()->json(['data' => $result, 'message' => 'success'])->header('Cache-Control', 'no-store, private');
    }
}
