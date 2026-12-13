// Mutations and template download for the employee import dialog. A finished import pins the new rows and refreshes the employee screens.
// The import's answer carries one-time passwords, so React Query drops it as soon as the dialog stops using it.
import { SIDEBAR_BADGES_KEY } from '@/shared/hooks/use-sidebar-badges';
import { downloadBlob } from '@/shared/lib/utils';
import { markNew } from '@/stores/new-rows';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EMPLOYEE_IMPORT_TEMPLATE_FILE, employeeImportApi, type EmployeeImportRunRow } from '../api/employeeImportApi';
import { DEPT, EMP } from './query-keys';

/** How many imported rows get the new-row pin: each one outside the page is fetched on its own, so a 500-row import must not pin them all. */
const PIN_LIMIT = 20;

export function useEmployeeImport() {
    const qc = useQueryClient();

    const preview = useMutation({
        mutationFn: (file: File) => employeeImportApi.preview(file),
    });

    const run = useMutation({
        mutationFn: (rows: EmployeeImportRunRow[]) => employeeImportApi.run(rows),
        gcTime: 0,
        onSuccess: (result) => {
            markNew('employees', [...result.ids].sort((a, b) => b - a).slice(0, PIN_LIMIT));
            return Promise.all([
                qc.invalidateQueries({ queryKey: EMP }),
                qc.invalidateQueries({ queryKey: DEPT }),
                qc.invalidateQueries({ queryKey: ['positions'] }),
                qc.invalidateQueries({ queryKey: ['sections'] }),
                qc.invalidateQueries({ queryKey: ['employees-directory'] }),
                qc.invalidateQueries({ queryKey: ['employees-summary'] }),
                qc.invalidateQueries({ queryKey: ['org-chart'] }),
                qc.invalidateQueries({ queryKey: SIDEBAR_BADGES_KEY }),
            ]);
        },
    });

    const downloadTemplate = async () => {
        downloadBlob(await employeeImportApi.downloadTemplate(), EMPLOYEE_IMPORT_TEMPLATE_FILE);
    };

    return { preview, run, downloadTemplate };
}
