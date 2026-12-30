<?php

namespace Tests\Feature\Report;

use App\Models\Access\AccessMembership;
use App\Models\Access\EmailGroup;
use App\Models\Access\FileShare;
use App\Models\Access\SocialPlatform;
use App\Models\Access\Software;
use App\Models\Employee\Department;
use App\Models\Employee\Employee;
use App\Models\Permission\Role;
use App\Models\Permission\RolePermission;
use App\Models\Settings\AppSetting;
use App\Models\User;
use App\Services\Report\Access\AccessResourceMembersReport;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\View;
use Tests\Concerns\GrantsReports;
use Tests\TestCase;

/**
 * "ตรวจสอบสมาชิกและเจ้าของ" (access.resource_members): one row per member of the email groups, file
 * shares and social accounts, the tiles, the resource table, and one resource's review sheet (PDF).
 */
class AccessResourceMembersReportTest extends TestCase
{
    use GrantsReports;
    use RefreshDatabase;

    /** @var array<string, AccessMembership> */
    private array $grants;

    /** @var array<string, Model> */
    private array $set;

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['key' => 'super', 'name' => 'Administrator Template', 'is_system' => true]);
        $this->travelTo('2026-09-25 10:00:00');

        $prod = Department::create(['name' => 'Production', 'name_th' => 'ฝ่ายผลิต', 'tag' => 'PD']);
        $qc = Department::create(['name' => 'Quality', 'name_th' => 'ฝ่ายควบคุมคุณภาพ', 'tag' => 'QC']);
        $person = fn (string $code, Department $d, array $extra = []) => Employee::create([
            'code' => $code, 'first_name' => $code, 'last_name' => 'Test', 'department_id' => $d->id, 'status' => 'active', ...$extra,
        ]);
        $a = $person('EMP-A', $prod);
        $b = $person('EMP-B', $qc);
        $c = $person('EMP-C', $prod, ['status' => 'resigned', 'last_day' => '2026-08-31']);
        $d = $person('EMP-D', $qc);

        $this->set = [
            'eg1' => EmailGroup::create(['code' => 'MG-0001', 'name' => 'Production Team', 'email' => 'prod@x.co', 'department_id' => $prod->id, 'owner_employee_id' => $a->id]),
            'fs1' => FileShare::create(['code' => 'FS-0001', 'name' => 'QC Docs', 'path' => '\\\\fs\\qc', 'department_id' => $qc->id, 'owner_employee_id' => $c->id, 'size' => 500, 'size_unit' => 'GB']),
            'fs2' => FileShare::create(['code' => 'FS-0002', 'name' => 'Production Drive', 'path' => '\\\\fs\\prod', 'department_id' => $prod->id, 'size' => 1, 'size_unit' => 'TB']),
            'fs3' => FileShare::create(['code' => 'FS-0003', 'name' => 'QC Scans', 'path' => '\\\\fs\\scan', 'department_id' => $qc->id, 'owner_employee_id' => $b->id, 'size' => 0]),
            'sp1' => SocialPlatform::create(['code' => 'SM-0001', 'name' => 'LINE', 'url' => 'line.me']),
            'sw1' => Software::create(['name' => 'AutoCAD', 'license_type' => 'subscription', 'seats' => 10]),
        ];
        $grant = fn (Model $r, Employee $e, string $at, array $extra = []) => AccessMembership::create([
            'resource_type' => $r->getMorphClass(), 'resource_id' => $r->getKey(), 'employee_id' => $e->id, 'granted_at' => $at, ...$extra,
        ]);

        $this->grants = [
            // QC's person in Production's group: across departments.
            'm1' => $grant($this->set['eg1'], $b, '2026-03-01 09:00'),
            'm2' => $grant($this->set['eg1'], $a, '2026-02-01 09:00'),
            'm3' => $grant($this->set['fs1'], $c, '2026-01-10 09:00', ['access_level' => 'Read']),
            'm4' => $grant($this->set['fs1'], $b, '2026-04-01 09:00', ['access_level' => 'Write']),
            'm5' => $grant($this->set['sp1'], $a, '2026-05-01 09:00'),
            'm6' => $grant($this->set['fs1'], $d, '2026-02-15 09:00', ['revoked_at' => '2026-06-01 10:00']),
            // Software has its own report.
            'm7' => $grant($this->set['sw1'], $a, '2026-03-03 09:00'),
        ];
    }

    /** @param list<string> $permissions */
    private function userWith(?array $permissions = null): User
    {
        $permissions ??= $this->reportRights('access');
        $role = Role::create(['key' => 'rep_'.uniqid(), 'name' => 'Report Test', 'is_system' => false]);
        foreach ($permissions as $permission) {
            RolePermission::create(['role_id' => $role->id, 'permission' => $permission, 'allowed' => true]);
        }

        return User::factory()->create(['role' => $role->key]);
    }

    /** @return list<int> */
    private function ids(string ...$names): array
    {
        return array_map(fn (string $name) => $this->grants[$name]->id, $names);
    }

    /** @return list<int> */
    private function rowIds(string $query = ''): array
    {
        return array_column($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows'.$query)->assertOk()->json('data'), 'id');
    }

    private function pick(string $name): string
    {
        return $this->set[$name]->getMorphClass().':'.$this->set[$name]->getKey();
    }

    public function test_the_list_has_a_row_per_member_and_narrows_by_state_resource_todo_and_department(): void
    {
        $this->assertEqualsCanonicalizing($this->ids('m1', 'm2', 'm3', 'm4', 'm5'), $this->rowIds());
        $this->assertSame($this->ids('m1'), $this->rowIds('?state=cross'));
        $this->assertSame($this->ids('m6'), $this->rowIds('?state=revoked'));
        $this->assertEqualsCanonicalizing($this->ids('m3', 'm4'), $this->rowIds('?resource='.$this->pick('fs1')));
        $this->assertEqualsCanonicalizing($this->ids('m3', 'm4'), $this->rowIds('?todo=leaver'));
        $this->assertSame([], $this->rowIds('?todo=empty'));
        $qc = Department::where('tag', 'QC')->value('id');
        $this->assertEqualsCanonicalizing($this->ids('m3', 'm4'), $this->rowIds('?department_id='.$qc));
        $this->assertEqualsCanonicalizing($this->ids('m3', 'm4'), $this->rowIds('?search=QC+Docs'));
    }

    public function test_search_finds_a_resource_by_its_active_members_code_and_name(): void
    {
        $prod = Department::where('tag', 'PD')->value('id');
        $thai = Employee::create(['code' => 'EMP-M1', 'first_name' => 'Manop', 'last_name' => 'Chai', 'first_name_th' => 'มานพ', 'last_name_th' => 'ใจดี', 'department_id' => $prod, 'status' => 'active']);
        $english = Employee::create(['code' => 'EMP-M2', 'first_name' => 'Malee', 'last_name' => 'Rose', 'department_id' => $prod, 'status' => 'active']);
        $gone = Employee::create(['code' => 'EMP-M3', 'first_name' => 'Ratree', 'last_name' => 'Moon', 'first_name_th' => 'รัตรี', 'department_id' => $prod, 'status' => 'active']);
        $grant = fn (string $resource, Employee $e, array $extra = []) => AccessMembership::create([
            'resource_type' => $this->set[$resource]->getMorphClass(), 'resource_id' => $this->set[$resource]->getKey(), 'employee_id' => $e->id, 'granted_at' => '2026-06-01 09:00', ...$extra,
        ]);
        $r2 = $grant('fs2', $thai);
        $r3 = $grant('fs3', $english);
        $grant('sp1', $gone, ['revoked_at' => '2026-06-02 09:00']);

        // Only the resource the member sits in, by Thai name, English name, code, or the words in any order.
        $this->assertSame([$r2->id], $this->rowIds('?search='.urlencode('มานพ')));
        $this->assertSame([$r2->id], $this->rowIds('?search='.urlencode('ใจดี Manop')));
        $this->assertSame([$r3->id], $this->rowIds('?search=Malee'));
        $this->assertSame([$r3->id], $this->rowIds('?search=EMP-M2'));
        // A member whose grant was revoked no longer makes the resource a match.
        $this->assertSame([], $this->rowIds('?search=Ratree'));
    }

    public function test_the_list_sorts_as_picked_and_says_what_each_member_is(): void
    {
        $this->assertSame($this->ids('m2', 'm5', 'm1', 'm4', 'm3'), $this->rowIds('?sort=employee'));
        $this->assertSame($this->ids('m5', 'm4', 'm1', 'm2', 'm3'), $this->rowIds('?sort=newest'));

        $rows = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows')->json('data'))->keyBy('id');
        $this->assertSame('cross', $rows[$this->grants['m1']->id]['status']);
        $this->assertSame('left', $rows[$this->grants['m3']->id]['status']);
        $this->assertSame('active', $rows[$this->grants['m5']->id]['status']);
        $this->assertSame('Write', $rows[$this->grants['m4']->id]['level']);
        $this->assertSame('QC Docs', $rows[$this->grants['m4']->id]['resource']);
    }

    public function test_tiles_count_resources_members_across_departments_leavers_and_owners(): void
    {
        $summary = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows')->assertOk()->json('summary'))->keyBy('key');

        $this->assertSame(5, $summary['ar_resources']['value']);
        $this->assertSame(['email_group' => 1, 'file_share' => 3, 'social_platform' => 1], array_column($summary['ar_resources']['split'], 'value', 'key'));
        $this->assertSame(5, $summary['ar_members']['value']);
        // Five memberships held by three people: the note names the people behind them.
        $this->assertSame(['people' => 3], $summary['ar_members']['note']['values']);
        $this->assertSame(1, $summary['ar_cross']['value']);
        $this->assertSame(33, $summary['ar_cross']['share']);
        $this->assertSame(1, $summary['ar_leavers']['value']);
        $this->assertSame('red', $summary['ar_leavers']['attention']);
        $this->assertSame(2, $summary['ar_owner']['value']);
        $this->assertSame(['none' => 1, 'gone' => 1], array_column($summary['ar_owner']['split'], 'value', 'key'));

        $social = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows?type=social_platform')->json('summary'))->keyBy('key');
        $this->assertFalse($social->has('ar_cross'));
        $this->assertSame(0, $social['ar_multi']['value']);
        $this->assertSame('rep_n_ar_multi_none', $social['ar_multi']['note']['label_key']);
        $this->assertSame('rep_n_ar_members_people', $social['ar_members']['note']['label_key']);
    }

    /**
     * EMP-A in three social resources, EMP-B in two, EMP-D in one with a second one revoked.
     *
     * @return array<string, int>
     */
    private function seedSeveralSocial(): array
    {
        $this->set['sp2'] = SocialPlatform::create(['code' => 'SM-0002', 'name' => 'Facebook', 'url' => 'facebook.com', 'policy' => 'Allow Facebook Policy']);
        $this->set['sp3'] = SocialPlatform::create(['code' => 'SM-0003', 'name' => 'YouTube', 'url' => 'youtube.com']);
        $grant = fn (string $resource, string $code, string $at, array $extra = []) => AccessMembership::create([
            'resource_type' => 'social_platform', 'resource_id' => $this->set[$resource]->getKey(),
            'employee_id' => Employee::where('code', $code)->value('id'), 'granted_at' => $at, ...$extra,
        ])->id;

        return [
            'a1' => $this->grants['m5']->id,
            'a3' => $grant('sp3', 'EMP-A', '2026-05-02 09:00'),
            'a2' => $grant('sp2', 'EMP-A', '2026-05-03 09:00'),
            'b2' => $grant('sp2', 'EMP-B', '2026-05-04 09:00'),
            'b1' => $grant('sp1', 'EMP-B', '2026-05-05 09:00'),
            'd1' => $grant('sp1', 'EMP-D', '2026-05-06 09:00'),
            'd2' => $grant('sp2', 'EMP-D', '2026-05-06 09:00', ['revoked_at' => '2026-06-01 09:00']),
        ];
    }

    public function test_social_lists_the_people_in_several_resources_by_person_oldest_grant_first(): void
    {
        $id = $this->seedSeveralSocial();
        $social = '?type=social_platform';

        $this->assertSame(
            [$id['a1'], $id['a3'], $id['a2'], $id['b2'], $id['b1']],
            $this->rowIds($social.'&state=multi&sort=employee'),
        );
        $this->assertSame([$id['d2']], $this->rowIds($social.'&state=revoked'));

        $rows = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows'.$social)->json('data'))->keyBy('id');
        $this->assertSame('SM-0002, SM-0003', $rows[$id['a1']]['other_resources']);
        $this->assertSame('SM-0001', $rows[$id['b2']]['other_resources']);
        // The second resource was revoked, so this person is in one only.
        $this->assertNull($rows[$id['d1']]['other_resources']);
    }

    public function test_social_counts_people_in_several_resources_on_the_tile_and_each_resource(): void
    {
        $this->seedSeveralSocial();
        $user = $this->userWith();

        $tile = collect($this->actingAs($user)->getJson('/api/reports/tabular/access.resource_members/rows?type=social_platform')->json('summary'))->firstWhere('key', 'ar_multi');
        $this->assertSame(2, $tile['value']);
        $this->assertSame('amber', $tile['attention']);
        $this->assertSame(['label_key' => 'rep_n_ar_multi', 'values' => ['n' => 3]], $tile['note']);

        $data = $this->actingAs($user)->getJson('/api/reports/access/resource-members/breakdown?type=social_platform')->json('data');
        $this->assertSame(['active' => 6, 'cross' => 0, 'multi' => 5, 'revoked' => 1], $data['states']);
        $this->assertSame(2, $data['multi_people']);
        $this->assertSame(['SM-0001' => 2, 'SM-0002' => 2, 'SM-0003' => 1], array_column($data['resources'], 'multi', 'code'));
        $this->assertSame('Allow Facebook Policy', collect($data['resources'])->firstWhere('code', 'SM-0002')['policy']);
    }

    /** A search narrows whose rows show, never whether the person is in several resources. */
    public function test_a_search_keeps_the_other_resources_it_leaves_out(): void
    {
        $id = $this->seedSeveralSocial();

        $rows = $this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows?type=social_platform&state=multi&search=YouTube')->json('data');
        $this->assertSame([$id['a3']], array_column($rows, 'id'));
        $this->assertSame('SM-0001, SM-0002', $rows[0]['other_resources']);
    }

    public function test_the_other_types_keep_their_cross_department_view(): void
    {
        $this->seedSeveralSocial();
        $user = $this->userWith();

        $data = $this->actingAs($user)->getJson('/api/reports/access/resource-members/breakdown')->json('data');
        $this->assertSame([0], array_values(array_unique(array_column($data['resources'], 'multi'))));
        $summary = $this->actingAs($user)->getJson('/api/reports/tabular/access.resource_members/rows')->json('summary');
        $this->assertSame(['ar_resources', 'ar_members', 'ar_cross', 'ar_leavers', 'ar_owner'], array_column($summary, 'key'));
        // Email and file rows never name other resources.
        $rows = $this->actingAs($user)->getJson('/api/reports/tabular/access.resource_members/rows?type=email_group')->json('data');
        $this->assertSame([null], array_values(array_unique(array_column($rows, 'other_resources'))));
    }

    public function test_a_type_filter_splits_the_resource_tile_by_that_type_only(): void
    {
        $summary = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members/rows?type=file_share')->assertOk()->json('summary'))->keyBy('key');

        $this->assertSame(3, $summary['ar_resources']['value']);
        $this->assertSame(['file_share' => 3], array_column($summary['ar_resources']['split'], 'value', 'key'));
    }

    public function test_breakdown_lists_resources_most_to_do_first_with_the_segment_counts(): void
    {
        $data = $this->actingAs($this->userWith())->getJson('/api/reports/access/resource-members/breakdown')->assertOk()->json('data');

        $this->assertSame(['email_group' => 1, 'file_share' => 3, 'social_platform' => 1], $data['types']);
        $this->assertSame(['active' => 5, 'cross' => 1, 'multi' => 0, 'revoked' => 1], $data['states']);
        $this->assertSame(['FS-0001', 'FS-0002', 'MG-0001', 'SM-0001', 'FS-0003'], array_column($data['resources'], 'code'));

        $fs1 = $data['resources'][0];
        $this->assertSame('gone', $fs1['owner_issue']);
        $this->assertSame(['in_dept' => 1, 'cross' => 0, 'gone' => 1, 'open' => 0], $fs1['mix']);
        $this->assertSame([1, 1], [$fs1['read'], $fs1['write']]);
        $this->assertSame(['value' => 500, 'unit' => 'GB'], $fs1['size']);
        $this->assertSame('none', $data['resources'][1]['owner_issue']);
        $this->assertNull($data['sheet']);
    }

    public function test_picking_a_resource_hands_over_its_review_sheet(): void
    {
        $sheet = $this->actingAs($this->userWith())->getJson('/api/reports/access/resource-members/breakdown?resource='.$this->pick('fs1'))->json('data.sheet');

        $this->assertSame('QC Docs', $sheet['name']);
        $this->assertSame('EMP-C', $sheet['owner']['code']);
        $this->assertSame(['EMP-B', 'EMP-C'], array_column($sheet['list'], 'code'));
        $this->assertSame(['in_dept', 'gone'], array_column($sheet['list'], 'kind'));
        $this->assertSame(['Write', 'Read'], array_column($sheet['list'], 'level'));
        // Nobody enters a purpose in the app, so the sheet leaves it out.
        $this->assertArrayNotHasKey('purpose', $sheet['list'][0]);
    }

    public function test_members_are_named_and_ordered_in_the_readers_language(): void
    {
        Employee::where('code', 'EMP-B')->sole()->update(['first_name_th' => 'แก้ว', 'last_name_th' => 'ใส']);
        Employee::where('code', 'EMP-C')->sole()->update(['first_name_th' => 'กานต์', 'last_name_th' => 'ดี']);
        $url = '/api/reports/tabular/access.resource_members/rows?sort=employee&resource='.$this->pick('fs1');
        $names = fn (string $lang) => array_column($this->actingAs($this->userWith())->getJson($url, ['X-Locale' => $lang])->assertOk()->json('data'), 'employee');

        $this->assertSame(['EMP-B Test', 'EMP-C Test'], array_column($names('en'), 'name'));
        $this->assertSame(['กานต์ ดี', 'แก้ว ใส'], array_column($names('th'), 'name_th'));

        // The printed sheet orders by the Thai name it prints: กานต์ before แก้ว
        $report = app(AccessResourceMembersReport::class);
        $sheet = $report->sheet($report->resolveFilters(['resource' => $this->pick('fs1')]));
        $this->assertSame(['กานต์ ดี', 'แก้ว ใส'], array_column($sheet['list'], 'name_th'));
        $this->assertSame('กานต์ ดี', $sheet['owner']['name_th']);
    }

    public function test_purpose_starts_hidden_but_stays_in_the_file(): void
    {
        $columns = collect($this->actingAs($this->userWith())->getJson('/api/reports/tabular/access.resource_members')->assertOk()->json('data.columns'))->keyBy('key');

        $this->assertTrue($columns['purpose']['hidden']);
    }

    public function test_the_review_sheet_prints_as_a_pdf(): void
    {
        $response = $this->actingAs($this->userWith())->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('fs1'));

        $response->assertOk();
        $this->assertSame('application/pdf', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('AccessReview_FS-0001_2026-09-25.pdf', (string) $response->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('%PDF', $response->streamedContent());

        $this->actingAs($this->userWith())->get('/api/reports/access/resource-members/sheet')->assertNotFound();
    }

    public function test_the_file_carries_the_resources_and_the_space_by_department(): void
    {
        $report = app(AccessResourceMembersReport::class);
        $sections = $report->exportSections($this->userWith(), $report->resolveFilters([]));

        $this->assertSame(['Resource', 'พื้นที่ File Share ตามแผนก'], array_column($sections, 'title'));
        $space = collect($sections[1]['rows'])->keyBy(0);
        $this->assertEquals(['ฝ่ายควบคุมคุณภาพ', 2, 500, 1], $space['ฝ่ายควบคุมคุณภาพ']);
        $this->assertEquals(['ฝ่ายผลิต', 1, 1024, 0], $space['ฝ่ายผลิต']);
    }

    public function test_the_social_file_names_the_policy_and_leaves_out_the_file_share_space(): void
    {
        $this->seedSeveralSocial();
        $report = app(AccessResourceMembersReport::class);
        $sections = $report->exportSections($this->userWith(), $report->resolveFilters(['type' => 'social_platform']));

        $this->assertSame(['Resource'], array_column($sections, 'title'));
        $this->assertSame('Policy', $sections[0]['headings'][4]);
        $this->assertSame('Allow Facebook Policy', collect($sections[0]['rows'])->firstWhere(1, 'SM-0002')[4]);
        $this->assertCount(count($sections[0]['headings']), $sections[0]['rows'][0]);

        $columns = fn (array $list) => array_column(array_map(fn ($c) => ['key' => $c->key], $list), 'key');
        $this->assertContains('other_resources', $columns($report->sheetColumns()));
        $this->assertContains('other_resources', $columns($report->exportColumns()));
    }

    public function test_a_picked_resource_the_filters_leave_out_has_no_sheet(): void
    {
        $prod = Department::where('tag', 'PD')->value('id');
        $data = $this->actingAs($this->userWith())
            ->getJson('/api/reports/access/resource-members/breakdown?resource='.$this->pick('fs1').'&department_id='.$prod)->json('data');

        $this->assertNull($data['sheet']);
    }

    public function test_a_member_with_no_department_is_not_counted_across_departments(): void
    {
        $nobody = Employee::create(['code' => 'EMP-N', 'first_name' => 'No', 'last_name' => 'Dept', 'status' => 'active']);
        AccessMembership::create([
            'resource_type' => 'email_group', 'resource_id' => $this->set['eg1']->id, 'employee_id' => $nobody->id, 'granted_at' => '2026-05-01 09:00',
        ]);

        $eg1 = collect($this->actingAs($this->userWith())->getJson('/api/reports/access/resource-members/breakdown')->json('data.resources'))
            ->firstWhere('code', 'MG-0001');
        $this->assertSame(['in_dept' => 1, 'cross' => 1, 'gone' => 0, 'open' => 1], $eg1['mix']);
    }

    public function test_the_report_needs_the_access_report_switch(): void
    {
        $partial = $this->userWith(['access.email_view', 'access.file_view', 'access.social_view', ...$this->reportRights('assets')]);
        $this->actingAs($partial)->getJson('/api/reports/tabular/access.resource_members/rows')->assertForbidden();
        $this->actingAs($partial)->getJson('/api/reports/access/resource-members/breakdown')->assertForbidden();
        $this->actingAs($partial)->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('fs1'))->assertForbidden();
    }

    public function test_the_review_sheet_pdf_needs_the_export_right(): void
    {
        $reader = $this->userWith(['reports.module', 'reports.access']);

        $this->actingAs($reader)->getJson('/api/reports/access/resource-members/breakdown?resource='.$this->pick('fs1'))->assertOk();
        $this->actingAs($reader)->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('fs1'))->assertForbidden();
    }

    /** The data each render of a PDF view received, so the test can render it to HTML. */
    private function capturePdfView(string $view): \ArrayObject
    {
        $seen = new \ArrayObject;
        View::composer($view, function ($v) use ($seen) {
            $seen->append(array_diff_key($v->getData(), ['__env' => 1, 'app' => 1, 'errors' => 1]));
        });

        return $seen;
    }

    public function test_the_review_sheet_prints_dates_in_the_date_setting(): void
    {
        $seen = $this->capturePdfView('pdf.reports.access-review-sheet');

        $this->actingAs($this->userWith())->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('fs1'))->assertOk();

        // The view formats with what the controller handed it; it never reads settings itself.
        AppSetting::flushCache();
        DB::enableQueryLog();
        $html = view('pdf.reports.access-review-sheet', $seen[0])->render();
        $this->assertSame([], array_filter(DB::getQueryLog(), fn (array $q) => str_contains($q['query'], 'app_settings')));
        $this->assertStringContainsString('25/09/2026', $html);
        $this->assertDoesNotMatchRegularExpression('/\b20\d\d-\d\d-\d\d\b/', $html);
    }

    /** UAT RPT-23-01: the sheet has the owner's, the reviewer's and IT's sign-off; a social account has no owner, so two. */
    public function test_the_review_sheet_has_owner_reviewer_and_it_sign_off(): void
    {
        $seen = $this->capturePdfView('pdf.reports.access-review-sheet');
        $user = $this->userWith();
        $this->actingAs($user)->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('fs1'))->assertOk();
        $this->actingAs($user)->get('/api/reports/access/resource-members/sheet?resource='.$this->pick('sp1'))->assertOk();

        $share = view('pdf.reports.access-review-sheet', $seen[0])->render();
        foreach (['ลงชื่อเจ้าของ', 'ลงชื่อผู้ทบทวน', 'ลงชื่อผู้ดำเนินการ IT'] as $who) {
            $this->assertStringContainsString($who, $share);
        }
        $social = view('pdf.reports.access-review-sheet', $seen[1])->render();
        $this->assertStringNotContainsString('ลงชื่อเจ้าของ', $social);
        $this->assertStringContainsString('ลงชื่อผู้ทบทวน', $social);
        $this->assertStringContainsString('ลงชื่อผู้ดำเนินการ IT', $social);
    }
}
