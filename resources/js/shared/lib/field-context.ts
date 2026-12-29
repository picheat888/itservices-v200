// What a Field shares with the control inside it: its label, and a place to show a problem the control found itself.
import { createContext } from 'react';

export interface FieldInfo {
    label: string;
    /** Shows this message in the field's error line; '' clears it. */
    showProblem: (message: string) => void;
}

export const FieldContext = createContext<FieldInfo | null>(null);
