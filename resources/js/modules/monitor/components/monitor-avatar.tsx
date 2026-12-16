// A person's circle on the monitor TV: their photo, or initials on the soft brand chip, as in the app's member lists.
import { cn } from '@/shared/lib/utils';
import { useMonitorPhoto } from '../hooks/use-monitor';
import type { MonitorPerson } from '../types';

/** `className` sets the size and text size; the chip colour is baked onto the card so overlapping circles stay opaque. */
export function MonitorAvatar({ person, className }: { person: MonitorPerson; className?: string }) {
    const photo = useMonitorPhoto(person);

    return (
        <span
            className={cn(
                'text-brand-ink grid shrink-0 place-items-center overflow-hidden rounded-full bg-[color-mix(in_oklch,var(--brand)_10%,var(--card))] font-semibold',
                className,
            )}
        >
            {photo ? <img src={photo} alt="" className="size-full object-cover" /> : person.initials}
        </span>
    );
}
