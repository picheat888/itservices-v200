// The Common label picker: labels in use that match the typed text, and the new label it may offer instead.
import { matchesAllWords } from '../../../shared/lib/search-words.ts';

/** A label Common assets carry now (from /assets/common-labels). */
export interface CommonLabel {
    label: string;
    assets_count: number;
}

/** The server's limit on owner_label. */
const MAX_LENGTH = 200;

/** One place typed two ways ("Rack 2", "rack2") has one key. */
const labelKey = (label: string) => label.replace(/\s+/g, '').toLowerCase();

/** `newLabel` is null while nothing is typed, or when a label in use differs from the typed text only in case or spaces. */
export function commonLabelChoices(labels: readonly CommonLabel[], query: string): { matches: CommonLabel[]; newLabel: string | null } {
    const typed = query.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH).trim();
    const sorted = [...labels].sort((a, b) => a.label.localeCompare(b.label, 'th', { numeric: true }));
    if (typed === '') return { matches: sorted, newLabel: null };

    const key = labelKey(typed);
    const same = sorted.filter((row) => labelKey(row.label) === key);
    if (same.length > 0) return { matches: same, newLabel: null };
    return { matches: sorted.filter((row) => matchesAllWords(row.label, typed) || labelKey(row.label).includes(key)), newLabel: typed };
}
