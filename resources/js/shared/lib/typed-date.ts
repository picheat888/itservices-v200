// Reads a date a person typed: day first (or year first with a 4-digit year), Buddhist or Gregorian year, months by number or name.
// Pure so node tests can load it.
import names from './date-names.json' with { type: 'json' };

/** Why a typed date was refused: no clear order, year not in full, no such day, or outside min and max. */
export type DateProblem = 'format' | 'year' | 'missing' | 'range';

const SEPARATOR = '[/.\\- ]';
const YEAR_FIRST = new RegExp(`^(\\d{4})${SEPARATOR}(\\d{1,2})${SEPARATOR}(\\d{1,2})$`);
const DAY_FIRST = new RegExp(`^(\\d{1,2})${SEPARATOR}(\\d{1,2})${SEPARATOR}(\\d{4})$`);
const SHORT_YEAR = new RegExp(`^\\d{1,2}${SEPARATOR}\\d{1,2}(${SEPARATOR}\\d{0,3})?$`);
const NAMED_MONTH = /^(\d{1,2})\s*([^\d\s]+)\s*(\d{4})$/;
// Years from here on are Buddhist
const FIRST_BUDDHIST_YEAR = 2400;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

const pad = (n: number) => String(n).padStart(2, '0');
const plain = (word: string) => word.replaceAll('.', '').toLowerCase();
const MONTH_LISTS = [names.th.short, names.th.long, names.en.short, names.en.long].map((list) => list.map(plain));

/** 1–12, or 0 when the word is no month. */
function monthNumber(word: string): number {
    for (const list of MONTH_LISTS) {
        const at = list.indexOf(plain(word));
        if (at >= 0) return at + 1;
    }
    return 0;
}

/** The ISO day, or why these numbers are not one. */
function toIso(year: number, month: number, day: number): { iso: string } | { problem: DateProblem } {
    const y = year > FIRST_BUDDHIST_YEAR ? year - 543 : year;
    if (y < MIN_YEAR || y > MAX_YEAR) return { problem: 'year' };
    const real = new Date(Date.UTC(y, month - 1, day));
    if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return { problem: 'missing' };
    return { iso: `${y}-${pad(month)}-${pad(day)}` };
}

function read(text: string): { iso: string } | { problem: DateProblem } {
    let match = YEAR_FIRST.exec(text);
    if (match) return toIso(+match[1], +match[2], +match[3]);
    match = DAY_FIRST.exec(text);
    if (match) return toIso(+match[3], +match[2], +match[1]);
    match = NAMED_MONTH.exec(text);
    if (match && monthNumber(match[2])) return toIso(+match[3], monthNumber(match[2]), +match[1]);
    if (/^\d{8}$/.test(text)) {
        const dayFirst = toIso(+text.slice(4), +text.slice(2, 4), +text.slice(0, 2));
        const yearFirst = toIso(+text.slice(0, 4), +text.slice(4, 6), +text.slice(6));
        return 'problem' in dayFirst && 'iso' in yearFirst ? yearFirst : dayFirst;
    }
    return { problem: SHORT_YEAR.test(text) ? 'year' : 'format' };
}

/** `min` and `max` are ISO days. Blank text is no date: `iso` is ''. */
export function readTypedDate(typed: string, min?: string, max?: string): { iso: string } | { problem: DateProblem } {
    const text = typed.trim().replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50));
    if (!text) return { iso: '' };
    const result = read(text);
    if ('iso' in result && ((min && result.iso < min) || (max && result.iso > max))) return { problem: 'range' };
    return result;
}
