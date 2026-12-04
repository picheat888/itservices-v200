/**
 * One cell of a generic tabular report table: formats a column's raw value per its
 * `ColumnType` (mirrors App\Services\Report\Tabular\ReportColumn::value()). Shared by
 * every tabular report page so a report definition only has to declare types, not markup.
 *
 * A zero is drawn faint so the numbers that mean something stand out of a mostly-empty
 * grid; free text keeps its whole value in a tooltip (the column truncates it); and a
 * column declared with linkTo() opens its record when the reader may open that module.
 */
import { useT } from '@/lang';
import { DateTimeCell } from '@/shared/components/date-time-cell';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { countText } from '@/shared/lib/count-key';
import { localPair } from '@/shared/lib/local-name';
import { formatNumber } from '@/shared/lib/number';
import { cn } from '@/shared/lib/utils';
import { useUiStore } from '@/stores/ui';
import { Link } from 'react-router-dom';
import type { TabularColumnDef } from '../types';

/** Days to an end date as a pill, said in words — "เลยมา 5 วัน" / "วันนี้" / "อีก 9 วัน" — never a minus sign. */
export function DaysLeftBadge({ value }: { value: number }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const tone = value < 0 || value <= 30 ? 'red' : value <= 60 ? 'amber' : 'gray';
    const label = value === 0 ? t('rep_days_today') : countText(t, value < 0 ? 'rep_days_over' : 'rep_days_in', fmtN(Math.abs(value)));
    return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/**
 * Hours to a deadline as a pill: past it red ("เกิน 3 วัน"), inside a day amber ("อีก 5 ชม."),
 * further out gray. Under a day it counts hours, beyond that whole days.
 */
export function HoursLeftBadge({ value }: { value: number }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const abs = Math.abs(value);
    const amount =
        abs < 24 ? t('rep_hours_n').replace('{n}', fmtN(Math.max(1, Math.round(abs)))) : t('rep_days_n').replace('{n}', fmtN(Math.round(abs / 24)));
    const tone = value < 0 ? 'red' : value <= 24 ? 'amber' : 'gray';
    return <StatusBadge tone={tone}>{t(value < 0 ? 'rep_left_over' : 'rep_left_in').replace('{n}', amount)}</StatusBadge>;
}

const ZERO = 'text-muted-foreground';

export function TabularCell({ column, value, href }: { column: TabularColumnDef; value: unknown; href?: string }) {
    const content = <CellValue column={column} value={value} />;
    if (!href || value === null || value === undefined || value === '') return content;

    return (
        <Link to={href} className="text-brand font-medium hover:underline">
            {content}
        </Link>
    );
}

function CellValue({ column, value }: { column: TabularColumnDef; value: unknown }) {
    const t = useT();
    const fmt = useDateFormat();
    const lang = useUiStore((s) => s.lang);

    switch (column.type) {
        case 'localized': {
            const v = value as { name?: string | null; name_th?: string | null } | null;
            const label = localPair(v?.name, v?.name_th, lang);
            return <>{label || '—'}</>;
        }
        case 'money': {
            if (value === null || value === undefined) return <>—</>;
            const formatted = formatNumber(Number(value), lang, { decimals: 2 });
            return <span className={cn(Number(value) === 0 && ZERO)}>{formatted}</span>;
        }
        case 'number': {
            if (value === null || value === undefined) return <>—</>;
            const formatted = formatNumber(Number(value), lang, { decimals: column.decimals ?? 0 });
            return <span className={cn(Number(value) === 0 && ZERO)}>{formatted}</span>;
        }
        case 'date':
            return <span className="text-xs">{fmt.date(value as string | null)}</span>;
        case 'datetime':
            return <DateTimeCell value={value as string | null} />;
        case 'days_left':
            return value === null || value === undefined ? <>—</> : <DaysLeftBadge value={value as number} />;
        case 'hours_left':
            return value === null || value === undefined ? <>—</> : <HoursLeftBadge value={value as number} />;
        case 'enum': {
            if (value === null || value === undefined) return <>—</>;
            const key = column.labels?.[String(value)] ?? String(value);
            return <>{t(key)}</>;
        }
        case 'text':
        default:
            return <span title={(value as string | null) || undefined}>{(value as string | null) || '—'}</span>;
    }
}
