<?php

// Each ticket keeps the targets its SLA deadlines were counted from, so a closed case shows what it was measured by.

use App\Services\Ticket\TicketDeadlineService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tickets', function (Blueprint $table) {
            $table->unsignedInteger('sla_response_minutes')->nullable()->after('sla_response_due_at');
            $table->unsignedInteger('sla_resolve_hours')->nullable()->after('sla_resolve_due_at');
            $table->string('sla_resolve_clock', 10)->nullable()->after('sla_resolve_hours');
            $table->string('sla_resolve_rule', 20)->nullable()->after('sla_resolve_clock');
            $table->string('sla_resolve_rule_value', 64)->nullable()->after('sla_resolve_rule');
        });

        // Open cases follow today's rules anyway, so they are stamped now; a closed case's past target is unknown and stays empty
        app(TicketDeadlineService::class)->recomputeOpen();
    }

    public function down(): void
    {
        Schema::table('tickets', function (Blueprint $table) {
            $table->dropColumn(['sla_response_minutes', 'sla_resolve_hours', 'sla_resolve_clock', 'sla_resolve_rule', 'sla_resolve_rule_value']);
        });
    }
};
