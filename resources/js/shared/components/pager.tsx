// Previous / next page buttons with the row range, shared by DataTable and every list that pages without it.
import { useT } from '@/lang';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { cn } from '@/shared/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const BUTTON =
    'press-icon touch-hit border-border hover:bg-accent focus-visible:ring-ring relative flex items-center justify-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40';

/** "1–20 of 38 ‹ 1 / 2 ›". `sm` has 28px buttons for a small list or card; text size and placement come from `className`. */
export function Pager({
    page,
    pageSize,
    total,
    onPage,
    size = 'md',
    className,
}: {
    page: number;
    pageSize: number;
    total: number;
    onPage: (page: number) => void;
    size?: 'md' | 'sm';
    className?: string;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const last = Math.min(page * pageSize, total);
    const button = cn(BUTTON, size === 'sm' ? 'h-7 w-7' : 'h-8 w-8');

    return (
        <div className={cn('flex items-center gap-3', className)}>
            <span aria-live="polite" className="tabular-nums">
                {fmtN(first)}–{fmtN(last)} {t('cmn_of')} {fmtN(total)}
            </span>
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    onClick={() => onPage(Math.max(1, page - 1))}
                    disabled={page <= 1}
                    aria-label={t('page_prev')}
                    className={button}
                >
                    <ChevronLeft aria-hidden className="h-4 w-4" />
                </button>
                <span className="text-foreground px-1 font-medium tabular-nums">
                    {fmtN(page)} / {fmtN(pageCount)}
                </span>
                <button
                    type="button"
                    onClick={() => onPage(Math.min(pageCount, page + 1))}
                    disabled={page >= pageCount}
                    aria-label={t('page_next')}
                    className={button}
                >
                    <ChevronRight aria-hidden className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
}
