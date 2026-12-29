<?php

namespace App\Http\Resources\Access;

use App\Models\Access\FileShare;
use App\Support\SystemTime;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin FileShare */
class FileShareResource extends JsonResource
{
    /** Members previewed per row on the list (the avatar stack shows this many). */
    public const PREVIEW_MEMBERS = 5;

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'code' => $this->code,
            'name' => $this->name,
            'path' => $this->path,
            'department_id' => $this->department_id,
            'department' => $this->whenLoaded('department', fn () => $this->department?->name),
            'department_th' => $this->whenLoaded('department', fn () => $this->department?->name_th),
            'size' => $this->size,
            'size_unit' => $this->size_unit,
            'description' => $this->description,
            'owner_employee_id' => $this->owner_employee_id,
            'owner' => $this->whenLoaded('owner', fn () => $this->owner?->name),
            'owner_th' => $this->whenLoaded('owner', fn () => $this->owner?->name_th),
            'owner_code' => $this->whenLoaded('owner', fn () => $this->owner?->code),
            'owner_photo_url' => $this->whenLoaded('owner', fn () => $this->owner?->photo_url),
            'members' => $this->whenLoaded('memberships', fn () => $this->memberships->map(fn ($m) => [
                'id' => $m->id,
                'employee_id' => $m->employee_id,
                'name' => $m->employee?->name,
                'photo_url' => $m->employee?->photo_url,
                'access_level' => $m->access_level,
            ])->values()),
            'members_count' => $this->resource->getAttributes()['members_count'] ?? ($this->relationLoaded('memberships') ? $this->memberships->count() : $this->memberships()->active()->count()),
            // When and by whom it was added / last changed (names when the index loaded creator/updater).
            'created_at' => SystemTime::dateTime($this->created_at),
            'updated_at' => SystemTime::dateTime($this->updated_at),
            'created_by_name' => $this->whenLoaded('creator', fn () => $this->creator?->name),
            'created_by_name_th' => $this->whenLoaded('creator', fn () => $this->creator?->name_th),
            'updated_by_name' => $this->whenLoaded('updater', fn () => $this->updater?->name),
            'updated_by_name_th' => $this->whenLoaded('updater', fn () => $this->updater?->name_th),
        ];
    }
}
