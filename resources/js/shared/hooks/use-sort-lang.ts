// The language a table's names are ordered in: the one its order was picked in, kept through a language switch.
import { useUiStore } from '@/stores/ui';
import { useCallback, useState } from 'react';

/** `pin` takes the reader's current language; call it whenever an order is picked. */
export function useSortLang() {
    const [lang, setLang] = useState(() => useUiStore.getState().lang);
    // The account's own language can arrive after the page has mounted; it is not a switch the reader made
    const applied = useUiStore((s) => s.accountPrefsApplied);
    const [seen, setSeen] = useState(applied);
    if (applied !== seen) {
        setSeen(applied);
        setLang(useUiStore.getState().lang);
    }
    const pin = useCallback(() => setLang(useUiStore.getState().lang), []);
    return [lang, pin] as const;
}
