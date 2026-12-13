// Screen after a finished employee import: how many came in, the new code range, and each new login with its temporary
// password, shown once. The passwords can be copied per row, copied all at once, or downloaded as .csv.
import { useT } from '@/lang';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { fillWords } from '@/shared/lib/fill-words';
import { downloadBlob } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Check, CircleCheck, Copy, Download, KeyRound, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { EmployeeImportResult, ImportedAccount } from '../../api/employeeImportApi';
import { accountsCsv, accountsFileName, accountsTsv } from '../../lib/import-accounts';

interface Props {
    result: EmployeeImportResult;
    /** The passwords were copied all at once or downloaded, so closing need not ask. */
    onSaved: () => void;
    onShowImported: () => void;
}

const COPIED_MS = 1500;

export function ImportDone({ result, onSaved, onShowImported }: Props) {
    const t = useT();
    const fmtN = useNumberFormat();
    const [copied, setCopied] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    const { accounts } = result;
    const fromFile = result.imported - result.minted;
    const noAccount = result.imported - accounts.length;
    const headers = [
        t('emp_import_col_employee_code'),
        t('emp_import_done_col_name'),
        t('emp_import_col_username'),
        t('emp_import_done_col_password'),
    ];

    // Copies, then shows the tick on the pressed button for a moment
    const copy = async (text: string, key: string): Promise<boolean> => {
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            return false;
        }
        setCopied(key);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied((current) => (current === key ? null : current)), COPIED_MS);
        return true;
    };

    const copyAll = async () => {
        if (await copy(accountsTsv(accounts, headers), 'all')) onSaved();
    };

    const download = () => {
        downloadBlob(new Blob([accountsCsv(accounts, headers)], { type: 'text/csv;charset=utf-8' }), accountsFileName(new Date()));
        onSaved();
    };

    // Who got a new code and who kept the file's
    const codeLine =
        result.first_code === null || result.last_code === null
            ? t('emp_import_summary_all_from_file')
            : [
                  result.first_code === result.last_code
                      ? fillWords(t('emp_import_done_code_one'), { first: result.first_code })
                      : fillWords(t('emp_import_done_codes'), { first: result.first_code, last: result.last_code }),
                  fromFile > 0 && fillWords(t('emp_import_summary_from_file'), { fromFile: fmtN(fromFile) }),
              ]
                  .filter(Boolean)
                  .join(' ');

    return (
        <div className="mx-auto flex min-h-0 w-full max-w-[860px] flex-1 flex-col gap-4">
            {/* Heading */}
            <div className="flex flex-col items-center gap-2 text-center">
                <CircleCheck className="h-12 w-12 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 tabIndex={-1} className="text-xl font-bold tracking-tight text-balance tabular-nums">
                    {fillWords(t('emp_import_done_title'), { count: fmtN(result.imported) })}
                </h3>
                <p className="text-muted-foreground text-sm tabular-nums" translate="no">
                    {codeLine}
                </p>
            </div>

            {accounts.length > 0 ? (
                <section aria-labelledby="employee-import-accounts" className="flex min-h-0 flex-1 flex-col gap-2">
                    {/* Accounts head and its buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                        <h4 id="employee-import-accounts" className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                            <KeyRound className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                            {fillWords(t('emp_import_done_accounts'), { accounts: fmtN(accounts.length) })}
                        </h4>
                        <div className="flex-1" />
                        <Button type="button" variant="outline" size="sm" onClick={() => void copyAll()}>
                            {copied === 'all' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                            {copied === 'all' ? t('emp_import_copied') : t('emp_import_copy_all')}
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={download}>
                            <Download className="h-4 w-4" aria-hidden="true" />
                            {t('emp_import_download_csv')}
                        </Button>
                    </div>
                    <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {t('emp_import_done_once_note')}
                    </p>

                    {/* Accounts table */}
                    <div className="border-border flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border">
                        <div className="min-h-0 flex-1 overflow-auto">
                            <AccountsTable
                                accounts={accounts}
                                headers={headers}
                                copied={copied}
                                onCopy={(account) => void copy(`Username: ${account.username}\nPassword: ${account.password}`, account.employee_code)}
                            />
                        </div>
                    </div>
                    {noAccount > 0 && (
                        <p className="text-muted-foreground text-xs tabular-nums">
                            {fillWords(t('emp_import_done_no_username'), { noAccount: fmtN(noAccount) })}
                        </p>
                    )}
                    {/* Announces a successful copy */}
                    <span className="sr-only" aria-live="polite">
                        {copied !== null ? t('emp_import_copied') : ''}
                    </span>
                </section>
            ) : (
                <div className="space-y-1 text-center">
                    <p className="text-sm font-semibold tabular-nums">
                        {fillWords(t('emp_import_done_none_title'), { count: fmtN(result.imported) })}
                    </p>
                    <p className="text-muted-foreground text-sm">{t('emp_import_done_none_sub')}</p>
                </div>
            )}

            {/* Way on */}
            <div className="flex justify-center">
                <Button type="button" variant="outline" size="sm" onClick={onShowImported}>
                    {t('emp_import_done_show_imported')}
                </Button>
            </div>
        </div>
    );
}

interface TableProps {
    accounts: ImportedAccount[];
    headers: string[];
    /** Key of the button showing its tick, if any. */
    copied: string | null;
    onCopy: (account: ImportedAccount) => void;
}

// One row per new login; the code, username and password are not translated by the browser
function AccountsTable({ accounts, headers, copied, onCopy }: TableProps) {
    const t = useT();
    const headClass = 'bg-card sticky top-0 z-10 px-3 py-2.5 whitespace-nowrap shadow-[0_1px_0_var(--color-border)]';

    return (
        <table className="w-full text-sm">
            <caption className="sr-only">{t('emp_import_done_col_password')}</caption>
            <thead>
                <tr className="text-muted-foreground text-left text-[11.5px] font-semibold">
                    {headers.map((head) => (
                        <th key={head} scope="col" className={headClass}>
                            {head}
                        </th>
                    ))}
                    <th scope="col" className={headClass}>
                        <span className="sr-only">{t('cred_copy')}</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                {accounts.map((account) => {
                    const done = copied === account.employee_code;
                    return (
                        <tr key={account.employee_code} className="border-border border-b last:border-0">
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums" translate="no">
                                {account.employee_code}
                            </td>
                            <td className="px-3 py-2">{account.name}</td>
                            <td className="px-3 py-2 whitespace-nowrap" translate="no">
                                {account.username}
                            </td>
                            <td className="px-3 py-2 font-semibold whitespace-nowrap tabular-nums select-all" translate="no">
                                {account.password}
                            </td>
                            <td className="px-2 py-1 text-right">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => onCopy(account)}
                                    aria-label={done ? t('emp_import_copied') : fillWords(t('emp_import_copy_row'), { name: account.name })}
                                >
                                    {done ? (
                                        <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                                    ) : (
                                        <Copy className="h-4 w-4" aria-hidden="true" />
                                    )}
                                </Button>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
