<?php

// Who the org charts list: everyone working, and a resigned manager while someone working still sits below them.

namespace App\Services\Employee;

use App\Enums\Employee\EmployeeStatus;
use App\Models\Employee\Employee;
use Illuminate\Support\Collection;

class OrgChartService
{
    /**
     * Everyone the charts list, as id, manager_id, department_id and status keyed by id: every working
     * employee and everyone above one, so a resigned manager whose team has not moved yet keeps the
     * line whole instead of cutting it. A resigned person with nobody working below them is left out.
     *
     * @return Collection<int, Employee>
     */
    public function listed(): Collection
    {
        $everyone = Employee::query()->get(['id', 'manager_id', 'department_id', 'status'])->keyBy('id');

        // Each climb stops at someone already listed, whose line is listed too; that also ends a manager cycle
        $listed = [];
        foreach ($everyone as $employee) {
            if ($employee->status !== EmployeeStatus::Active) {
                continue;
            }
            $id = $employee->id;
            while ($id !== null && $everyone->has($id) && ! isset($listed[$id])) {
                $listed[$id] = true;
                $id = $everyone->get($id)->manager_id;
            }
        }

        return $everyone->filter(fn (Employee $person) => isset($listed[$person->id]));
    }

    /** How many listed people report straight to this employee: the employee view's figure, the same as the chart's branch count. */
    public function directReportsOf(Employee $employee): int
    {
        return $this->listed()->where('manager_id', $employee->id)->count();
    }

    /**
     * The full org chart: the listed people with position, section and department, sorted by name,
     * each with `reports_count`, the listed people right under them (the cards the chart draws there).
     *
     * @return Collection<int, Employee>
     */
    public function chart(): Collection
    {
        $listed = $this->listed();
        $resignedIds = $listed->filter(fn (Employee $person) => $person->status !== EmployeeStatus::Active)->keys()->all();
        $reportsCount = $listed->countBy(fn (Employee $person) => (string) $person->manager_id);

        return Employee::query()
            ->where(fn ($query) => $query->where('status', EmployeeStatus::Active)->orWhereIn('id', $resignedIds))
            ->with(['position', 'section', 'department'])
            ->orderBy('first_name')
            ->orderBy('last_name')
            ->get()
            ->each(fn (Employee $employee) => $employee->setAttribute('reports_count', $reportsCount->get((string) $employee->id, 0)));
    }
}
