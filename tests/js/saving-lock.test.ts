// While a form saves, its fields take no input, so nothing typed mid-save is silently dropped; a long save also fades them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
    BLOCKED_EVENTS,
    blockInputInside,
    followsSave,
    isTextEntry,
    keepsFieldFocus,
    refuseDropOn,
    rememberValuesInside,
    SAVING_FADE_DELAY_MS,
    savingLockProps,
} from '../../resources/js/shared/hooks/use-saving-lock.ts';
import { noteFocusAtLock, splitSpacing, whenUnlocked } from '../../resources/js/shared/lib/utils.ts';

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

/** Forms that guard their edits and send a save, but whose fields are locked outside their own file. */
const LOCKED_ELSEWHERE: Record<string, string> = {
    'modules/asset/components/import/asset-import-dialog.tsx': 'the import runs from ImportSummaryStep, which locks',
    'modules/auth/components/change-password-dialog.tsx': 'PasswordForm holds the fields and locks them',
    'modules/employee/components/import/employee-import-dialog.tsx': 'the import runs from ImportSummaryStep, which locks',
    'modules/employee/components/manage-credentials-modal.tsx': "each save runs as the confirm alert's action, which covers the form until it ends",
};

/** Every form that saves: one with a Save button, or one with a plain button that guards its edits and sends a request. */
function savingForms(): string[] {
    return tsxFiles('modules').filter((file) => {
        const src = read(file);
        if (src.includes('<SaveButton')) return true;
        return src.includes('useDiscardGuard(') && /isPending|mutateAsync\(|\.mutate\(/.test(src) && !(file in LOCKED_ELSEWHERE);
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
    assert.match(hook, /savingLockProps\(locked, saving && faded, keepsFocus\)/, 'the Saved hold stays locked but never fades');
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
    assert.match(drawer, /overflow-y-auto border-t px-6 py-6 sm:grid-cols-2">\s*\{\/\*[^*]*\*\/\}\s*<LockedFields lock=\{lock\}>/);
    assert.doesNotMatch(drawer, /\{\.\.\.lock\}/, 'the scroller itself is not locked');
});

test('a save started from a text field (Enter, or Go on an iPad) leaves it focused, so the keyboard stays up', () => {
    const typing = savingLockProps(true, false, true);
    assert.equal(typing.inert, undefined, 'inert takes focus away and hides the iPad keyboard');
    assert.equal(typing['aria-busy'], true);
    assert.match(savingLockProps(true, true, true).className ?? '', /opacity-50/);

    // Decided as the lock starts and kept until it lifts, wherever focus goes meanwhile
    let reads = 0;
    const fieldFocused = (now: boolean) => () => {
        reads++;
        return now;
    };
    assert.equal(keepsFieldFocus(false, true, false, fieldFocused(true)), true);
    assert.equal(keepsFieldFocus(true, true, true, fieldFocused(false)), true);
    assert.equal(keepsFieldFocus(true, false, true, fieldFocused(true)), false);
    assert.equal(keepsFieldFocus(false, true, false, fieldFocused(false)), false, 'pressing Save locks as before');
    assert.equal(keepsFieldFocus(true, true, false, fieldFocused(true)), false);
    assert.equal(reads, 2, 'focus is read only as the lock starts');
});

test('only a field that takes typing keeps focus through a save', () => {
    const input = (type: string) => ({ tagName: 'INPUT', type }) as unknown as Element;
    for (const type of ['text', 'password', 'tel', 'email', 'search', 'number']) assert.equal(isTextEntry(input(type)), true, type);
    assert.equal(isTextEntry({ tagName: 'TEXTAREA' } as unknown as Element), true);
    assert.equal(isTextEntry({ tagName: 'DIV', isContentEditable: true } as unknown as Element), false, 'no value to put back');
    for (const type of ['checkbox', 'radio', 'submit', 'file']) assert.equal(isTextEntry(input(type)), false, type);
    assert.equal(isTextEntry({ tagName: 'BUTTON', isContentEditable: false } as unknown as Element), false);
    assert.equal(isTextEntry(null), false);
});

test('while a field keeps focus, nothing in its form can be typed, pasted, dropped or pressed', () => {
    const node = (lockId: string | null, parentElement: unknown) => ({
        getAttribute: (name: string) => (name === 'data-saving-lock' ? lockId : null),
        parentElement,
    });
    const form = node('f1', null);
    const field = node(null, node('f2', form)); // inside another lock nested in this form
    const outside = node(null, null);
    const fire = (type: string, target: unknown, key?: string, before = new Map<Element, string>()) => {
        const seen = { prevented: false, stopped: false };
        const event = { type, key, target, preventDefault: () => (seen.prevented = true), stopPropagation: () => (seen.stopped = true) };
        blockInputInside('f1', before)(event as unknown as Event);
        return seen;
    };
    for (const type of ['keydown', 'beforeinput', 'input', 'paste', 'dragover', 'drop', 'click', 'pointerdown', 'mousedown']) {
        assert.deepEqual(fire(type, field, 'a'), { prevented: true, stopped: true }, type);
    }
    assert.deepEqual(fire('keydown', field, 'Escape'), { prevented: false, stopped: false });
    assert.deepEqual(fire('keydown', field, 'Tab'), { prevented: false, stopped: false }, 'the keyboard can still leave the field');
    assert.deepEqual(fire('keydown', outside, 'a'), { prevented: false, stopped: false });

    // Text that cannot be cancelled (an IME, autofill) is put back to what the field held as the lock began
    const typed = { ...node(null, form), value: 'Dell' };
    fire('input', typed, undefined, new Map([[typed as unknown as Element, 'Del']]));
    assert.equal(typed.value, 'Del');
    for (const type of ['keydown', 'beforeinput', 'input', 'change', 'paste', 'cut', 'dragover', 'drop', 'click', 'pointerdown', 'mousedown']) {
        assert.ok(BLOCKED_EVENTS.includes(type as (typeof BLOCKED_EVENTS)[number]), type);
    }
});

test('a stray input during the Saved hold goes back to what the form shows now, not to the text that was sent', (t) => {
    const lock = { getAttribute: (name: string) => (name === 'data-saving-lock' ? 'f1' : null), parentElement: null, querySelectorAll: () => fields };
    const field = { value: 'Dell  ', getAttribute: () => null, parentElement: lock };
    let fields: unknown[] = [field];
    const realDocument = globalThis.document;
    t.after(() => {
        globalThis.document = realDocument;
    });
    globalThis.document = { querySelectorAll: () => [lock] } as unknown as Document;

    const values = new Map<Element, string>();
    rememberValuesInside('f1', values); // as the lock starts
    field.value = 'Dell'; // the form takes the server's cleaned text while Saved shows
    rememberValuesInside('f1', values); // the commit after it
    field.value = 'Dellx'; // an IME or autofill slips in
    blockInputInside('f1', values)({ type: 'input', target: field, preventDefault: () => {}, stopPropagation: () => {} } as unknown as Event);
    assert.equal(field.value, 'Dell');

    fields = [];
    rememberValuesInside('f1', values);
    assert.equal(values.size, 0, 'a field no longer in the form is forgotten');
});

test('a file dropped on a locked form is refused, not opened by the browser', (t) => {
    const lockEl = { getAttribute: (name: string) => (name === 'data-saving-lock' ? 'f1' : null), parentElement: null, isConnected: true };
    // One lock can mark two parts of a form, as the Security tab and the profile drawer do
    const secondEl = { getAttribute: (name: string) => (name === 'data-saving-lock' ? 'f1' : null), parentElement: null, isConnected: true };
    const inside = { getAttribute: () => null, parentElement: lockEl, contains: () => false };
    // An inert form is skipped as a drop target, so the event lands on an element around it
    const around = { getAttribute: () => null, parentElement: null, contains: (el: unknown) => el === lockEl };
    const aroundSecond = { getAttribute: () => null, parentElement: null, contains: (el: unknown) => el === secondEl };
    const elsewhere = { getAttribute: () => null, parentElement: null, contains: () => false };
    let lookups = 0;
    const realDocument = globalThis.document;
    t.after(() => {
        globalThis.document = realDocument;
    });
    globalThis.document = {
        querySelectorAll: () => {
            lookups++;
            return [lockEl, secondEl];
        },
    } as unknown as Document;
    const refuse = refuseDropOn('f1');
    const fire = (type: string, target: unknown) => {
        const seen = { prevented: false, stopped: false };
        const event = { type, target, preventDefault: () => (seen.prevented = true), stopPropagation: () => (seen.stopped = true) };
        refuse(event as unknown as Event);
        return seen;
    };
    for (const type of ['dragover', 'drop']) {
        assert.deepEqual(fire(type, inside), { prevented: true, stopped: false }, `${type} inside`);
        assert.deepEqual(fire(type, around), { prevented: true, stopped: false }, `${type} around`);
        assert.deepEqual(fire(type, aroundSecond), { prevented: true, stopped: false }, `${type} around the second part`);
        assert.deepEqual(fire(type, elsewhere), { prevented: false, stopped: false }, `${type} elsewhere`);
    }
    // The form is looked up once for the lock, not searched for on every drag event over the page
    assert.equal(lookups, 1);

    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /if \(!locked\) return;\s*const refuse = refuseDropOn\(id\);/);
    assert.match(hook, /window\.addEventListener\(type, refuse, true\)/);
    assert.match(hook, /window\.removeEventListener\(type, refuse, true\)/);
});

test('the hook marks its fields and listens for that input only while a field keeps focus', () => {
    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /'data-saving-lock': id/);
    assert.match(hook, /if \(!keepsFocus\) return;\s*const block = blockInputInside\(id, valuesNow\.current\);/);
    // Read again after every commit while a field keeps focus, so a value the form sets meanwhile is the one put back
    assert.match(hook, /useLayoutEffect\(\(\) => \{\s*if \(keepsFocus\) rememberValuesInside\(id, valuesNow\.current\);\s*\}\);/);
    assert.match(hook, /window\.addEventListener\(type, block, true\)/);
    assert.match(hook, /window\.removeEventListener\(type, block, true\)/);
});

test('a confirm returns focus to a field only once the saving lock lifts', () => {
    assert.match(read('shared/ui/confirm-dialog.tsx'), /!contentRef\.current\?\.contains\(target\)\) focusField\(target\);/);
});

test('DialogBody locks its fields inside the scroller, so a long form still scrolls while it saves', () => {
    const dialog = read('shared/ui/dialog.tsx');
    assert.match(dialog, /const lock = useSavingLock\(locked, held, \{ scrollsInside \}\);/);
    // An inert element cannot be scrolled: the scroller keeps the fade, the lock sits on a contents wrapper inside it
    assert.match(
        dialog,
        /<div className=\{cn\('min-h-0 flex-1 overflow-y-auto border-t px-6 py-6', lock\.className, layout\)\} \{\.\.\.props\}>\s*<LockedFields lock=\{lock\} className=\{cn\('space-y-6', spacing\)\}>/,
    );
    // The explicit className after the spread drops the lock's fade from the wrapper
    assert.match(dialog, /const LockedFields = [^\n]*=> \(\s*<div \{\.\.\.lock\} className=\{cn\('contents', className\)\}>/);
});

test('a body class list splits into the spacing the fields take and the layout the scroller keeps', () => {
    assert.deepEqual(splitSpacing('space-y-4 py-5'), { spacing: 'space-y-4', layout: 'py-5' });
    assert.deepEqual(splitSpacing('flex flex-col gap-3 space-y-0 overflow-hidden py-4'), {
        spacing: 'space-y-0',
        layout: 'flex flex-col gap-3 overflow-hidden py-4',
    });
    assert.deepEqual(splitSpacing(undefined), { spacing: '', layout: '' });
    // Anything else aimed at the fields goes with them: a spacing at a breakpoint, dividers, child variants
    assert.deepEqual(splitSpacing('space-y-3 md:space-y-6 !space-y-0 divide-y *:py-2 [&>*]:mt-0 [&_svg]:size-4 py-4'), {
        spacing: 'space-y-3 md:space-y-6 !space-y-0 divide-y *:py-2 [&>*]:mt-0',
        layout: '[&_svg]:size-4 py-4',
    });
});

test('the new ticket form fades its fields while it saves, but not the upload bar', () => {
    const src = read('modules/ticket/components/create-ticket-drawer.tsx');
    assert.doesNotMatch(src, /sm:grid-cols-2',\s*lock\.className/, 'the scroller holding the upload bar does not fade');
    assert.match(src, /<LockedFields lock=\{lock\}>/);
    // The fade ends before the attachment list, whose bar shows the upload going on
    assert.match(
        src,
        /<div className=\{lock\.className\}>\s*<SectionLabel>\{t\('ticket_attach'\)\}<\/SectionLabel>[\s\S]*?<FileDropZone[^>]*\/>\s*<\/div>\s*\{hasFiles && \(\s*<AttachmentList/,
    );
    assert.equal(src.match(/lock\.className/g)?.length, 3, 'left column, contact and the drop zone');
    // The list stays bright, so its remove buttons go as the save starts rather than looking usable while locked
    assert.match(src, /onRemove=\{\s*pending \|\| i < savedFiles \? undefined :/);
});

/** The JSX from the opening tag at `start` to its matching close: the part of a form a lock on that tag covers. */
function enclosed(src: string, start: number): string {
    const name = /^<([\w.]+)/.exec(src.slice(start))?.[1] ?? '';
    const tags = new RegExp(`<(/?)${name.replace('.', '\\.')}\\b`, 'g');
    tags.lastIndex = start;
    let depth = 0;
    for (let m = tags.exec(src); m; m = tags.exec(src)) {
        if (m[1]) {
            depth--;
            if (depth === 0) return src.slice(start, m.index);
            continue;
        }
        let end = m.index;
        for (let braces = 0; end < src.length; end++) {
            if (src[end] === '{') braces++;
            else if (src[end] === '}') braces--;
            else if (src[end] === '>' && braces === 0) break;
        }
        if (src[end - 1] !== '/') depth++;
        tags.lastIndex = end;
    }
    return src.slice(start);
}

test('no inert saving lock covers a scroller, which inert would stop scrolling', () => {
    const scroller = /overflow-(y-)?auto|<(ScrollTable|CountLinesTable)\b/;
    // A lock over a list that scrolls blocks input with listeners instead (scrollsInside), so the list still scrolls
    const scrolls = (src: string, name: string) => new RegExp(`const ${name} = useSavingLock\\([^;]*scrollsInside: true`).test(src);
    const offenders = tsxFiles('modules').flatMap((file) => {
        const src = read(file);
        const sites = [
            ...[...src.matchAll(/\{\.\.\.(\w*[lL]ock)\}/g)].map((m) => ({ at: src.lastIndexOf('<', m.index), soft: scrolls(src, m[1]) })),
            ...[...src.matchAll(/<LockedFields lock=\{(\w+)\}/g)].map((m) => ({ at: m.index, soft: scrolls(src, m[1]) })),
            ...[...src.matchAll(/<DialogBody\b[^>]*\slocked=\{[^>]*>/g)].map((m) => ({ at: m.index, soft: /\sscrollsInside\b/.test(m[0]) })),
        ];
        return sites
            .filter(({ at, soft }) => !soft && scroller.test(enclosed(src, at)))
            .map(({ at }) => `${file}:${src.slice(0, at).split('\n').length}`);
    });
    assert.deepEqual(offenders, []);

    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /\(\) => scrollsInside \|\| \(isTextEntry\(document\.activeElement\) && insideLock\(document\.activeElement, id\)\)/);
    assert.match(read('shared/ui/dialog.tsx'), /const lock = useSavingLock\(locked, held, \{ scrollsInside \}\);/);
});

test('a field that lost focus to the lock gets it back once the lock lifts, unless something else took it', () => {
    const hook = read('shared/hooks/use-saving-lock.ts');
    assert.match(hook, /if \(locked\) \{\s*focusedAtLock\.current = document\.activeElement;\s*noteFocusAtLock\(id, document\.activeElement\);/);
    assert.match(hook, /useEffect\(\(\) => \(\) => noteFocusAtLock\(id, null\), \[id\]\);/, 'a lock that unmounts is forgotten');
    assert.match(hook, /const nothingFocused = !document\.activeElement \|\| document\.activeElement === document\.body;/);
    assert.match(hook, /lost\.isConnected && nothingFocused\) lost\.focus\(/);
});

test('a focus asked for while the form is still locked waits until the lock lifts', (t) => {
    const realObserver = globalThis.MutationObserver;
    t.after(() => {
        globalThis.MutationObserver = realObserver;
    });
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
    const lock = { hasAttribute: () => inert, contains: () => false, getAttribute: () => 'lock-9' };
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

    // Focus the user put elsewhere while the form was locked stays there
    inert = true;
    whenUnlocked(field, () => ran++);
    const realDocument = globalThis.document;
    t.after(() => {
        globalThis.document = realDocument;
    });
    globalThis.document = { activeElement: { id: 'search' }, body: {} } as unknown as Document;
    inert = false;
    notify();
    assert.equal(ran, 2);

    // Focus still on what had it as the lock began (a clicked Save button, given back by the lock) was not moved
    const saveButton = { id: 'save' };
    noteFocusAtLock('lock-9', saveButton as unknown as Element);
    inert = true;
    whenUnlocked(field, () => ran++);
    globalThis.document = { activeElement: saveButton, body: {} } as unknown as Document;
    inert = false;
    notify();
    assert.equal(ran, 3, 'the error field still gets focus after a save started from the Save button');
    noteFocusAtLock('lock-9', null);

    assert.match(read('shared/lib/utils.ts'), /el\.closest\('\[data-saving-lock\]\[inert\]'\)/, 'only a saving lock is waited for');
});

test('focusFirstError waits for the lock, and no form focuses a field straight from a failed save', () => {
    assert.match(read('shared/lib/utils.ts'), /if \(!field\) return;\s*whenUnlocked\(field, \(\) => \{/);

    const direct = savingForms().flatMap((file) => {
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

test('an error a refused save shows takes focus through focusField, so a form still locked gets it once it unlocks', () => {
    // React may render the error before TanStack's isPending=false (its own setTimeout), with the body still inert
    const effect = /useEffect\(\(\) => \{([^{}]*)\}, \[([^\]]*)\]\)/g;
    const direct = tsxFiles('modules').flatMap((file) =>
        [...read(file).matchAll(effect)].filter(([, body, deps]) => /\b(error|attempt)\b/.test(deps) && /\.focus\(/.test(body)).map(() => file),
    );
    assert.deepEqual(direct, []);

    assert.match(read('modules/settings/components/sla-parts.tsx'), /if \(attempt > 0\) focusField\(ref\.current\);/);
    assert.match(read('modules/stock/components/return-request-fields.tsx'), /if \(error\) focusField\(ref\.current\);/);
    assert.match(read('modules/stock/components/transfer-lot-list.tsx'), /if \(error\) focusField\(groupRef\.current\);/);
});

test('every form that saves locks its fields while saving, with a Save button or a plain one', () => {
    const forms = savingForms();
    assert.ok(forms.length >= 50, `found ${forms.length} forms`);
    // Plain-button forms are in the list too, not just the SaveButton ones
    assert.ok(forms.includes('modules/employee/components/add-employee-drawer.tsx'));
    const unlocked = forms.filter((file) => {
        const src = read(file);
        return !/<DialogBody[^>]*\slocked=\{/.test(src) && !src.includes('useSavingLock(');
    });
    assert.deepEqual(unlocked, []);
});

test('a form left out because it locks elsewhere really is locked there', () => {
    const locks = /useSavingLock\(|<DialogBody[^>]*\slocked=\{/;
    assert.match(read('modules/asset/components/import/import-summary-step.tsx'), locks);
    assert.match(read('modules/auth/components/password-form.tsx'), locks);
    assert.match(read('modules/asset/components/import/asset-import-dialog.tsx'), /<ImportSummaryStep/);
    assert.match(read('modules/auth/components/change-password-dialog.tsx'), /<PasswordForm/);

    // Both credential saves run as the confirm alert's action, which cannot be closed until they end
    const creds = read('modules/employee/components/manage-credentials-modal.tsx');
    assert.equal(creds.match(/\.mutateAsync\(/g)?.length, 2);
    assert.equal(creds.match(/action: async \(\) => \{\s*setBusy\(/g)?.length, 2);
    assert.match(read('shared/ui/confirm-dialog.tsx'), /onOpenChange=\{\(o\) => !o && !busy && onClose\(\)\}/);
});
