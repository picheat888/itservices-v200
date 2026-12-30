import { lazyPage } from '@/shared/lib/lazy-page';
export type { Department, Position } from '@/shared/types';
export { departmentApi } from './api/departmentApi';
export { employeeApi } from './api/employeeApi';
export type {
    EmployeeHeldAsset,
    EmployeeOptionsParams,
    EmployeePageMeta,
    EmployeePageResponse,
    EmployeePayload,
    EmployeeSummary,
} from './api/employeeApi';
export { locationApi } from './api/locationApi';
export { positionApi } from './api/positionApi';
export { sectionApi } from './api/sectionApi';
export { AccessPane, AssetsPane, IdChip, RAIL_HEADING, RailRow, RequestsPane, TicketsPane } from './components/employee-panes';
export { OrgPane, type OrgPaneNode } from './components/org-pane';
export { PhotoCropDialog } from './components/photo-crop-dialog';
export { useDepartmentMembers, useDepartmentMutations, useDepartments } from './hooks/use-departments';
export { useEmployeePicker, useEmployeesByIds, useEmployeeSearch } from './hooks/use-employee-pickers';
export {
    useApprovalChain,
    useEmployee,
    useEmployeeDirectory,
    useEmployeeMutations,
    useEmployeeSummary,
    useMyOrgChart,
    useOrgChart,
} from './hooks/use-employees';
export { useLocationMutations, useLocations } from './hooks/use-locations';
export { usePositionMembers, usePositionMutations, usePositions } from './hooks/use-positions';
export { useSectionMembers, useSectionMutations, useSections } from './hooks/use-sections';
export { HELD_STATUS_META, heldAssetName } from './lib/held-assets';
export const EmployeesPage = lazyPage(() => import('./pages'));
