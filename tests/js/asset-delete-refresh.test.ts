// Deleting an asset from its open drawer: the refresh leaves the deleted asset's own read alone, so the drawer closes without a "not found" flash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../../resources/js', path), 'utf8');
const hooks = read('modules/asset/hooks/use-assets.ts');
const drawer = read('modules/asset/components/asset-detail-drawer.tsx');

test('a delete refreshes every asset read except the deleted one, which its open drawer would read as "not found"', () => {
    assert.match(hooks, /remove: useMutation\(\{[\s\S]*?onSuccess: \(_, id\) => \{\s*dropNew\('assets', id\);\s*return refresh\(id\);\s*\},/);
    assert.match(
        hooks,
        /qc\.invalidateQueries\(\{ queryKey: \['asset'\], predicate: \(query\) => goneId === undefined \|\| query\.queryKey\[1\] !== goneId \}\)/,
    );
    // Every other change still refreshes the open drawer's asset
    assert.match(hooks, /const invalidate = \(\) => refresh\(\);/);
});

test('the drawer still waits for the refresh before it closes, so the deleted row is gone as the confirm closes', () => {
    assert.match(drawer, /await remove\.mutateAsync\(target\.id\);\s*onClose\(\);/);
});
