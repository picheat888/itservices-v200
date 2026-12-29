// Every picker uses the shared Select, SearchableSelect or DropdownMenu, never the browser's own select.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '../../resources/js');

test('no screen draws a native select', () => {
    const files = globSync('**/*.tsx', { cwd: root });
    assert.ok(files.length > 100);
    assert.deepEqual(
        files.filter((file) => /<select\b/.test(readFileSync(join(root, file), 'utf8'))),
        [],
    );
});

test('picking an email variable keeps the cursor in the body', () => {
    const page = readFileSync(join(root, 'modules/email-templates/pages/index.tsx'), 'utf8');
    assert.match(page, /onCloseAutoFocus=\{focusBodyAfterInsert\}/);
});
