// The figures the access registry tables order by: a share's size in one unit and the seats a software uses.
import type { FileShare, Software } from '@/shared/types';

const KB_PER_UNIT: Record<string, number> = { KB: 1, MB: 1024, GB: 1024 ** 2, TB: 1024 ** 3, PB: 1024 ** 4 };

/** A share's size in KB; unlimited (0) is larger than any size, and an unset size stays blank. */
export function shareSizeKb({ size, size_unit: unit }: Pick<FileShare, 'size' | 'size_unit'>): number | null {
    if (size == null) return null;
    if (size === 0) return Number.MAX_VALUE;
    return size * (KB_PER_UNIT[unit ?? 'GB'] ?? KB_PER_UNIT.GB);
}

export const seatsUsed = (software: Pick<Software, 'seats_used' | 'members'>): number => software.seats_used ?? software.members?.length ?? 0;
