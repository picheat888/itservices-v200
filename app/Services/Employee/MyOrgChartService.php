<?php

// The slice of the org chart a person sees in their own profile: their manager line and their department.

namespace App\Services\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Employee;
use Illuminate\Support\Collection;

class MyOrgChartService
{
    public function __construct(private readonly OrgChartService $orgChart) {}

    /**
     * The viewer's line up to the top, everyone below the viewer in any department, and everyone working
     * in the viewer's department with everyone above them. People come from the org chart's list (see
     * OrgChartService::listed), so a resigned manager whose team has not moved yet keeps the line whole;
     * the viewer is always there. Each node carries company-wide `reports_direct` and `reports_total`
     * over that list, so the counts match the cards and a manager outside the department shows their
     * real team size.
     *
     * The query count does not grow with the department: the listed people (ids only), then the
     * picked people with their position, section and department.
     *
     * @return Collection<int, Employee>
     */
    public function nodesFor(Employee $viewer): Collection
    {
        $listed = $this->orgChart->listed();
        $children = $listed->groupBy('manager_id')->map(fn (Collection $team) => $team->pluck('id')->all());

        $picked = [];
        $this->climb($viewer->id, $viewer->manager_id, $listed, $picked);
        foreach ($this->below($viewer->id, $children) as $id) {
            $picked[$id] = true;
        }
        if ($viewer->department_id !== null) {
            $members = $listed->where('department_id', $viewer->department_id)->where('status', EmployeeStatus::Active);
            foreach ($members as $member) {
                $this->climb($member->id, $member->manager_id, $listed, $picked);
            }
        }

        return Employee::query()
            ->with(['position', 'section', 'department'])
            ->whereIn('id', array_keys($picked))
            ->orderBy('first_name')
            ->orderBy('last_name')
            ->get()
            ->each(function (Employee $employee) use ($children) {
                $employee->setAttribute('reports_direct', count($children->get($employee->id, [])));
                $employee->setAttribute('reports_total', count($this->below($employee->id, $children)));
            });
    }

    /**
     * Picks a person and everyone above them, stopping at a manager the chart does not list
     * or who is already picked (which also ends a manager cycle).
     *
     * @param  Collection<int, Employee>  $listed
     * @param  array<int, true>  $picked
     */
    private function climb(int $id, ?int $managerId, Collection $listed, array &$picked): void
    {
        $picked[$id] = true;
        while ($managerId !== null && $listed->has($managerId) && ! isset($picked[$managerId])) {
            $picked[$managerId] = true;
            $managerId = $listed->get($managerId)->manager_id;
        }
    }

    /**
     * Ids of everyone below a person, at every level; a manager cycle is walked once.
     *
     * @param  Collection<int, list<int>>  $children
     * @return list<int>
     */
    private function below(int $id, Collection $children): array
    {
        $seen = [$id => true];
        $stack = $children->get($id, []);
        $found = [];
        while ($stack !== []) {
            $next = array_pop($stack);
            if (isset($seen[$next])) {
                continue;
            }
            $seen[$next] = true;
            $found[] = $next;
            array_push($stack, ...$children->get($next, []));
        }

        return $found;
    }
}
