<?php

namespace App\Services\Asset;

use App\Enums\Asset\AssetSource;
use App\Enums\Asset\AssetStatus;
use App\Enums\Asset\AssetTransferKind;
use App\Models\Asset\Asset;
use App\Models\Asset\AssetTransfer;
use App\Models\Email\EmailTemplate;
use App\Models\Employee\Employee;
use App\Models\Settings\Location;
use App\Models\Stock\Warehouse;
use App\Models\User;
use App\Notifications\AssetAssignedNotification;
use App\Notifications\AssetOffboardingNotification;
use App\Notifications\AssetRecalledNotification;
use App\Notifications\AssetReturnRequestedNotification;
use App\Notifications\AssetsAssignedNotification;
use App\Notifications\AssetsRecalledNotification;
use App\Services\Email\EmailNotificationService;
use App\Support\DateDisplay;
use App\Support\EmailTable;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

class AssetService
{
    /**
     * Hand-over and recall notices held back while a bulk action runs, keyed by employee id.
     *
     * @var array{assigned: array<int, list<array{asset: Asset, from: ?string, fromLabel: ?string}>>, recalled: array<int, list<array{asset: Asset, subtype: string, holder: Employee}>>}|null
     */
    private ?array $held = null;

    public function __construct(private readonly EmailNotificationService $email) {}

    /**
     * Runs a bulk action in one transaction and then sends each person one bell and one mail
     * for all their assets, instead of one per asset. A failure part-way moves nothing and tells nobody.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    public function batchNotices(callable $work): mixed
    {
        $this->held = ['assigned' => [], 'recalled' => []];
        try {
            $result = DB::transaction($work);
            $held = $this->held;
        } finally {
            $this->held = null;
        }

        foreach ($held['assigned'] as $notices) {
            if (count($notices) === 1) {
                $this->notifyRecipient($notices[0]['asset'], $notices[0]['from'], $notices[0]['fromLabel']);
            } else {
                $this->notifyRecipientMany(collect($notices)->pluck('asset'));
            }
        }
        foreach ($held['recalled'] as $notices) {
            if (count($notices) === 1) {
                $this->notifyRecalledHolder($notices[0]['holder'], $notices[0]['asset'], $notices[0]['subtype']);
            } else {
                $this->notifyRecalledHolderMany($notices[0]['holder'], collect($notices));
            }
        }

        return $result;
    }

    /**
     * The fields every asset mail names, so one machine reads the same in all four.
     * `reference.id` repeats the code: it is the generic placeholder the older templates
     * were written against, and an admin who kept it should not end up with a blank line.
     *
     * @return array<string, string>
     */
    private function assetVars(Asset $asset): array
    {
        return [
            'asset.code' => e((string) $asset->asset_code),
            'asset.model' => e((string) ($asset->model?->name ?? '-')),
            // Category from Master Data, stored mixed TH/EN like the rest of it.
            'asset.type' => e((string) ($asset->category?->name ?: '-')),
            'asset.tag' => e((string) ($asset->tag ?: '-')),
            'reference.id' => e((string) $asset->asset_code),
        ];
    }

    /**
     * The leaver's devices as an email table — what to physically go and collect.
     *
     * Built here rather than written into the template because the rows are data, not
     * wording; an admin editing the mail moves {{asset.table}} around, the same way the
     * request and stock digests hand over {{digest.table}}. Rendered through EmailTable so
     * it survives the mail clients the digests already had to be fixed for.
     *
     * @param  Collection<int, Asset>  $assets
     */
    private function assetTable($assets): string
    {
        return EmailTable::render(
            ['Device', 'Type', 'Serial', 'Tag'],
            // Every cell through text(): it escapes (these are user-entered fields — a serial
            // typed with an ampersand or a stray tag would otherwise reach the message as
            // markup) and clips, so one absurd value cannot turn a row into a paragraph.
            $assets->map(fn (Asset $asset) => [
                EmailTable::text($asset->model?->name ?? $asset->asset_code),
                // The category is the Master Data name, which is stored mixed TH/EN.
                EmailTable::text($asset->category?->name ?: '-'),
                EmailTable::text($asset->serial ?: '-'),
                EmailTable::text($asset->tag ?: '-', 24),
            ])->all(),
            [],
            ['38%', '20%', '24%', '18%'],
            // Device and Serial: the two that carry a long unbroken value.
            [0, 2],
        );
    }

    /**
     * Who is holding the asset, written for a person to read.
     *
     * ownerCode() is the custody trail's identifier and stays a code (EMP-14) because the
     * history has to survive a rename. A mail standing on its own in someone's inbox has no
     * such context, and "Returned by: EMP-14" tells the reader nothing — so the mails name
     * the person, falling back to the free-text label a shared or pooled asset carries.
     */
    private function holderLabel(Asset $asset): ?string
    {
        return $asset->owner_employee_id ? $asset->ownerEmployee?->name : $asset->owner;
    }

    /**
     * Users who can receive assets back into the pool.
     *
     * @return Collection<int, User>
     */
    private function receivers(): Collection
    {
        return User::holdingPermission('assets.receive')->orderBy('id')->get();
    }

    /**
     * Queue one templated mail per recipient. Address-less recipients are logged as skipped
     * by EmailNotificationService rather than dropped silently.
     *
     * @param  iterable<User>  $recipients
     * @param  array<string, string>  $vars
     */
    private function emailEach(iterable $recipients, string $templateKey, array $vars, string $path, string $actionLabel): void
    {
        foreach ($recipients as $recipient) {
            $this->email->sendTemplate(
                $templateKey,
                $recipient->email,
                $vars + ['user.first_name' => e(strtok((string) $recipient->name, ' ') ?: 'there')],
                url('/').$path,
                $actionLabel,
                $recipient->name,
            );
        }
    }

    /**
     * Append a row to the asset's ownership-change history. `kind` says what the move was,
     * so counting hand-overs or returns never has to read the free-text reason.
     */
    private function logTransfer(
        Asset $asset,
        AssetTransferKind $kind,
        ?string $from,
        string $to,
        ?string $reason,
        ?User $performedBy,
    ): void {
        AssetTransfer::create([
            'asset_id' => $asset->id,
            'asset_tag' => $asset->asset_code,
            'asset_model' => $asset->model?->name,
            'kind' => $kind->value,
            'from_owner' => $from,
            'to_owner' => $to,
            'reason' => $reason,
            'performed_by' => $performedBy?->name,
            'performed_by_user_id' => $performedBy?->id,
        ]);
    }

    /**
     * Create an asset from validated data. A blank tag is auto-generated by the
     * model; the first owner is also recorded as the initial owner.
     *
     * @param  array<string, mixed>  $data
     */
    public function create(array $data): Asset
    {
        if (blank($data['asset_code'] ?? null)) {
            unset($data['asset_code']);
        }
        if (blank($data['status'] ?? null)) {
            $data['status'] = AssetStatus::Ready->value;
        }

        $data = $this->resolveOwnerEmployee($data);

        return Asset::create($this->normalizeAcquisition($data));
    }

    /**
     * Register one asset from the form. A code left blank is generated outside the import's code lock, so an
     * import still writing its batch can hold the same code; on that clash the code is generated again, once.
     * A code the user typed is never changed.
     *
     * @param  array<string, mixed>  $data
     */
    public function register(array $data): Asset
    {
        try {
            return $this->create($data);
        } catch (UniqueConstraintViolationException $clash) {
            if (filled($data['asset_code'] ?? null)) {
                throw $clash;
            }

            return $this->create($data);
        }
    }

    /**
     * Update an existing asset, keeping its tag if a blank one is submitted.
     *
     * @param  array<string, mixed>  $data
     */
    public function update(Asset $asset, array $data): Asset
    {
        if (blank($data['asset_code'] ?? null)) {
            unset($data['asset_code']);
        }
        $data = $this->resolveOwnerEmployee($data);
        $asset->update($this->normalizeAcquisition($data));

        return $asset->fresh();
    }

    /**
     * Keep owner_employee_id in step with a directly-supplied owner string on
     * register/edit. When the owner text matches an employee code, link the FK and
     * clear the string (an employee-owned asset stores no owner code — it's read from
     * the employee). A non-matching label (shared/common use) is kept in `owner` with
     * no FK; a blank owner clears both. Leaves everything untouched when the payload
     * carries no `owner` key at all (the normal form path, where ownership is assigned
     * only via Transfer).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function resolveOwnerEmployee(array $data): array
    {
        if (array_key_exists('owner', $data)) {
            $employeeId = filled($data['owner'])
                ? Employee::where('code', $data['owner'])->value('id')
                : null;
            $data['owner_employee_id'] = $employeeId;
            // Employee-owned → keep only the FK; the code is derived from the employee.
            if ($employeeId !== null) {
                $data['owner'] = null;
            }
        }

        return $data;
    }

    /**
     * Normalise acquisition fields by source before saving:
     * - Rented: fee, vendor and lease term are NOT stored on the asset — they belong
     *   to the linked contract and are read from it live (single source of truth).
     *   Any such snapshot fields are cleared, along with purchase/warranty (a lease
     *   has none of its own).
     * - Purchased: clear lease/contract fields; a lifetime warranty has no end date.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function normalizeAcquisition(array $data): array
    {
        if (($data['source'] ?? null) === AssetSource::Rented->value) {
            $data['vendor_id'] = null;
            $data['value'] = 0;
            $data['purchase_date'] = null;
            $data['warranty_end'] = null;
            $data['warranty_lifetime'] = false;

            return $data;
        }

        // Purchased: no contract; a lifetime warranty carries no end date.
        $data['contract_id'] = null;
        if (! empty($data['warranty_lifetime'])) {
            $data['warranty_end'] = null;
        }

        return $data;
    }

    /**
     * Hand an asset to a new owner. Employee mode assigns a real employee and enters
     * "pending acceptance" until they confirm; shared mode assigns a free-text label
     * (ส่วนกลาง) and deploys immediately since there is no person to accept it.
     *
     * @param  array{mode: string, owner_employee_id?: int|null, owner_label?: string|null, location_id: int, reason?: string|null}  $data
     */
    public function transfer(Asset $asset, array $data, ?User $performedBy = null): Asset
    {
        // A pooled asset has no owner — it "leaves" its warehouse, so stamp that
        // warehouse as the custody-trail origin instead of a blank sender.
        $from = $asset->ownerCode() ?: $asset->warehouse?->name;
        // Read before the update overwrites the owner: the mail names a person, the trail a code.
        $fromLabel = $this->holderLabel($asset) ?: $asset->warehouse?->name ?: $from;
        $reason = $data['reason'] ?? null;

        if ($data['mode'] === 'employee') {
            $employee = Employee::findOrFail($data['owner_employee_id']);
            $asset->update([
                // Employee-owned → store only the FK; the code is read from the employee.
                'owner' => null,
                'owner_employee_id' => $employee->id,
                'location_id' => $data['location_id'],
                // Deployed to a person at a location — it has left the pool, so it no
                // longer sits in a warehouse (warehouse ↔ location are mutually exclusive).
                'warehouse_id' => null,
                'status' => AssetStatus::PendingAcceptance,
                'last_reason' => $reason,
            ]);
            $this->logTransfer($asset, AssetTransferKind::Handover, $from, $employee->code, $reason, $performedBy);
            $this->notifyRecipient($asset->fresh('ownerEmployee'), $from, $fromLabel);

            return $asset->fresh();
        }

        // Shared / common use: no person to accept, so it goes straight to the Common
        // (shared-deployed) state — distinct from Deployed so it can be filtered/recalled in bulk.
        $asset->update([
            'owner' => $data['owner_label'],
            'owner_employee_id' => null,
            'location_id' => $data['location_id'],
            // Out of the pool, so no warehouse (see above).
            'warehouse_id' => null,
            'status' => AssetStatus::Common,
            'last_reason' => $reason,
        ]);
        $this->logTransfer($asset, AssetTransferKind::Handover, $from, $data['owner_label'], $reason, $performedBy);

        return $asset->fresh();
    }

    /**
     * Correct where a deployed asset physically sits — the holder moved desk, the asset
     * went with them. Deliberately not a transfer: it writes `location_id` and nothing
     * else (no owner, no status, no warehouse) and sends no bell or mail, because nobody
     * has to accept anything. The move is still recorded on the custody trail as a
     * `Relocate` row so the History tab can show "old place → new place".
     */
    public function relocate(Asset $asset, Location $location, ?User $performedBy = null, ?string $note = null): Asset
    {
        $from = $asset->location?->name;
        $asset->update(['location_id' => $location->id]);
        $this->logTransfer($asset, AssetTransferKind::Relocate, $from, $location->name, $note, $performedBy);

        return $asset->fresh(['location']);
    }

    /** Bell + mail to the recipient of a hand-over, whenever the employee has a login account. */
    private function notifyRecipient(Asset $asset, ?string $from, ?string $fromLabel = null): void
    {
        $employee = $asset->ownerEmployee;
        if (! $employee) {
            return;
        }
        if ($this->held !== null) {
            $this->held['assigned'][$employee->id][] = ['asset' => $asset, 'from' => $from, 'fromLabel' => $fromLabel];

            return;
        }

        $user = User::where('employee_id', $employee->id)->first();
        if ($user) {
            $user->notify(new AssetAssignedNotification($asset, $from));
            $this->emailEach([$user], 'asset.assigned', $this->assetVars($asset) + [
                'asset.from' => e((string) ($fromLabel ?: $from ?: '-')),
            ], '/?dialog=profile&section=assets', 'Accept the hand-over');
        }
    }

    /**
     * One bell + mail naming every asset a bulk hand-over put in one person's name.
     *
     * @param  Collection<int, Asset>  $assets
     */
    private function notifyRecipientMany(Collection $assets): void
    {
        $user = User::where('employee_id', $assets->first()->owner_employee_id)->first();
        if ($user) {
            $user->notify(new AssetsAssignedNotification($assets));
            // A single hand-over's mail switched off silences the bulk one too
            if ($this->templateOn('asset.assigned')) {
                $this->emailEach([$user], 'asset.assigned_many', $this->manyVars($assets), '/?dialog=profile&section=assets', 'Accept the hand-over');
            }
        }
    }

    /** Bell + mail to the employee an asset was pulled back from, whenever they have a login account. */
    private function notifyRecalledHolder(?Employee $holder, Asset $asset, string $subtype): void
    {
        if (! $holder) {
            return;
        }
        if ($this->held !== null) {
            $this->held['recalled'][$holder->id][] = ['asset' => $asset, 'subtype' => $subtype, 'holder' => $holder];

            return;
        }

        $user = User::where('employee_id', $holder->id)->first();
        if ($user) {
            $user->notify(new AssetRecalledNotification($asset, $subtype));
            // One template for both subtypes — see asset.recalled in EmailTemplates.
            $this->emailEach([$user], 'asset.recalled', $this->assetVars($asset), '/?dialog=profile&section=assets', 'Open My Profile');
        }
    }

    /**
     * One bell + mail naming every asset a bulk recall took from one person: taken back if
     * any was in their hands, a cancelled hand-over otherwise.
     *
     * @param  Collection<int, array{asset: Asset, subtype: string, holder: Employee}>  $notices
     */
    private function notifyRecalledHolderMany(Employee $holder, Collection $notices): void
    {
        $user = User::where('employee_id', $holder->id)->first();
        if ($user) {
            $assets = $notices->pluck('asset');
            $subtype = $notices->contains('subtype', 'taken_back') ? 'taken_back' : 'cancelled';
            $user->notify(new AssetsRecalledNotification($assets, $subtype));
            if ($this->templateOn('asset.recalled')) {
                $this->emailEach([$user], 'asset.recalled_many', $this->manyVars($assets), '/?dialog=profile&section=assets', 'Open My Profile');
            }
        }
    }

    /**
     * The count and the device table the many-asset mails carry.
     *
     * @param  Collection<int, Asset>  $assets
     * @return array<string, string>
     */
    private function manyVars(Collection $assets): array
    {
        EloquentCollection::make($assets->all())->loadMissing(['model', 'category']);

        return [
            'asset.count' => (string) $assets->count(),
            'asset.table' => EmailTable::render(
                ['Asset', 'Type', 'Model', 'Tag'],
                $assets->map(fn (Asset $asset) => [
                    EmailTable::text($asset->asset_code),
                    EmailTable::text($asset->category?->name ?: '-'),
                    EmailTable::text($asset->model?->name ?: '-'),
                    EmailTable::text($asset->tag ?: '-', 24),
                ])->values()->all(),
                [],
                ['24%', '22%', '34%', '20%'],
                [2],
            ),
        ];
    }

    private function templateOn(string $key): bool
    {
        return EmailTemplate::where('key', $key)->where('enabled', true)->exists();
    }

    /**
     * Moves the picked assets to a place, skipping any already there so none gets an "A → A" row.
     *
     * @param  Collection<int, Asset>  $assets
     * @return Collection<int, Asset> the ones that moved
     */
    public function relocateMany(Collection $assets, Location $location, ?User $performedBy = null, ?string $note = null): Collection
    {
        $moving = $assets->reject(fn (Asset $a) => $a->location_id === $location->id)->values();
        foreach ($moving as $asset) {
            $this->relocate($asset, $location, $performedBy, $note);
        }

        return $moving;
    }

    /**
     * Why an asset cannot be deleted though its status allows it, with how many records hold it.
     * A custody trail is restrictOnDelete; a ticket's link would be nulled and its repair history lost.
     *
     * @return array{message: string, transfers_count?: int, tickets_count?: int}|null
     */
    public function deletionBlocker(Asset $asset): ?array
    {
        $transfers = $asset->transfers()->count();
        if ($transfers > 0) {
            return ['message' => 'has_history', 'transfers_count' => $transfers];
        }
        $tickets = $asset->tickets()->count();

        return $tickets > 0 ? ['message' => 'has_tickets', 'tickets_count' => $tickets] : null;
    }

    /** Recipient confirms receipt: pending acceptance → deployed, stamping the possession date. */
    public function accept(Asset $asset): Asset
    {
        $asset->update([
            'status' => AssetStatus::Deployed,
            'owned_since' => now(),
        ]);

        return $asset->fresh();
    }

    /** Begin returning a deployed asset: deployed → pending return; alert IT to receive it. */
    public function requestReturn(Asset $asset, ?string $reason = null): Asset
    {
        $holder = $asset->ownerCode();
        $holderLabel = $this->holderLabel($asset) ?: $holder;
        $asset->update([
            'status' => AssetStatus::PendingReturn,
            'last_reason' => $reason,
        ]);

        // Bell alert to everyone who can receive assets back into the pool (permission gates the bell).
        $recipients = $this->receivers();
        if ($recipients->isNotEmpty()) {
            Notification::send($recipients, new AssetReturnRequestedNotification($asset, $holder));
            $this->emailEach($recipients, 'asset.return_requested', $this->assetVars($asset) + [
                'asset.holder' => e((string) ($holderLabel ?: '-')),
            ], '/assets', 'Receive it back');
        }

        return $asset->fresh();
    }

    /**
     * Flags everything an employee still holds as pending return — fired when a resignation
     * lands, so IT sees the hand-back queue without having to open each asset by hand.
     *
     * Deliberately ungated: whoever records the resignation holds employees.resign and need
     * not hold any assets permission. Only what the person actually has in hand moves
     * (deployed / pending acceptance); anything already pending return is left alone rather
     * than ringing IT's bell a second time.
     *
     * Returns how many assets were moved.
     */
    public function requestReturnForEmployee(Employee $employee, ?string $reason = null): int
    {
        $assets = Asset::with(['model', 'category'])
            ->where('owner_employee_id', $employee->id)
            ->whereIn('status', [AssetStatus::Deployed->value, AssetStatus::PendingAcceptance->value])
            ->get();

        if ($assets->isEmpty()) {
            return 0;
        }

        foreach ($assets as $asset) {
            $asset->update([
                'status' => AssetStatus::PendingReturn,
                'last_reason' => $reason,
            ]);
        }

        // One bell for the whole departure, not one per device — see AssetOffboardingNotification.
        $recipients = $this->receivers();
        if ($recipients->isNotEmpty()) {
            Notification::send($recipients, new AssetOffboardingNotification($employee, $assets->count()));
            $this->emailEach($recipients, 'asset.offboarding', [
                'employee.name' => e((string) $employee->name),
                'employee.code' => e((string) $employee->code),
                // Set by resign() before this runs, so the mail can state it. Nullable:
                // a resignation may be recorded without a last day agreed yet.
                'employee.last_working' => DateDisplay::emailDate($employee->last_day),
                'asset.count' => number_format($assets->count()),
                'asset.table' => $this->assetTable($assets),
                'reference.id' => (string) $employee->code,
            ], '/assets', 'Open the assets list');
        }

        return $assets->count();
    }

    /**
     * IT receives a returned asset back into the pool: pending return → ready.
     * When a destination warehouse is supplied, the asset is stored there;
     * otherwise it keeps whatever warehouse it already had.
     */
    public function markReceived(Asset $asset, ?User $performedBy = null, ?string $warehouse = null): Asset
    {
        $from = $asset->ownerCode();
        // Back in the pool = no owner (same as a freshly registered asset); its physical
        // whereabouts are the warehouse — which is also stamped as the custody-trail destination.
        $destName = filled($warehouse) ? $warehouse : $asset->warehouse?->name;
        $asset->update([
            'status' => AssetStatus::Ready,
            'owner' => null,
            // Back in the pool → no employee holds it (clears the write-off block).
            'owner_employee_id' => null,
            // No holder in the pool → no possession date.
            'owned_since' => null,
            // Stored in a warehouse again → no longer deployed at a usage location.
            'location_id' => null,
            'warehouse_id' => Warehouse::resolveId($destName),
        ]);
        $this->logTransfer($asset, AssetTransferKind::Return, $from, (string) $destName, 'Returned to pool', $performedBy);

        return $asset->fresh();
    }

    /**
     * Pull an asset back into the pool (→ ready). Clears the holder and stamps the chosen
     * warehouse, recording the reversal in the custody trail.
     *
     * Ordinarily this undoes a hand-over the recipient never accepted — the wrong person was
     * picked. A force recall (see AssetController::recall) also reaches an asset an employee
     * is actually holding, which is why the bell distinguishes the two.
     */
    public function recall(Asset $asset, ?User $performedBy = null, ?string $warehouse = null, ?string $reason = null): Asset
    {
        // The intended (not-yet-accepted) recipient becomes the custody-trail origin.
        $from = $asset->ownerCode();
        // Read before the update clears them: afterwards there is no holder left to tell.
        $holder = $asset->ownerEmployee;
        $wasHeld = $asset->status === AssetStatus::Deployed;
        $destName = filled($warehouse) ? $warehouse : $asset->warehouse?->name;
        $asset->update([
            'status' => AssetStatus::Ready,
            'owner' => null,
            'owner_employee_id' => null,
            'owned_since' => null,
            'location_id' => null,
            'warehouse_id' => Warehouse::resolveId($destName),
            'last_reason' => $reason,
        ]);
        $this->logTransfer($asset, AssetTransferKind::Recall, $from, (string) $destName, $reason ?: 'Recalled - transfer cancelled', $performedBy);
        $this->notifyRecalledHolder($holder, $asset, $wasHeld ? 'taken_back' : 'cancelled');

        return $asset->fresh();
    }

    /**
     * Undo a write-off (or a return to the lessor) — restore a retired asset back to the Ready pool.
     * Refused once its contract is closed (cancelled or expired): the contract could only close
     * because this asset had left, and bringing it back would leave an asset in service on a
     * contract that has ended. Reopen the contract first.
     */
    public function cancelWriteoff(Asset $asset): Asset
    {
        $contract = $asset->contract;
        abort_if(
            $contract !== null && ($contract->cancelled_at !== null || $contract->expired_at !== null),
            response()->json(['message' => 'contract_closed', 'contract' => $contract?->code, 'code' => $asset->asset_code], 422),
        );

        $asset->update(['status' => AssetStatus::Ready]);

        return $asset->fresh();
    }

    /**
     * Hand rented assets back to their lessor. They leave the register as a write-off (status
     * writeoff, written_off_at/by), so everything that treats a written-off asset as gone still
     * does, and the return itself is stamped in returned_to_vendor_at/by. That fact, not a reason
     * picked from the editable list in Settings, is what tells a return from a loss or a breakage.
     *
     * Only rented assets, and only once back in the pool (Ready) — the same rule as a write-off:
     * anything still out must be recalled or returned first. No reason is asked for; the note
     * (assets.last_reason) is optional. The contract link stays, so the contract keeps counting it.
     *
     * @param  list<int>  $ids
     * @param  ?string  $note  the free-text note (assets.last_reason)
     * @return int the number of assets returned
     */
    public function returnToVendor(array $ids, ?string $note = null): int
    {
        $assets = Asset::whereIn('id', $ids)->get(['id', 'asset_code', 'source', 'status']);

        $notRented = $assets->filter(fn (Asset $asset) => $asset->source !== AssetSource::Rented)->pluck('asset_code');
        abort_if($notRented->isNotEmpty(), response()->json(['message' => 'lessor_not_rented', 'codes' => $notRented->implode(', ')], 422));

        $notReady = $assets->filter(fn (Asset $asset) => $asset->status !== AssetStatus::Ready)->pluck('asset_code');
        abort_if($notReady->isNotEmpty(), response()->json(['message' => 'lessor_not_ready', 'codes' => $notReady->implode(', ')], 422));

        // A query update skips the model's hooks, so the write-off and the return are stamped here.
        $now = now();

        return Asset::whereIn('id', $ids)->update([
            'status' => AssetStatus::Writeoff->value,
            'last_reason' => $note,
            'writeoff_reason_id' => null,
            'written_off_at' => $now,
            'written_off_by' => Auth::id(),
            'returned_to_vendor_at' => $now,
            'returned_to_vendor_by' => Auth::id(),
            'updated_by' => Auth::id(),
        ]);
    }

    /**
     * Apply a single status to many assets at once (used by bulk Write-off).
     * Write-off is only allowed once an asset is back in the pool (Ready) — anything
     * still out (deployed / common / pending) must be recalled or returned first.
     * Returns the number of assets updated.
     *
     * @param  list<int>  $ids
     * @param  ?string  $reason  the free-text note (assets.last_reason)
     * @param  ?int  $writeoffReasonId  the reason picked from the list (assets.writeoff_reason_id)
     */
    public function bulkSetStatus(array $ids, AssetStatus $status, ?string $reason = null, ?int $writeoffReasonId = null): int
    {
        if ($status === AssetStatus::Writeoff) {
            $notReady = Asset::whereIn('id', $ids)->where('status', '!=', AssetStatus::Ready->value)->pluck('asset_code');
            abort_if($notReady->isNotEmpty(), response()->json(['message' => 'writeoff_not_ready', 'codes' => $notReady->implode(', ')], 422));
        }

        return Asset::whereIn('id', $ids)->update([
            'status' => $status->value,
            'last_reason' => $reason,
            // Why, from Settings → Assets; only a write-off carries one.
            'writeoff_reason_id' => $status === AssetStatus::Writeoff ? $writeoffReasonId : null,
            // A query update skips the model's hooks, so the write-off and the editor are stamped here.
            'written_off_at' => $status === AssetStatus::Writeoff ? now() : null,
            'written_off_by' => $status === AssetStatus::Writeoff ? Auth::id() : null,
            'updated_by' => Auth::id(),
        ]);
    }
}
