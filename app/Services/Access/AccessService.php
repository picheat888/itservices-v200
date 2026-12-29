<?php

namespace App\Services\Access;

use App\Models\Access\AccessMembership;
use App\Models\Access\EmailGroup;
use App\Models\Access\FileShare;
use App\Models\Access\SocialPlatform;
use App\Models\Access\Software;
use App\Models\AuditLog;
use App\Models\Employee\Employee;
use App\Support\EmailTable;
use App\Support\OverviewPeriod;
use App\Support\SystemTime;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class AccessService
{
    public function __construct(private readonly ResourceLogoService $logos) {}

    /**
     * Grants an employee access; a second active grant for the same resource and employee is refused.
     *
     * @param  array{access_level?: string|null, purpose?: string|null, granted_at?: string|null}  $attrs
     */
    public function grant(Model $resource, int $employeeId, array $attrs): AccessMembership
    {
        // Lock the resource row so concurrent grants check seats/duplicates one at a time.
        return DB::transaction(function () use ($resource, $employeeId, $attrs): AccessMembership {
            $locked = $resource->newQuery()->lockForUpdate()->findOrFail($resource->getKey());

            // The owner already has the resource (email groups / file shares) — don't also make them a member.
            $owner = $locked->getAttribute('owner_employee_id');
            if ($owner !== null && (int) $owner === $employeeId) {
                throw ValidationException::withMessages(['employee_id' => 'is_owner']);
            }

            $exists = $locked->memberships()->active()->where('employee_id', $employeeId)->exists();
            if ($exists) {
                throw ValidationException::withMessages(['employee_id' => 'already_granted']);
            }

            // Software with a seat count stops at that count; unlimited (null) never fills.
            if ($locked instanceof Software && $locked->seats !== null
                && $locked->memberships()->active()->count() >= $locked->seats) {
                throw ValidationException::withMessages(['employee_id' => 'seats_full']);
            }

            return $locked->memberships()->create([
                'employee_id' => $employeeId,
                'access_level' => $attrs['access_level'] ?? null,
                'purpose' => $attrs['purpose'] ?? null,
                'granted_at' => $attrs['granted_at'] ?? now(),
                'granted_by' => auth()->user()?->id,
            ]);
        });
    }

    /** Inside a transaction: lock the software row and refuse a changed seat count below the licences granted. */
    public function guardSeatCount(Software $software, ?int $seats): void
    {
        $locked = Software::query()->lockForUpdate()->findOrFail($software->getKey());
        if ($seats === null || $seats === $locked->seats) {
            return;
        }

        $inUse = $locked->memberships()->active()->count();
        if ($seats < $inUse) {
            throw new HttpResponseException(response()->json([
                'message' => 'seats_below_in_use',
                'errors' => ['seats' => ['seats_below_in_use']],
                'in_use' => $inUse,
            ], 422));
        }
    }

    /** Soft-revoke (idempotent), stamped with who did it. */
    public function revoke(AccessMembership $membership): AccessMembership
    {
        if (! $membership->revoked_at) {
            $membership->update(['revoked_at' => now(), 'revoked_by' => auth()->id()]);
        }

        return $membership;
    }

    /**
     * When and by whom a member was last added or revoked; null when the resource never had one.
     *
     * @return array{at: string|null, by_name: string|null, by_name_th: string|null}|null
     */
    public function lastMemberChange(Model $resource): ?array
    {
        $added = $resource->memberships()->with('grantedBy.employee')->latest()->latest('id')->first();
        if ($added === null) {
            return null;
        }

        $revoked = $resource->memberships()->whereNotNull('revoked_at')
            ->with('revokedBy.employee')->latest('revoked_at')->latest('id')->first();
        $revokedLast = $revoked !== null && $revoked->revoked_at >= $added->created_at;
        $by = $revokedLast ? $revoked->revokedBy : $added->grantedBy;

        return [
            'at' => SystemTime::dateTime($revokedLast ? $revoked->revoked_at : $added->created_at),
            'by_name' => $by?->name,
            'by_name_th' => $by?->name_th,
        ];
    }

    /**
     * Saves a software edit: seat count checked against granted licences and the logo swapped in one transaction, then the audit.
     *
     * @param  array<string, mixed>  $data  validated fields
     */
    public function updateSoftware(Software $software, array $data, ?UploadedFile $logo): Software
    {
        $before = $software->getOriginal();
        DB::transaction(function () use ($software, $data, $logo): void {
            $this->guardSeatCount($software, $data['seats'] ?? null);
            $software->update($this->logos->apply(Arr::except($data, 'seats_unlimited'), $logo, 'software-logos', $software->logo_path));
        });
        AuditLog::record('Updated software', $software->name, $this->softwareAuditChanges($before, $software), subject: $software);

        return $software;
    }

    /**
     * Audit diff with the product key masked: the log only says it changed, never the key.
     *
     * @param  array<string, mixed>  $before
     * @return array<string, mixed>|null
     */
    private function softwareAuditChanges(array $before, Software $software): ?array
    {
        $changes = AuditLog::changes($before, $software, ['product_key']);
        if ($software->wasChanged('product_key')) {
            $mask = fn (mixed $key): ?string => filled($key) ? '••••' : null;
            $changes['changes']['product_key'] = ['from' => $mask($before['product_key'] ?? null), 'to' => $mask($software->product_key)];
        }

        return $changes;
    }

    /** Deletes software no one holds a licence for (audit first); false while any active member remains. */
    public function deleteSoftware(Software $software): bool
    {
        if ($software->memberships()->active()->exists()) {
            return false;
        }
        AuditLog::recordDeleted('Deleted software', $software->name, $software);
        $software->delete();

        return true;
    }

    /** Takes a licence back (audit first); a seat already revoked is left alone. */
    public function revokeSoftwareMember(Software $software, AccessMembership $membership): void
    {
        if ($membership->revoked_at !== null) {
            return;
        }

        AuditLog::record('Removed member from software', $software->name, ['employee' => $membership->employee?->name], subject: $software);
        $this->revoke($membership);
    }

    /** Sets or clears the owner; the new owner's membership is revoked and the old owner stays on as a member. */
    public function setOwner(Model $resource, ?int $ownerEmployeeId): void
    {
        $previousOwnerId = $resource->getAttribute('owner_employee_id');
        $previousOwnerId = $previousOwnerId !== null ? (int) $previousOwnerId : null;

        $resource->update(['owner_employee_id' => $ownerEmployeeId]);

        if ($ownerEmployeeId !== null) {
            $resource->memberships()->active()->where('employee_id', $ownerEmployeeId)
                ->update(['revoked_at' => now(), 'revoked_by' => auth()->id()]);
        }

        // Demote the replaced owner to a member (skip if it's the same person, or already a member).
        if ($previousOwnerId !== null && $previousOwnerId !== $ownerEmployeeId
            && ! $resource->memberships()->active()->where('employee_id', $previousOwnerId)->exists()) {
            $resource->memberships()->create([
                'employee_id' => $previousOwnerId,
                'access_level' => $resource instanceof FileShare ? 'Read' : null,
                'granted_at' => now(),
                'granted_by' => auth()->user()?->id,
            ]);
        }
    }

    /**
     * Active memberships per resource type, plus the email groups and file shares they own (owner is not a membership).
     *
     * @return array{email_group: Collection, file_share: Collection, social_platform: Collection, software: Collection}
     */
    public function employeeAccess(Employee $employee): array
    {
        $all = AccessMembership::query()->active()
            ->where('employee_id', $employee->id)
            ->with(['resource' => fn ($morphTo) => $morphTo->morphWith([Software::class => ['brand']])])
            ->get();

        $emailMemberships = $all->where('resource_type', 'email_group')->values();
        $fileMemberships = $all->where('resource_type', 'file_share')->values();

        // Owned resources the employee isn't already a member of → synthetic owner rows.
        $ownedEmail = EmailGroup::where('owner_employee_id', $employee->id)
            ->whereNotIn('id', $emailMemberships->pluck('resource_id'))->get();
        $ownedFile = FileShare::where('owner_employee_id', $employee->id)
            ->whereNotIn('id', $fileMemberships->pluck('resource_id'))->get();

        return [
            'email_group' => $emailMemberships->concat($ownedEmail->map($this->ownerRow(...)))->values(),
            'file_share' => $fileMemberships->concat($ownedFile->map($this->ownerRow(...)))->values(),
            'social_platform' => $all->where('resource_type', 'social_platform')->values(),
            'software' => $all->where('resource_type', 'software')->values(),
        ];
    }

    /**
     * Grants still on plus resources still owned, counted as the Access overview counts them.
     *
     * @return array{grants: int, owned: int, total: int}
     */
    public function outstandingFor(Employee $employee): array
    {
        $grants = AccessMembership::query()->active()->where('employee_id', $employee->id)->count();
        $owned = EmailGroup::where('owner_employee_id', $employee->id)->count()
            + FileShare::where('owner_employee_id', $employee->id)->count();

        return ['grants' => $grants, 'owned' => $owned, 'total' => $grants + $owned];
    }

    /** What outstandingFor() counts as the one offboarding mail table: grants first, then owned resources. */
    public function outstandingTableFor(Employee $employee): string
    {
        $rows = AccessMembership::query()->active()
            ->with('resource')
            ->where('employee_id', $employee->id)
            ->get()
            ->map(fn (AccessMembership $m) => $this->accessRow($m->resource, $m->resource_type, $this->heldAs($m)))
            ->concat(
                EmailGroup::where('owner_employee_id', $employee->id)->get()
                    ->map(fn (EmailGroup $g) => $this->accessRow($g, 'email_group', 'Owner'))
            )
            ->concat(
                FileShare::where('owner_employee_id', $employee->id)->get()
                    ->map(fn (FileShare $share) => $this->accessRow($share, 'file_share', 'Owner'))
            );

        return EmailTable::render(self::ACCESS_HEADERS, $rows->values()->all(), [], self::ACCESS_WIDTHS, self::ACCESS_WRAP);
    }

    /** What each registry is called in a message to a person. */
    private const TYPE_LABELS = [
        'email_group' => 'Email group',
        'file_share' => 'File share',
        'social_platform' => 'Social platform',
        'software' => 'Software',
    ];

    /** The column a resource is searched by at the other end; software has none. */
    private const ADDRESS_COLUMNS = [
        'email_group' => 'email',
        'file_share' => 'path',
        'social_platform' => 'url',
    ];

    /** Stored level => screen words, as the Access Directory shows them ("Write" reads "Read/Write"). */
    private const LEVEL_LABELS = ['Read' => 'Read', 'Write' => 'Read/Write'];

    public const ACCESS_HEADERS = ['Code', 'Type', 'Name', 'Resource', 'Held as'];

    public const ACCESS_WIDTHS = ['12%', '15%', '25%', '32%', '16%'];

    /** Name and Resource: the two columns carrying a long value with nowhere natural to break. */
    public const ACCESS_WRAP = [2, 3];

    /** How the access is held, in the Access Directory words; never blank. */
    private function heldAs(AccessMembership $membership): string
    {
        $level = (string) $membership->access_level;

        return $level === '' ? 'Member' : (self::LEVEL_LABELS[$level] ?? $level);
    }

    /**
     * One row of the table; every cell goes through text() so typed names never reach the mail as markup.
     *
     * @return list<string>
     */
    private function accessRow(?Model $resource, string $morphKey, string $heldAs): array
    {
        $addressColumn = self::ADDRESS_COLUMNS[$morphKey] ?? null;
        $address = $addressColumn === null ? null : $resource?->getAttribute($addressColumn);

        return [
            EmailTable::text((string) ($resource?->code ?? '-'), 20),
            EmailTable::text(self::TYPE_LABELS[$morphKey] ?? $morphKey),
            EmailTable::text((string) ($resource?->name ?? '(deleted resource)'), 40),
            EmailTable::text(filled($address) ? (string) $address : '-', 48),
            EmailTable::text($heldAs, 24),
        ];
    }

    /**
     * The Access Directory overview figures: per-channel counts, grant total, hygiene checks and top resources.
     *
     * @return array<string, mixed>
     */
    public function dashboard(?OverviewPeriod $period = null): array
    {
        $period ??= OverviewPeriod::allTime();

        // Active grants by morph type, plus the period's churn (grants issued vs revoked)
        // so the UI can show a signed net change per channel.
        $activeByType = AccessMembership::query()->active()
            ->selectRaw('resource_type, COUNT(*) as c')->groupBy('resource_type')->pluck('c', 'resource_type');
        $createdByType = $period->apply(AccessMembership::query(), 'created_at')
            ->selectRaw('resource_type, COUNT(*) as c')->groupBy('resource_type')->pluck('c', 'resource_type');
        $revokedByType = $period->apply(AccessMembership::query()->whereNotNull('revoked_at'), 'revoked_at')
            ->selectRaw('resource_type, COUNT(*) as c')->groupBy('resource_type')->pluck('c', 'resource_type');

        $stat = fn (string $model, string $type): array => [
            'resources' => (int) $model::count(),
            'grants' => (int) ($activeByType[$type] ?? 0),
            // Net change in the period: positive = grew, negative = shrank.
            'net_in_period' => (int) ($createdByType[$type] ?? 0) - (int) ($revokedByType[$type] ?? 0),
        ];

        $channels = [
            'email_groups' => $stat(EmailGroup::class, 'email_group'),
            'file_shares' => $stat(FileShare::class, 'file_share'),
            'social' => $stat(SocialPlatform::class, 'social_platform'),
            'software' => $stat(Software::class, 'software'),
        ];

        // Governance hygiene, with per-item detail lists so each status row can
        // open a drill-down: resources (of any kind) with no active member,
        // resources missing an owner, and resigned employees still holding a grant.
        $kinds = [
            ['model' => EmailGroup::class, 'kind' => 'email-groups'],
            ['model' => FileShare::class, 'kind' => 'file-shares'],
            ['model' => SocialPlatform::class, 'kind' => 'social-platforms'],
            ['model' => Software::class, 'kind' => 'software'],
        ];

        // No active member — checked across all four registries.
        $emptyList = collect($kinds)->flatMap(fn (array $c) => $c['model']::query()
            ->whereDoesntHave('memberships', fn ($q) => $q->active())
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($m) => ['kind' => $c['kind'], 'id' => $m->id, 'name' => $m->name]))->values();

        // Missing owner — only email groups and file shares carry an owner.
        $noOwnerList = FileShare::whereNull('owner_employee_id')->orderBy('name')->get(['id', 'name'])
            ->map(fn ($s) => ['kind' => 'file-shares', 'id' => $s->id, 'name' => $s->name])
            ->concat(EmailGroup::whereNull('owner_employee_id')->orderBy('name')->get(['id', 'name'])
                ->map(fn ($g) => ['kind' => 'email-groups', 'id' => $g->id, 'name' => $g->name]))
            ->values();

        // Active grants still held by resigned employees — one row per grant so the
        // drill-down shows who holds what.
        $resignedGrants = AccessMembership::query()->active()
            ->whereHas('employee', fn ($q) => $q->where('status', 'resigned'))
            ->with(['employee', 'resource'])->get();
        $kindByType = [
            'email_group' => 'email-groups', 'file_share' => 'file-shares',
            'social_platform' => 'social-platforms', 'software' => 'software',
        ];
        // Sorted by person, then by resource: a work queue that reshuffles between visits is
        // one you cannot work down. The query itself has no ORDER BY, so the order was
        // whatever the database happened to return.
        $resignedList = $resignedGrants->map(fn (AccessMembership $m) => [
            'kind' => $kindByType[$m->resource_type] ?? 'software',
            'id' => $m->resource_id,
            // The grant's own id, so the drill-down can revoke it in place through the
            // registry's existing endpoint — which keeps that registry's edit permission
            // in the loop instead of inventing a gate-free shortcut.
            'membership_id' => $m->id,
            'name' => $m->resource?->name,
            'employee' => $m->employee?->name,
            'employee_th' => $m->employee?->name_th,
        ])->sortBy([['employee', 'asc'], ['name', 'asc']])->values();

        // Resources still OWNED by someone who has left. Ownership is not a membership row,
        // so this never surfaced anywhere — yet the resource has a named custodian who is
        // gone, which is the same problem as having no owner at all and takes the same
        // remedy, so it joins the ownerless list rather than the revoke queue.
        $ownerResigned = fn ($q) => $q->where('status', 'resigned');
        $resignedOwned = FileShare::whereHas('owner', $ownerResigned)->with('owner')->orderBy('name')->get()
            ->map(fn (FileShare $s) => [
                'kind' => 'file-shares', 'id' => $s->id, 'name' => $s->name,
                'employee' => $s->owner?->name, 'employee_th' => $s->owner?->name_th, 'reason' => 'resigned',
            ])
            ->concat(EmailGroup::whereHas('owner', $ownerResigned)->with('owner')->orderBy('name')->get()
                ->map(fn (EmailGroup $g) => [
                    'kind' => 'email-groups', 'id' => $g->id, 'name' => $g->name,
                    'employee' => $g->owner?->name, 'employee_th' => $g->owner?->name_th, 'reason' => 'resigned',
                ]))
            ->values();

        // Ownership gaps are one job with one remedy — find a custodian — whether the
        // resource never had an owner or its owner has left. They travel as one list with a
        // reason on each row so the drill-down can still tell them apart; the ones with a
        // name to hand over from come first.
        $ownerlessIssues = $resignedOwned->concat(
            $noOwnerList->map(fn (array $row) => $row + ['employee' => null, 'employee_th' => null, 'reason' => 'none'])
        )->values();

        return [
            'channels' => $channels,
            'total_grants' => (int) array_sum(array_column($channels, 'grants')),
            'governance' => [
                'empty_resources' => $emptyList->count(),
                'empty_sample' => $emptyList->first()['name'] ?? null,
                'no_owner' => $ownerlessIssues->count(),
                'owners_complete' => $ownerlessIssues->isEmpty(),
                // Counts the rows the drill-down actually lists, not the distinct people
                // behind them — the card said 1 while the list showed 3 because one is a
                // headcount and the other a work queue. Every other row on this card counts
                // items to fix, so this one does too.
                'resigned_holders' => $resignedList->count(),
                'added_in_period' => (int) $period->apply(AccessMembership::query()->active(), 'created_at')->count(),
                'issues' => [
                    'empty' => $emptyList,
                    'no_owner' => $ownerlessIssues,
                    'resigned' => $resignedList,
                ],
            ],
            'top_resources' => $this->topResources(6),
        ];
    }

    /**
     * The most-granted resources across the four types, with the tab key and a detail line.
     *
     * @return array<int, array{id: int, name: string, detail: string|null, logo: string|null, kind: string, grants: int}>
     */
    private function topResources(int $limit): array
    {
        $activeCount = ['memberships as grants' => fn ($q) => $q->active()];
        $rows = collect();

        EmailGroup::query()->withCount($activeCount)->get(['id', 'name', 'email'])
            ->each(fn ($r) => $rows->push(['id' => $r->id, 'name' => $r->name, 'detail' => $r->email, 'logo' => null, 'kind' => 'email-groups', 'grants' => (int) $r->grants]));

        FileShare::query()->withCount($activeCount)->get(['id', 'name', 'path'])
            ->each(fn ($r) => $rows->push(['id' => $r->id, 'name' => $r->name, 'detail' => $r->path, 'logo' => null, 'kind' => 'file-shares', 'grants' => (int) $r->grants]));

        SocialPlatform::query()->withCount($activeCount)->get(['id', 'name', 'url', 'logo_path'])
            ->each(fn ($r) => $rows->push(['id' => $r->id, 'name' => $r->name, 'detail' => $r->url, 'logo' => $r->logo_url, 'kind' => 'social-platforms', 'grants' => (int) $r->grants]));

        Software::query()->with('brand')->withCount($activeCount)->get(['id', 'name', 'brand_id', 'logo_path'])
            ->each(fn ($r) => $rows->push(['id' => $r->id, 'name' => $r->name, 'detail' => $r->brand?->name, 'logo' => $r->logo_url, 'kind' => 'software', 'grants' => (int) $r->grants]));

        return $rows->sortByDesc('grants')->take($limit)->values()->all();
    }

    /** An owned resource as a membership-shaped row with a negative id, so it never clashes with a real one. */
    private function ownerRow(Model $resource): AccessMembership
    {
        $m = new AccessMembership;
        $m->id = -$resource->id;
        $m->resource_id = $resource->id;
        $m->access_level = null;
        $m->purpose = null;
        $m->granted_at = null;
        $m->setRelation('resource', $resource);

        return $m;
    }
}
