// Picks the label of a Common asset: one already in use, with its asset count, or the new name typed in the search box.
import { useT } from '@/lang';
import { SearchableSelect } from '@/shared/components/searchable-select';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRefetchOnOpen } from '@/shared/hooks/use-refetch-on-open';
import { useState, type ComponentProps } from 'react';
import { useCommonLabels } from '../hooks/use-assets';
import { commonLabelChoices } from '../lib/common-label';

type FieldProps = Pick<ComponentProps<typeof SearchableSelect>, 'id' | 'aria-invalid' | 'aria-describedby' | 'aria-required'>;

export function CommonLabelSelect({ value, onChange, ...field }: { value: string; onChange: (label: string) => void } & FieldProps) {
    const t = useT();
    const fmtN = useNumberFormat();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const labelsQuery = useCommonLabels();
    useRefetchOnOpen(open, labelsQuery);
    const { matches, newLabel } = commonLabelChoices(labelsQuery.data ?? [], query);

    const options = matches.map((row) => ({
        value: row.label,
        label: row.label,
        sub: t('transfer_common_label_units').replace('{n}', fmtN(row.assets_count)),
        search: '',
    }));
    if (newLabel !== null) {
        options.push({ value: newLabel, label: t('transfer_common_label_new').replace('{name}', () => newLabel), sub: '', search: '' });
    }

    return (
        <SearchableSelect
            {...field}
            value={value}
            onChange={onChange}
            options={options}
            onSearch={setQuery}
            onOpenChange={setOpen}
            loading={labelsQuery.isLoading}
            selectedOption={value ? { value, label: value, search: '' } : undefined}
            preferDown
            placeholder={t('transfer_shared_label_ph')}
            searchPlaceholder={t('transfer_common_label_search')}
        />
    );
}
