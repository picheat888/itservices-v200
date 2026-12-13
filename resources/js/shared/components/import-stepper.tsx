// Stepper of the import dialogs (assets, employees): finished steps go back with a click, the next ones wait, the current one is marked.
// After the import every step is ticked in green and none can be clicked.
import { cn } from '@/shared/lib/utils';
import { Check } from 'lucide-react';

export interface ImportStep<Id extends string> {
    id: Id;
    label: string;
}

interface Props<Id extends string> {
    steps: ImportStep<Id>[];
    current: Id;
    locked: boolean;
    /** The import ran: every step is ticked and none is clickable. */
    finished?: boolean;
    onGo: (step: Id) => void;
    /** Accessible name of the step list, usually the dialog title. */
    label: string;
}

export function ImportStepper<Id extends string>({ steps, current, locked, finished = false, onGo, label: listLabel }: Props<Id>) {
    const at = finished ? steps.length : steps.findIndex((step) => step.id === current);

    return (
        <nav aria-label={listLabel} className="border-border/60 flex items-start border-b px-6 pb-4">
            <ol className="flex w-full items-start">
                {steps.map(({ id: step, label }, i) => {
                    const active = i === at;
                    const done = i < at;
                    const mark = (
                        <>
                            <span
                                className={cn(
                                    'bg-background z-[1] flex h-[26px] w-[26px] items-center justify-center rounded-full border-[1.5px] text-xs font-bold tabular-nums transition-colors',
                                    active && 'border-brand bg-brand text-brand-foreground',
                                    done && !finished && 'border-brand/40 bg-brand/10 text-brand',
                                    finished &&
                                        'border-emerald-600/40 bg-emerald-50 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-950/30 dark:text-emerald-400',
                                    !active && !done && 'border-input text-muted-foreground',
                                )}
                            >
                                {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                            </span>
                            <span
                                className={cn(
                                    'text-xs leading-tight font-semibold transition-colors',
                                    active ? 'text-brand' : done ? 'text-foreground' : 'text-muted-foreground',
                                )}
                            >
                                {label}
                            </span>
                        </>
                    );
                    return (
                        <li
                            key={step}
                            aria-current={active ? 'step' : undefined}
                            className="relative flex min-w-0 flex-1 flex-col items-center text-center"
                        >
                            {/* Line to the next step */}
                            {i < steps.length - 1 && (
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'absolute top-[13px] right-[calc(-50%+17px)] left-[calc(50%+17px)] h-0.5 rounded-full',
                                        done ? (finished ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-brand') : 'bg-border',
                                    )}
                                />
                            )}
                            {done && !finished ? (
                                <button
                                    type="button"
                                    disabled={locked}
                                    onClick={() => onGo(step)}
                                    className="hover:bg-accent focus-visible:ring-ring flex min-h-8 flex-col items-center gap-2 rounded-md px-1 focus-visible:ring-2 focus-visible:outline-hidden disabled:pointer-events-none"
                                >
                                    {mark}
                                </button>
                            ) : (
                                <span className="flex flex-col items-center gap-2">{mark}</span>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
