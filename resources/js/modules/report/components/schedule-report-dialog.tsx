/**
 * "ตั้งเวลาส่ง" dialog shared by every report page and by the hub's scheduled-reports panel
 * (edit). Picks the file format, how often (daily / weekly / monthly — each run covers the
 * period that just closed), the hour, and the recipients (any addresses). A summary at the foot
 * says when it goes out and what period it covers, lists the filters each send keeps
 * (`filterChips`, from schedule-filter-summary.ts) and warns that recipients read with the
 * scheduler's access. The choice cards are radio groups to assistive tech. Centered focus
 * dialog (FocusDialogHeader) per the app's dialog standard; the caller owns the mutation
 * (isPending/error/reset) and gets the input through `onSubmit`.
 */
import { useT } from '@/lang';
import { useAuth } from '@/modules/auth';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { useDiscardGuard } from '@/shared/hooks/use-discard-guard';
import { useFormRebase } from '@/shared/hooks/use-form-rebase';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useSavingLock } from '@/shared/hooks/use-saving-lock';
import { useSeedOnce } from '@/shared/hooks/use-seed-once';
import { refusalText } from '@/shared/lib/api-errors';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { ChoiceCard } from '@/shared/ui/choice-card';
import { Dialog, DialogFooterBar, FormDialogContent, LockedFields } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { isAxiosError } from 'axios';
import { CalendarClock, Loader2, ShieldAlert, X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import type { ExportFormat, ScheduleFrequency, ScheduleInput } from '../types';
import type { FilterChip } from './schedule-filter-summary';

/** A 422 on one of these fields gets its own line; anything else falls back to the generic refusal. */
const FIELD_ERRORS: Record<string, string> = {
    send_hour: 'rep_schedule_invalid_send_hour',
    frequency: 'rep_schedule_invalid_frequency',
    format: 'rep_schedule_invalid_format',
};

/** Mirrors ReportSchedule::MAX_RECIPIENTS. */
const MAX_RECIPIENTS = 10;

const FREQUENCIES: ScheduleFrequency[] = ['daily', 'weekly', 'monthly'];

const HOURS = Array.from({ length: 24 }, (_, h) => h);

// Same shape the server checks with email:rfc, loose enough for every real address.
const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/**
 * What one run of a report covers, read off its date filters (the same rule the server uses
 * to roll them — ReportScheduleService::filtersFor): `from`/`to` = the period that just
 * closed, a lone `as_of` = the standing at its end, none = the state when the mail goes out.
 */
export type ScheduleCoverage = 'range' | 'as_of' | 'now';

export function scheduleCoverage(dateFilterNames: string[]): ScheduleCoverage {
    if (dateFilterNames.includes('from') || dateFilterNames.includes('to')) return 'range';
    return dateFilterNames.includes('as_of') ? 'as_of' : 'now';
}

export function ScheduleReportDialog({
    open,
    onOpenChange,
    title,
    subtitle,
    formats,
    coverage,
    filterChips,
    initial,
    fresh = null,
    onSubmit,
    isPending,
    error,
    onReset,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    subtitle?: string;
    formats: ExportFormat[];
    coverage: ScheduleCoverage;
    /** The filters each send keeps (dates excluded — they roll); [] = the whole report, undefined = not known yet. */
    filterChips?: FilterChip[];
    /** An existing schedule being edited; a new one starts from the reader's own address. */
    initial?: ScheduleInput;
    /** The live copy of `initial`; fields the reader has not touched follow it. */
    fresh?: ScheduleInput | null;
    onSubmit: (input: ScheduleInput) => Promise<unknown>;
    isPending: boolean;
    error: unknown;
    onReset: () => void;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const { user } = useAuth();
    // The schedule's fields in one state, so a refresh of the schedule rebases them together
    const [form, setForm] = useState<ScheduleInput>({ format: formats[0] ?? 'pdf', frequency: 'weekly', send_hour: 7, recipients: [] });
    const { format, frequency, send_hour: hour, recipients } = form;
    const setFormat = (next: ExportFormat) => setForm((f) => ({ ...f, format: next }));
    const setFrequency = (next: ScheduleFrequency) => setForm((f) => ({ ...f, frequency: next }));
    const setHour = (next: number) => setForm((f) => ({ ...f, send_hour: next }));
    const setRecipients = (next: string[]) => setForm((f) => ({ ...f, recipients: next }));
    const [draft, setDraft] = useState('');
    const [draftError, setDraftError] = useState<string | null>(null);
    const [seed, setSeed] = useState<ScheduleInput | null>(null);

    // Seed once per opening, from the live schedule when there is one, or from defaults
    useSeedOnce(open ? 'open' : null, () => {
        const source = fresh ?? initial;
        const next: ScheduleInput = {
            format: source?.format ?? formats[0] ?? 'pdf',
            frequency: source?.frequency ?? 'weekly',
            send_hour: source?.send_hour ?? 7,
            recipients: source?.recipients ?? (user?.email ? [user.email] : []),
        };
        setForm(next);
        setSeed(next);
        setDraft('');
        setDraftError(null);
    });
    useFormRebase({
        fresh:
            open && initial && fresh && seed
                ? { format: fresh.format, frequency: fresh.frequency, send_hour: fresh.send_hour, recipients: fresh.recipients }
                : null,
        base: seed ?? form,
        setBase: setSeed,
        setForm,
    });

    const sameRecipients = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const isDirty =
        seed != null &&
        (format !== seed.format ||
            frequency !== seed.frequency ||
            hour !== seed.send_hour ||
            !sameRecipients(recipients, seed.recipients) ||
            draft.trim() !== '');
    const guardClose = useDiscardGuard(open && isDirty);

    const close = () => {
        onReset();
        onOpenChange(false);
    };
    const handleOpenChange = (next: boolean) => {
        if (next) onOpenChange(true);
        else guardClose(close);
    };

    /** Add what is typed; returns the list it produced (or the current one when refused). */
    const commitDraft = (): string[] | null => {
        const value = draft.trim().replace(/[,;]$/, '').toLowerCase();
        if (value === '') return recipients;
        if (!looksLikeEmail(value)) {
            setDraftError(t('rep_schedule_email_invalid'));
            return null;
        }
        if (recipients.length >= MAX_RECIPIENTS) {
            setDraftError(t('rep_schedule_recipients_max').replace('{n}', fmtN(MAX_RECIPIENTS)));
            return null;
        }
        const next = recipients.includes(value) ? recipients : [...recipients, value];
        setRecipients(next);
        setDraft('');
        setDraftError(null);
        return next;
    };

    const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
            e.preventDefault();
            commitDraft();
        } else if (e.key === 'Backspace' && draft === '' && recipients.length > 0) {
            setRecipients(recipients.slice(0, -1));
        }
    };

    const submit = () => {
        const list = commitDraft();
        if (list === null) return;
        if (list.length === 0) {
            setDraftError(t('rep_schedule_recipients_required'));
            return;
        }
        onReset();
        onSubmit({ format, frequency, send_hour: hour, recipients: list })
            .then(() => onOpenChange(false))
            .catch(() => {});
    };

    // A 422 on one address (recipients.2) points at that chip; anything else is one line.
    const fieldErrors = isAxiosError(error) ? ((error.response?.data?.errors ?? {}) as Record<string, string[]>) : {};
    const badIndexes = new Set(
        Object.keys(fieldErrors)
            .map((k) => /^recipients\.(\d+)$/.exec(k)?.[1])
            .filter((i): i is string => i != null)
            .map(Number),
    );
    const recipientsError = draftError ?? (badIndexes.size > 0 || fieldErrors.recipients ? t('rep_schedule_email_invalid') : null);
    // Which field a non-recipient 422 is about, so the line says what to fix.
    const fieldError = Object.keys(FIELD_ERRORS).find((field) => fieldErrors[field]);
    const ids = useId();
    const frequencyLabelId = `${ids}-frequency`;
    const formatLabelId = `${ids}-format`;
    const recipientsInputId = `${ids}-recipients`;
    const recipientsNoteId = `${ids}-recipients-note`;
    const lock = useSavingLock(isPending);

    const formatChoices: Record<ExportFormat, { title: string; tone: string }> = {
        xlsx: { title: t('rep_export_xlsx'), tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
        pdf: { title: t('rep_export_pdf'), tone: 'bg-red-500/10 text-red-600 dark:text-red-400' },
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <FormDialogContent>
                <FocusDialogHeader
                    icon={CalendarClock}
                    eyebrow={t('rep_schedule_eyebrow')}
                    title={title}
                    subtitle={subtitle}
                    srDescription={t('rep_schedule_eyebrow')}
                />
                <div className={cn('min-h-0 flex-1 overflow-y-auto py-4', lock.className)}>
                    <LockedFields lock={lock}>
                        <div className="space-y-5 px-6 pb-2">
                            <div className="space-y-2">
                                <div id={frequencyLabelId} className="text-muted-foreground text-xs font-semibold">
                                    {t('rep_schedule_frequency')}
                                </div>
                                {/* A radio group to assistive tech — the cards are one choice of three. */}
                                <div role="radiogroup" aria-labelledby={frequencyLabelId} className="grid gap-2 sm:grid-cols-3">
                                    {FREQUENCIES.map((f) => (
                                        <ChoiceCard
                                            key={f}
                                            role="radio"
                                            aria-checked={frequency === f}
                                            selected={frequency === f}
                                            onClick={() => setFrequency(f)}
                                            className="rounded-lg p-3 text-left"
                                        >
                                            <span className="block text-sm font-semibold">{t(`rep_schedule_freq_${f}`)}</span>
                                            {/* Only when it goes out; what each send covers is said once, in the summary below. */}
                                            <span className="text-muted-foreground text-xs">{t(`rep_schedule_freq_${f}_when`)}</span>
                                        </ChoiceCard>
                                    ))}
                                </div>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <div className="text-muted-foreground text-xs font-semibold">{t('rep_schedule_hour')}</div>
                                    <Select value={String(hour)} onValueChange={(v) => setHour(Number(v))}>
                                        <SelectTrigger aria-label={t('rep_schedule_hour')}>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {HOURS.map((h) => (
                                                <SelectItem key={h} value={String(h)}>
                                                    {hourLabel(h)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <div id={formatLabelId} className="text-muted-foreground text-xs font-semibold">
                                        {t('rep_export_format')}
                                    </div>
                                    <div role="radiogroup" aria-labelledby={formatLabelId} className="flex gap-2">
                                        {formats.map((f) => (
                                            <ChoiceCard
                                                key={f}
                                                role="radio"
                                                aria-checked={format === f}
                                                selected={format === f}
                                                onClick={() => setFormat(f)}
                                                className="flex flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left"
                                            >
                                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${formatChoices[f].tone}`}>
                                                    {f}
                                                </span>
                                                <span className="text-sm font-semibold">{formatChoices[f].title}</span>
                                            </ChoiceCard>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="text-muted-foreground flex items-baseline justify-between text-xs font-semibold">
                                    <label htmlFor={recipientsInputId}>{t('rep_schedule_recipients')}</label>
                                    <span className="normal-case">
                                        {fmtN(recipients.length)}/{fmtN(MAX_RECIPIENTS)}
                                    </span>
                                </div>
                                <div
                                    className={cn(
                                        'border-input bg-background flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5',
                                        recipientsError && 'border-destructive',
                                    )}
                                >
                                    {recipients.map((r, i) => (
                                        <span
                                            key={r}
                                            className={cn(
                                                'touch:min-h-8 touch:pr-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
                                                badIndexes.has(i) ? 'bg-destructive/10 dark:text-destructive text-red-700' : 'bg-muted',
                                            )}
                                        >
                                            {r}
                                            <button
                                                type="button"
                                                onClick={() => setRecipients(recipients.filter((x) => x !== r))}
                                                aria-label={t('rep_schedule_recipient_remove').replace('{email}', r)}
                                                className="hover:text-foreground text-muted-foreground touch:size-6 flex items-center justify-center rounded-full"
                                            >
                                                <X className="h-3 w-3" aria-hidden />
                                            </button>
                                        </span>
                                    ))}
                                    <Input
                                        id={recipientsInputId}
                                        autoComplete="off"
                                        inputMode="email"
                                        autoCapitalize="none"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        enterKeyHint="enter"
                                        value={draft}
                                        onChange={(e) => {
                                            setDraft(e.target.value);
                                            setDraftError(null);
                                        }}
                                        onKeyDown={onDraftKey}
                                        onBlur={() => draft.trim() && commitDraft()}
                                        placeholder={recipients.length === 0 ? t('rep_schedule_recipients_placeholder') : ''}
                                        aria-invalid={!!recipientsError}
                                        aria-describedby={recipientsNoteId}
                                        className="h-7 min-w-40 flex-1 border-0 px-1 shadow-none focus-visible:ring-0"
                                    />
                                </div>
                                <div id={recipientsNoteId} className={cn('text-xs', recipientsError ? 'text-destructive' : 'text-muted-foreground')}>
                                    {recipientsError ?? t('rep_schedule_recipients_hint')}
                                </div>
                            </div>

                            {/* What will actually go out: when and what period, the filters kept, then whose access it reads with. */}
                            <div className="bg-brand/5 space-y-2 rounded-lg px-3 py-2.5 text-sm">
                                <div>
                                    {t(`rep_schedule_when_${frequency}`).replace('{time}', hourLabel(hour))}{' '}
                                    {t(coverage === 'now' ? 'rep_schedule_cover_now' : `rep_schedule_cover_${coverage}_${frequency}`)}
                                </div>
                                {filterChips && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                        <span className="text-muted-foreground">{t('rep_schedule_filters_label')}</span>
                                        {filterChips.length === 0 ? (
                                            <span className="text-muted-foreground">{t('rep_schedule_filters_none')}</span>
                                        ) : (
                                            filterChips.map((chip) => (
                                                <span key={chip.label} className="bg-background border-border rounded-full border px-2 py-0.5">
                                                    <span className="text-muted-foreground">{chip.label}:</span>{' '}
                                                    <span className="font-medium">{chip.value}</span>
                                                </span>
                                            ))
                                        )}
                                    </div>
                                )}
                                {coverage !== 'now' && <div className="text-muted-foreground text-xs">{t('rep_schedule_dates_roll')}</div>}
                            </div>
                            {/* Recipients outside the desk read with the scheduler's access — worth its own line. */}
                            <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                                <ShieldAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                                <span>{t('rep_schedule_permission_note')}</span>
                            </div>
                            {error != null && badIndexes.size === 0 && !fieldErrors.recipients && (
                                <div className="text-destructive text-sm">
                                    {fieldError ? t(FIELD_ERRORS[fieldError]) : refusalText(error, t, 'rep_schedule_refusal_')}
                                </div>
                            )}
                        </div>
                    </LockedFields>
                </div>
                <DialogFooterBar>
                    <Button variant="ghost" onClick={() => handleOpenChange(false)}>
                        {t('rep_dialog_cancel')}
                    </Button>
                    <Button onClick={submit} disabled={isPending}>
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
                        {initial ? t('rep_schedule_save') : t('rep_schedule_create')}
                    </Button>
                </DialogFooterBar>
            </FormDialogContent>
        </Dialog>
    );
}
