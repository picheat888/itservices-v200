// A day in words for screen readers, "วันอังคารที่ 29 ธันวาคม 2569", with the year in the system's era.
import { useT } from '@/lang';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useUiStore } from '@/stores/ui';
import { format } from 'date-fns';
import { enUS, th } from 'date-fns/locale';

export function useFullDate(): (date: Date) => string {
    const t = useT();
    const fmt = useDateFormat();
    const locale = useUiStore((s) => s.lang) === 'th' ? th : enUS;
    return (date) =>
        t('cal_full_day')
            .replace('{weekday}', format(date, 'EEEE', { locale }))
            .replace('{date}', `${format(date, 'd LLLL', { locale })} ${fmt.year(date.getFullYear())}`);
}
