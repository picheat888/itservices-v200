// One step Back at a time: history moves land later, so a double press on Close would otherwise step back twice and leave the page.

let pending = false;

/** Runs `go` (a step back in history) unless an earlier one has not landed yet; a step that never lands stops blocking after a second. */
export function stepBackOnce(go: () => void, target: EventTarget = window): void {
    if (pending) return;
    pending = true;
    const landed = () => {
        pending = false;
        clearTimeout(timer);
        target.removeEventListener('popstate', landed, true);
    };
    const timer = setTimeout(landed, 1000);
    target.addEventListener('popstate', landed, true);
    go();
}
