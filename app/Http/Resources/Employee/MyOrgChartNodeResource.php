<?php

// One person in the My Profile Organization tab, without code or contact fields.

namespace App\Http\Resources\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Employee;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Employee */
class MyOrgChartNodeResource extends JsonResource
{
    /**
     * One person in the profile's Organization tab: name, position, section, department, photo,
     * the manager link, company-wide report counts and whether they resigned. No code, email, phone or username.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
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
            'reports_direct' => (int) $this->reports_direct,
            'reports_total' => (int) $this->reports_total,
            'resigned' => $this->status === EmployeeStatus::Resigned,
        ];
    }
}
