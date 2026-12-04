// A date or time picker open inside a dialog closes once the user scrolls the dialog, so it never floats away from its field.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { listenForUserScroll, scrollClosesPicker } from '../../resources/js/shared/hooks/use-close-on-scroll.ts';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js', rel), 'utf8');

/** A stand-in DOM node that contains itself and the given descendants. */
const node = (...descendants: object[]): Node => {
    const self = { contains: (other: unknown) => other === self || descendants.includes(other as object) };
    return self as unknown as Node;
};

test("a scroll gesture anywhere in the dialog closes the picker, except on the picker's own lists", () => {
    const hourList = {};
    const content = node(hourList);
    assert.equal(scrollClosesPicker({} as EventTarget, content), true);
    assert.equal(scrollClosesPicker(hourList as EventTarget, content), false);
    assert.equal(scrollClosesPicker(content as unknown as EventTarget, content), false);
    assert.equal(scrollClosesPicker(null, content), false);
});

test('wheel, trackpad and touch scrolling close it; a scroll the browser makes on its own does not', () => {
    const dialog = new EventTarget();
    let closes = 0;
    const stop = listenForUserScroll(
        dialog,
        () => node(),
        () => closes++,
    );

    dialog.dispatchEvent(new Event('wheel'));
    dialog.dispatchEvent(new Event('touchmove'));
    assert.equal(closes, 2);

    // A focus or a shrinking list moves content and fires `scroll` with no gesture behind it
    dialog.dispatchEvent(new Event('scroll'));
    assert.equal(closes, 2);

    stop();
    dialog.dispatchEvent(new Event('wheel'));
    assert.equal(closes, 2);
});

test("a gesture on the picker's own content keeps it open", () => {
    const dialog = new EventTarget();
    let closes = 0;
    listenForUserScroll(
        dialog,
        () => node(dialog),
        () => closes++,
    );
    dialog.dispatchEvent(new Event('wheel'));
    assert.equal(closes, 0);
});

test('the hook listens only while the picker is open inside a dialog, and returns focus without scrolling back', () => {
    const hook = read('shared/hooks/use-close-on-scroll.ts');
    assert.match(hook, /if \(!open \|\| !container\) return;/);
    assert.match(hook, /event\.preventDefault\(\);\s*trigger\.current\?\.focus\(\{ preventScroll: true \}\);/);
});

test('the date and time fields both close on a scroll in their dialog and hand focus back quietly', () => {
    for (const file of ['shared/ui/date-input.tsx', 'shared/ui/time-input.tsx']) {
        const src = read(file);
        assert.match(src, /const returnFocus = useCloseOnScroll\(open, container, contentRef, triggerRef, close\);/, file);
        assert.match(src, /<PopoverContent\s+ref=\{contentRef\}\s+container=\{container\}[\s\S]{0,200}?onCloseAutoFocus=\{returnFocus\}/, file);
    }
});
