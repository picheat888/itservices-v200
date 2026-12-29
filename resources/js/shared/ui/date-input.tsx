import { format } from 'date-fns';
import { enUS, th } from 'date-fns/locale';
import { Calendar as CalendarIcon, X } from 'lucide-react';
import * as React from 'react';

import { useT } from '@/lang';
import { useCloseOnScroll } from '@/shared/hooks/use-close-on-scroll';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useFullDate } from '@/shared/hooks/use-full-date';
import { useMediaQuery } from '@/shared/hooks/use-media-query';
import { FieldContext } from '@/shared/lib/field-context';
import { readTypedDate, type DateProblem } from '@/shared/lib/typed-date';
import { cn } from '@/shared/lib/utils';
import { Calendar } from '@/shared/ui/calendar';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { focusCalendarDay } from '@/shared/ui/zoom-day-picker';
import { useUiStore } from '@/stores/ui';

interface DateInputProps {
    /** ISO date-only string, e.g. "2026-07-23" (empty when unset). */
    value: string;
    /** Receives the same ISO date-only string (or "" when cleared). */
    onChange: (value: string) => void;
    id?: string;
    /** Name for screen readers when no label element points at the field. */
    'aria-label'?: string;
    'aria-invalid'?: boolean;
    'aria-describedby'?: string;
    /** A required field has no clear button. */
    'aria-required'?: boolean;
    /**
     * Called with the message and the typed text when the text is not a date (the value is then ''), and with '' once
     * it is fixed. The caller shows the message; without this, the Field around the input or the input itself does.
     * An optional date in a form that saves must pass it and refuse to save meanwhile, as '' would pass for no date.
     */
    onProblem?: (message: string, typed: string) => void;
    disabled?: boolean;
    className?: string;
    placeholder?: string;
    /** First and last ISO day that can be chosen; set both or neither. */
    min?: string;
    max?: string;
    /** ISO day whose month the calendar opens on while the field is empty. */
    defaultMonth?: string;
}

/** Parse "YYYY-MM-DD" as a LOCAL date (no timezone shift). */
function toDate(value: string): Date | undefined {
    if (!value) {
        return undefined;
    }
    const [y, m, d] = value.split('-').map(Number);
    if (!y || !m || !d) {
        return undefined;
    }
    return new Date(y, m - 1, d);
}

const ICON_BUTTON =
    'touch-hit text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-brand relative grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none';

/**
 * Date field: type the date, or pick it from the calendar. The value stays "YYYY-MM-DD" and shows in the system date
 * format. Text that is not a date stays in the field with a message while the value is '', so a form never saves the
 * date it replaced. On a touch screen the field opens the calendar instead of the keyboard.
 */
export function DateInput({
    value,
    onChange,
    onProblem,
    id,
    'aria-label': ariaLabel,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
    'aria-required': required,
    disabled,
    className,
    placeholder,
    min,
    max,
    defaultMonth,
}: DateInputProps) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const fmt = useDateFormat();
    const fullDate = useFullDate();
    const isTouch = useMediaQuery('(pointer: coarse)');
    const field = React.useContext(FieldContext);
    const messageId = React.useId();
    const [open, setOpen] = React.useState(false);
    // Text being typed or refused; null while the field shows the value
    const [draft, setDraft] = React.useState<string | null>(null);
    const [problem, setProblem] = React.useState('');
    const inputRef = React.useRef<HTMLInputElement>(null);
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    // Inside a modal dialog the calendar must portal INTO the dialog content, or its clicks are swallowed by the modal guard.
    const [container, setContainer] = React.useState<HTMLElement | null>(null);
    const contentRef = React.useRef<HTMLDivElement>(null);
    const close = React.useCallback(() => setOpen(false), []);
    const returnFocus = useCloseOnScroll(open, container, contentRef, triggerRef, close);
    // Escape closes only the calendar; caught at window capture, ahead of the dialog's own document listener
    React.useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            event.preventDefault();
            close();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [open, close]);

    const selected = toDate(value);
    const example = fmt.date(`${new Date().getFullYear()}-03-05`);

    const showInField = field?.showProblem;
    // Cleared on unmount, as the Field may outlive this input (a switch that hides the date)
    React.useEffect(() => {
        showInField?.(problem);
        return () => showInField?.('');
    }, [showInField, problem]);

    // A date set from outside replaces refused text
    const [seenValue, setSeenValue] = React.useState(value);
    if (value !== seenValue) {
        setSeenValue(value);
        if (value) {
            setDraft(null);
            setProblem('');
        }
    }

    const report = (message: string, typed: string) => {
        setProblem(message);
        onProblem?.(message, typed);
    };

    const problemText = (kind: DateProblem, typed: string) =>
        t(`date_err_${kind}`).replace('{date}', example).replace('{typed}', typed).replace('{from}', fmt.date(min)).replace('{to}', fmt.date(max));

    /** Takes a date picked, read from the text, or cleared (''). */
    const accept = (iso: string) => {
        setDraft(null);
        if (problem) report('', '');
        if (iso !== value) onChange(iso);
    };

    const commitDraft = () => {
        if (draft === null) return;
        const result = readTypedDate(draft, min, max);
        if ('iso' in result) {
            accept(result.iso);
            return;
        }
        if (value) onChange('');
        report(problemText(result.problem, draft.trim()), draft.trim());
    };

    const handleOpenChange = (next: boolean) => {
        if (next) {
            commitDraft();
            setContainer((triggerRef.current?.closest('[role="dialog"]') as HTMLElement | null) ?? null);
        }
        setOpen(next);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        const opensCalendar = event.key === 'ArrowDown' || (isTouch && event.key === 'Enter');
        const endsTyping = event.key === 'Enter' && draft !== null;
        if (!opensCalendar && !endsTyping) return;
        event.preventDefault();
        // Forms submit on Enter; this one only takes the date
        event.stopPropagation();
        if (opensCalendar) handleOpenChange(true);
        else commitDraft();
    };

    const text = draft ?? (value ? fmt.date(value) : '');
    const name = ariaLabel ?? field?.label ?? t('date_name');
    const pickLabel = t('date_pick_for').replace('{name}', name);
    const invalid = ariaInvalid || !!problem;
    const showsOwnMessage = !!problem && !onProblem && !field;
    const describedBy = [ariaDescribedBy, showsOwnMessage && messageId].filter(Boolean).join(' ') || undefined;

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverAnchor asChild>
                <div
                    className={cn(
                        'border-input bg-background flex h-10 w-full items-center gap-0.5 rounded-md border pr-1.5 text-sm transition-[color,background-color,border-color,box-shadow]',
                        'hover:border-brand/50 has-[input:focus]:border-brand has-[input:focus]:ring-brand/15 has-[input:focus]:ring-[3px]',
                        open && 'border-brand ring-brand/15 ring-[3px]',
                        disabled && 'hover:border-input cursor-not-allowed opacity-50',
                        className,
                        invalid &&
                            'border-destructive hover:border-destructive has-[input:focus]:border-destructive has-[input:focus]:ring-destructive/25',
                    )}
                >
                    <input
                        ref={inputRef}
                        type="text"
                        id={id}
                        size={10}
                        autoComplete="off"
                        aria-label={ariaLabel}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                        aria-required={required}
                        disabled={disabled}
                        readOnly={isTouch}
                        value={text}
                        placeholder={placeholder || (isTouch ? t('pick_date') : t('date_example').replace('{date}', example))}
                        onChange={(event) => setDraft(event.target.value)}
                        onBlur={commitDraft}
                        onKeyDown={handleKeyDown}
                        onClick={isTouch ? () => handleOpenChange(true) : undefined}
                        className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent pl-3 tabular-nums outline-hidden disabled:cursor-not-allowed"
                    />
                    {!required && !disabled && text && (
                        <button
                            type="button"
                            aria-label={`${t('clear')} ${name}`}
                            onClick={() => {
                                accept('');
                                inputRef.current?.focus();
                            }}
                            className={ICON_BUTTON}
                        >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                    )}
                    <PopoverTrigger asChild>
                        <button
                            ref={triggerRef}
                            type="button"
                            disabled={disabled}
                            aria-label={selected ? t('date_change_for').replace('{name}', name).replace('{date}', fullDate(selected)) : pickLabel}
                            className={ICON_BUTTON}
                        >
                            <CalendarIcon className="h-4 w-4" aria-hidden="true" />
                        </button>
                    </PopoverTrigger>
                </div>
            </PopoverAnchor>
            {showsOwnMessage && (
                <p id={messageId} role="alert" className="text-destructive mt-1.5 text-xs">
                    {problem}
                </p>
            )}
            <PopoverContent
                ref={contentRef}
                container={container}
                align="start"
                className="w-auto"
                aria-label={pickLabel}
                onOpenAutoFocus={focusCalendarDay}
                onCloseAutoFocus={returnFocus}
            >
                <Calendar
                    selected={selected}
                    min={toDate(min ?? '')}
                    max={toDate(max ?? '')}
                    defaultMonth={selected ?? toDate(defaultMonth ?? '')}
                    locale={lang === 'th' ? th : enUS}
                    onSelect={(date) => {
                        accept(format(date, 'yyyy-MM-dd'));
                        setOpen(false);
                    }}
                />
            </PopoverContent>
        </Popover>
    );
}
