<?php

// The labels Common assets carry now, offered by the transfer dialog so the same place keeps one name.

namespace Tests\Feature;

use App\Models\Asset\Asset;
use App\Models\Permission\RolePermission;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AssetCommonLabelsTest extends TestCase
{
    use RefreshDatabase;

    private function userWith(string $permission): User
    {
        $user = User::factory()->create(['role' => 'user']);
        RolePermission::create(['role_id' => $user->role_id, 'permission' => $permission, 'allowed' => true]);

        return $user;
    }

    public function test_it_counts_common_assets_by_label_and_leaves_the_rest_out(): void
    {
        foreach (['Rack 2', 'Rack 1', 'Rack 2'] as $label) {
            Asset::factory()->create(['status' => 'common', 'owner' => $label, 'owner_employee_id' => null]);
        }
        Asset::factory()->create(['status' => 'common', 'owner' => null, 'owner_employee_id' => null]);
        Asset::factory()->create(['status' => 'common', 'owner' => '', 'owner_employee_id' => null]);
        // Back in store or retired: the label is no longer in use
        Asset::factory()->create(['status' => 'ready', 'owner' => 'Old rack', 'owner_employee_id' => null]);
        Asset::factory()->create(['status' => 'writeoff', 'owner' => 'Old rack', 'owner_employee_id' => null]);

        $this->actingAs($this->userWith('assets.transfer'));

        $this->getJson('/api/assets/common-labels')->assertOk()->assertExactJson(['data' => [
            ['label' => 'Rack 1', 'assets_count' => 1],
            ['label' => 'Rack 2', 'assets_count' => 2],
        ]]);
    }

    public function test_only_somebody_who_can_transfer_may_ask(): void
    {
        $this->actingAs($this->userWith('assets.view'));

        $this->getJson('/api/assets/common-labels')->assertForbidden();
    }
}
