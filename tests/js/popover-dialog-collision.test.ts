// A popover portaled into a dialog flips or shifts to stay inside the dialog's edges where it fits; a dialog only as tall as its
// content must not clip it, or a calendar with no room above or below its field is cut off.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const popover = readFileSync(join(import.meta.dirname, '../../resources/js/shared/ui/popover.tsx'), 'utf8');

test('a popover inside a dialog keeps to the dialog edges', () => {
    assert.match(popover, /collisionBoundary=\{collisionBoundary \?\? container \?\? undefined\}/);
    assert.match(popover, /collisionPadding=\{collisionPadding \?\? \(container \? 8 : undefined\)\}/);
});

// A medium dialog is only as tall as its content: with a few rows there is no room above or below a date field for the calendar.
test('a medium dialog holding a date or time field lets the picker reach past its edges', () => {
    const modules = join(import.meta.dirname, '../../resources/js/modules');
    const files = readdirSync(modules, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    const offenders = files.filter((f) => {
        const src = readFileSync(join(modules, f), 'utf8');
        // DateRangeInput portals to <body>, so no dialog can clip it
        if (!/<(DateInput|TimeInput)\b/.test(src)) return false;
        const mediumClasses = src.match(/className=\{(cn\()?mediumDialogContentClass[^}]*\}/g) ?? [];
        return mediumClasses.some((cls) => !cls.includes("'overflow-visible'"));
    });
    assert.deepEqual(offenders, []);
    assert.match(
        readFileSync(join(modules, 'settings/components/sla-holiday-editor-dialog.tsx'), 'utf8'),
        /<DialogContent\s+className=\{cn\(mediumDialogContentClass,[^}]*'overflow-visible'[^}]*\)\}/,
    );
});
