// Settings → Ticket & SLA: working hours, pick-up and close targets (by priority, repair, request type) and the SLA goal.
// A summary card jumps to each section; one Save button at the end saves the tab (holidays save in their own dialog).
import { useT } from '@/lang';
import { TICKET_CATEGORIES, TicketPriorityBadge } from '@/modules/ticket';
import { SaveButton } from '@/shared/components/save-button';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { countKey } from '@/shared/lib/count-key';
import { REQUEST_TYPE_META, REQUEST_TYPES } from '@/shared/lib/request-meta';
import { cn } from '@/shared/lib/utils';
import type { ServiceRequestType, TicketPriority } from '@/shared/types';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { TimeInput } from '@/shared/ui/time-input';
import { useEffect, useMemo, useState } from 'react';
import { type SettingsData, type TicketSlaClock, type TicketSlaHours, type TicketSlaRequestTarget, type TicketSlaTargets } from '../api/settingsApi';
import { useSettings, useSlaHolidays, useUpdateTicketSla } from '../hooks/use-settings';
import { daysHint, minutesOf, oneDecimal, validHours, workMinutesPerDay } from '../lib/sla-days-hint';
import { rebaseRequestRows, rebaseTargets } from '../lib/sla-form-rebase';
import { localIsoDate } from '../lib/sla-holidays';
import {
    cellsFrom,
    isTicked,
    rebaseCells,
    REPAIR_WORK_CLASS_LABEL_KEY,
    repairChanges,
    repairFieldId,
    repairKey,
    repairPairs,
    repairPayload,
    setCell,
    tickCell,
    tickedCount,
    untickCell,
    type ClockTarget,
    type RepairCells,
    type RepairPair,
} from '../lib/sla-repair-pairs';
import { FIELD_ROW, FORM_WIDTH } from './form-layout';
import { SlaHolidaysSection, useHolidayYearParam } from './sla-holidays-section';
import {
    ClockToggle,
    DayPicker,
    ErrorSummary,
    FieldError,
    HEAD_ROW,
    MINI_LABEL,
    NumberField,
    ROW,
    SECTION,
    SectionHead,
    SLA_LABEL,
    SlaSummary,
    TABLE,
    TYPE_COLS,
    WorkdayBar,
    type SlaError,
} from './sla-parts';
import { RepairTargetsTable } from './sla-repair-targets';

const SLA_PRIORITIES: TicketPriority[] = ['critical', 'high', 'medium', 'low'];
const REPAIR_PAIRS = repairPairs(TICKET_CATEGORIES);

const PRI_COLS = 'grid-cols-[minmax(0,1fr)_auto] @2xl:grid-cols-[7.5rem_minmax(0,1fr)_15rem]';

type SlaForm = {
    draft: TicketSlaTargets;
    reqTargets: TicketSlaRequestTarget[];
    workTargets: RepairCells;
    respTarget: number;
    goal: number;
    hours: TicketSlaHours;
};
const EMPTY_SLA: SlaForm = {
    draft: {},
    reqTargets: [],
    workTargets: {},
    respTarget: 120,
    goal: 90,
    hours: { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00', break_start: '12:00', break_end: '13:00' },
};

const fill = (text: string, vars: Record<string, string | number>) =>
    Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);

/** Every request type gets a row; an unconfigured one shows the medium target it would get anyway. */
function expandRequestRows(stored: TicketSlaRequestTarget[], fallback: { resolve: number; clock: TicketSlaClock }): TicketSlaRequestTarget[] {
    const byType = new Map(stored.map((r) => [r.type, r]));
    return REQUEST_TYPES.map((type) => byType.get(type) ?? { type, resolve: fallback.resolve, clock: fallback.clock, enabled: false });
}

/** The form's values from the stored settings. */
function slaFrom(data: SettingsData): SlaForm {
    const stored = data.ticket_sla;
    const fallback = { resolve: stored?.medium?.resolve ?? 24, clock: stored?.medium?.clock ?? ('business' as TicketSlaClock) };
    return {
        draft: stored ?? {},
        reqTargets: data.ticket_sla_request ? expandRequestRows(data.ticket_sla_request, fallback) : [],
        workTargets: cellsFrom(data.ticket_sla_work_class ?? []),
        respTarget: data.ticket_sla_response ?? EMPTY_SLA.respTarget,
        goal: data.ticket_sla_goal ?? EMPTY_SLA.goal,
        hours: data.ticket_sla_hours ?? EMPTY_SLA.hours,
    };
}

const requestKey = (r: TicketSlaRequestTarget) => `${r.type}:${r.resolve}:${r.clock}:${r.enabled ? 1 : 0}`;

export function TicketsSlaTab({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
    const t = useT();
    const { data } = useSettings();
    const update = useUpdateTicketSla();
    const lock = useSavingLock(update.isPending);
    const confirm = useConfirm();
    const { data: holidays } = useSlaHolidays();
    const pickHolidayYear = useHolidayYearParam();

    // Every piece in one state, so a refresh of the stored settings rebases them together
    const [sla, setSla] = useState<SlaForm>(EMPTY_SLA);
    const { draft, reqTargets, workTargets, respTarget, goal, hours } = sla;
    const piece =
        <K extends keyof SlaForm>(key: K) =>
        (next: SlaForm[K] | ((prev: SlaForm[K]) => SlaForm[K])) =>
            setSla((f) => ({ ...f, [key]: typeof next === 'function' ? (next as (prev: SlaForm[K]) => SlaForm[K])(f[key]) : next }));
    const setDraft = piece('draft');
    const setReqTargets = piece('reqTargets');
    const setWorkTargets = piece('workTargets');
    const setRespTarget = piece('respTarget');
    const setGoal = piece('goal');
    const setHours = piece('hours');
    // What the form opened with, moved along by refreshes of the stored settings
    const [base, setBase] = useState<SlaForm>(EMPTY_SLA);
    const fresh: SlaForm | null = data ? slaFrom(data) : null;
    useSeedOnce(fresh ? 'sla' : null, () => {
        if (!fresh) return;
        setSla(fresh);
        setBase(fresh);
    });
    // Targets rebase one item at a time, so another admin's change to a different one still comes in
    const setSlaRebased = (rebase: (prev: SlaForm) => SlaForm) =>
        setSla((prev) => {
            const next = rebase(prev);
            if (!fresh) return next;
            return {
                ...next,
                draft: rebaseTargets(base.draft, prev.draft, fresh.draft),
                reqTargets: rebaseRequestRows(base.reqTargets, prev.reqTargets, fresh.reqTargets),
                workTargets: rebaseCells(base.workTargets, prev.workTargets, fresh.workTargets),
            };
        });
    useFormRebase({ fresh, base, setBase, setForm: setSlaRebased });
    const [saved, setSaved] = useState(false);
    // Errors show once Save is refused, then follow every edit until a save goes through.
    const [submitted, setSubmitted] = useState(false);
    const [attempt, setAttempt] = useState(0);

    // Unsaved edits, counted per thing a person changed (the hours block, a field, a row).
    const changeCount = useMemo(() => {
        if (!data) return 0;
        let n = 0;
        if (JSON.stringify(hours) !== JSON.stringify(base.hours)) n++;
        if (respTarget !== base.respTarget) n++;
        if (goal !== base.goal) n++;
        n += SLA_PRIORITIES.filter(
            (p) => draft[p] && (draft[p].resolve !== base.draft[p]?.resolve || draft[p].clock !== base.draft[p]?.clock),
        ).length;
        n += reqTargets.filter((row, i) => !base.reqTargets[i] || requestKey(row) !== requestKey(base.reqTargets[i])).length;
        n += repairChanges(workTargets, base.workTargets, REPAIR_PAIRS);
        return n;
    }, [data, hours, respTarget, goal, draft, reqTargets, workTargets, base]);

    useEffect(() => {
        onDirtyChange(changeCount > 0);
        return () => onDirtyChange(false);
    }, [changeCount, onDirtyChange]);

    const touch = () => setSaved(false);
    const setRequestTarget = (type: string, patch: Partial<TicketSlaRequestTarget>) => {
        setReqTargets((rows) => rows.map((r) => (r.type === type ? { ...r, ...patch } : r)));
        touch();
    };
    // A newly ticked repair pair starts at the Medium priority target as it stands in the form
    const mediumTarget = (): ClockTarget => {
        const medium = draft.medium;
        if (medium && validHours(medium.resolve)) return { resolve: medium.resolve, clock: medium.clock };
        return { resolve: base.draft.medium?.resolve ?? 24, clock: base.draft.medium?.clock ?? 'business' };
    };
    const tickRepair = (pair: RepairPair, on: boolean) => {
        setWorkTargets((cells) => (on ? tickCell(cells, base.workTargets, pair, mediumTarget()) : untickCell(cells, base.workTargets, pair)));
        touch();
    };
    const setRepair = (pair: RepairPair, patch: Partial<ClockTarget>) => {
        setWorkTargets((cells) => setCell(cells, pair, patch));
        touch();
    };
    const toggleDay = (day: number) => {
        setHours((h) => ({ ...h, days: h.days.includes(day) ? h.days.filter((x) => x !== day) : [...h.days, day].sort((a, b) => a - b) }));
        touch();
    };
    const setHoursField = (key: 'start' | 'end', value: string) => {
        setHours((h) => ({ ...h, [key]: value }));
        touch();
    };
    // An empty break time means no break.
    const setBreakField = (key: 'break_start' | 'break_end', value: string) => {
        setHours((h) => ({ ...h, [key]: value || null }));
        touch();
    };
    const setPriority = (p: TicketPriority, patch: Partial<{ resolve: number; clock: TicketSlaClock }>) => {
        setDraft((d) => ({ ...d, [p]: { resolve: d[p]?.resolve ?? 0, clock: d[p]?.clock ?? 'business', ...patch } }));
        touch();
    };

    // Same rules as the server: response 1–10080 min, every resolve 1–8760 h and not under the response.
    const errors = useMemo<SlaError[]>(() => {
        const list: SlaError[] = [];
        if (hours.days.length === 0) list.push({ id: 'sla-days', where: t('set_sla_days'), message: t('set_sla_err_days') });
        if (hours.start >= hours.end) list.push({ id: 'sla-end', where: t('set_sla_work_time'), message: t('set_sla_err_window') });
        if (!!hours.break_start !== !!hours.break_end) {
            list.push({ id: 'sla-break-start', where: t('set_sla_break'), message: t('set_sla_err_break_pair') });
        } else if (
            hours.break_start &&
            hours.break_end &&
            (hours.break_start >= hours.break_end || hours.break_start < hours.start || hours.break_end > hours.end)
        ) {
            list.push({ id: 'sla-break-start', where: t('set_sla_break'), message: t('set_sla_err_break_range') });
        }
        const respOk = Number.isInteger(respTarget) && respTarget >= 1 && respTarget <= 10080;
        if (!respOk) list.push({ id: 'sla-resp', where: t('set_sla_response_within'), message: t('set_sla_err_response') });
        const resolveError = (h: number) =>
            !validHours(h) ? t('set_sla_err_resolve') : respOk && h * 60 < respTarget ? fill(t('set_sla_err_order'), { n: respTarget }) : '';
        for (const p of SLA_PRIORITIES) {
            const message = resolveError(draft[p]?.resolve ?? 0);
            if (message) list.push({ id: `sla-pri-${p}`, where: `${t('set_sla_resolve_within')} ${t(`ticket_prio_${p}`)}`, message });
        }
        for (const pair of REPAIR_PAIRS.filter((p) => isTicked(workTargets, p))) {
            const message = resolveError(workTargets[repairKey(pair)].resolve);
            if (message)
                list.push({
                    id: repairFieldId(pair),
                    where: `${t('set_sla_work_title')} ${t(`ticket_cat_${pair.category}`)} ${t(REPAIR_WORK_CLASS_LABEL_KEY[pair.work_class])}`,
                    message,
                });
        }
        for (const row of reqTargets) {
            const message = resolveError(row.resolve);
            const meta = REQUEST_TYPE_META[row.type as ServiceRequestType];
            if (message) list.push({ id: `sla-req-${row.type}`, where: `${t('set_sla_request_title')} ${t(meta?.labelKey ?? row.type)}`, message });
        }
        if (!(Number.isInteger(goal) && goal >= 1 && goal <= 100))
            list.push({ id: 'sla-goal', where: t('set_sla_goal'), message: t('set_sla_err_goal') });
        return list;
    }, [hours, respTarget, draft, workTargets, reqTargets, goal, t]);

    const shown = submitted ? errors : [];
    const errorOf = (id: string) => shown.find((e) => e.id === id)?.message ?? '';
    const countErrors = (test: (id: string) => boolean) => shown.filter((e) => test(e.id)).length;

    // Every change but the goal moves the deadlines of open cases
    const movesDeadlines = changeCount - (goal !== base.goal ? 1 : 0) > 0;

    const handleSave = async () => {
        if (errors.length > 0) {
            setSubmitted(true);
            setAttempt((n) => n + 1);
            return;
        }
        if (
            movesDeadlines &&
            !(await confirm({ variant: 'warn', title: t('set_sla_confirm_title'), description: t('set_sla_confirm_text'), confirmText: t('save') }))
        )
            return;
        update.mutate(
            {
                ticket_sla: draft,
                ticket_sla_request: reqTargets,
                ticket_sla_work_class: repairPayload(workTargets, REPAIR_PAIRS),
                ticket_sla_response: respTarget,
                ticket_sla_goal: goal,
                ticket_sla_hours: hours,
            },
            {
                onSuccess: (response) => {
                    // The server orders work rows and fills request rows, so the form restarts from what it stored
                    setSla(slaFrom(response));
                    setBase(slaFrom(response));
                    setSaved(true);
                    setSubmitted(false);
                },
            },
        );
    };

    // Summary card values
    const repairCount = tickedCount(workTargets, REPAIR_PAIRS);
    const perDay = workMinutesPerDay(hours);
    const perDayHours = oneDecimal(perDay / 60);
    const days = [...hours.days].sort((a, b) => a - b);
    const contiguous = days.length > 1 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
    const dayShort = (d: number) => t(`set_sla_day_${d}`);
    const daysText = contiguous ? `${dayShort(days[0])}–${dayShort(days[days.length - 1])}` : days.map(dayShort).join(' ');
    const respHours = oneDecimal(respTarget / 60);
    const respHint = Number.isInteger(respTarget) && respTarget >= 60 ? fill(t(countKey('set_sla_approx_hours', respHours)), { n: respHours }) : '';
    const priValues = SLA_PRIORITIES.map((p) => draft[p]?.resolve).filter((v): v is number => Number.isFinite(v));
    const reqValues = reqTargets.map((r) => r.resolve).filter(Number.isFinite);
    const reqSame = reqValues.length > 0 && reqValues.every((v) => v === reqValues[0]) && reqTargets.every((r) => r.clock === reqTargets[0].clock);
    const range = (values: number[]) =>
        values.length === 0
            ? '–'
            : Math.min(...values) === Math.max(...values)
              ? fill(t('set_sla_hours_short'), { n: values[0] })
              : fill(t('set_sla_range_hours'), { from: Math.min(...values), to: Math.max(...values) });
    const summary = {
        days: daysText,
        window: `${hours.start}–${hours.end}`,
        breakText:
            hours.break_start && hours.break_end
                ? fill(t('set_sla_break_range'), { from: hours.break_start, to: hours.break_end })
                : t('set_sla_no_break'),
        response: `${Number.isFinite(respTarget) ? respTarget : '–'} ${t('set_sla_minutes')}`,
        responseHint: respHint,
        priority: range(priValues),
        repair: repairCount > 0 ? fill(t('set_sla_sum_repair_n'), { n: repairCount }) : t('set_sla_sum_repair_none'),
        request: reqSame ? fill(t('set_sla_sum_request_all'), { n: reqValues[0] }) : range(reqValues),
        goal: `${Number.isFinite(goal) ? goal : '–'}%`,
        hoursErrors: countErrors((id) => ['sla-days', 'sla-end', 'sla-break-start'].includes(id)),
        responseErrors: countErrors((id) => id === 'sla-resp'),
        closeErrors: countErrors((id) => /^sla-(pri|rep|req)-/.test(id)),
        goalErrors: countErrors((id) => id === 'sla-goal'),
    };

    // Summary card: this year's holiday count, and a warning while next year has none
    const thisYear = Number(localIsoDate(new Date()).slice(0, 4));
    const holidaySummary = holidays
        ? {
              year: thisYear,
              count: holidays.filter((h) => h.date.startsWith(`${thisYear}-`)).length,
              nextYear: thisYear + 1,
              nextMissing: !holidays.some((h) => h.date.startsWith(`${thisYear + 1}-`)),
              onPick: pickHolidayYear,
          }
        : undefined;

    return (
        <div className="@container">
            <div {...lock} className={cn(FORM_WIDTH, lock.className)}>
                <div className="mb-4">
                    <h2 className="text-lg font-semibold">{t('set_tickets')}</h2>
                    <p className="text-muted-foreground text-sm">{t('set_sla_lead')}</p>
                </div>

                {shown.length > 0 && <ErrorSummary key={attempt} errors={shown} attempt={attempt} />}

                <SlaSummary values={summary} holidays={holidaySummary} />

                {/* Working days and hours */}
                <section id="sla-sec-hours" tabIndex={-1} aria-labelledby="sla-h-hours" className={cn(SECTION, 'mt-1 border-t-0')}>
                    <SectionHead id="sla-h-hours" title={t('set_sla_hours_title')} desc={t('set_sla_hours_desc')} />
                    <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
                        <DayPicker id="sla-days" days={hours.days} onToggle={toggleDay} error={errorOf('sla-days')} />
                        <div>
                            <span id="sla-l-work" className={SLA_LABEL}>
                                {t('set_sla_work_time')}
                            </span>
                            <div role="group" aria-labelledby="sla-l-work" className="flex flex-wrap items-center gap-2">
                                <label htmlFor="sla-start" className="sr-only">
                                    {t('set_sla_start')}
                                </label>
                                <TimeInput id="sla-start" value={hours.start} onChange={(v) => setHoursField('start', v)} className="w-28" />
                                <span aria-hidden className="text-muted-foreground text-sm">
                                    {t('set_sla_to')}
                                </span>
                                <label htmlFor="sla-end" className="sr-only">
                                    {t('set_sla_end')}
                                </label>
                                <TimeInput
                                    id="sla-end"
                                    value={hours.end}
                                    onChange={(v) => setHoursField('end', v)}
                                    className="w-28"
                                    invalid={!!errorOf('sla-end')}
                                    ariaDescribedBy={errorOf('sla-end') ? 'sla-end-error' : undefined}
                                />
                            </div>
                            <FieldError id="sla-end-error" message={errorOf('sla-end')} />
                        </div>
                        <div>
                            <span id="sla-l-break" className={SLA_LABEL}>
                                {t('set_sla_break')} <span className="text-muted-foreground font-normal">{t('set_sla_break_optional')}</span>
                            </span>
                            <div role="group" aria-labelledby="sla-l-break" className="flex flex-wrap items-center gap-2">
                                <label htmlFor="sla-break-start" className="sr-only">
                                    {t('set_sla_break_start')}
                                </label>
                                <TimeInput
                                    id="sla-break-start"
                                    value={hours.break_start ?? ''}
                                    onChange={(v) => setBreakField('break_start', v)}
                                    clearable
                                    className="w-32"
                                    invalid={!!errorOf('sla-break-start')}
                                    ariaDescribedBy={errorOf('sla-break-start') ? 'sla-break-error' : undefined}
                                />
                                <span aria-hidden className="text-muted-foreground text-sm">
                                    {t('set_sla_to')}
                                </span>
                                <label htmlFor="sla-break-end" className="sr-only">
                                    {t('set_sla_break_end')}
                                </label>
                                <TimeInput
                                    id="sla-break-end"
                                    value={hours.break_end ?? ''}
                                    onChange={(v) => setBreakField('break_end', v)}
                                    clearable
                                    className="w-32"
                                    invalid={!!errorOf('sla-break-start')}
                                    ariaDescribedBy={errorOf('sla-break-start') ? 'sla-break-error' : undefined}
                                />
                            </div>
                            <FieldError id="sla-break-error" message={errorOf('sla-break-start')} />
                        </div>
                        <div className="self-end">
                            <WorkdayBar
                                start={minutesOf(hours.start) ?? 0}
                                end={minutesOf(hours.end) ?? 0}
                                breakStart={minutesOf(hours.break_start)}
                                breakEnd={minutesOf(hours.break_end)}
                            />
                            {perDay > 0 && (
                                <p className="text-muted-foreground mt-0.5 text-xs">
                                    {fill(t(countKey('set_sla_per_day', perDayHours)), { n: perDayHours })}
                                </p>
                            )}
                        </div>
                    </div>
                </section>

                {/* Company holidays */}
                <SlaHolidaysSection workDays={hours.days} />

                {/* Pick-up target and SLA goal */}
                <section aria-labelledby="sla-h-main" className={SECTION}>
                    <h3 id="sla-h-main" className="sr-only">{`${t('set_sla_response_within')} ${t('set_sla_goal')}`}</h3>
                    <div className={FIELD_ROW}>
                        <div>
                            <label htmlFor="sla-resp" className={SLA_LABEL}>
                                {t('set_sla_response_within')}
                            </label>
                            <NumberField
                                id="sla-resp"
                                value={respTarget}
                                onChange={(v) => {
                                    setRespTarget(v);
                                    touch();
                                }}
                                unit={t('set_sla_minutes')}
                                hint={respHint}
                                max={10080}
                                error={errorOf('sla-resp')}
                            />
                            <p className="text-muted-foreground mt-1.5 text-xs">{t('set_sla_response_help')}</p>
                        </div>
                        <div>
                            <label htmlFor="sla-goal" className={SLA_LABEL}>
                                {t('set_sla_goal')}
                            </label>
                            <NumberField
                                id="sla-goal"
                                value={goal}
                                onChange={(v) => {
                                    setGoal(v);
                                    touch();
                                }}
                                unit="%"
                                max={100}
                                error={errorOf('sla-goal')}
                            />
                            {Number.isFinite(goal) && (
                                <p className="text-muted-foreground mt-1.5 text-xs">{fill(t('set_sla_goal_help'), { n: goal })}</p>
                            )}
                        </div>
                    </div>
                </section>

                {/* Close by priority */}
                <section id="sla-sec-priority" tabIndex={-1} aria-labelledby="sla-h-pri" className={SECTION}>
                    <SectionHead id="sla-h-pri" title={t('set_sla_pri_title')} desc={t('set_sla_pri_desc')} />
                    <div role="table" aria-labelledby="sla-h-pri" className={TABLE}>
                        <div role="row" className={cn(ROW, HEAD_ROW, PRI_COLS)}>
                            <span role="columnheader">{t('ticket_priority')}</span>
                            <span role="columnheader">{t('set_sla_resolve_within')}</span>
                            <span role="columnheader">{t('set_sla_clock')}</span>
                        </div>
                        {SLA_PRIORITIES.map((p) => {
                            const name = t(`ticket_prio_${p}`);
                            const row = draft[p];
                            return (
                                <div key={p} role="row" className={cn(ROW, PRI_COLS)}>
                                    <div role="rowheader" className="col-span-2 @2xl:col-span-1">
                                        <TicketPriorityBadge priority={p} t={t} />
                                    </div>
                                    <div role="cell">
                                        <span aria-hidden className={MINI_LABEL}>
                                            {t('set_sla_resolve_within')}
                                        </span>
                                        <NumberField
                                            id={`sla-pri-${p}`}
                                            value={row?.resolve ?? NaN}
                                            onChange={(v) => setPriority(p, { resolve: v })}
                                            unit={t('set_sla_hours')}
                                            hint={daysHint(row?.resolve ?? NaN, hours, row?.clock ?? 'business', t)}
                                            max={8760}
                                            error={errorOf(`sla-pri-${p}`)}
                                            ariaLabel={fill(t('set_sla_aria_resolve'), { name })}
                                        />
                                    </div>
                                    <div role="cell">
                                        <span aria-hidden className={MINI_LABEL}>
                                            {t('set_sla_clock')}
                                        </span>
                                        <ClockToggle
                                            name={`sla-clock-pri-${p}`}
                                            value={row?.clock ?? 'business'}
                                            onChange={(clock) => setPriority(p, { clock })}
                                            legend={fill(t('set_sla_aria_clock'), { name })}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* Repair targets */}
                <section id="sla-sec-repair" tabIndex={-1} aria-labelledby="sla-h-rep" className={SECTION}>
                    <SectionHead
                        id="sla-h-rep"
                        title={t('set_sla_work_title')}
                        desc={t('set_sla_work_desc')}
                        aside={fill(t('set_sla_work_count'), { n: repairCount, max: REPAIR_PAIRS.length })}
                    />
                    <RepairTargetsTable cells={workTargets} hours={hours} errorOf={errorOf} onTick={tickRepair} onChange={setRepair} />
                </section>

                {/* Cases opened from a request */}
                <section id="sla-sec-request" tabIndex={-1} aria-labelledby="sla-h-req" className={SECTION}>
                    <SectionHead id="sla-h-req" title={t('set_sla_request_title')} desc={t('set_sla_request_desc')} />
                    <div role="table" aria-labelledby="sla-h-req" className={TABLE}>
                        <div role="row" className={cn(ROW, HEAD_ROW, TYPE_COLS)}>
                            <span role="columnheader">{t('set_sla_col_request_type')}</span>
                            <span role="columnheader">{t('set_sla_resolve_within')}</span>
                            <span role="columnheader">{t('set_sla_clock')}</span>
                        </div>
                        {reqTargets.map((row) => {
                            const meta = REQUEST_TYPE_META[row.type as ServiceRequestType];
                            const name = t(meta?.labelKey ?? row.type);
                            return (
                                <div key={row.type} role="row" className={cn(ROW, TYPE_COLS)}>
                                    <div role="rowheader" className="col-span-2 flex min-w-0 items-center gap-2 text-sm font-medium @2xl:col-span-1">
                                        {meta && <meta.icon className="h-4 w-4 shrink-0" style={{ color: meta.color }} aria-hidden />}
                                        <span className="min-w-0">{name}</span>
                                    </div>
                                    <div role="cell">
                                        <span aria-hidden className={MINI_LABEL}>
                                            {t('set_sla_resolve_within')}
                                        </span>
                                        <NumberField
                                            id={`sla-req-${row.type}`}
                                            value={row.resolve}
                                            onChange={(v) => setRequestTarget(row.type, { resolve: v })}
                                            unit={t('set_sla_hours')}
                                            hint={daysHint(row.resolve, hours, row.clock, t)}
                                            max={8760}
                                            error={errorOf(`sla-req-${row.type}`)}
                                            ariaLabel={fill(t('set_sla_aria_resolve'), { name })}
                                        />
                                    </div>
                                    <div role="cell">
                                        <span aria-hidden className={MINI_LABEL}>
                                            {t('set_sla_clock')}
                                        </span>
                                        <ClockToggle
                                            name={`sla-clock-req-${row.type}`}
                                            value={row.clock}
                                            onChange={(clock) => setRequestTarget(row.type, { clock })}
                                            legend={fill(t('set_sla_aria_clock'), { name })}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
            </div>

            {/* Save */}
            <div className={cn(FORM_WIDTH, 'flex items-center justify-end gap-3 pt-2')}>
                <SaveButton onClick={handleSave} loading={update.isPending} success={saved && changeCount === 0} disabled={changeCount === 0}>
                    {t('save')}
                </SaveButton>
            </div>
        </div>
    );
}
