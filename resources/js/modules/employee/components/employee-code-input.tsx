// Employee code box for the add and edit forms: typing stops at the limit, and a longer paste stays whole so the form can flag it.
import type { ClipboardEvent, ComponentProps } from 'react';

import { useT } from '@/lang';
import { Input } from '@/shared/ui/input';

import { caretAfterPaste, EMPLOYEE_CODE_MAX, pastedCode } from '../lib/employee-code';

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'onPaste' | 'maxLength'> & {
    value: string;
    onValueChange: (value: string) => void;
};

export function EmployeeCodeInput({ value, onValueChange, ...rest }: Props) {
    const t = useT();

    const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
        const box = e.currentTarget;
        const start = box.selectionStart ?? value.length;
        const end = box.selectionEnd ?? value.length;
        const text = e.clipboardData.getData('text');
        const caret = caretAfterPaste(value, start, end, text);
        e.preventDefault();
        onValueChange(pastedCode(value, start, end, text));
        // The new value moves the caret to the end; put it back after the pasted text
        requestAnimationFrame(() => box.setSelectionRange(caret, caret));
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
