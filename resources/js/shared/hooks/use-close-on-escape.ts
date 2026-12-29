// Lets Escape close an open date or time picker without also closing the dialog behind it.
import { useEffect } from 'react';

/**
 * While `open`, Escape calls `onClose` and goes no further. It is caught at window capture, ahead of the
 * dialog's own document listener, which cannot tell that a popover is open over it.
 */
export function useCloseOnEscape(open: boolean, onClose: () => void): void {
    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            event.preventDefault();
            onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [open, onClose]);
}
