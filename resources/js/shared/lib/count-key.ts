// Singular words for a count that shows as 1: "1 day ago" rather than "1 days ago".
// A `<key>_one` holds the EN singular; TH carries the same text as the plain key.

/** `<key>_one` when the count shows as exactly "1", else the plain key. */
export function countKey(key: string, shown: string): string {
    return shown === '1' ? `${key}_one` : key;
}

/** The count's words with its placeholder filled, singular when the count shows as "1". */
export function countText(t: (key: string) => string, key: string, shown: string, placeholder = '{n}'): string {
    return t(countKey(key, shown)).replace(placeholder, shown);
}
