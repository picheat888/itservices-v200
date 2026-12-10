// Employee code box for the add and edit forms: typing stops at the limit, and a longer paste stays whole so the form can flag it.
import type { ClipboardEvent, ComponentProps } from 'react';

import { useT } from '@/lang';
import { Input } from '@/shared/ui/input';

import { EMPLOYEE_CODE_MAX, pastedCode } from '../lib/employee-code';

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'onPaste' | 'maxLength'> & {
    value: string;
    onValueChange: (value: string) => void;
};

export function EmployeeCodeInput({ value, onValueChange, ...rest }: Props) {
    const t = useT();

    const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
        const box = e.currentTarget;
        e.preventDefault();
        onValueChange(pastedCode(value, box.selectionStart ?? value.length, box.selectionEnd ?? value.length, e.clipboardData.getData('text')));
    };

    return (
        <Input
            placeholder={t('emp_id_auto')}
            autoComplete="off"
            {...rest}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            onPaste={onPaste}
            maxLength={EMPLOYEE_CODE_MAX}
        />
    );
}
