// Employee import dialog: holds the wizard state and shows one step at a time (upload, check and fix, review and import).
// Open state lives in the URL as ?dialog=import; a chosen file is guarded against an accidental close.
import { useT } from '@/lang';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { ImportStepper } from '@/shared/components/import-stepper';
import { useDialogParam } from '@/shared/hooks/use-dialog-param';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { serverMessage } from '@/shared/lib/api-errors';
import { httpStatus, isServerFailure } from '@/shared/lib/http-errors';
import { reasonWords } from '@/shared/lib/reason-words';
import { Button } from '@/shared/ui/button';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass } from '@/shared/ui/dialog';
import { ChevronLeft, ChevronRight, Import } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EmployeeImportPreview } from '../../api/employeeImportApi';
import { useEmployeeImport } from '../../hooks/use-employee-import';
import type { EmployeeImportColumnKey } from '../../lib/import-columns';
import { rowsWithEdits, withServerIssues, type CellEdit, type RowEdits, type ServerIssueOverlay } from '../../lib/import-rows';
import { canLeaveStep, IMPORT_STEPS, type StepId, type WizardState } from '../../lib/import-wizard';
import { ImportCheckStep, NEXT_BLOCKED_ID } from './import-check-step';
import { ImportUploadStep } from './import-upload-step';

interface State {
    step: StepId;
    file: File | null;
    /** What the server made of the chosen file; null until its check passes. */
    preview: EmployeeImportPreview | null;
    edits: RowEdits;
    /** What the server refused per line; shown on the cells until they change. */
    serverIssues: ServerIssueOverlay;
}

type Action =
    | { type: 'reset' }
    | { type: 'file'; file: File }
    | { type: 'clearFile' }
    | { type: 'previewed'; preview: EmployeeImportPreview }
    | { type: 'edit'; line: number; column: EmployeeImportColumnKey; value: CellEdit }
    | { type: 'go'; step: StepId };

/** Same limit as the server: a bigger file is refused without sending it. */
const MAX_FILE_BYTES = 5120 * 1024;

const INITIAL: State = { step: 'upload', file: null, preview: null, edits: {}, serverIssues: {} };

function reducer(state: State, action: Action): State {
    switch (action.type) {
        case 'reset':
            return INITIAL;
        case 'file':
            return { ...state, file: action.file, preview: null, edits: {}, serverIssues: {} };
        case 'clearFile':
            return { ...state, file: null, preview: null, edits: {}, serverIssues: {} };
        case 'previewed':
            return { ...state, preview: action.preview };
        // Only the edited row gets a new object, so the other rows keep their place
        case 'edit':
            return { ...state, edits: { ...state.edits, [action.line]: { ...state.edits[action.line], [action.column]: action.value } } };
        case 'go':
            return { ...state, step: action.step };
    }
}

/** ?dialog=import for the employee page: whether the dialog is open and how to open and close it. */
export function useEmployeeImportDialog() {
    const [dialog, setDialog] = useDialogParam(['import']);
    return { open: dialog === 'import', openImport: () => setDialog('import'), closeImport: () => setDialog(null) };
}

interface DialogProps {
    open: boolean;
    onClose: () => void;
}

export function EmployeeImportDialog({ open, onClose }: DialogProps) {
    const t = useT();
    const fmtN = useNumberFormat();
    const confirm = useConfirm();
    const { preview: previewFile, downloadTemplate } = useEmployeeImport();
    const resetPreview = previewFile.reset;
    const [state, dispatch] = useReducer(reducer, INITIAL);
    const [refusal, setRefusal] = useState<string | null>(null);
    const body = useRef<HTMLDivElement>(null);
    // Answers of a file that was replaced or removed meanwhile are dropped
    const pickToken = useRef(0);
    // The first step's heading is not focused on open; the dialog itself is
    const justOpened = useRef(false);

    // A fresh wizard each time the dialog opens, before the first paint so no old step shows
    useLayoutEffect(() => {
        if (!open) return;
        dispatch({ type: 'reset' });
        setRefusal(null);
        pickToken.current += 1;
        justOpened.current = true;
        resetPreview();
    }, [open, resetPreview]);

    const { step } = state;
    const accountsAllowed = state.preview?.meta.accounts.refusal === null;
    const rows = useMemo(
        () =>
            state.preview
                ? withServerIssues(rowsWithEdits(state.preview.rows, state.edits, state.preview.options, accountsAllowed), state.serverIssues)
                : [],
        [state.preview, state.edits, state.serverIssues, accountsAllowed],
    );
    const wizard: WizardState = { file: state.file, rows };
    const busy = previewFile.isPending;
    const hasEdits = Object.keys(state.edits).length > 0;
    const guardClose = useDiscardGuard(open && state.file !== null);

    // Asks before edits from the check step are thrown away
    const confirmLoseEdits = async () =>
        !hasEdits || (await confirm({ variant: 'warn', title: t('emp_import_change_file_title'), description: t('emp_import_change_file_desc') }));

    const dropFile = () => {
        pickToken.current += 1;
        previewFile.reset();
        setRefusal(null);
    };

    const pickFile = async (file: File) => {
        if (!(await confirmLoseEdits())) return;
        dropFile();
        if (file.size > MAX_FILE_BYTES) {
            setRefusal(t('emp_refusal_import_too_large'));
            return;
        }
        dispatch({ type: 'file', file });
        const token = pickToken.current;
        previewFile.mutate(file, {
            onSuccess: (preview) => token === pickToken.current && dispatch({ type: 'previewed', preview }),
            onError: (error) => token === pickToken.current && setRefusal(refusalWords(error)),
        });
    };

    /** True when the file was removed; false when the user kept it. */
    const removeFile = async () => {
        if (!(await confirmLoseEdits())) return false;
        dropFile();
        dispatch({ type: 'clearFile' });
        return true;
    };

    // The server's file refusal in words, counts formatted
    const refusalWords = (error: unknown): string => {
        const words = reasonWords(error, t, 'emp_refusal_', (_name, value) => (typeof value === 'number' ? fmtN(value) : String(value ?? '')));
        if (words) return words;
        if (httpStatus(error) === 413) return t('emp_refusal_import_too_large');
        if (httpStatus(error) === 403) return t('emp_import_forbidden');
        return isServerFailure(error) ? (serverMessage(error) ?? '') : t('emp_refusal_import_unreadable');
    };

    // Focus follows the user to the heading of each new step
    useEffect(() => {
        if (justOpened.current) {
            justOpened.current = false;
            return;
        }
        body.current?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
    }, [step]);

    const editCell = useCallback((line: number, column: EmployeeImportColumnKey, value: CellEdit) => {
        dispatch({ type: 'edit', line, column, value });
    }, []);

    const goTo = (target: StepId) => dispatch({ type: 'go', step: target });
    const goNext = () => {
        const next = IMPORT_STEPS[IMPORT_STEPS.indexOf(step) + 1];
        if (next) goTo(next);
    };
    const goBack = () => {
        const before = IMPORT_STEPS[IMPORT_STEPS.indexOf(step) - 1];
        if (before) goTo(before);
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !next && guardClose(onClose)}>
            <DialogContent
                className={focusDialogContentClass}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
                }}
            >
                {/* Header */}
                <FocusDialogHeader
                    icon={Import}
                    eyebrow={t('employees')}
                    title={t('emp_import_title')}
                    subtitle={<span className="text-muted-foreground text-sm">{t('emp_import_sub')}</span>}
                    srDescription={t('emp_import_sub')}
                />

                {/* Stepper */}
                <ImportStepper
                    steps={IMPORT_STEPS.map((id) => ({ id, label: t(`emp_import_step_${id}`) }))}
                    current={step}
                    locked={busy}
                    onGo={goTo}
                    label={t('emp_import_title')}
                />

                {/* Body, top-aligned */}
                <div ref={body} className="flex min-h-0 flex-1 scroll-py-2 flex-col overflow-y-auto px-6 py-6">
                    {renderStep()}
                </div>

                {/* Footer nav */}
                <DialogFooterBar className="justify-between">
                    {step === 'upload' ? (
                        <Button type="button" variant="outline" onClick={() => guardClose(onClose)}>
                            {t('cancel')}
                        </Button>
                    ) : (
                        <Button type="button" variant="outline" disabled={busy} onClick={goBack}>
                            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                            {t('emp_import_back')}
                        </Button>
                    )}
                    {step !== 'summary' && (
                        <Button
                            type="button"
                            disabled={busy || !canLeaveStep(step, wizard)}
                            aria-describedby={step === 'check' && !canLeaveStep(step, wizard) ? NEXT_BLOCKED_ID : undefined}
                            onClick={goNext}
                        >
                            {step === 'upload' ? t('emp_import_check_files') : t('emp_import_next')}
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                    )}
                </DialogFooterBar>
            </DialogContent>
        </Dialog>
    );

    // Step switch
    function renderStep() {
        switch (step) {
            case 'upload':
                return (
                    <ImportUploadStep
                        file={state.file}
                        rowCount={state.preview?.meta.total ?? null}
                        busy={previewFile.isPending}
                        refusal={refusal}
                        onPick={pickFile}
                        onRemove={removeFile}
                        onDownload={downloadTemplate}
                    />
                );
            case 'check':
                return state.preview === null ? null : (
                    <ImportCheckStep
                        fileName={state.file?.name ?? ''}
                        rows={rows}
                        options={state.preview.options}
                        ignoredColumns={state.preview.meta.ignored_columns}
                        accountsRefusal={state.preview.meta.accounts.refusal}
                        edits={state.edits}
                        onEdit={editCell}
                    />
                );
            default:
                return null;
        }
    }
}
