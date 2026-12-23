// Ask before a form with unsaved input closes (Esc, outside click, ×, Cancel, Back, a link); a clean form closes at once.
// Usage: const guardClose = useDiscardGuard(isDirty); onOpenChange={(o) => !o && guardClose(onClose)}
import { useT } from '@/lang';
import { useNavigationGuard } from '@/shared/hooks/use-navigation-guard';
import { discardConfirmOptions } from '@/shared/lib/discard-confirm';
import { formWatchParams } from '@/shared/lib/navigation-guard';
import { useConfirm } from '@/shared/ui/confirm-dialog';
import { useCallback, useEffect } from 'react';

export { discardConfirmOptions };

interface DiscardOptions {
    /** More query params of the page (a picked row) that Back or a link must not change unasked. */
    watch?: readonly string[];
    /** Drops a form that lives above the page's tabs: it would otherwise stay as it is over the tab Back lands on. */
    onDiscard?: () => void;
}

/**
 * `title` replaces the shared prompt title (discardConfirmOptions), for the close and the Back/link prompt alike.
 * Back or a link that closes a page modal or changes the tab asks first.
 */
export function useDiscardGuard(isDirty: boolean, title?: string, { watch, onDiscard }: DiscardOptions = {}) {
    const confirm = useConfirm();
    const t = useT();
    useNavigationGuard(isDirty, formWatchParams(watch), title, async () => {
        const discard = await confirm(discardConfirmOptions(t, title));
        if (discard) onDiscard?.();
        return discard;
    });

    // Reload / closing the tab with unsaved input gets the browser's own "leave site?" prompt.
    useEffect(() => {
        if (!isDirty) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [isDirty]);

    return useCallback(
        async (close: () => void) => {
            if (isDirty) {
                const discard = await confirm(discardConfirmOptions(t, title));
                if (!discard) return;
            }
            close();
        },
        [isDirty, confirm, t, title],
    );
}
