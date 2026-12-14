// The (?) button after the employee import's upload heading: a note listing each template column, whether it must be
// filled, how to fill it and an example. Focus comes back to the button when the note closes.
import { useT } from '@/lang';
import { InfoPopover } from '@/shared/components/info-popover';
import { Check, CircleHelp, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { EMPLOYEE_IMPORT_COLUMNS, type EmployeeImportColumnKey } from '../../lib/import-columns';

/** Always required, required for a normal position only, or optional. */
type Need = 'always' | 'org' | null;

const NEED: Partial<Record<EmployeeImportColumnKey, Need>> = {
    first_name: 'always',
    last_name: 'always',
    position: 'always',
    department: 'org',
    section: 'org',
    report_to_employee_code: 'org',
};

const EXAMPLE: Record<EmployeeImportColumnKey, string> = {
    employee_code: 'IN-5138',
    first_name: 'Somchai',
    last_name: 'Jaidee',
    first_name_th: 'สมชาย',
    last_name_th: 'ใจดี',
    username: 'somchai.j',
    email: 'somchai.j@example.com',
    phone: '081-234-5678',
    department: 'Information Technology',
    section: 'IT Support',
    position: 'Staff/Officer',
    joined_at: '15/01/2026',
    report_to_employee_code: 'EMP-1005',
};

export function ImportColumnGuide() {
    const t = useT();
    const holder = useRef<HTMLSpanElement>(null);
    const focusButton = () => {
        window.requestAnimationFrame(() => {
            const active = document.activeElement;
            if (active === null || active === document.body) holder.current?.querySelector('button')?.focus();
        });
    };

    return (
        <span ref={holder} className="inline-flex">
            <InfoPopover
                label={t('emp_import_columns_help')}
                className="text-muted-foreground hover:text-brand hover:bg-accent grid h-8 w-8 cursor-pointer place-items-center rounded-md"
                contentClassName="w-[min(680px,calc(100vw-2rem))] max-w-none p-0"
                content={(close) => <ColumnTable onClose={close} onGone={focusButton} />}
            >
                <CircleHelp className="h-4 w-4" aria-hidden="true" />
            </InfoPopover>
        </span>
    );
}

function ColumnTable({ onClose, onGone }: { onClose: () => void; onGone: () => void }) {
    const t = useT();
    const gone = useRef(onGone);
    // Runs when the note closes and this table unmounts
    useEffect(() => gone.current, []);

    return (
        <div>
            <div className="border-border flex items-center justify-between gap-2 border-b px-3 py-2">
                <span className="text-xs font-semibold">{t('emp_import_columns_help')}</span>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t('close')}
                    className="hover:bg-accent focus-visible:ring-ring grid h-8 w-8 place-items-center rounded-md focus-visible:ring-2 focus-visible:outline-hidden"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
            <div className="max-h-[50dvh] scroll-py-2 overflow-auto">
                <table className="w-full text-xs">
                    <caption className="sr-only">{t('emp_import_columns_help')}</caption>
                    <thead>
                        <tr className="dark:bg-muted/50 border-border text-muted-foreground border-b text-left text-[11.5px] font-semibold">
                            <th scope="col" className="px-3 py-2">
                                {t('emp_import_help_column')}
                            </th>
                            <th scope="col" className="px-3 py-2">
                                {t('emp_import_help_required')}
                            </th>
                            <th scope="col" className="px-3 py-2">
                                {t('emp_import_help_how')}
                            </th>
                            <th scope="col" className="px-3 py-2">
                                {t('emp_import_help_example')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {EMPLOYEE_IMPORT_COLUMNS.map((column) => (
                            <tr key={column.key} className="border-border border-b last:border-0">
                                <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                                    {column.header}
                                </th>
                                <td className="px-3 py-2">
                                    <NeedCell need={NEED[column.key] ?? null} />
                                </td>
                                <td className="text-muted-foreground px-3 py-2">{t(`emp_import_how_${column.key}`)}</td>
                                <td className="px-3 py-2 whitespace-nowrap" translate="no">
                                    {EXAMPLE[column.key]}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function NeedCell({ need }: { need: Need }) {
    const t = useT();
    if (need === 'always')
        return (
            <>
                <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span className="sr-only">{t('emp_import_help_required')}</span>
            </>
        );
    if (need === 'org') return <span className="text-muted-foreground whitespace-nowrap">{t('emp_import_help_required_org')}</span>;
    return null;
}
