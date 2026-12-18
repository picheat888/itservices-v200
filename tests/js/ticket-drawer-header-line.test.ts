// The ticket drawer has a line under its header, as the request drawer does; a status banner sits below that line.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const drawer = readFileSync(join(import.meta.dirname, '../../resources/js/modules/ticket/components/ticket-detail-drawer.tsx'), 'utf8');

/** The class tokens of the first className after `marker`. */
const classesAfter = (marker: string): string[] => {
    const at = drawer.indexOf(marker);
    assert.ok(at >= 0, `marker not found: ${marker}`);
    const match = /className="([^"]+)"/.exec(drawer.slice(at));
    assert.ok(match, `no className after: ${marker}`);
    return match[1].split(/\s+/);
};

test('the body under the header and banners starts with a line, as the request drawer body does', () => {
    const body = classesAfter('body: tabbed main column');
    assert.ok(body.includes('border-t'), body.join(' '));
    assert.ok(body.includes('border-border/60'), body.join(' '));
});

test('each status banner has its line on top, so the line sits right under the header and none doubles up', () => {
    for (const banner of ['{showTake && (', '{showWork && (']) {
        const classes = classesAfter(banner);
        assert.ok(classes.includes('border-t'), `${banner} ${classes.join(' ')}`);
        assert.ok(!classes.includes('border-b'), `${banner} ${classes.join(' ')}`);
        assert.ok(classes.includes('border-border/60'), `${banner} ${classes.join(' ')}`);
    }
});
