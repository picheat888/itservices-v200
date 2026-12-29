// Access member list fills the fixed-height detail dialog: rows per page follow the space, so no gap is left under the pager.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const drawer = readFileSync(join(import.meta.dirname, '../../resources/js/modules/access/components/members-drawer.tsx'), 'utf8');

test('the member table sizes its pages to the space instead of a fixed 7 rows', () => {
    assert.match(drawer, /<DataTable[\s\S]*?fillHeight[\s\S]*?rowHeight=\{49\}/);
    assert.doesNotMatch(drawer, /pageSize=\{7\}/);
});

test('the members section hands the table a definite height and no longer scrolls itself', () => {
    assert.match(
        drawer,
        /\{\/\* Members — fills the rest of the dialog \*\/\}\s*<div className="border-border flex min-h-0 flex-1 flex-col overflow-hidden border-t px-6 py-4">/,
    );
    assert.match(drawer, /<div className="flex min-h-0 flex-1 flex-col">\s*<DataTable/);
});

test('the members heading carries its own last-change line, with the time, beside the header stamps', () => {
    assert.match(drawer, /\{lastChange && \([\s\S]*?t\('access_members_updated'\)\} \{fmt\.dateTime\(lastChange\.at\)\}/);
    assert.match(drawer, /<RecordStamps withTime /);
});

test('searching the add-member picker shows members and the owner, marked and not pickable', () => {
    assert.match(drawer, /takenMatches = normalizeSearch\(addTerm\)\s*\? knownEmployees\.filter/);
    assert.match(drawer, /'access_is_owner' : 'access_is_member'\),\s*disabled: true/);
});

test('someone just added is not offered again while the list reloads', () => {
    assert.match(drawer, /addEmployees\.filter\(\(e\) => !takenIds\.has\(e\.id\)\)\.map\(empOption\)/);
});

test('a member is also found by first and last name typed together, as the server search does', () => {
    assert.match(drawer, /names\.replace\(\/\\s\+\/g, ''\)/);
});
