// Steps of the employee import dialog and the rules for moving between them. Pure logic, no React.
import type { CheckedEmployeeRow } from '../api/employeeImportApi';
import { badRowCount } from './import-rows.ts';

export type StepId = 'upload' | 'check' | 'summary';

export const IMPORT_STEPS: StepId[] = ['upload', 'check', 'summary'];

export interface WizardState {
    /** The chosen file, or null before one is picked. */
    file: File | null;
    /** Checked rows with the user's edits applied. */
    rows: CheckedEmployeeRow[];
}

/** Whether the next button of a step is enabled. */
export function canLeaveStep(step: StepId, state: WizardState): boolean {
    switch (step) {
        case 'upload':
            return state.file !== null && state.rows.length > 0;
        case 'check':
            return state.rows.length > 0 && badRowCount(state.rows) === 0;
        default:
            return true;
    }
}

/** Where to send the user after the server refused the import. */
export function stepAfterRefusal(code: string): StepId {
    return code === 'import_rows_invalid' || code === 'import_conflict' ? 'check' : 'summary';
}
