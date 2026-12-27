<?php

namespace App\Http\Resources\Request;

use App\Enums\Request\ApprovalStatus;
use App\Enums\Request\RequestStatus;
use App\Enums\Request\WorkflowStepKind;
use App\Enums\Ticket\TicketStatus;
use App\Models\Request\RequestApproval;
use App\Models\Request\ServiceRequest;
use App\Support\RequestSchemas;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * A service request with its frozen approval chain and viewer-relative action
 * flags (can_approve / can_reject follow the resolved current approver, not a
 * permission).
 *
 * @mixin ServiceRequest
 */
class ServiceRequestResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $viewer = $request->user();
        $approvals = $this->whenLoaded('approvals');
        $loaded = $this->relationLoaded('approvals') ? $this->approvals : collect();

        $current = $loaded->first(fn (RequestApproval $a) => $a->status === ApprovalStatus::Current);
        $approvalRows = $loaded->filter(fn (RequestApproval $a) => $a->kind === WorkflowStepKind::Approval);
        $doneApprovals = $approvalRows->filter(fn (RequestApproval $a) => in_array($a->status, [ApprovalStatus::Approved, ApprovalStatus::Skipped], true));

        // Either the step is this viewer's by name, or it is open to a group they belong
        // to. A group step answers the same question one press later — the server lets
        // them approve — so a page that hid the button was refusing what the API allowed.
        $canApprove = $viewer !== null
            && $this->status === RequestStatus::Pending
            && $current !== null
            && $current->kind === WorkflowStepKind::Approval
            && $viewer->employee_id !== null
            && ((int) $viewer->employee_id === (int) $current->approver_employee_id
                || $current->acceptsEmployee($viewer->employee));

        return [
            'id' => $this->id,
            'reference' => $this->reference,
            'type' => $this->type?->value,
            'title' => $this->title,
            'reason' => $this->reason,
            // One map keyed by schema field, whether the value sits in the json or
            // in one of the foreign-keyed reference columns.
            'fields' => collect($this->fields ?? [])->except('_display')->merge($this->referenceFields()),
            // Point-in-time labels + resolved values, snapshotted at submit.
            'fields_display' => ($this->fields ?? [])['_display'] ?? [],
            'status' => $this->status?->value,
            'auto_ticket' => $this->auto_ticket,
            // Name and department are the snapshot the request was filed with; code,
            // position and photo come off the live employee record (loaded only for
            // the detail view, which is the one that draws the requester card).
            'requester' => [
                'employee_id' => $this->employee_id,
                'user_id' => $this->user_id,
                'name' => $this->requester_name,
                'department' => $this->department_name,
                // Live Thai twins for the list; the stored name stays the fallback
                'name_th' => $this->whenLoaded('employee', fn () => $this->employee?->name_th),
                'department_th' => $this->whenLoaded('employee', fn () => $this->employee?->department?->name_th),
                'code' => $this->whenLoaded('employee', fn () => $this->employee?->code),
                'position' => $this->whenLoaded('employee', fn () => $this->employee?->position?->title),
                'photo_url' => $this->whenLoaded('employee', fn () => $this->employee?->photo_url),
            ],
            // Why this request exists — 'onboarding' is what makes the list and the
            // detail mark it as a new hire rather than a colleague's own request.
            'origin' => $this->origin?->value,
            // Who filed it. Only interesting when that is somebody other than the
            // owner, so it is null for an ordinary submission.
            'submitted_by' => $this->origin?->isOnBehalf() && $this->submitted_by_user_id !== null
                ? [
                    'user_id' => $this->submitted_by_user_id,
                    'name' => $this->submitted_by_name,
                    'name_th' => $this->relationLoaded('submittedBy') && $this->submittedBy?->relationLoaded('employee') ? $this->submittedBy->employee?->name_th : null,
                ]
                : null,
            'workflow' => [
                'id' => $this->workflow_id,
                'name' => $this->whenLoaded('workflow', fn () => $this->workflow?->name),
            ],
            'ticket' => $this->whenLoaded('ticket', fn () => $this->ticket === null ? null : [
                'id' => $this->ticket->id,
                'ticket_no' => $this->ticket->ticket_no,
                'status' => $this->ticket->status?->value,
                // Who has the case. The IT queue step is where a request actually sits
                // for most of its life, and "waiting" says nothing about whether anybody
                // has picked it up yet.
                'assignee' => $this->ticket->assignee?->name,
                'assignee_th' => $this->ticket->relationLoaded('assignee') && $this->ticket->assignee?->relationLoaded('employee') ? $this->ticket->assignee->employee?->name_th : null,
            ]),
            'approvals' => RequestApprovalResource::collection($approvals),
            // Compact chain summary for table rows (WorkflowMini).
            'progress' => [
                'total' => $approvalRows->count(),
                'done' => $doneApprovals->count(),
                'current_label' => $current?->label,
                'current_approver' => $current?->approver_name,
                'current_approver_th' => $current !== null && $current->relationLoaded('approver') ? $current->approver?->name_th : null,
                'current_approver_position' => $current !== null && $current->relationLoaded('approver') && $current->approver?->relationLoaded('position') ? $current->approver->position?->title : null,
            ],
            'can_approve' => $canApprove,
            'can_cancel' => $viewer !== null && $this->status === RequestStatus::Pending
                && $this->resource->mayBeCancelledBy($viewer, $this->viewerMayCancelAny($request)),
            // Held back while a linked case is still in flight: closing that case is what
            // completes the request, so the button would only ever return the 422 that
            // RequestService::complete answers with.
            'can_complete' => $viewer !== null && $this->status === RequestStatus::Approved
                && $this->viewerMayComplete($request)
                && ! $this->hasCaseInFlight(),
            // Evidence filed with the request. Only on the detail read — a list row
            // has nowhere to show a file and would pay a query per row for it.
            'attachments' => $this->whenLoaded('attachments', fn () => $this->attachments
                ->map(fn ($a) => [
                    'id' => $a->id,
                    'name' => $a->original_name,
                    'size' => $a->size,
                    'mime' => $a->mime,
                    'url' => $a->url(),
                    'created_at' => $a->created_at?->toDateTimeString(),
                ])->values()),
            // The last movement, spelled out: the feed on the dashboard orders by `at` and
            // writes the rest of it as a sentence. Derived here rather than in the SPA so one
            // rule decides what counts as a movement.
            'activity' => $this->lastActivity($approvalRows),
            'approved_at' => $this->approved_at?->toDateTimeString(),
            'rejected_at' => $this->rejected_at?->toDateTimeString(),
            'completed_at' => $this->completed_at?->toDateTimeString(),
            'cancelled_at' => $this->cancelled_at?->toDateTimeString(),
            'cancel_reason' => $this->cancel_reason,
            'cancelled_by' => $this->cancelled_by_name,
            'created_at' => $this->created_at?->toDateTimeString(),
        ];
    }

    /**
     * What happened to this request most recently — the kind of movement, who made it, and
     * when. `kind` travels as a code so the SPA writes the sentence in the reader's
     * language; `by` is the name frozen on the row that moved, never re-resolved.
     *
     * @param  Collection<int, RequestApproval>  $approvalRows
     * @return array{at: string|null, kind: string, by: string|null, by_th: string|null}
     */
    private function lastActivity($approvalRows): array
    {
        $at = $this->last_activity_at?->toDateTimeString();
        $signed = $approvalRows
            ->filter(fn (RequestApproval $a) => $a->acted_at !== null)
            ->sortBy('acted_at')
            ->last();
        $queueRow = $this->relationLoaded('approvals')
            ? $this->approvals->first(fn (RequestApproval $a) => $a->kind === WorkflowStepKind::Completion)
            : null;

        $by = $this->activityBy($signed, $queueRow);

        return match ($this->status) {
            RequestStatus::Rejected => ['at' => $at, 'kind' => 'rejected', 'by' => $signed?->acted_by_name, 'by_th' => $by['signed']],
            // Cancelled by the requester withdrawing it, or by IT closing the case without
            // delivering — the completion row names the second one.
            RequestStatus::Cancelled => ['at' => $at, 'kind' => 'cancelled', 'by' => $this->cancelled_by_name ?? $queueRow?->acted_by_name, 'by_th' => $this->cancelled_by_name === null ? $by['queue'] : null],
            RequestStatus::Completed => ['at' => $at, 'kind' => 'completed', 'by' => $queueRow?->acted_by_name, 'by_th' => $by['queue']],
            RequestStatus::Approved => ['at' => $at, 'kind' => 'approved', 'by' => $signed?->acted_by_name, 'by_th' => $by['signed']],
            // Still in the chain: either somebody has signed a rung, or nothing has happened
            // since it was filed.
            default => $signed !== null
                ? ['at' => $at, 'kind' => 'approved_step', 'by' => $signed->acted_by_name, 'by_th' => $by['signed']]
                : ['at' => $at, 'kind' => 'submitted', 'by' => $this->submitted_by_name, 'by_th' => $by['submitter']],
        };
    }

    /** requests.complete for the viewer, asked once per HTTP request rather than once per row. */
    private function viewerMayComplete(Request $request): bool
    {
        $key = 'service_request_resource.may_complete';
        if (! $request->attributes->has($key)) {
            $request->attributes->set($key, (bool) $request->user()?->hasPermission('requests.complete'));
        }

        return $request->attributes->get($key);
    }

    /** requests.cancel_any for the viewer, asked once per HTTP request. */
    private function viewerMayCancelAny(Request $request): bool
    {
        $key = 'service_request_resource.may_cancel_any';
        if (! $request->attributes->has($key)) {
            $request->attributes->set($key, (bool) $request->user()?->hasPermission('requests.cancel_any'));
        }

        return $request->attributes->get($key);
    }

    /**
     * A linked case still open or in progress owns the delivery — see
     * RequestService::complete for why the manual button stands down for it.
     *
     * Read only from a loaded relation, because a resource must not query. An absent
     * relation counts as in flight: hiding the button costs a detour through the case,
     * while showing it costs a press that comes back 422.
     */
    private function hasCaseInFlight(): bool
    {
        if ($this->ticket_id === null) {
            return false;
        }

        if (! $this->relationLoaded('ticket')) {
            return true;
        }

        return in_array($this->ticket?->status, TicketStatus::live(), true);
    }

    /**
     * The reference columns put back under the schema keys the SPA knows, so the
     * form and the detail view read one shape regardless of where a value lives.
     *
     * @return array<string, int>
     */
    private function referenceFields(): array
    {
        if ($this->type === null) {
            return [];
        }

        $fields = [];
        foreach (RequestSchemas::referenceColumns($this->type) as $key => $column) {
            if ($this->{$column} !== null) {
                $fields[$key] = (int) $this->{$column};
            }
        }

        return $fields;
    }

    /**
     * Thai names of the people an activity line can name, from live employee records.
     *
     * @return array{signed: string|null, queue: string|null, submitter: string|null}
     */
    private function activityBy(?RequestApproval $signed, ?RequestApproval $queueRow): array
    {
        $actor = fn (?RequestApproval $row) => $row?->relationLoaded('actedBy') && $row->actedBy?->relationLoaded('employee') ? $row->actedBy->employee?->name_th : null;
        // Filed by the requester themselves: their own Thai name is the submitter's
        $own = $this->relationLoaded('employee') && $this->submitted_by_name === $this->requester_name ? $this->employee?->name_th : null;

        return ['signed' => $actor($signed), 'queue' => $actor($queueRow), 'submitter' => $own];
    }
}
