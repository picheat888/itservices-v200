// Last step of the employee import: one lead sentence, the code and login lines, and small tables by department and position.
// The Import button sits in the dialog footer (ImportRunButton); a refusal is shown by the dialog above this step.
import { useT } from '@/lang';
import { SaveButton } from '@/shared/components/save-button';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { fillWords } from '@/shared/lib/fill-words';
import { cn } from '@/shared/lib/utils';
import { Check, KeyRound, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import type { AccountsRefusal, CheckedEmployeeRow, EmployeeImportOptions } from '../../api/employeeImportApi';
import { summaryGroups, type SummaryEntry } from '../../lib/import-rows';

const FOLD_AT = 5;

interface Props {
    fileName: string;
    rows: CheckedEmployeeRow[];
    options: EmployeeImportOptions;
    /** Why no login can be made in this import, or null when rows with a username get one. */
    accountsRefusal: AccountsRefusal | null;
    /** Name of the default group new logins join. */
    groupName: string | null;
    running: boolean;
}

/** The footer button that runs the import; ignores a second press while the request is out. */
export function ImportRunButton({ running, onRun }: { running: boolean; onRun: () => void }) {
    const t = useT();
    return (
        <SaveButton type="button" loading={running} loadingLabel={t('emp_import_running')} onClick={() => !running && onRun()}>
            <Check className="h-4 w-4" aria-hidden="true" />
            {t('emp_import_run')}
        </SaveButton>
    );
}

export function ImportSummaryStep({ fileName, rows, options, accountsRefusal, groupName, running }: Props) {
    const t = useT();
    const fmtN = useNumberFormat();
    const groups = useMemo(() => summaryGroups(rows, options, accountsRefusal === null), [rows, options, accountsRefusal]);
    const lock = useSavingLock(running);

    // The lead sentence with the count in bold and the file name kept as written
    const lead = t('emp_import_summary_lead')
        .split(/(\{count\}|\{file\})/)
        .map((part, i) => {
            if (part === '{count}')
                return (
                    <span key={i} className="font-bold tabular-nums">
                        {fmtN(rows.length)}
                    </span>
                );
            if (part === '{file}')
                return (
                    <span key={i} className="font-medium" translate="no">
                        {fileName}
                    </span>
                );
            return part;
        });

    // Status, then who gets a new code and who keeps the file's
    const codeLine = [
        fillWords(t('emp_import_summary_status'), { status: t('emp_status_active') }),
        groups.minted > 0 && fillWords(t('emp_import_summary_minted'), { minted: fmtN(groups.minted) }),
        groups.minted === 0
            ? t('emp_import_summary_all_from_file')
            : groups.fromFile > 0 && fillWords(t('emp_import_summary_from_file'), { fromFile: fmtN(groups.fromFile) }),
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <div {...lock} className={cn('mx-auto flex w-full max-w-[760px] flex-col gap-4', lock.className)}>
            <h3 tabIndex={-1} className="text-lg font-bold tracking-tight text-balance">
                {t('emp_import_summary_heading')}
            </h3>

            {/* Lead sentence and the code line */}
            <div className="space-y-1">
                <p className="text-base">{lead}</p>
                <p className="text-muted-foreground text-sm tabular-nums">{codeLine}</p>
            </div>

            {/* Logins */}
            <div className="border-border space-y-1 border-y py-3 text-sm">
                {accountsRefusal !== null ? (
                    <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {t(`emp_import_accounts_refused_${accountsRefusal}`)}
                    </p>
                ) : groups.accounts === 0 ? (
                    <p className="text-muted-foreground">{t('emp_import_summary_no_accounts')}</p>
                ) : (
                    <>
                        <p className="flex items-start gap-1.5 font-semibold tabular-nums">
                            <KeyRound className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            {fillWords(t('emp_import_summary_accounts'), { accounts: fmtN(groups.accounts), group: groupName ?? '' })}
                        </p>
                        <p className="text-muted-foreground pl-5.5">{t('emp_import_summary_password_note')}</p>
                        {groups.noAccount > 0 && (
                            <p className="text-muted-foreground pl-5.5 tabular-nums">
                                {fillWords(t('emp_import_summary_no_username'), { noAccount: fmtN(groups.noAccount) })}
                            </p>
                        )}
                    </>
                )}
            </div>

            {/* Small tables, two columns on wide screens */}
            <div className="grid gap-3 lg:grid-cols-2">
                <SummaryTable head={t('emp_import_by_department')} entries={groups.departments} />
                <SummaryTable head={t('emp_import_by_position')} entries={groups.positions} />
            </div>
        </div>
    );
}

// One group table: the first five rows, the rest folded, and a total row when there is more than one
function SummaryTable({ head, entries }: { head: string; entries: SummaryEntry[] }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const shown = entries.slice(0, FOLD_AT);
    const rest = entries.slice(FOLD_AT);
    const count = entries.reduce((sum, entry) => sum + entry[1], 0);

    const line = ([label, n]: SummaryEntry, index: number) => (
        <tr key={label ?? `unset-${index}`} className="border-border border-b last:border-0">
            <td className="px-3 py-2">
                <span className={cn('block max-w-[22rem] truncate', label === null && 'text-muted-foreground')} title={label ?? undefined}>
                    {label ?? t('emp_import_summary_unset')}
                </span>
            </td>
            <td className="w-24 px-3 py-2 text-right tabular-nums">{fmtN(n)}</td>
        </tr>
    );

    return (
        <div className="border-border overflow-hidden rounded-lg border">
            <table className="w-full table-fixed text-sm">
                <caption className="sr-only">{head}</caption>
                <thead>
                    <tr className="dark:bg-muted/50 border-border text-muted-foreground border-b text-left text-[11.5px] font-semibold tracking-wide uppercase">
                        <th scope="col" className="px-3 py-2">
                            {head}
                        </th>
                        <th scope="col" className="w-24 px-3 py-2 text-right">
                            {t('emp_import_count')}
                        </th>
                    </tr>
                </thead>
                <tbody>{shown.map(line)}</tbody>
                {rest.length > 0 && (
                    <tbody>
                        <tr>
                            <td colSpan={2} className="p-0">
                                {/* Folded rows */}
                                <details>
                                    <summary className="text-brand focus-visible:ring-ring hover:bg-accent flex min-h-9 cursor-pointer items-center px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-hidden">
                                        {t('emp_import_more').replace('{count}', fmtN(rest.length))}
                                    </summary>
                                    <table className="w-full table-fixed text-sm">
                                        <tbody>{rest.map((entry, index) => line(entry, index + FOLD_AT))}</tbody>
                                    </table>
                                </details>
                            </td>
                        </tr>
                    </tbody>
                )}
                {entries.length > 1 && (
                    <tfoot>
                        <tr className="border-border bg-muted/40 border-t font-semibold">
                            <td className="px-3 py-2">{t('emp_import_total')}</td>
                            <td className="w-24 px-3 py-2 text-right tabular-nums">{fmtN(count)}</td>
                        </tr>
                    </tfoot>
                )}
            </table>
        </div>
    );
}
