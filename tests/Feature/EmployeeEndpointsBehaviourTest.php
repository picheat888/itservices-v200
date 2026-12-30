<?php

// Employee directory, overview and the detail tabs: answer shapes.

namespace Tests\Feature;

use App\Models\Asset\Asset;
use App\Models\Employee\Employee;
use App\Models\Request\ServiceRequest;
use App\Models\Ticket\Ticket;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EmployeeEndpointsBehaviourTest extends TestCase
{
    use RefreshDatabase;

    private function super(): User
    {
        return User::factory()->create(['role' => 'super']);
    }

    public function test_the_directory_and_overview_answer_shapes(): void
    {
        $this->actingAs($this->super());
        Employee::create(['first_name' => 'Somchai', 'last_name' => 'Dee', 'status' => 'active']);

        $this->assertSame(['total', 'per_page', 'current_page', 'last_page'], array_keys($this->getJson('/api/employees')->assertOk()->json('meta')));
        $this->assertSame(
            ['total', 'new_hires', 'active', 'resigned', 'resigned_in_period', 'no_account', 'hires_trend', 'recent', 'recent_resignations'],
            array_keys($this->getJson('/api/employees/summary')->assertOk()->json()),
        );
    }

    public function test_the_detail_tabs_row_keys(): void
    {
        $this->actingAs($this->super());
        $employee = Employee::create(['first_name' => 'Somchai', 'last_name' => 'Dee', 'status' => 'active']);
        Asset::factory()->create(['status' => 'deployed', 'owner_employee_id' => $employee->id]);
        Ticket::factory()->create(['requester_id' => $employee->id]);
        ServiceRequest::create(['reference' => 'RQ-2026-0001', 'type' => 'computer', 'origin' => 'direct', 'requester_name' => 'Somchai',
            'title' => 'Request', 'reason' => 'Needed.', 'status' => 'pending', 'employee_id' => $employee->id]);

        $this->assertSame(['id', 'asset_code', 'tag', 'brand', 'model', 'model_photo_url', 'type', 'type_th', 'serial', 'status', 'owned_since'], array_keys($this->getJson("/api/employees/{$employee->id}/assets")->assertOk()->json('data.0')));
        $this->assertSame(['id', 'ticket_no', 'subject', 'category', 'priority', 'status', 'created_at'], array_keys($this->getJson("/api/employees/{$employee->id}/tickets")->assertOk()->json('data.0')));
        $this->assertSame(['id', 'reference', 'type', 'origin', 'status', 'created_at'], array_keys($this->getJson("/api/employees/{$employee->id}/requests")->assertOk()->json('data.0')));
        $this->getJson("/api/employees/{$employee->id}/access")->assertOk();
    }
}
