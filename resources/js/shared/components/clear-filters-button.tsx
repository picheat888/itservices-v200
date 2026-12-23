// The "Clear filters" pill beside a list's filters, shown only while a filter is set.
import { useT } from '@/lang';
import { X } from 'lucide-react';

export function ClearFiltersButton({ active, onClear }: { active: boolean; onClear: () => void }) {
    const t = useT();
    if (!active) return null;

    return (
        <button
            type="button"
            onClick={onClear}
            className="border-border text-muted-foreground hover:bg-accent hover:text-foreground inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
        >
            <X className="h-3 w-3" aria-hidden="true" />
            {t('reset_filters')}
        </button>
    );
}
