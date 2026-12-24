// Opening Permissions or Settings and leaving at once must not ask to discard: edits count from the values the form has taken.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules', rel), 'utf8');

test('a role draft is compared with the seed it was given, which moves with it', () => {
    const page = read('permission/pages/index.tsx');
    assert.match(page, /if \(!seed\.has\(p\)\) keys\.add\(p\);/);
    assert.match(page, /\}, \[draft, seed\]\);/);
    assert.equal(page.match(/moveSeed\(keys, stored\.version\);\s*setDraft\(/g)?.length, 3);
    assert.equal(page.match(/seedKeys\.current = /g)?.length, 1);
});

test('the Settings page compares with the values its form has taken, not with what just loaded', () => {
    const page = read('settings/pages/index.tsx');
    assert.match(page, /const companyDirty = !!loaded && differs\(form, loaded, COMPANY_KEYS\);/);
    assert.match(page, /const brandingFormDirty = !!loaded && differs\(form, loaded, BRANDING_KEYS\);/);
    assert.doesNotMatch(page, /form\.brand_name !== data\.brand_name/);
});
