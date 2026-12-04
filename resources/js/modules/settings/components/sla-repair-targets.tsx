// Settings → Ticket & SLA: repair targets as fixed rows, one per case type under each technician; only ticked rows can be sent.
import { useT } from '@/lang';
import { TICKET_CATEGORIES, TicketCategoryIcon } from '@/modules/ticket';
import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';
import type { TicketSlaHours } from '../api/settingsApi';
import { daysHint } from '../lib/sla-days-hint';
import {
    REPAIR_WORK_CLASS_LABEL_KEY,
    REPAIR_WORK_CLASSES,
    repairFieldId,
    repairKey,
    type ClockTarget,
    type RepairCell,
    type RepairCells,
    type RepairPair,
} from '../lib/sla-repair-pairs';
import { ClockToggle, fillText, HEAD_ROW, MINI_LABEL, NumberField, ROW, TABLE, TYPE_COLS } from './sla-parts';

type RepairHandlers = {
    onTick: (pair: RepairPair, on: boolean) => void;
    onChange: (pair: RepairPair, patch: Partial<ClockTarget>) => void;
};

export function RepairTargetsTable({
    cells,
    hours,
    errorOf,
    onTick,
    onChange,
}: RepairHandlers & { cells: RepairCells; hours: TicketSlaHours; errorOf: (id: string) => string }) {
    const t = useT();
    return (
        <div role="table" aria-labelledby="sla-h-rep" className={TABLE}>
            <div role="row" className={cn(ROW, HEAD_ROW, TYPE_COLS)}>
                <span role="columnheader">{t('set_sla_col_ticket_type')}</span>
                <span role="columnheader">{t('set_sla_resolve_within')}</span>
                <span role="columnheader">{t('set_sla_clock')}</span>
            </div>
            {REPAIR_WORK_CLASSES.map((workClass) => {
                const technician = t(REPAIR_WORK_CLASS_LABEL_KEY[workClass]);
                return (
                    <div key={workClass} role="rowgroup" aria-label={technician}>
                        {/* Technician heading */}
                        <div role="row" className="border-border bg-muted/30 border-t px-3.5 py-1.5">
                            <span role="cell" aria-colspan={3} className="text-muted-foreground text-xs font-semibold">
                                {technician}
                            </span>
                        </div>
                        {TICKET_CATEGORIES.map((category) => {
                            const pair = { category, work_class: workClass };
                            const id = repairFieldId(pair);
                            return (
                                <RepairRow
                                    key={category}
                                    pair={pair}
                                    cell={cells[repairKey(pair)]}
                                    hours={hours}
                                    error={errorOf(id)}
                                    onTick={onTick}
                                    onChange={onChange}
                                />
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );
}

/** One case type under one technician: a tick box, then the target fields once ticked. */
function RepairRow({
    pair,
    cell,
    hours,
    error,
    onTick,
    onChange,
}: RepairHandlers & { pair: RepairPair; cell: RepairCell | undefined; hours: TicketSlaHours; error: string }) {
    const t = useT();
    const id = repairFieldId(pair);
    const categoryName = t(`ticket_cat_${pair.category}`);
    const name = `${categoryName} ${t(REPAIR_WORK_CLASS_LABEL_KEY[pair.work_class])}`;
    const on = cell?.enabled === true;
    return (
        <div role="row" className={cn(ROW, TYPE_COLS, !on && 'py-3')}>
            {/* Unticked, the name spans all three columns, so table navigation still counts three */}
            <div role="rowheader" aria-colspan={on ? undefined : 3} className="col-span-2 flex min-w-0 items-center gap-2.5 text-sm @2xl:col-span-1">
                <Checkbox id={`${id}-on`} checked={on} onCheckedChange={(next) => onTick(pair, next === true)} aria-label={name} />
                <label
                    htmlFor={`${id}-on`}
                    className={cn('flex min-w-0 cursor-pointer items-center gap-2', on ? 'font-medium' : 'text-muted-foreground')}
                >
                    <TicketCategoryIcon category={pair.category} className="text-muted-foreground h-4 w-4 shrink-0" />
                    <span className="min-w-0">{categoryName}</span>
                </label>
            </div>
            {on && cell && (
                <>
                    <div role="cell">
                        <span aria-hidden className={MINI_LABEL}>
                            {t('set_sla_resolve_within')}
                        </span>
                        <NumberField
                            id={id}
                            value={cell.resolve}
                            onChange={(resolve) => onChange(pair, { resolve })}
                            unit={t('set_sla_hours')}
                            hint={daysHint(cell.resolve, hours, cell.clock, t)}
                            max={8760}
                            error={error}
                            ariaLabel={fillText(t('set_sla_aria_resolve'), { name })}
                        />
                    </div>
                    <div role="cell">
                        <span aria-hidden className={MINI_LABEL}>
                            {t('set_sla_clock')}
                        </span>
                        <ClockToggle
                            name={`sla-clock-rep-${pair.category}-${pair.work_class}`}
                            value={cell.clock}
                            onChange={(clock) => onChange(pair, { clock })}
                            legend={fillText(t('set_sla_aria_clock'), { name })}
                        />
                    </div>
                </>
            )}
        </div>
    );
}
