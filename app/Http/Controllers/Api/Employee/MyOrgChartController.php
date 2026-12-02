<?php

// GET /api/employees/org-chart/mine: the signed-in person's slice of the org chart.

namespace App\Http\Controllers\Api\Employee;

use App\Http\Controllers\Controller;
use App\Http\Resources\Employee\MyOrgChartNodeResource;
use App\Services\Employee\MyOrgChartService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The signed-in person's manager line and department — the profile drawer's Organization tab.
 * Outside `employees.view_org`: a linked employee needs no permission, and no id is read from
 * the request, so nobody can ask for another person's slice.
 */
class MyOrgChartController extends Controller
{
    public function index(Request $request, MyOrgChartService $service): JsonResponse
    {
        $employee = $request->user()?->linkedEmployee();

        // Not linked: nothing to show, the tab is hidden anyway.
        if ($employee === null) {
            return response()->json(['data' => [], 'meta' => ['department' => null, 'department_th' => null], 'message' => 'success']);
        }

        return MyOrgChartNodeResource::collection($service->nodesFor($employee))
            ->additional([
                'meta' => ['department' => $employee->department?->name, 'department_th' => $employee->department?->name_th],
                'message' => 'success',
            ])
            ->response();
    }
}
