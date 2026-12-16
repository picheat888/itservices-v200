<?php

namespace Tests\Feature;

use App\Models\Employee\Employee;
use App\Models\Permission\RolePermission;
use App\Models\User;
use App\Services\Monitor\MonitorPairingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class MonitorBoardEndpointTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
    }

    private function userWith(string $role, string ...$permissions): User
    {
        $user = User::factory()->create(['role' => $role]);
        foreach ($permissions as $permission) {
            RolePermission::create(['role_id' => $user->role_id, 'permission' => $permission, 'allowed' => true]);
        }

        return $user;
    }

    private function pairedToken(): string
    {
        $pairing = app(MonitorPairingService::class);
        $issued = $pairing->issueCode('Test agent');
        $pairing->pair($issued['code'], $this->userWith('monitor_admin', 'settings.access', 'settings.monitor'));

        return $pairing->pollPairing($issued['pairing_id'])['device_token'];
    }

    private function lastSeen(): ?string
    {
        return app(MonitorPairingService::class)->status()['last_seen_at'];
    }

    public function test_guest_is_refused_as_unpaired(): void
    {
        $this->getJson('/api/monitor/board')
            ->assertStatus(401)
            ->assertJsonPath('message', 'monitor_unpaired');
    }

    public function test_unknown_token_is_refused(): void
    {
        $this->pairedToken();

        $this->withHeader('X-Monitor-Token', str_repeat('x', 64))->getJson('/api/monitor/board')
            ->assertStatus(401)
            ->assertJsonPath('message', 'monitor_unpaired');
    }

    public function test_paired_tv_reads_the_board_and_is_seen(): void
    {
        $token = $this->pairedToken();
        $this->assertNull($this->lastSeen());

        $this->withHeader('X-Monitor-Token', $token)->getJson('/api/monitor/board')
            ->assertOk()
            ->assertJsonStructure(['data' => ['generated_at', 'sound', 'kpis', 'rows', 'team'], 'message']);

        $this->assertNotNull($this->lastSeen());
    }

    public function test_a_signed_in_user_still_has_to_pair(): void
    {
        $this->actingAs($this->userWith('desk', 'tickets.module', 'tickets.view_all'))
            ->getJson('/api/monitor/board')
            ->assertStatus(401)
            ->assertJsonPath('message', 'monitor_unpaired');
    }

    public function test_there_is_no_signed_in_board_route(): void
    {
        $this->actingAs($this->userWith('desk', 'tickets.module', 'tickets.view_all'))
            ->getJson('/api/monitor/live')
            ->assertNotFound();
    }

    /** A user whose employee record has a stored photo (or none); with the resolve key they are on the board's team. */
    private function staffWithPhoto(bool $resolver = true, bool $photo = true): User
    {
        $employee = Employee::create([
            'first_name' => 'Somchai', 'last_name' => 'Test', 'status' => 'active',
            'photo_path' => $photo ? UploadedFile::fake()->image('face.jpg', 40, 40)->store('employees', 'local') : null,
        ]);
        $user = $resolver ? $this->userWith('resolver', 'tickets.resolve') : User::factory()->create(['role' => 'user']);
        $user->update(['employee_id' => $employee->id]);

        return $user;
    }

    public function test_paired_tv_gets_the_photo_of_someone_on_the_board(): void
    {
        Storage::fake('local');
        $token = $this->pairedToken();
        $staff = $this->staffWithPhoto();

        $response = $this->withHeader('X-Monitor-Token', $token)->get("/api/monitor/people/{$staff->id}/photo");

        $response->assertOk();
        $this->assertSame('image/jpeg', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
    }

    public function test_a_photo_needs_the_paired_token(): void
    {
        Storage::fake('local');
        $this->pairedToken();
        $staff = $this->staffWithPhoto();

        $this->getJson("/api/monitor/people/{$staff->id}/photo")->assertStatus(401)->assertJsonPath('message', 'monitor_unpaired');
        $this->actingAs($this->userWith('desk', 'employees.view'))
            ->getJson("/api/monitor/people/{$staff->id}/photo")
            ->assertStatus(401);
    }

    public function test_without_the_token_an_unknown_id_is_refused_the_same_way(): void
    {
        $this->pairedToken();

        $this->getJson('/api/monitor/people/999999/photo')->assertStatus(401)->assertJsonPath('message', 'monitor_unpaired');
    }

    public function test_the_tv_cannot_open_the_photo_of_someone_the_board_does_not_show(): void
    {
        Storage::fake('local');
        $token = $this->pairedToken();
        $outsider = $this->staffWithPhoto(resolver: false);

        $this->withHeader('X-Monitor-Token', $token)->getJson("/api/monitor/people/{$outsider->id}/photo")->assertNotFound();
    }

    public function test_someone_on_the_board_without_a_photo_is_not_found(): void
    {
        Storage::fake('local');
        $token = $this->pairedToken();
        $staff = $this->staffWithPhoto(photo: false);

        $this->withHeader('X-Monitor-Token', $token)->getJson("/api/monitor/people/{$staff->id}/photo")->assertNotFound();
    }
}
