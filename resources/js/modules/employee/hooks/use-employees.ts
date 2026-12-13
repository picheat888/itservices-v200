import { overviewPeriodKey, type OverviewPeriod } from '@/shared/components/overview-period';
import { SIDEBAR_BADGES_KEY } from '@/shared/hooks/use-sidebar-badges';
import { FRESH_MS, FRESH_VIEW } from '@/shared/lib/freshness';
import { ME_KEY } from '@/shared/lib/query-client';
import { dropNew, markNew } from '@/stores/new-rows';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { employeeApi, type EmployeePayload, type UpdateCredentialsPayload } from '../api/employeeApi';
import { DEPT, EMP } from './query-keys';

export const useEmployeeSummary = (period: OverviewPeriod = 'all', enabled = true) =>
    useQuery({
        queryKey: ['employees-summary', overviewPeriodKey(period)],
        queryFn: () => employeeApi.summary(period),
        enabled,
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });

/** Fetches a single employee by id (used to open a record from a notification link). */
export const useEmployee = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee', id],
        queryFn: () => employeeApi.get(id as number),
        enabled: id != null && enabled,
        ...FRESH_VIEW,
    });

/** Reads one employee while their card is pointed at, pressed or focused, so the profile opens filled; fresh data is not asked again. */
export function usePrefetchEmployee(): (id: number) => void {
    const qc = useQueryClient();
    // Keeps the shared retry rule: a profile opened mid-read waits on this same request
    return useCallback(
        (id: number) =>
            void qc.prefetchQuery({
                queryKey: ['employee', id],
                queryFn: () => employeeApi.get(id),
                staleTime: FRESH_MS,
                meta: { quietServerError: true },
            }),
        [qc],
    );
}

/** Assets the employee currently holds — powers the Employee detail's read-only Assets tab. */
export const useEmployeeAssets = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee-assets', id],
        queryFn: () => employeeApi.assets(id as number),
        enabled: id != null && enabled,
        ...FRESH_VIEW,
    });

/** Tickets the employee has requested — powers the Employee detail's read-only Tickets tab. */
export const useEmployeeTickets = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee-tickets', id],
        queryFn: () => employeeApi.tickets(id as number),
        enabled: id != null && enabled,
        ...FRESH_VIEW,
    });

/** Service requests the employee owns — powers the Employee detail's read-only Requests tab. */
export const useEmployeeRequests = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee-requests', id],
        queryFn: () => employeeApi.requests(id as number),
        enabled: id != null && enabled,
        ...FRESH_VIEW,
    });

/** Access memberships the employee holds — powers the Employee detail's read-only Access tab. */
export const useEmployeeAccess = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee-access', id],
        queryFn: () => employeeApi.access(id as number),
        enabled: id != null && enabled,
        ...FRESH_VIEW,
    });

/** The employee's approval chain (direct manager first, up to the root of the reporting tree). */
export function useApprovalChain(id: number | null, enabled = true) {
    return useQuery({
        queryKey: ['approval-chain', id],
        queryFn: () => employeeApi.approvalChain(id as number),
        enabled: id !== null && enabled,
        ...FRESH_VIEW,
    });
}

/** Whether a login account can be made for this employee (the create-login dialog's warning). */
export const useLoginReadiness = (id: number | null, enabled = true) =>
    useQuery({
        queryKey: ['employee-login-readiness', id],
        queryFn: () => employeeApi.loginReadiness(id as number),
        enabled: id != null && enabled,
        // Only a heads-up: a failed check leaves the save to report the problem
        meta: { quietServerError: true },
        ...FRESH_VIEW,
    });

/** Asks the create-login question before its dialog opens, so the warning is there on the dialog's first frame. */
export function usePrefetchLoginReadiness(): (id: number) => void {
    const qc = useQueryClient();
    return useCallback(
        (id: number) =>
            void qc.prefetchQuery({
                queryKey: ['employee-login-readiness', id],
                queryFn: () => employeeApi.loginReadiness(id),
                staleTime: FRESH_MS,
                meta: { quietServerError: true },
            }),
        [qc],
    );
}

/** Fetches the full org chart tree (all employees with manager relationships). */
export function useOrgChart(enabled = true) {
    return useQuery({ queryKey: ['org-chart'], queryFn: employeeApi.orgChart, enabled, ...FRESH_VIEW });
}

/** The signed-in person's manager line and department; under 'org-chart', so every change that refreshes the chart refreshes it too. */
export function useMyOrgChart(enabled = true) {
    return useQuery({ queryKey: ['org-chart', 'mine'], queryFn: employeeApi.myOrgChart, enabled, ...FRESH_VIEW });
}

/** Paginated directory query — search and department filter are server-side. */
export const useEmployeeDirectory = (params: { page: number; per_page: number; search: string; department_id: string; status: string }) =>
    useQuery({
        queryKey: ['employees-directory', params],
        queryFn: () =>
            employeeApi.listDirectory({
                page: params.page,
                per_page: params.per_page,
                search: params.search || undefined,
                department_id: params.department_id !== 'all' ? params.department_id : undefined,
                status: params.status !== 'all' ? params.status : undefined,
            }),
        placeholderData: (prev) => prev,
        ...FRESH_VIEW,
    });

export function useEmployeeMutations() {
    const qc = useQueryClient();
    /**
     * Refresh everything an employee change can touch.
     * `goneId` is an employee just deleted: that person's own reads are left alone, as their drawer
     * stays open under the confirm's tick and a read now answers 404, which shows "not found" over it.
     */
    const refresh = (goneId?: number) => {
        qc.invalidateQueries({ queryKey: EMP });
        qc.invalidateQueries({ queryKey: DEPT });
        qc.invalidateQueries({ queryKey: ['positions'] });
        qc.invalidateQueries({ queryKey: ['sections'] });
        qc.invalidateQueries({ queryKey: ['employees-directory'] });
        qc.invalidateQueries({ queryKey: ['employees-summary'] });
        qc.invalidateQueries({ queryKey: SIDEBAR_BADGES_KEY });
        qc.invalidateQueries({ queryKey: ['org-chart'] });
        // Single-employee detail and its tabs, so an open dialog reflects changes live
        for (const key of ['employee', 'employee-access', 'employee-assets', 'employee-tickets', 'employee-requests', 'approval-chain']) {
            qc.invalidateQueries({ queryKey: [key], predicate: (query) => goneId === undefined || query.queryKey[1] !== goneId });
        }
        // Own record too, so the topbar and profile drawer show the new name
        qc.invalidateQueries({ queryKey: ME_KEY });
    };
    const invalidate = () => refresh();
    return {
        create: useMutation({
            mutationFn: (p: EmployeePayload) => employeeApi.create(p),
            onSuccess: (created) => {
                markNew('employees', created.employee.id);
                return invalidate();
            },
        }),
        update: useMutation({
            mutationFn: (v: { id: number; payload: EmployeePayload }) => employeeApi.update(v.id, v.payload),
            onSuccess: invalidate,
        }),
        resign: useMutation({
            mutationFn: (v: { id: number; reason: string; lastDay: string | null }) => employeeApi.resign(v.id, v.reason, v.lastDay),
            onSuccess: invalidate,
        }),
        remove: useMutation({
            mutationFn: (id: number) => employeeApi.remove(id),
            onSuccess: (_, id) => {
                dropNew('employees', id);
                return refresh(id);
            },
        }),
        cancelResign: useMutation({
            mutationFn: (id: number) => employeeApi.cancelResign(id),
            onSuccess: invalidate,
        }),
        // Dry-run — reads only, so nothing to invalidate.
        previewImport: useMutation({
            mutationFn: (file: File) => employeeApi.previewImport(file),
        }),
        import: useMutation({
            mutationFn: (file: File) => employeeApi.import(file),
            onSuccess: invalidate,
        }),
        updateCredentials: useMutation({
            mutationFn: (v: { id: number; payload: UpdateCredentialsPayload }) => employeeApi.updateCredentials(v.id, v.payload),
            onSuccess: invalidate,
        }),
        setCredentials: useMutation({
            mutationFn: (v: { id: number; username: string; password: string; password_confirmation: string; force_change: boolean }) =>
                employeeApi.setCredentials(v.id, {
                    username: v.username,
                    password: v.password,
                    password_confirmation: v.password_confirmation,
                    force_change: v.force_change,
                }),
            onSuccess: invalidate,
        }),
    };
}
