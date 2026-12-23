<?php

use App\Http\Controllers\Api\Access\AccessController;
use App\Http\Controllers\Api\Access\EmailGroupController;
use App\Http\Controllers\Api\Access\FileShareController;
use App\Http\Controllers\Api\Access\MyAccessController;
use App\Http\Controllers\Api\Access\SocialPlatformController;
use App\Http\Controllers\Api\Access\SoftwareController;
use App\Http\Controllers\Api\Asset\AssetController;
use App\Http\Controllers\Api\Asset\AssetImportController;
use App\Http\Controllers\Api\Auth\AuthController;
use App\Http\Controllers\Api\Auth\LoginDeviceController;
use App\Http\Controllers\Api\Auth\MyDeviceController;
use App\Http\Controllers\Api\Contract\ContractAttachmentController;
use App\Http\Controllers\Api\Contract\ContractController;
use App\Http\Controllers\Api\Dashboard\DashboardController;
use App\Http\Controllers\Api\Email\EmailLogController;
use App\Http\Controllers\Api\Email\EmailTemplateController;
use App\Http\Controllers\Api\Employee\DepartmentController;
use App\Http\Controllers\Api\Employee\EmployeeController;
use App\Http\Controllers\Api\Employee\EmployeeImportController;
use App\Http\Controllers\Api\Employee\MyOrgChartController;
use App\Http\Controllers\Api\Employee\PositionController;
use App\Http\Controllers\Api\Employee\SectionController;
use App\Http\Controllers\Api\Monitor\MonitorController;
use App\Http\Controllers\Api\Notification\NotificationController;
use App\Http\Controllers\Api\Notification\NotificationTemplateController;
use App\Http\Controllers\Api\Notification\PushSubscriptionController;
use App\Http\Controllers\Api\Permission\AuditLogController;
use App\Http\Controllers\Api\Permission\GroupRoleController;
use App\Http\Controllers\Api\Permission\LoginEventController;
use App\Http\Controllers\Api\Permission\RoleController;
use App\Http\Controllers\Api\Permission\RolePermissionController;
use App\Http\Controllers\Api\Report\AccessOverviewBreakdownController;
use App\Http\Controllers\Api\Report\AccessResourceMembersController;
use App\Http\Controllers\Api\Report\AssetTransferBreakdownController;
use App\Http\Controllers\Api\Report\AssetWarrantyBreakdownController;
use App\Http\Controllers\Api\Report\AssetWriteoffBreakdownController;
use App\Http\Controllers\Api\Report\ContractOverviewBreakdownController;
use App\Http\Controllers\Api\Report\ContractRenewalsBreakdownController;
use App\Http\Controllers\Api\Report\ContractRentalsBreakdownController;
use App\Http\Controllers\Api\Report\EmployeeOpenItemsBreakdownController;
use App\Http\Controllers\Api\Report\EmployeeOverviewBreakdownController;
use App\Http\Controllers\Api\Report\ReportController;
use App\Http\Controllers\Api\Report\ReportExportController;
use App\Http\Controllers\Api\Report\ReportScheduleAdminController;
use App\Http\Controllers\Api\Report\ReportScheduleController;
use App\Http\Controllers\Api\Report\RequestApprovalsBreakdownController;
use App\Http\Controllers\Api\Report\RequestItPendingBreakdownController;
use App\Http\Controllers\Api\Report\RequestOverviewBreakdownController;
use App\Http\Controllers\Api\Report\SoftwareLicenseBreakdownController;
use App\Http\Controllers\Api\Report\StockLevelsBreakdownController;
use App\Http\Controllers\Api\Report\StockMovementsBreakdownController;
use App\Http\Controllers\Api\Report\StockValuationBreakdownController;
use App\Http\Controllers\Api\Report\TabularReportController;
use App\Http\Controllers\Api\Report\TicketBacklogBoardController;
use App\Http\Controllers\Api\Report\TicketManualSlaBreakdownController;
use App\Http\Controllers\Api\Report\TicketOverviewReportController;
use App\Http\Controllers\Api\Report\TicketRequestSlaBreakdownController;
use App\Http\Controllers\Api\Request\RequestController;
use App\Http\Controllers\Api\Request\RequestOptionsController;
use App\Http\Controllers\Api\Settings\AssetModelController;
use App\Http\Controllers\Api\Settings\BrandController;
use App\Http\Controllers\Api\Settings\CategoryController;
use App\Http\Controllers\Api\Settings\ClientErrorController;
use App\Http\Controllers\Api\Settings\LocationController;
use App\Http\Controllers\Api\Settings\MonitorDeviceController;
use App\Http\Controllers\Api\Settings\NetworkNameController;
use App\Http\Controllers\Api\Settings\RequestOptionController;
use App\Http\Controllers\Api\Settings\SettingsController;
use App\Http\Controllers\Api\Settings\SlaHolidayController;
use App\Http\Controllers\Api\Settings\UnitController;
use App\Http\Controllers\Api\Settings\VendorController;
use App\Http\Controllers\Api\Settings\WarrantyTypeController;
use App\Http\Controllers\Api\Settings\WriteoffReasonController;
use App\Http\Controllers\Api\Sidebar\SidebarBadgeController;
use App\Http\Controllers\Api\Stock\StockCountController;
use App\Http\Controllers\Api\Stock\StockItemController;
use App\Http\Controllers\Api\Stock\StockLotController;
use App\Http\Controllers\Api\Stock\StockMovementController;
use App\Http\Controllers\Api\Stock\StockRequestController;
use App\Http\Controllers\Api\Stock\WarehouseController;
use App\Http\Controllers\Api\Ticket\TicketAttachmentController;
use App\Http\Controllers\Api\Ticket\TicketController;
use App\Http\Controllers\Api\Workflow\WorkflowController;
use App\Http\Middleware\AuthenticateMonitor;
use App\Http\Middleware\BlockResignedEmployees;
use App\Http\Middleware\CheckPasswordExpiry;
use App\Http\Middleware\CheckSessionTimeout;
use App\Http\Middleware\TrackDevice;
use Illuminate\Support\Facades\Route;

// Sign-in counts only against its own limiters, never the shared API budget
Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login')->withoutMiddleware('throttle:api')->name('api.login');
// Device-limit dialog: sign a device out with the pending token, before this browser has a session
Route::post('login/devices/{device}/sign-out', [LoginDeviceController::class, 'signOut'])
    ->whereNumber('device')->middleware('throttle:login-pending')->withoutMiddleware('throttle:api')->name('api.login.devices.sign-out');
// Public for the login page's theme; a signed-in session passes the same idle, device and closed-account checks as the API below
Route::get('settings', [SettingsController::class, 'show'])
    ->middleware([CheckSessionTimeout::class, TrackDevice::class, BlockResignedEmployees::class])->name('api.settings.show');
// Browser errors from the SPA, guests included (logs/frontend)
Route::post('client-errors', [ClientErrorController::class, 'store'])
    ->middleware('throttle:client-errors')->name('api.client-errors.store');

// Monitor TV: pairing by code (guest) and the board, for a paired TV only
Route::post('monitor/pairings', [MonitorController::class, 'requestCode'])->middleware('throttle:monitor-code')->name('api.monitor.pairings.store');
Route::get('monitor/pairings/{pairingId}', [MonitorController::class, 'pollPairing'])
    ->where('pairingId', '[A-Za-z0-9]{40}')->middleware('throttle:monitor')->name('api.monitor.pairings.show');
Route::get('monitor/board', [MonitorController::class, 'board'])->middleware(['throttle:monitor', AuthenticateMonitor::class])->name('api.monitor.board');
Route::get('monitor/people/{user}/photo', [MonitorController::class, 'photo'])
    ->whereNumber('user')->middleware(['throttle:monitor', AuthenticateMonitor::class])->name('api.monitor.photo');

// Signed-in API; me, password, logout and the ping opt out of the owed-password lock so it has an exit
Route::middleware(['auth:sanctum', CheckSessionTimeout::class, TrackDevice::class, BlockResignedEmployees::class, CheckPasswordExpiry::class])->group(function () {
    // A closed account can still sign itself out
    Route::post('logout', [AuthController::class, 'logout'])
        ->withoutMiddleware([CheckPasswordExpiry::class, BlockResignedEmployees::class])->name('api.logout');
    Route::get('me', [AuthController::class, 'me'])
        ->withoutMiddleware(CheckPasswordExpiry::class)->name('api.me');
    // Activity heartbeat from the browser: the one GET the idle timeout counts as activity
    Route::get('session/ping', fn () => response()->json(['ok' => true]))
        ->withoutMiddleware(CheckPasswordExpiry::class)->name('api.session.ping');
    // Language and theme picked on the login screen are saved during a forced password change too
    Route::put('preferences', [AuthController::class, 'updatePreferences'])
        ->withoutMiddleware(CheckPasswordExpiry::class)->name('api.preferences');
    // Profile Devices tab — the caller's own devices and last login events
    Route::get('me/devices', [MyDeviceController::class, 'index'])->name('api.me.devices');
    Route::delete('me/devices/{device}', [MyDeviceController::class, 'destroy'])->whereNumber('device')->name('api.me.devices.destroy');
    Route::get('me/login-events', [MyDeviceController::class, 'events'])->name('api.me.login-events');
    // Every sidebar badge count in one request (per-count permission handled in the service).
    Route::get('sidebar-badges', [SidebarBadgeController::class, 'index'])->name('api.sidebar-badges');
    // The front page in one request — same arrangement: the service gates block by block.
    Route::get('dashboard/summary', [DashboardController::class, 'summary'])->name('api.dashboard.summary');
    // Report Center — each report authorizes itself through ReportCatalogue.
    Route::get('reports', [ReportController::class, 'index'])->name('api.reports.index');
    Route::get('reports/snapshot', [ReportController::class, 'snapshot'])->name('api.reports.snapshot');
    Route::put('reports/{key}/pin', [ReportController::class, 'pin'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.pin');
    Route::delete('reports/{key}/pin', [ReportController::class, 'unpin'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.unpin');
    // "ไฟล์ส่งออกของฉัน" — files queued by the export endpoints below; each one its owner's only.
    Route::get('reports/exports', [ReportExportController::class, 'index'])->name('api.reports.exports.index');
    Route::get('reports/exports/{export}/download', [ReportExportController::class, 'download'])->whereNumber('export')->name('api.reports.exports.download');
    Route::post('reports/exports/{export}/retry', [ReportExportController::class, 'retry'])->whereNumber('export')->name('api.reports.exports.retry');
    Route::delete('reports/exports/{export}', [ReportExportController::class, 'destroy'])->whereNumber('export')->name('api.reports.exports.destroy');
    Route::delete('reports/exports', [ReportExportController::class, 'destroyAll'])->name('api.reports.exports.destroy-all');
    // Scheduled report emails — set from a report page (the two POSTs below), managed on the hub.
    Route::get('reports/schedules', [ReportScheduleController::class, 'index'])->name('api.reports.schedules.index');
    Route::put('reports/schedules/{schedule}', [ReportScheduleController::class, 'update'])->whereNumber('schedule')->name('api.reports.schedules.update');
    Route::delete('reports/schedules/{schedule}', [ReportScheduleController::class, 'destroy'])->whereNumber('schedule')->name('api.reports.schedules.destroy');
    Route::post('reports/schedules/{schedule}/send-now', [ReportScheduleController::class, 'sendNow'])->whereNumber('schedule')->name('api.reports.schedules.send-now');
    // Everyone's schedules for an admin (reports.schedule_manage): pause, delete, take a recipient off.
    Route::get('reports/schedules/manage', [ReportScheduleAdminController::class, 'index'])->name('api.reports.schedules.manage.index');
    Route::patch('reports/schedules/{schedule}/manage', [ReportScheduleAdminController::class, 'update'])->whereNumber('schedule')->name('api.reports.schedules.manage.update');
    Route::delete('reports/schedules/{schedule}/manage', [ReportScheduleAdminController::class, 'destroy'])->whereNumber('schedule')->name('api.reports.schedules.manage.destroy');
    Route::delete('reports/schedules/{schedule}/recipients', [ReportScheduleAdminController::class, 'removeRecipient'])->whereNumber('schedule')->name('api.reports.schedules.manage.recipients.destroy');
    Route::post('reports/tickets/overview/schedule', [ReportScheduleController::class, 'storeTicketOverview'])->name('api.reports.tickets.overview.schedule');
    Route::post('reports/tabular/{key}/schedule', [ReportScheduleController::class, 'storeTabular'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.tabular.schedule');
    Route::get('reports/tickets/overview', [TicketOverviewReportController::class, 'summary'])->name('api.reports.tickets.overview');
    // The backlog page's due board — {key} pinned so TabularReportRequest gates it as the report.
    Route::get('reports/tickets/backlog/board', TicketBacklogBoardController::class)->defaults('key', 'tickets.backlog')->name('api.reports.tickets.backlog.board');
    // "สรุปผล SLA ของ Ticket จากคำขอ" — the per-type table, still-open list and SLA rules above its rows.
    Route::get('reports/tickets/request-sla/breakdown', TicketRequestSlaBreakdownController::class)->defaults('key', 'tickets.request_sla')->name('api.reports.tickets.request-sla.breakdown');
    Route::get('reports/tickets/manual-sla/breakdown', TicketManualSlaBreakdownController::class)->defaults('key', 'tickets.manual_sla')->name('api.reports.tickets.manual-sla.breakdown');
    // "การตัดจำหน่ายทรัพย์สิน" — every month, the reasons, the categories and rented assets by contract above its rows.
    Route::get('reports/assets/writeoffs/breakdown', AssetWriteoffBreakdownController::class)->defaults('key', 'assets.writeoffs')->name('api.reports.assets.writeoffs.breakdown');
    // "ประวัติโอนย้ายและรับคืน" — months, acceptance, warehouses, departments, categories and assets waiting now above its rows.
    Route::get('reports/assets/transfer-history/breakdown', AssetTransferBreakdownController::class)->defaults('key', 'assets.transfer_history')->name('api.reports.assets.transfer-history.breakdown');
    // "ประกันใกล้หมดอายุ" — the next 12 months, time left, categories and vendors above its rows.
    Route::get('reports/assets/warranty-expiring/breakdown', AssetWarrantyBreakdownController::class)->defaults('key', 'assets.warranty_expiring')->name('api.reports.assets.warranty-expiring.breakdown');
    // "ภาพรวมและค่าใช้จ่ายสัญญา" — tiles, bills over the next 12 months, yearly cost by type and cycle, and vendors.
    Route::get('reports/contracts/overview/breakdown', ContractOverviewBreakdownController::class)->defaults('key', 'contracts.overview')->name('api.reports.contracts.overview.breakdown');
    // "ต่ออายุและสิ้นสุดสัญญา" — tiles, contracts ending each month, time left and closed contracts.
    Route::get('reports/contracts/renewals/breakdown', ContractRenewalsBreakdownController::class)->defaults('key', 'contracts.renewals')->name('api.reports.contracts.renewals.breakdown');
    // "สัญญาเช่าและทรัพย์สิน" — tiles, asset status per contract and rent against buy per model.
    Route::get('reports/contracts/rentals/breakdown', ContractRentalsBreakdownController::class)->defaults('key', 'contracts.rentals')->name('api.reports.contracts.rentals.breakdown');
    // "ภาพรวมสิทธิ์การเข้าถึง" — months, leavers still holding, departments and resources that need someone.
    Route::get('reports/access/overview/breakdown', AccessOverviewBreakdownController::class)->defaults('key', 'access.overview')->name('api.reports.access.overview.breakdown');
    // "ภาพรวมพนักงาน" — headcount chart, departments and leavers still holding access above its rows.
    Route::get('reports/employees/overview/breakdown', EmployeeOverviewBreakdownController::class)->defaults('key', 'employees.overview')->name('api.reports.employees.overview.breakdown');
    // "ทบทวนสมาชิกและเจ้าของ" — the resource table and space cards, and one resource's member review sheet (PDF).
    Route::get('reports/access/resource-members/breakdown', [AccessResourceMembersController::class, 'breakdown'])->defaults('key', 'access.resource_members')->name('api.reports.access.resource-members.breakdown');
    Route::get('reports/access/resource-members/sheet', [AccessResourceMembersController::class, 'sheet'])->defaults('key', 'access.resource_members')->name('api.reports.access.resource-members.sheet');
    // "สรุปเรื่องค้างของพนักงาน" — leaver assets, leaver access, accounts and incomplete employee data, as of today.
    Route::get('reports/employees/open-items/breakdown', EmployeeOpenItemsBreakdownController::class)->defaults('key', 'employees.open_items')->name('api.reports.employees.open-items.breakdown');
    // "การใช้ License ซอฟต์แวร์" — seats per software, leavers to take seats back from, requests waiting for one.
    Route::get('reports/access/software-licenses/breakdown', SoftwareLicenseBreakdownController::class)->defaults('key', 'access.software_licenses')->name('api.reports.access.software-licenses.breakdown');
    // "การอนุมัติคำขอ" — what waits now and why, each approver's speed, requests that ended without delivery, skipped steps.
    Route::get('reports/requests/approvals/breakdown', RequestApprovalsBreakdownController::class)->defaults('key', 'requests.approvals')->name('api.reports.requests.approvals.breakdown');
    // "ภาพรวมคำขอ" — months, types by status, days to delivery, items asked for and departments above its rows.
    Route::get('reports/requests/overview/breakdown', RequestOverviewBreakdownController::class)->defaults('key', 'requests.overview')->name('api.reports.requests.overview.breakdown');
    // "คำขอที่รอ IT ส่งมอบ" — age groups, owners, types and new joiners above its rows.
    Route::get('reports/requests/it-pending/breakdown', RequestItPendingBreakdownController::class)->defaults('key', 'requests.it_pending')->name('api.reports.requests.it-pending.breakdown');
    // "รับเข้าและเบิกจ่าย" — tiles, flow by month, pending requests, top requesters and count variance above its rows.
    Route::get('reports/stock/movements/breakdown', StockMovementsBreakdownController::class)->defaults('key', 'stock.movements')->name('api.reports.stock.movements.breakdown');
    // "มูลค่าคงคลัง" — tiles, value by category and by warehouse, dead stock above its rows.
    Route::get('reports/stock/valuation/breakdown', StockValuationBreakdownController::class)->defaults('key', 'stock.valuation')->name('api.reports.stock.valuation.breakdown');
    // "ต่ำกว่าขั้นต่ำและเกินขั้นสูง" — tiles and out / low / over counts by category around its rows.
    Route::get('reports/stock/below-min/breakdown', StockLevelsBreakdownController::class)->defaults('key', 'stock.below_min')->name('api.reports.stock.below_min.breakdown');
    Route::get('reports/tickets/overview/rows', [TicketOverviewReportController::class, 'rows'])->name('api.reports.tickets.overview.rows');
    Route::post('reports/tickets/overview/export', [TicketOverviewReportController::class, 'export'])->name('api.reports.tickets.overview.export');
    Route::get('reports/tabular/{key}', [TabularReportController::class, 'definition'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.tabular');
    Route::get('reports/tabular/{key}/rows', [TabularReportController::class, 'rows'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.tabular.rows');
    Route::get('reports/tabular/{key}/summary', [TabularReportController::class, 'summary'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.tabular.summary');
    Route::post('reports/tabular/{key}/export', [TabularReportController::class, 'export'])->where('key', '[a-z_]+\.[a-z_]+')->name('api.reports.tabular.export');
    Route::post('profile', [AuthController::class, 'updateProfile'])->name('api.profile.update');
    Route::put('password', [AuthController::class, 'changePassword'])
        ->middleware('throttle:password-change')->withoutMiddleware(CheckPasswordExpiry::class)->name('api.password.change');
    Route::put('settings/company', [SettingsController::class, 'updateCompany'])
        ->middleware('permission:settings.company')->name('api.settings.company');
    Route::put('settings/branding', [SettingsController::class, 'updateBranding'])
        ->middleware('permission:settings.system')->name('api.settings.branding');
    Route::get('settings/system-info', [SettingsController::class, 'systemInfo'])
        ->middleware('permission:settings.system')->name('api.settings.system-info');
    Route::put('settings/display', [SettingsController::class, 'updateDisplay'])
        ->middleware('permission:settings.system')->name('api.settings.display');
    Route::put('settings/datetime', [SettingsController::class, 'updateDateTime'])
        ->middleware('permission:settings.system')->name('api.settings.datetime');
    Route::put('settings/sound', [SettingsController::class, 'updateSound'])
        ->middleware('permission:settings.sound')->name('api.settings.sound');
    Route::put('settings/assets', [SettingsController::class, 'updateAssets'])
        ->middleware('permission:settings.assets')->name('api.settings.assets');
    Route::put('settings/sla', [SettingsController::class, 'updateSla'])
        ->middleware('permission:settings.sla')->name('api.settings.sla');
    Route::get('settings/sla-holidays', [SlaHolidayController::class, 'index'])
        ->middleware('permission:settings.sla')->name('api.settings.sla-holidays');
    Route::put('settings/sla-holidays/{year}', [SlaHolidayController::class, 'update'])->whereNumber('year')
        ->middleware('permission:settings.sla')->name('api.settings.sla-holidays.update');
    Route::post('settings/logo', [SettingsController::class, 'uploadLogo'])
        ->middleware('permission:settings.system')->name('api.settings.logo');
    Route::delete('settings/logo', [SettingsController::class, 'deleteLogo'])
        ->middleware('permission:settings.system')->name('api.settings.logo.delete');
    Route::get('settings/security', [SettingsController::class, 'security'])
        ->withoutMiddleware(CheckPasswordExpiry::class)->name('api.settings.security');
    Route::put('settings/security', [SettingsController::class, 'updateSecurity'])
        ->middleware('permission:settings.security')->name('api.settings.security.update');
    Route::middleware('permission:settings.monitor')->prefix('settings/monitor')->group(function () {
        Route::get('/', [MonitorDeviceController::class, 'show'])->name('api.settings.monitor');
        Route::post('pair', [MonitorDeviceController::class, 'pair'])->middleware('throttle:monitor-pair')->name('api.settings.monitor.pair');
        Route::delete('device', [MonitorDeviceController::class, 'destroy'])->name('api.settings.monitor.unpair');
    });
    // Network names — what a sign-in IP is called in the Login log
    Route::middleware('permission:settings.security')->prefix('settings/network-names')->group(function () {
        Route::get('/', [NetworkNameController::class, 'index'])->name('api.settings.network-names.index');
        Route::post('/', [NetworkNameController::class, 'store'])->name('api.settings.network-names.store');
        Route::put('{networkName}', [NetworkNameController::class, 'update'])->whereNumber('networkName')->name('api.settings.network-names.update');
        Route::delete('{networkName}', [NetworkNameController::class, 'destroy'])->whereNumber('networkName')->name('api.settings.network-names.destroy');
    });
    Route::get('settings/mail', [SettingsController::class, 'mailSettings'])
        ->middleware('permission:settings.email')->name('api.settings.mail');
    Route::put('settings/mail', [SettingsController::class, 'updateMailSettings'])
        ->middleware('permission:settings.email')->name('api.settings.mail.update');
    Route::post('settings/mail/test', [SettingsController::class, 'testMail'])
        ->middleware('permission:settings.email')->name('api.settings.mail.test');

    // Email Notifications (templates)
    Route::get('email-templates', [EmailTemplateController::class, 'index'])->name('api.email-templates.index');
    Route::put('email-templates/{emailTemplate}', [EmailTemplateController::class, 'update'])->name('api.email-templates.update');
    Route::post('email-templates/{emailTemplate}/test', [EmailTemplateController::class, 'test'])->name('api.email-templates.test');
    Route::post('email-templates/render-preview', [EmailTemplateController::class, 'renderPreview'])->name('api.email-templates.render-preview');
    Route::post('email-templates/reset-all', [EmailTemplateController::class, 'resetAll'])->name('api.email-templates.reset-all');
    // In-app bells: the catalogue + wording is admin config; `notification-messages` is the wording
    // alone, which every signed-in user needs to render their own tray.
    Route::get('notification-templates', [NotificationTemplateController::class, 'index'])->name('api.notification-templates.index');
    Route::put('notification-templates/{key}', [NotificationTemplateController::class, 'update'])->name('api.notification-templates.update');
    Route::post('notification-templates/{key}/reset', [NotificationTemplateController::class, 'reset'])->name('api.notification-templates.reset');
    Route::post('notification-templates/{key}/test', [NotificationTemplateController::class, 'test'])->name('api.notification-templates.test');
    Route::get('notification-messages', [NotificationTemplateController::class, 'messages'])->name('api.notification-messages');
    Route::get('email-logs', [EmailLogController::class, 'index'])->name('api.email-logs.index');
    Route::get('email-logs/{emailLog}', [EmailLogController::class, 'show'])->name('api.email-logs.show');
    Route::post('email-templates/{emailTemplate}/reset', [EmailTemplateController::class, 'reset'])->name('api.email-templates.reset');

    // Employee module
    Route::get('employees/summary', [EmployeeController::class, 'summary'])->name('api.employees.summary');
    Route::get('employees/options', [EmployeeController::class, 'options'])->name('api.employees.options');
    Route::get('employees/import-template', [EmployeeImportController::class, 'template'])->name('api.employees.import-template');
    Route::post('employees/import/preview', [EmployeeImportController::class, 'preview'])->name('api.employees.import.preview');
    Route::post('employees/import', [EmployeeImportController::class, 'import'])->name('api.employees.import');
    // Asked from Step 3 of the Add Employee form, before the employee exists — can the
    // day-one service requests actually be routed for somebody reporting to this manager?
    Route::get('employees/onboarding-precheck', [EmployeeController::class, 'onboardingPrecheck'])->name('api.employees.onboarding-precheck');
    // What each day-one service asks for (device type, mailbox address), read from the
    // Request module's schemas so Step 3 collects it instead of filing a blank request.
    Route::get('employees/onboarding-services', [EmployeeController::class, 'onboardingServices'])->name('api.employees.onboarding-services');
    Route::post('employees/{employee}/resign', [EmployeeController::class, 'resign'])->name('api.employees.resign');
    Route::post('employees/{employee}/cancel-resign', [EmployeeController::class, 'cancelResign'])->name('api.employees.cancel-resign');
    Route::put('employees/{employee}/credentials', [EmployeeController::class, 'updateCredentials'])->name('api.employees.credentials.update');
    Route::get('employees/{employee}/credentials', [EmployeeController::class, 'loginReadiness'])->name('api.employees.credentials.readiness');
    Route::post('employees/{employee}/credentials', [EmployeeController::class, 'credentials'])->name('api.employees.credentials');
    Route::get('employees/{employee}/approval-chain', [EmployeeController::class, 'approvalChain'])->name('api.employees.approval-chain');
    Route::get('employees/{employee}/assets', [EmployeeController::class, 'assets'])->name('api.employees.assets');
    Route::get('employees/{employee}/access', [EmployeeController::class, 'access'])->name('api.employees.access');
    Route::get('employees/{employee}/tickets', [EmployeeController::class, 'tickets'])->name('api.employees.tickets');
    Route::get('employees/{employee}/requests', [EmployeeController::class, 'requests'])->name('api.employees.requests');
    Route::get('employees/org-chart', [EmployeeController::class, 'orgChart'])->name('api.employees.org-chart');
    // The profile drawer's Organization tab: a linked employee needs no permission — see MyOrgChartController.
    Route::get('employees/org-chart/mine', [MyOrgChartController::class, 'index'])->name('api.employees.org-chart.mine');
    // destroy is for a mis-entry only — a duplicate or test row nothing refers to yet. An
    // employee who leaves is resigned, never deleted: the record keeps their name so every
    // ticket, request and asset they touched still reads correctly, and deleting one would
    // cascade their ticket history away at the DB level. The controller refuses anything
    // that has activity.
    Route::apiResource('employees', EmployeeController::class);
    Route::get('positions/{position}/members', [PositionController::class, 'members'])->name('api.positions.members');
    Route::apiResource('positions', PositionController::class)->except(['show']);
    Route::get('departments/{department}/members', [DepartmentController::class, 'members'])->name('api.departments.members');
    Route::apiResource('departments', DepartmentController::class)->except(['show']);
    Route::get('sections/{section}/members', [SectionController::class, 'members'])->name('api.sections.members');
    Route::apiResource('sections', SectionController::class)->only(['index', 'store', 'update', 'destroy']);
    // Master Data — reads open (consumed by Asset/Contract/Stock forms); writes gated by settings.masterdata.
    Route::get('brands', [BrandController::class, 'index'])->name('api.brands.index');
    Route::get('asset-models', [AssetModelController::class, 'index'])->name('api.asset-models.index');
    Route::get('categories', [CategoryController::class, 'index'])->name('api.categories.index');
    Route::get('vendors', [VendorController::class, 'index'])->name('api.vendors.index');
    Route::get('warehouses', [WarehouseController::class, 'index'])->name('api.warehouses.index');
    Route::get('units', [UnitController::class, 'index'])->name('api.units.index');
    Route::get('warranty-types', [WarrantyTypeController::class, 'index'])->name('api.warranty-types.index');
    Route::get('locations', [LocationController::class, 'index'])->name('api.locations.index');
    // Write-off reasons — read by the write-off dialog; kept in Settings → Assets (settings.assets).
    Route::get('writeoff-reasons', [WriteoffReasonController::class, 'index'])->name('api.writeoff-reasons.index');
    Route::apiResource('writeoff-reasons', WriteoffReasonController::class)->except(['show', 'index'])
        ->middleware('permission:settings.assets');
    // Request data — its own Settings section, with its own gate.
    Route::middleware('permission:settings.requestdata')->group(function () {
        Route::get('request-options', [RequestOptionController::class, 'index'])->name('api.request-options.index');
        Route::post('request-options/reorder', [RequestOptionController::class, 'reorder'])->name('api.request-options.reorder');
        Route::apiResource('request-options', RequestOptionController::class)->except(['show', 'index']);
    });

    Route::middleware('permission:settings.masterdata')->group(function () {
        Route::apiResource('brands', BrandController::class)->except(['show', 'index']);
        Route::apiResource('asset-models', AssetModelController::class)->except(['show', 'index']);
        Route::apiResource('categories', CategoryController::class)->except(['show', 'index']);
        Route::apiResource('vendors', VendorController::class)->except(['show', 'index']);
        Route::apiResource('warehouses', WarehouseController::class)->except(['show', 'index']);
        Route::apiResource('units', UnitController::class)->except(['show', 'index']);
        Route::apiResource('warranty-types', WarrantyTypeController::class)->except(['show', 'index']);
        Route::apiResource('locations', LocationController::class)->except(['show', 'index']);
    });

    // Contract & Rental module
    Route::get('contracts/summary', [ContractController::class, 'summary'])->name('api.contracts.summary');
    Route::post('contracts/{contract}/cancel', [ContractController::class, 'cancel'])->name('api.contracts.cancel');
    Route::post('contracts/{contract}/expire', [ContractController::class, 'expire'])->name('api.contracts.expire');
    Route::post('contracts/{contract}/reactivate', [ContractController::class, 'reactivate'])->name('api.contracts.reactivate');
    Route::post('contracts/{contract}/attachments', [ContractAttachmentController::class, 'store'])->name('api.contracts.attachments.store');
    Route::delete('contracts/{contract}/attachments/{attachment}', [ContractAttachmentController::class, 'destroy'])->name('api.contracts.attachments.destroy');
    Route::apiResource('contracts', ContractController::class);

    // Ticket module
    Route::get('tickets/summary', [TicketController::class, 'summary'])->name('api.tickets.summary');
    Route::get('tickets/staff', [TicketController::class, 'staff'])->name('api.tickets.staff');
    Route::get('tickets/asset-options', [TicketController::class, 'assetOptions'])->name('api.tickets.asset-options');
    Route::get('tickets/badge', [TicketController::class, 'badge'])->name('api.tickets.badge');
    Route::get('tickets/{ticket}/requester-assets', [TicketController::class, 'requesterAssets'])->name('api.tickets.requester-assets');
    Route::post('tickets/{ticket}/take', [TicketController::class, 'take'])->name('api.tickets.take');
    Route::post('tickets/{ticket}/assign', [TicketController::class, 'assign'])->name('api.tickets.assign');
    Route::post('tickets/{ticket}/forward', [TicketController::class, 'forward'])->name('api.tickets.forward');
    Route::post('tickets/{ticket}/updates', [TicketController::class, 'storeUpdate'])->name('api.tickets.updates.store');
    Route::post('tickets/{ticket}/resolve', [TicketController::class, 'resolve'])->name('api.tickets.resolve');
    Route::post('tickets/{ticket}/attachments', [TicketAttachmentController::class, 'store'])->name('api.tickets.attachments.store');
    Route::delete('tickets/{ticket}/attachments/{attachment}', [TicketAttachmentController::class, 'destroy'])->name('api.tickets.attachments.destroy');
    // Tickets can never be deleted — closed/canceled cases stay as history (no destroy route).
    Route::apiResource('tickets', TicketController::class)->except(['destroy']);

    // Assets Management module
    Route::get('assets/summary', [AssetController::class, 'summary'])->name('api.assets.summary');
    Route::get('assets/linkable', [AssetController::class, 'linkable'])->name('api.assets.linkable');
    Route::get('assets/contract-options', [AssetController::class, 'contractOptions'])->name('api.assets.contract-options');
    Route::get('assets/transfers', [AssetController::class, 'transfers'])->name('api.assets.transfers');
    Route::get('assets/mine', [AssetController::class, 'mine'])->name('api.assets.mine');
    // The profile drawer's Access tab: a linked employee needs no permission — see MyAccessController.
    Route::get('access/mine', [MyAccessController::class, 'index'])->name('api.access.mine');
    Route::get('assets/recipient-readiness', [AssetController::class, 'recipientReadiness'])->name('api.assets.recipient-readiness');
    Route::get('assets/common-labels', [AssetController::class, 'commonLabels'])->name('api.assets.common-labels');
    Route::post('assets/bulk', [AssetController::class, 'bulk'])->name('api.assets.bulk');
    Route::post('assets/bulk-transfer', [AssetController::class, 'bulkTransfer'])->name('api.assets.bulk-transfer');
    Route::post('assets/bulk-location', [AssetController::class, 'bulkLocation'])->name('api.assets.bulk-location');
    Route::post('assets/bulk-contract', [AssetController::class, 'bulkContract'])->name('api.assets.bulk-contract');
    Route::post('assets/bulk-recall', [AssetController::class, 'bulkRecall'])->name('api.assets.bulk-recall');
    Route::post('assets/bulk-receive', [AssetController::class, 'bulkReceive'])->name('api.assets.bulk-receive');
    Route::post('assets/bulk-return-to-vendor', [AssetController::class, 'bulkReturnToVendor'])->name('api.assets.bulk-return-to-vendor');
    Route::post('assets/{asset}/transfer', [AssetController::class, 'transfer'])->name('api.assets.transfer');
    Route::post('assets/{asset}/accept', [AssetController::class, 'accept'])->name('api.assets.accept');
    Route::post('assets/{asset}/request-return', [AssetController::class, 'requestReturn'])->name('api.assets.request-return');
    Route::post('assets/{asset}/receive', [AssetController::class, 'markReceived'])->name('api.assets.receive');
    Route::post('assets/{asset}/recall', [AssetController::class, 'recall'])->name('api.assets.recall');
    Route::post('assets/{asset}/cancel-writeoff', [AssetController::class, 'cancelWriteoff'])->name('api.assets.cancel-writeoff');
    Route::get('assets/{asset}/contract', [AssetController::class, 'contract'])->name('api.assets.contract');
    Route::get('assets/import-template', [AssetImportController::class, 'template'])->name('api.assets.import-template');
    Route::post('assets/import/preview', [AssetImportController::class, 'preview'])->name('api.assets.import.preview');
    Route::post('assets/import', [AssetImportController::class, 'import'])->name('api.assets.import');
    Route::apiResource('assets', AssetController::class);

    // Stock / Inventory module
    Route::get('stock-items/summary', [StockItemController::class, 'summary'])->name('api.stock-items.summary');
    Route::get('stock-items/serials', [StockItemController::class, 'serials'])->name('api.stock-items.serials');
    Route::get('stock-items/{stockItem}/history', [StockItemController::class, 'history'])->name('api.stock-items.history');
    // Note: the two stock PDF endpoints live in routes/web.php under /pdf — they
    // return documents (not JSON) and open in a browser tab, so they belong on
    // the web/session stack, not the JSON API.
    Route::apiResource('stock-items', StockItemController::class);
    Route::get('stock-movements', [StockMovementController::class, 'index'])->name('api.stock-movements.index');
    Route::get('stock-movements/{movement}/serials', [StockMovementController::class, 'serials'])->name('api.stock-movements.serials');
    Route::get('stock-movements/{movement}/lots', [StockMovementController::class, 'lots'])->name('api.stock-movements.lots');
    Route::get('stock-movements/{movement}', [StockMovementController::class, 'show'])->whereNumber('movement')->name('api.stock-movements.show');
    Route::post('stock-movements', [StockMovementController::class, 'store'])->name('api.stock-movements.store');
    Route::get('stock-requests', [StockRequestController::class, 'index'])->name('api.stock-requests.index');
    Route::post('stock-requests', [StockRequestController::class, 'store'])->name('api.stock-requests.store');
    Route::get('stock-requests/returnable', [StockRequestController::class, 'returnable'])->name('api.stock-requests.returnable');
    Route::get('stock-requests/{stockRequest}', [StockRequestController::class, 'show'])->whereNumber('stockRequest')->name('api.stock-requests.show');
    Route::get('stock-requests/{stockRequest}/trail', [StockRequestController::class, 'trail'])->name('api.stock-requests.trail');
    Route::post('stock-requests/{stockRequest}/approve', [StockRequestController::class, 'approve'])->name('api.stock-requests.approve');
    Route::post('stock-requests/{stockRequest}/reject', [StockRequestController::class, 'reject'])->name('api.stock-requests.reject');
    Route::post('stock-requests/{stockRequest}/fulfill', [StockRequestController::class, 'fulfill'])->name('api.stock-requests.fulfill');
    Route::post('stock-requests/{stockRequest}/cancel', [StockRequestController::class, 'cancel'])->name('api.stock-requests.cancel');
    Route::get('stock-lots/lookup', [StockLotController::class, 'lookup'])->name('api.stock-lots.lookup');
    Route::get('stock-lots/{lotNo}', [StockLotController::class, 'show'])->name('api.stock-lots.show');
    Route::get('stock-lots/{lotNo}/qr', [StockLotController::class, 'qr'])->name('api.stock-lots.qr');

    // Request module (IT service requests) — options + transitions before the
    // resource so `{serviceRequest}` cannot swallow them.
    Route::get('service-requests/options', [RequestOptionsController::class, 'index'])->name('api.service-requests.options');
    Route::get('service-requests/options/{type}/{field}', [RequestOptionsController::class, 'field'])->name('api.service-requests.options.field');
    Route::post('service-requests/{serviceRequest}/approve', [RequestController::class, 'approve'])->name('api.service-requests.approve');
    Route::post('service-requests/{serviceRequest}/reject', [RequestController::class, 'reject'])->name('api.service-requests.reject');
    Route::post('service-requests/{serviceRequest}/complete', [RequestController::class, 'complete'])->name('api.service-requests.complete');
    Route::post('service-requests/{serviceRequest}/cancel', [RequestController::class, 'cancel'])->name('api.service-requests.cancel');
    Route::apiResource('service-requests', RequestController::class)
        ->only(['index', 'store', 'show'])
        ->parameters(['service-requests' => 'serviceRequest']);

    // Workflow module (approval chain definitions) — admin only. Reading the chains needs
    // the module master; rewriting one needs `manage` on top, the same split every other
    // module makes between opening a screen and changing what is on it.
    Route::middleware('permission:workflows.module')->group(function () {
        Route::get('workflows', [WorkflowController::class, 'index'])->name('api.workflows.index');
        Route::get('workflows/employee-options', [WorkflowController::class, 'employeeOptions'])->name('api.workflows.employee-options');
        Route::get('workflows/position-options', [WorkflowController::class, 'positionOptions'])->name('api.workflows.position-options');
        Route::post('workflows/preview', [WorkflowController::class, 'preview'])->name('api.workflows.preview');
    });
    Route::middleware('permission:workflows.manage')->group(function () {
        Route::put('workflows/{workflow}', [WorkflowController::class, 'update'])->name('api.workflows.update');
    });
    Route::post('stock-counts/{stockCount}/commit', [StockCountController::class, 'commit'])->name('api.stock-counts.commit');
    Route::post('stock-counts/{stockCount}/recount', [StockCountController::class, 'recount'])->name('api.stock-counts.recount');
    Route::apiResource('stock-counts', StockCountController::class)->except(['edit', 'create']);

    // Permissions / RBAC + audit
    Route::get('permissions', [RolePermissionController::class, 'index'])->name('api.permissions.index');
    Route::put('permissions/{role}', [RolePermissionController::class, 'update'])->name('api.permissions.update');
    Route::post('roles', [RoleController::class, 'store'])->name('api.roles.store');
    Route::post('roles/{key}/duplicate', [RoleController::class, 'duplicate'])->name('api.roles.duplicate');
    Route::put('roles/{key}', [RoleController::class, 'update'])->name('api.roles.update');
    Route::delete('roles/{key}', [RoleController::class, 'destroy'])->name('api.roles.destroy');
    Route::get('group-roles/{groupRole}/members', [GroupRoleController::class, 'members'])->name('api.group-roles.members');
    Route::get('group-roles-candidates', [GroupRoleController::class, 'candidates'])->name('api.group-roles.candidates');
    Route::apiResource('group-roles', GroupRoleController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::put('group-roles-default', [GroupRoleController::class, 'setDefaultGroup'])->name('api.group-roles.default');
    Route::get('audit-logs', [AuditLogController::class, 'index'])->name('api.audit.index');
    Route::get('login-events', [LoginEventController::class, 'index'])
        ->middleware('permission:system.view_logins')->name('api.login-events.index');

    // Notifications
    Route::get('notifications', [NotificationController::class, 'index'])->name('api.notifications.index');
    Route::post('push-subscriptions', [PushSubscriptionController::class, 'store'])->name('api.push-subscriptions.store');
    Route::delete('push-subscriptions', [PushSubscriptionController::class, 'destroy'])->name('api.push-subscriptions.destroy');
    Route::post('push-subscriptions/test', [PushSubscriptionController::class, 'test'])
        ->middleware('permission:notifications.inapp_test')->name('api.push-subscriptions.test');
    Route::put('notifications/read-all', [NotificationController::class, 'markAllRead'])->name('api.notifications.read-all');
    Route::put('notifications/{id}/read', [NotificationController::class, 'markRead'])->name('api.notifications.read');
    Route::delete('notifications/{id}', [NotificationController::class, 'destroy'])->name('api.notifications.destroy');

    // Access Directory — the module master (access.module) gates every read; the
    // Overview tab has its own key; each registry's add/edit/delete is granular.
    // A registry's *edit* key also covers owner + member management for it.
    Route::middleware('permission:access.module')->group(function () {
        // Reads — each registry's tab (list + members) is gated by its view key.
        Route::middleware('permission:access.email_view')->group(function () {
            Route::get('email-groups', [EmailGroupController::class, 'index']);
            Route::get('email-groups/{emailGroup}/members', [EmailGroupController::class, 'members']);
        });
        Route::middleware('permission:access.file_view')->group(function () {
            Route::get('file-shares', [FileShareController::class, 'index']);
            Route::get('file-shares/{fileShare}/members', [FileShareController::class, 'members']);
        });
        Route::middleware('permission:access.social_view')->group(function () {
            Route::get('social-platforms', [SocialPlatformController::class, 'index']);
            Route::get('social-platforms/{socialPlatform}/members', [SocialPlatformController::class, 'members']);
        });
        Route::middleware('permission:access.software_view')->group(function () {
            Route::get('software', [SoftwareController::class, 'index']);
            Route::get('software/{software}/members', [SoftwareController::class, 'members']);
        });
        Route::get('access/dashboard', [AccessController::class, 'dashboard'])->middleware('permission:access.overview');

        // Email Groups
        Route::post('email-groups', [EmailGroupController::class, 'store'])->middleware('permission:access.email_add');
        Route::middleware('permission:access.email_edit')->group(function () {
            Route::match(['put', 'patch'], 'email-groups/{emailGroup}', [EmailGroupController::class, 'update']);
            Route::put('email-groups/{emailGroup}/owner', [EmailGroupController::class, 'setOwner']);
            Route::post('email-groups/{emailGroup}/members', [EmailGroupController::class, 'addMember']);
            Route::post('email-groups/{emailGroup}/members/{membership}/revoke', [EmailGroupController::class, 'revokeMember'])->scopeBindings();
        });
        Route::delete('email-groups/{emailGroup}', [EmailGroupController::class, 'destroy'])->middleware('permission:access.email_delete');

        // File Shares
        Route::post('file-shares', [FileShareController::class, 'store'])->middleware('permission:access.file_add');
        Route::middleware('permission:access.file_edit')->group(function () {
            Route::match(['put', 'patch'], 'file-shares/{fileShare}', [FileShareController::class, 'update']);
            Route::put('file-shares/{fileShare}/owner', [FileShareController::class, 'setOwner']);
            Route::post('file-shares/{fileShare}/members', [FileShareController::class, 'addMember']);
            Route::post('file-shares/{fileShare}/members/{membership}/revoke', [FileShareController::class, 'revokeMember'])->scopeBindings();
        });
        Route::delete('file-shares/{fileShare}', [FileShareController::class, 'destroy'])->middleware('permission:access.file_delete');

        // Social / Internet
        Route::post('social-platforms', [SocialPlatformController::class, 'store'])->middleware('permission:access.social_add');
        Route::middleware('permission:access.social_edit')->group(function () {
            Route::match(['put', 'patch'], 'social-platforms/{socialPlatform}', [SocialPlatformController::class, 'update']);
            Route::post('social-platforms/{socialPlatform}/members', [SocialPlatformController::class, 'addMember']);
            Route::post('social-platforms/{socialPlatform}/members/{membership}/revoke', [SocialPlatformController::class, 'revokeMember'])->scopeBindings();
        });
        Route::delete('social-platforms/{socialPlatform}', [SocialPlatformController::class, 'destroy'])->middleware('permission:access.social_delete');

        // Software
        Route::post('software', [SoftwareController::class, 'store'])->middleware('permission:access.software_add');
        Route::middleware('permission:access.software_edit')->group(function () {
            Route::match(['put', 'patch'], 'software/{software}', [SoftwareController::class, 'update']);
            Route::post('software/{software}/members', [SoftwareController::class, 'addMember']);
            Route::post('software/{software}/members/{membership}/revoke', [SoftwareController::class, 'revokeMember'])->scopeBindings();
        });
        Route::delete('software/{software}', [SoftwareController::class, 'destroy'])->middleware('permission:access.software_delete');
    });
});
