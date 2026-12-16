// A person's circle on the monitor TV: initials on the soft brand chip, as in the app's member lists.
import { cn } from '@/shared/lib/utils';
import type { MonitorPerson } from '../types';

/** `className` sets the size and text size; the chip colour is baked onto the card so overlapping circles stay opaque. */
export function MonitorAvatar({ person, className }: { person: MonitorPerson; className?: string }) {
    return (
        <span
            className={cn(
                'text-brand-ink grid shrink-0 place-items-center rounded-full bg-[color-mix(in_oklch,var(--brand)_10%,var(--card))] font-semibold',
                className,
            )}
        >
            {person.initials}
        </span>
    );
}
