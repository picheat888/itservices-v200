// One amber line under a warehouse being counted: what waits for the count, with its number as a link to the count sheet.
import { useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { cn } from '@/shared/lib/utils';
import { TriangleAlert } from 'lucide-react';
import type { CountHold } from '../lib/count-lock';
import { warehouseLabel } from '../lib/warehouse-label';

type HoldText = 'stock_hold_row' | 'stock_hold_issue' | 'stock_hold_receive' | 'stock_hold_return' | 'stock_hold_transfer';

/** The link opens a new tab so the form behind keeps what was typed; without the right to see counts it is plain text. */
export function CountHoldNote({ hold, text, className }: { hold: CountHold; text: HoldText; className?: string }) {
    const t = useT();
    const { can } = useAuth();
    const [before, after] = t(text)
        .replace('{warehouse}', warehouseLabel(hold.warehouse ?? '', t('stock_lot_unassigned')))
        .split('{reference}');

    return (
        <div
            role="status"
            className={cn(
                'flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300',
                className,
            )}
        >
            <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
                {before}
                {can('stock.view_count') ? (
                    <a
                        href={`/stock?tab=audit&count=${hold.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold whitespace-nowrap underline underline-offset-2"
                        translate="no"
                    >
                        {hold.reference}
                        <span className="sr-only"> {t('stock_opens_new_tab')}</span>
                    </a>
                ) : (
                    <span className="font-semibold whitespace-nowrap" translate="no">
                        {hold.reference}
                    </span>
                )}
                {after}
            </span>
        </div>
    );
}
