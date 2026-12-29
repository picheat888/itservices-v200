<?php

namespace App\Http\Controllers\Api\Access;

use App\Http\Controllers\Controller;
use App\Http\Requests\Access\StoreAccessMembershipRequest;
use App\Http\Requests\Access\StoreSocialPlatformRequest;
use App\Http\Resources\Access\AccessMembershipResource;
use App\Http\Resources\Access\SocialPlatformResource;
use App\Models\Access\AccessMembership;
use App\Models\Access\SocialPlatform;
use App\Models\AuditLog;
use App\Services\Access\AccessService;
use App\Services\Access\ResourceLogoService;
use Illuminate\Http\JsonResponse;

class SocialPlatformController extends Controller
{
    public function __construct(private ResourceLogoService $logos) {}

    /** List all social/internet platforms. */
    public function index(): JsonResponse
    {
        return SocialPlatformResource::collection(SocialPlatform::with(['memberships' => fn ($q) => $q->active()->with('employee')->orderBy('id')->limit(SocialPlatformResource::PREVIEW_MEMBERS), 'creator.employee', 'updater.employee'])->withCount(['memberships as members_count' => fn ($q) => $q->active()])->orderBy('code')->get())->response();
    }

    /** Create a new social platform. */
    public function store(StoreSocialPlatformRequest $request): JsonResponse
    {
        $sp = SocialPlatform::create($this->logos->apply($request->validated(), $request->file('logo'), 'social-logos'));
        AuditLog::record('Created social platform', $sp->name, subject: $sp);

        return (new SocialPlatformResource($sp))->additional(['message' => 'success'])->response()->setStatusCode(201);
    }

    /** Update an existing social platform. */
    public function update(StoreSocialPlatformRequest $request, SocialPlatform $socialPlatform): JsonResponse
    {
        $before = $socialPlatform->getOriginal();
        $socialPlatform->update($this->logos->apply($request->validated(), $request->file('logo'), 'social-logos', $socialPlatform->logo_path));
        AuditLog::record('Updated social platform', $socialPlatform->name, AuditLog::changes($before, $socialPlatform), subject: $socialPlatform);

        return (new SocialPlatformResource($socialPlatform))->additional(['message' => 'success'])->response();
    }

    /** Delete a social platform, guarding against active members. */
    public function destroy(SocialPlatform $socialPlatform): JsonResponse
    {
        if ($socialPlatform->memberships()->active()->exists()) {
            return response()->json(['message' => 'resource_has_members'], 422);
        }
        AuditLog::recordDeleted('Deleted social platform', $socialPlatform->name, $socialPlatform);
        $socialPlatform->delete();

        return response()->json(['message' => 'success']);
    }

    /** List the active members of a social platform. */
    public function members(SocialPlatform $socialPlatform, AccessService $svc): JsonResponse
    {
        return AccessMembershipResource::collection($socialPlatform->memberships()->active()->with(['employee', 'grantedBy'])->get())
            ->additional(['meta' => ['last_change' => $svc->lastMemberChange($socialPlatform)]])->response();
    }

    /** Grant an employee access to the social platform (null access level). */
    public function addMember(StoreAccessMembershipRequest $request, SocialPlatform $socialPlatform, AccessService $svc): JsonResponse
    {
        $data = $request->validated();
        $m = $svc->grant($socialPlatform, (int) $data['employee_id'], $data);
        AuditLog::record('Added member to social platform', $socialPlatform->name, ['employee' => $m->employee?->name], subject: $socialPlatform);

        return (new AccessMembershipResource($m->load('employee', 'grantedBy')))->additional(['message' => 'success'])->response()->setStatusCode(201);
    }

    /** Soft-revoke a member's access to the social platform. */
    public function revokeMember(SocialPlatform $socialPlatform, AccessMembership $membership, AccessService $svc): JsonResponse
    {
        if ($membership->revoked_at !== null) {
            return response()->json(['message' => 'success']);
        }

        AuditLog::record('Removed member from social platform', $socialPlatform->name, ['employee' => $membership->employee?->name], subject: $socialPlatform);
        $svc->revoke($membership);

        return response()->json(['message' => 'success']);
    }
}
