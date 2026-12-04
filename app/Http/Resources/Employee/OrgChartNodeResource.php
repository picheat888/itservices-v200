<?php

namespace App\Http\Resources\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Employee;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Employee */
class OrgChartNodeResource extends JsonResource
{
    /**
     * One node in the org chart: identity, position/section/department
     * labels, photo, the manager link, the count of listed direct reports and whether they resigned.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'code' => $this->code,
            'name' => $this->name,
            'name_th' => $this->name_th,
            'title' => $this->position?->title,
            'section' => $this->section?->name,
            'section_th' => $this->section?->name_th,
            'department' => $this->department?->name,
            'department_th' => $this->department?->name_th,
            'department_code' => $this->department?->tag,
            'photo_url' => $this->photo_url,
            'manager_id' => $this->manager_id,
            'reports_count' => (int) ($this->reports_count ?? 0),
            'resigned' => $this->status === EmployeeStatus::Resigned,
        ];
    }
}
