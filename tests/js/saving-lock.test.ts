// While a form saves, its fields take no input, so nothing typed mid-save is silently dropped; a long save also fades them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { followsSave, SAVING_FADE_DELAY_MS, savingLockProps } from '../../resources/js/shared/hooks/use-saving-lock.ts';
import { whenUnlocked } from '../../resources/js/shared/lib/utils.ts';

const root = join(import.meta.dirname, '../../resources/js');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

/** Every .tsx file under `dir`, relative to resources/js. */
function tsxFiles(dir: string): string[] {
    return readdirSync(join(root, dir)).flatMap((name) => {
        const rel = `${dir}/${name}`;
        if (statSync(join(root, rel)).isDirectory()) return tsxFiles(rel);
        return name.endsWith('.tsx') ? [rel] : [];
    });
}

test('a locked form takes no input at once, and fades only once the save runs long', () => {
    assert.deepEqual(savingLockProps(false, false), { inert: undefined, 'aria-busy': undefined, className: undefined });

    const quick = savingLockProps(true, false);
    assert.equal(quick.inert, true);
    assert.equal(quick['aria-busy'], true);
    assert.doesNotMatch(quick.className ?? '', /opacity-50/);

    assert.match(savingLockProps(true, true).className ?? '', /opacity-50/);
    assert.equal(SAVING_FADE_DELAY_MS, 400);
});

test('the fade waits for the delay, only while the request runs, and is dropped as soon as it ends', () => {
    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /if \(!saving\) return;\s*const timer = setTimeout\(\(\) => setFaded\(true\), SAVING_FADE_DELAY_MS\);/);
    assert.match(hook, /clearTimeout\(timer\);\s*setFaded\(false\);\s*\};\s*\}, \[saving\]\);/);
    assert.match(hook, /return savingLockProps\(locked, saving && faded\);/, 'the Saved hold stays locked but never fades');
});

test('a Saved hold locks only after a save this lock saw, so a reopened form is not locked by the last Saved', () => {
    const lockedAfter = (steps: { saving: boolean; held: boolean }[], start = false) => {
        let afterSave = start;
        return steps.map(({ saving, held }) => {
            afterSave = followsSave(afterSave, saving, held);
            return saving || (held && afterSave);
        });
    };
    // Reopened with last time's Saved still on, then the seed resets it
    assert.deepEqual(
        lockedAfter([
            { saving: false, held: true },
            { saving: false, held: false },
        ]),
        [false, false],
    );
    // Save, show Saved until the dialog closes, then reset
    assert.deepEqual(
        lockedAfter([
            { saving: true, held: false },
            { saving: false, held: true },
            { saving: false, held: true },
            { saving: false, held: false },
            { saving: false, held: true },
        ]),
        [true, true, true, false, false],
    );
    // A failed save unlocks at once
    assert.deepEqual(
        lockedAfter([
            { saving: true, held: false },
            { saving: false, held: false },
        ]),
        [true, false],
    );
    assert.match(read('modules/employee/components/edit-employee-dialog.tsx'), /useSavingLock\(update\.isPending, saved && open\)/);
});

test('a dialog that shows Saved before closing passes it as held, not as part of the saving lock', () => {
    const offenders = tsxFiles('modules').filter((file) =>
        /locked=\{[^}]*\|\| (saved|saveState === 'done'|saveStep === 'done')\}|useSavingLock\([^)]*\|\| (saved|saveState === 'done'|saveStep === 'done')\)/.test(
            read(file),
        ),
    );
    assert.deepEqual(offenders, []);
});

test('a long upload in the new ticket drawer can still be scrolled: the lock sits inside the scroller', () => {
    const drawer = read('modules/ticket/components/create-ticket-drawer.tsx');
    assert.match(drawer, /<div inert=\{lock\.inert\} aria-busy=\{lock\['aria-busy'\]\} className="contents">/);
    assert.doesNotMatch(drawer, /\{\.\.\.lock\}/);
});

test('a confirm returns focus to a field only once the saving lock lifts', () => {
    assert.match(read('shared/ui/confirm-dialog.tsx'), /!contentRef\.current\?\.contains\(target\)\) focusField\(target\);/);
});

test('DialogBody locks itself when told the form is saving', () => {
    const dialog = read('shared/ui/dialog.tsx');
    assert.match(dialog, /const lock = useSavingLock\(locked, held\);/);
    assert.match(
        dialog,
        /<div \{\.\.\.lock\} className=\{cn\('min-h-0 flex-1 space-y-6 overflow-y-auto border-t px-6 py-6', lock\.className, className\)\} \{\.\.\.props\} \/>/,
    );
});

test('a field that lost focus to the lock gets it back once the lock lifts, unless something else took it', () => {
    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /if \(locked\) \{\s*focusedAtLock\.current = document\.activeElement;/);
    assert.match(hook, /const nothingFocused = !document\.activeElement \|\| document\.activeElement === document\.body;/);
    assert.match(hook, /lost\.isConnected && nothingFocused\) lost\.focus\(/);
});

test('a focus asked for while the form is still locked waits until the lock lifts', () => {
    let notify = () => {};
    let disconnected = false;
    globalThis.MutationObserver = class {
        constructor(callback: () => void) {
            notify = callback;
        }
        observe() {}
        disconnect() {
            disconnected = true;
        }
    } as unknown as typeof MutationObserver;
    let inert = true;
    const lock = { hasAttribute: () => inert };
    const field = { isConnected: true, closest: () => (inert ? lock : null) } as unknown as Element;

    let ran = 0;
    whenUnlocked(field, () => ran++);
    assert.equal(ran, 0);
    notify();
    assert.equal(ran, 0, 'still locked');
    inert = false;
    notify();
    assert.equal(ran, 1);
    assert.ok(disconnected);

    const free = { isConnected: true, closest: () => null } as unknown as Element;
    whenUnlocked(free, () => ran++);
    assert.equal(ran, 2, 'a field that is not locked runs at once');
});

test('focusFirstError waits for the lock, and no form focuses a field straight from a failed save', () => {
    assert.match(read('shared/lib/utils.ts'), /if \(!field\) return;\s*whenUnlocked\(field, \(\) => \{/);

    const forms = tsxFiles('modules').filter((file) => read(file).includes('<SaveButton'));
    const direct = forms.flatMap((file) => {
        const lines = read(file).split('\n');
        return lines.flatMap((line, i) => {
            const open = line.match(/^(\s*)\} catch \(/);
            if (!open) return [];
            const end = lines.findIndex((l, j) => j > i && l.startsWith(`${open[1]}}`));
            const body = lines.slice(i + 1, end === -1 ? undefined : end).join('\n');
            return /\.focus\(|\.select\(\)/.test(body) ? [`${file}:${i + 1}`] : [];
        });
    });
    assert.deepEqual(direct, []);
});

test('every form with a Save button locks its fields while saving', () => {
    const forms = tsxFiles('modules').filter((file) => read(file).includes('<SaveButton'));
    assert.ok(forms.length >= 50, `found ${forms.length} forms`);
    const unlocked = forms.filter((file) => {
        const src = read(file);
        return !/<DialogBody[^>]*\slocked=\{/.test(src) && !src.includes('useSavingLock(');
    });
    assert.deepEqual(unlocked, []);
});
