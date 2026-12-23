// The stock level bar draws its Min and Max lines over the fill, so a bar that passes them never hides them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const bar = readFileSync(new URL('../../resources/js/modules/stock/components/stock-level-bar.tsx', import.meta.url), 'utf8');

test('the Min and Max lines come after the fill', () => {
    const fill = bar.indexOf('width: `${curPct}%`');
    const lines = [...bar.matchAll(/className="([^"]*-inset-y-0\.5[^"]*)"/g)];
    assert.equal(lines.length, 2);
    for (const line of lines) {
        assert.ok(fill > 0 && line.index > fill, 'drawn after the fill');
    }
});
