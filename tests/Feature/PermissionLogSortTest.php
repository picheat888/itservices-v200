<?php

// The Audit and Login logs order by every column their table headers offer, both ways, with blanks last.

namespace Tests\Feature;

use App\Enums\Auth\LoginEventType;
use App\Models\AuditLog;
use App\Models\Auth\LoginEvent;
use App\Models\Employee\Employee;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PermissionLogSortTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create(['role' => 'super']));
        AuditLog::query()->delete();
    }

    /** @return list<int> the ids in the order the log answers */
    private function ids(string $log, string $query = '', string $locale = 'en'): array
    {
        return array_column($this->getJson("/api/{$log}?{$query}", ['X-Locale' => $locale])->assertOk()->json('data'), 'id');
    }

    private function entry(?string $user, ?string $target, string $createdAt = '2026-01-01 08:00:00'): int
    {
        $entry = new AuditLog(['user_name' => $user, 'action' => 'Created asset', 'target' => $target]);
        $entry->created_at = $createdAt;
        $entry->save();

        return $entry->id;
    }

    /** @param  array<string, mixed>  $attributes */
    private function event(array $attributes): int
    {
        return LoginEvent::create(['event' => LoginEventType::SignedIn, 'created_at' => '2026-01-01 08:00:00', ...$attributes])->id;
    }

    /** @param  array<string, array{list<int>, list<int>}>  $orders  sort key => filled rows ascending, then blank ones */
    private function assertOrders(string $log, array $orders): void
    {
        foreach ($orders as $key => [$filled, $blank]) {
            $this->assertSame([...$filled, ...$blank], $this->ids($log, "sort={$key}_asc"), "{$key} ascending");
            $this->assertSame([...array_reverse($filled), ...$blank], $this->ids($log, "sort={$key}_desc"), "{$key} descending");
        }
    }

    public function test_the_audit_log_orders_by_every_column(): void
    {
        $a = $this->entry('Zed', 'AST-1', '2026-01-03 08:00:00');
        $b = $this->entry('Ann', '', '2026-01-02 08:00:00');
        $c = $this->entry('Max', 'AST-2', '2026-01-01 08:00:00');

        $this->assertOrders('audit-logs', [
            'time' => [[$c, $b, $a], []],
            'user' => [[$b, $c, $a], []],
            'target' => [[$a, $c], [$b]],
        ]);
        // Newest first by itself, also for a column it does not sort by
        foreach (['', 'sort=action_asc', 'sort=password_desc'] as $query) {
            $this->assertSame([$a, $b, $c], $this->ids('audit-logs', $query), $query);
        }
    }

    public function test_the_audit_log_sorts_within_its_filters_and_never_repeats_a_row(): void
    {
        foreach (range(1, 25) as $i) {
            $this->entry('Same', "T{$i}");
        }
        $this->entry('Other', 'T0');

        $page = fn (int $n) => $this->ids('audit-logs', "user=Same&sort=user_asc&per_page=20&page={$n}");
        $this->assertCount(25, array_unique([...$page(1), ...$page(2)]));
    }

    public function test_the_login_log_orders_by_every_column(): void
    {
        $zoe = User::factory()->create(['name' => 'Zoe']);
        $ann = User::factory()->create(['name' => 'Ann']);
        $a = $this->event(['user_id' => $zoe->id, 'ip' => '10.0.0.1', 'location' => 'Rayong', 'os' => 'Windows', 'browser' => 'Edge', 'created_at' => '2026-01-03 08:00:00']);
        $b = $this->event(['user_id' => $ann->id, 'event' => LoginEventType::ForcedOut, 'ip' => '20.0.0.1', 'location' => 'Bangkok', 'os' => 'Windows', 'browser' => 'Chrome', 'created_at' => '2026-01-01 08:00:00']);
        $c = $this->event(['login_name' => 'ghost', 'event' => LoginEventType::Failed, 'created_at' => '2026-01-02 08:00:00']);

        $this->assertOrders('login-events', [
            'time' => [[$b, $c, $a], []],
            'user' => [[$b, $a], [$c]],
            'event' => [[$a, $c, $b], []],
            'ip' => [[$a, $b], [$c]],
            'place' => [[$b, $a], [$c]],
            'device' => [[$b, $a], [$c]],
        ]);
    }

    public function test_login_names_order_by_what_the_reader_sees(): void
    {
        $person = fn (string $en, string $th) => User::factory()->create([
            'name' => "{$en} A",
            'employee_id' => Employee::create(['first_name' => $en, 'last_name' => 'A', 'first_name_th' => $th, 'last_name_th' => 'ก'])->id,
        ]);
        $first = $this->event(['user_id' => $person('Anan', 'ฮานัน')->id]);
        $second = $this->event(['user_id' => $person('Zeta', 'กานต์')->id]);

        $this->assertSame([$first, $second], $this->ids('login-events', 'sort=user_asc'));
        $this->assertSame([$second, $first], $this->ids('login-events', 'sort=user_asc', 'th'));
    }
}
