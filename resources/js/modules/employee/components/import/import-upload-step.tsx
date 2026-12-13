// Step 1 of the employee import dialog: template download with the column guide, the login-account rule, and the one
// .xlsx file box. The box holds the chosen file in the same place as the drop zone; the file is checked as soon as it is picked.
import { useT } from '@/lang';
import { FileDropZone } from '@/shared/components/file-drop-zone';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { CircleAlert, Download, FileSpreadsheet, KeyRound, Loader2, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { EMPLOYEE_IMPORT_COLUMNS } from '../../lib/import-columns';
import { ImportColumnGuide } from './import-column-guide';

interface Props {
    file: File | null;
    /** Rows the server found in the chosen file, once its check is done. */
    rowCount: number | null;
    /** The file is being checked. */
    busy: boolean;
    /** Why the server refused the file, in words. */
    refusal: string | null;
    onPick: (file: File) => void;
    /** Resolves true when the file was removed. */
    onRemove: () => Promise<boolean>;
    onDownload: () => Promise<void>;
}

export function ImportUploadStep({ file, rowCount, busy, refusal, onPick, onRemove, onDownload }: Props) {
    const t = useT();
    const fmtN = useNumberFormat();
    const [onlyOne, setOnlyOne] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [said, setSaid] = useState('');
    const [notXlsx, setNotXlsx] = useState(false);
    const [downloadFailed, setDownloadFailed] = useState(false);

    const meta = (rows: number) => t('emp_import_file_meta').replace('{rows}', fmtN(rows)).replace('{cols}', fmtN(EMPLOYEE_IMPORT_COLUMNS.length));

    const pick = (files: FileList | File[]) => {
        const list = Array.from(files);
        setOnlyOne(list.length > 1);
        if (list.length !== 1) return;
        const isXlsx = list[0].name.toLowerCase().endsWith('.xlsx');
        setNotXlsx(!isXlsx);
        if (!isXlsx) return;
        setSaid('');
        onPick(list[0]);
    };

    const remove = async () => {
        setOnlyOne(false);
        setNotXlsx(false);
        if (await onRemove()) setSaid(t('emp_import_remove_file'));
    };

    const download = async () => {
        setDownloading(true);
        setDownloadFailed(false);
        try {
            await onDownload();
        } catch {
            setDownloadFailed(true);
        } finally {
            setDownloading(false);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
            <div>
                {/* Heading with the column guide */}
                <div className="relative flex items-center gap-1">
                    <h3 tabIndex={-1} className="text-lg font-bold tracking-tight text-balance">
                        {t('emp_import_upload_heading')}
                    </h3>
                    <ImportColumnGuide />
                </div>
                <p className="text-muted-foreground mt-0.5 text-sm">{t('emp_import_upload_sub')}</p>
            </div>

            {/* Template download */}
            <button
                type="button"
                onClick={download}
                disabled={downloading}
                className="border-border hover:bg-accent focus-visible:ring-ring flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:outline-hidden disabled:opacity-60"
            >
                {downloading ? (
                    <Loader2 className="text-brand h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                    <Download className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {t('emp_import_download')}
            </button>
            <div className="text-muted-foreground flex flex-col gap-1.5 text-xs leading-relaxed">
                <p>{t('emp_import_lists')}</p>
                {/* Login-account rule */}
                <p className="flex items-start gap-1.5">
                    <KeyRound className="text-brand mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('emp_import_accounts_rule')}
                </p>
            </div>

            {/* Drop zone, or the chosen file in the same place */}
            {file === null ? (
                <FileDropZone accept={['xlsx']} hint={t('emp_import_drop_hint')} onPick={pick} />
            ) : (
                <ChosenFile file={file} busy={busy} metaText={!busy && rowCount !== null ? meta(rowCount) : null} onPick={pick} onRemove={remove} />
            )}

            {onlyOne && (
                <p role="alert" className="text-destructive flex items-center gap-1.5 text-sm">
                    <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t('emp_import_one_file_only')}
                </p>
            )}
            {(notXlsx || refusal !== null || downloadFailed) && (
                <p role="alert" className="text-destructive flex items-start gap-1.5 text-sm">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {notXlsx ? t('emp_refusal_import_unreadable') : (refusal ?? t('import_template_failed'))}
                </p>
            )}

            {/* Spoken when the file is checked or removed */}
            <p role="status" aria-live="polite" className="sr-only">
                {said || (file !== null && !busy && rowCount !== null ? meta(rowCount) : '')}
            </p>
        </div>
    );
}

/** The chosen file: name, sheet size, change and remove buttons; another file dropped on it replaces it. */
function ChosenFile({
    file,
    busy,
    metaText,
    onPick,
    onRemove,
}: {
    file: File;
    busy: boolean;
    /** Rows and columns once the check passed; null while checking or after a refusal. */
    metaText: string | null;
    onPick: (files: FileList | File[]) => void;
    onRemove: () => void;
}) {
    const t = useT();
    const input = useRef<HTMLInputElement>(null);
    const [dragOver, setDragOver] = useState(false);

    const drop = (event: DragEvent) => {
        event.preventDefault();
        setDragOver(false);
        onPick(event.dataTransfer.files);
    };

    return (
        <div
            role="group"
            aria-label={file.name}
            aria-busy={busy}
            onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={drop}
            className={cn(
                'bg-card flex h-36 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-3 text-center transition-colors',
                dragOver ? 'border-brand bg-brand/10' : 'border-border',
            )}
        >
            {/* File name and sheet size */}
            <div className="flex max-w-full min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                    <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 text-left">
                    <div className="truncate text-sm font-semibold" translate="no">
                        {file.name}
                    </div>
                    <div className="text-muted-foreground mt-0.5 flex min-h-4 items-center justify-center gap-1.5 text-xs tabular-nums">
                        {busy ? (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                {t('import_checking')}
                            </>
                        ) : (
                            metaText
                        )}
                    </div>
                </div>
            </div>
            <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8" disabled={busy} onClick={() => input.current?.click()}>
                    {t('emp_import_change_file')}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-8" disabled={busy} onClick={onRemove}>
                    <X className="h-4 w-4" aria-hidden="true" />
                    {t('emp_import_remove_file')}
                </Button>
            </div>
            <span className="text-muted-foreground text-[11px]">{t('emp_import_drop_to_replace')}</span>
            <input
                ref={input}
                type="file"
                accept=".xlsx"
                className="hidden"
                tabIndex={-1}
                onChange={(event) => {
                    onPick(event.target.files ?? []);
                    event.target.value = '';
                }}
            />
        </div>
    );
}
