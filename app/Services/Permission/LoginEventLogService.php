<?php

// The Login tab of Permissions: every sign-in, failure, lockout and sign-out, searchable, sortable and filterable by event and date.

namespace App\Services\Permission;

use App\Enums\Auth\LoginEventType;
use App\Models\Auth\LoginEvent;
use App\Support\ListSort;
use App\Support\SearchTerms;
use Carbon\Carbon;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

class LoginEventLogService
{
    /**
     * @param  array{search?: ?string, event?: ?string, from?: ?string, to?: ?string, sort?: ?string, per_page?: ?int}  $filters
     */
    public function page(array $filters): LengthAwarePaginator
    {
        $query = $this->inListOrder(LoginEvent::query()->with('user.employee'), $filters['sort'] ?? null);

        SearchTerms::apply($query, $filters['search'] ?? null, [
            'login_name', 'ip', 'location',
            SearchTerms::related('user', ['name', 'username', SearchTerms::related('employee', SearchTerms::personName())]),
        ]);

        if (isset($filters['event'])) {
            $query->where('event', $filters['event']);
        }
        if (isset($filters['from'])) {
            $query->where('created_at', '>=', Carbon::parse($filters['from'])->startOfDay());
        }
        if (isset($filters['to'])) {
            // The end day counts in full: everything before the next day starts
            $query->where('created_at', '<', Carbon::parse($filters['to'])->addDay()->startOfDay());
        }

        return $query->paginate((int) ($filters['per_page'] ?? 20));
    }

    /** The column the reader picked, else newest first; id breaks ties between events of the same second. */
    private function inListOrder(Builder $query, ?string $sort): Builder
    {
        // Time alone stays on its index
        if ($sort === 'time_asc') {
            return $query->oldest()->oldest('id');
        }
        ListSort::apply($query, $sort, $this->sortColumns());

        return $query->latest()->latest('id');
    }

    /**
     * What each column but the time orders by; an event without an account has no user, so it sorts last there.
     *
     * @return array<string, string>
     */
    private function sortColumns(): array
    {
        $accountName = '(SELECT users.name FROM users WHERE users.id = login_events.user_id)';

        return [
            'user' => ListSort::text(ListSort::personName($accountName, 'login_events.user_id')),
            'event' => ListSort::rank('login_events.event', array_column(LoginEventType::cases(), 'value')),
            'ip' => ListSort::ip('login_events.ip'),
            'place' => ListSort::text('login_events.location'),
            'device' => ListSort::text(ListSort::joined('login_events.os', 'login_events.browser')),
        ];
    }
}
