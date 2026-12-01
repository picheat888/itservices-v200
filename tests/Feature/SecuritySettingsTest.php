<?php

namespace Tests\Feature;

use App\Http\Middleware\CheckSessionTimeout;
use App\Models\AuditLog;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class SecuritySettingsTest extends TestCase
{
    use RefreshDatabase;

    private function super(): User
    {
        return User::factory()->create(['role' => 'super', 'password' => Hash::make('password')]);
    }

    public function test_guests_cannot_read_security_settings(): void
    {
        $this->getJson('/api/settings/security')->assertUnauthorized();
    }

    public function test_security_settings_default_to_disabled(): void
    {
        $this->actingAs($this->super());

        $this->getJson('/api/settings/security')
            ->assertOk()
            ->assertJsonPath('data.session_timeout_minutes', 0)
            ->assertJsonPath('data.password_expiry_days', 0);
    }

    public function test_super_can_update_security_settings(): void
    {
        $this->actingAs($this->super());

        $this->putJson('/api/settings/security', [
            'session_timeout_minutes' => 30,
            'password_expiry_days' => 90,
        ])
            ->assertOk()
            ->assertJsonPath('data.session_timeout_minutes', 30)
            ->assertJsonPath('data.password_expiry_days', 90);

        $this->assertSame('30', AppSetting::get('session_timeout_minutes'));
        $this->assertSame('90', AppSetting::get('password_expiry_days'));
    }

    /** The audit row names only the settings that changed, with old and new value; an unchanged save writes none (PRM-7). */
    public function test_the_audit_log_keeps_what_each_changed_setting_was_and_became(): void
    {
        $admin = $this->super();
        $admin->forceFill(['password_changed_at' => now()])->save();
        $this->actingAs($admin);
        AppSetting::put('session_timeout_minutes', '30');
        AppSetting::put('password_expiry_days', '90');

        $this->putJson('/api/settings/security', [
            'session_timeout_minutes' => 30,
            'password_expiry_days' => 90,
            'audit_log_days' => 1,
            'device_limit' => 2,
        ])->assertOk();

        $log = AuditLog::where('action', 'Updated security settings')->sole();
        $this->assertSame('audit_log_days, device_limit', $log->target);
        $this->assertSame([
            'audit_log_days' => ['from' => 0, 'to' => 1],
            'device_limit' => ['from' => 0, 'to' => 2],
        ], $log->details['changes']);

        $this->putJson('/api/settings/security', [
            'session_timeout_minutes' => 30,
            'password_expiry_days' => 90,
            'audit_log_days' => 1,
            'device_limit' => 2,
        ])->assertOk();

        $this->assertSame(1, AuditLog::where('action', 'Updated security settings')->count());
    }

    public function test_the_session_timeout_cannot_outlast_the_server_session(): void
    {
        config(['session.lifetime' => 120]);
        $this->actingAs($this->super());

        $this->putJson('/api/settings/security', ['session_timeout_minutes' => 240, 'password_expiry_days' => 0])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('session_timeout_minutes');
        $this->putJson('/api/settings/security', ['session_timeout_minutes' => 120, 'password_expiry_days' => 0])->assertOk();
    }

    public function test_security_settings_report_the_timeout_the_server_enforces(): void
    {
        config(['session.lifetime' => 120]);
        $this->actingAs($this->super());

        // A value saved before the cap (or before the session lifetime was lowered) is cut to the session lifetime
        AppSetting::put('session_timeout_minutes', '240');
        $this->getJson('/api/settings/security')
            ->assertOk()
            ->assertJsonPath('data.session_timeout_minutes', 240)
            ->assertJsonPath('data.session_lifetime_minutes', 120)
            ->assertJsonPath('data.session_timeout_effective_minutes', 120);

        AppSetting::put('session_timeout_minutes', '30');
        $this->getJson('/api/settings/security')->assertJsonPath('data.session_timeout_effective_minutes', 30);

        AppSetting::put('session_timeout_minutes', '0');
        $this->getJson('/api/settings/security')->assertJsonPath('data.session_timeout_effective_minutes', 0);
    }

    /** The (i) beside the expiry setting reads the warning lead time from here; it comes from the code and a save cannot change it. */
    public function test_security_settings_report_the_password_expiry_warning_days_read_only(): void
    {
        $this->actingAs($this->super());

        $this->getJson('/api/settings/security')
            ->assertOk()
            ->assertJsonPath('data.password_expiry_warning_days', User::PASSWORD_EXPIRY_WARNING_DAYS);

        $this->putJson('/api/settings/security', [
            'session_timeout_minutes' => 0,
            'password_expiry_days' => 90,
            'password_expiry_warning_days' => 3,
        ])
            ->assertOk()
            ->assertJsonPath('data.password_expiry_warning_days', User::PASSWORD_EXPIRY_WARNING_DAYS);

        $this->assertNull(AppSetting::get('password_expiry_warning_days'));
    }

    public function test_non_super_cannot_update_security_settings(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'user']));

        $this->putJson('/api/settings/security', [
            'session_timeout_minutes' => 30,
            'password_expiry_days' => 90,
        ])->assertForbidden();
    }

    public function test_granted_user_can_update_security_settings(): void
    {
        $user = User::factory()->create(['role' => 'admin']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => 'settings.security', 'allowed' => true]);

        $this->actingAs($user)
            ->putJson('/api/settings/security', ['session_timeout_minutes' => 15, 'password_expiry_days' => 0])
            ->assertOk()
            ->assertJsonPath('data.session_timeout_minutes', 15);
    }

    public function test_change_password_rejects_wrong_current_password(): void
    {
        $this->actingAs($this->super());

        $this->putJson('/api/password', [
            'current_password' => 'wrong-password',
            'password' => 'New-Secret123!',
            'password_confirmation' => 'New-Secret123!',
        ])->assertStatus(422);
    }

    public function test_wrong_current_password_message_names_the_current_password(): void
    {
        $this->actingAs($this->super());
        $payload = ['current_password' => 'wrong-password', 'password' => 'New-Secret123!', 'password_confirmation' => 'New-Secret123!'];

        $this->withHeader('X-Locale', 'th')->putJson('/api/password', $payload)
            ->assertJsonPath('errors.current_password.0', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
        $this->withHeader('X-Locale', 'en')->putJson('/api/password', $payload)
            ->assertJsonPath('errors.current_password.0', 'Your current password is incorrect.');
    }

    public function test_change_password_updates_hash_and_timestamp(): void
    {
        $user = $this->super();
        $this->actingAs($user);

        $this->putJson('/api/password', [
            'current_password' => 'password',
            'password' => 'New-Secret123!',
            'password_confirmation' => 'New-Secret123!',
        ])->assertOk();

        $user->refresh();
        $this->assertTrue(Hash::check('New-Secret123!', $user->password));
        $this->assertNotNull($user->password_changed_at);
    }

    public function test_me_reports_password_expired_when_policy_exceeded(): void
    {
        AppSetting::put('password_expiry_days', '30');

        $user = User::factory()->create([
            'role' => 'user',
            'password_changed_at' => now()->subDays(40),
        ]);
        $this->actingAs($user);

        $this->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('data.password_expired', true);
    }

    public function test_me_reports_not_expired_when_recently_changed(): void
    {
        AppSetting::put('password_expiry_days', '30');

        $user = User::factory()->create([
            'role' => 'user',
            'password_changed_at' => now()->subDays(5),
        ]);
        $this->actingAs($user);

        $this->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('data.password_expired', false);
    }

    /** Builds a session-backed request for the given user to drive the middleware directly. */
    private function sessionRequest(User $user, ?int $lastActivity): Request
    {
        // The SPA's request: a browser tab gets the login page instead (C1)
        $request = Request::create('/api/me', 'GET', server: ['HTTP_ACCEPT' => 'application/json']);
        $session = new Store('test', new ArraySessionHandler(120));
        if ($lastActivity !== null) {
            $session->put(CheckSessionTimeout::IDLE_CLOCK, 'test-clock');
            Cache::put(CheckSessionTimeout::clockKey('test-clock'), $lastActivity, 3600);
        }
        $request->setLaravelSession($session);
        $request->setUserResolver(fn () => $user);

        return $request;
    }

    public function test_idle_session_times_out_with_401_not_500(): void
    {
        AppSetting::put('session_timeout_minutes', '30');
        $request = $this->sessionRequest(User::factory()->create(), time() - 32 * 60);

        $response = app(CheckSessionTimeout::class)
            ->handle($request, fn () => response('next'));

        $this->assertSame(401, $response->getStatusCode());
        $this->assertStringContainsString('session_expired', (string) $response->getContent());
    }

    public function test_active_session_within_timeout_passes(): void
    {
        AppSetting::put('session_timeout_minutes', '30');
        $request = $this->sessionRequest(User::factory()->create(), time() - 60);

        $response = app(CheckSessionTimeout::class)
            ->handle($request, fn () => response('next'));

        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame('next', (string) $response->getContent());
    }

    public function test_session_timeout_skips_when_policy_disabled(): void
    {
        AppSetting::put('session_timeout_minutes', '0');
        $request = $this->sessionRequest(User::factory()->create(), time() - 999999);

        $response = app(CheckSessionTimeout::class)
            ->handle($request, fn () => response('next'));

        $this->assertSame(200, $response->getStatusCode());
    }
}
