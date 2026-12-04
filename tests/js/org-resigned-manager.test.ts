// A resigned manager who still has people under them shows in the org charts with the red "Resigned" badge and a grey picture.
// The picture goes grey without fading, so the white initials keep their contrast (5.5:1 and up).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { common as enCommon } from '../../resources/js/lang/en/common.ts';
import { common as thCommon } from '../../resources/js/lang/th/common.ts';

const root = join(import.meta.dirname, '../../resources/js');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const badge = /\{\w+\.resigned && \(\s*<StatusBadge tone="red" className="[^"]*shrink-0[^"]*">\s*\{t\('resigned'\)\}\s*<\/StatusBadge>\s*\)\}/;

test('both node types carry the resigned flag', () => {
    const types = read('shared/types/index.ts');
    for (const name of ['OrgChartNode', 'MyOrgNode']) {
        const block = types.slice(types.indexOf(`export interface ${name} {`), types.indexOf('}', types.indexOf(`export interface ${name} {`)));
        assert.match(block, /resigned: boolean;/, name);
    }
    assert.match(read('modules/employee/components/org-pane.tsx'), /'photo_url' \| 'manager_id' \| 'resigned'/);
});

test('the org pane marks a resigned person on their card and on the focused card, with a grey picture', () => {
    const pane = read('modules/employee/components/org-pane.tsx');
    assert.equal(pane.match(new RegExp(badge.source, 'g'))?.length, 2);
    assert.match(pane, /node\.resigned && 'grayscale'/);
    assert.doesNotMatch(pane, /resigned && '[^']*opacity/);
});

test('the full org chart card marks a resigned person the same way', () => {
    const card = read('modules/employee/components/org-chart/org-node.tsx');
    assert.match(card, badge);
    assert.match(card, /d\.resigned && 'grayscale'/);
    assert.doesNotMatch(card, /resigned && '[^']*opacity/);
});

test('on the full chart every name row keeps clear of a four-letter department chip, so a cut name still shows its ellipsis', () => {
    const card = read('modules/employee/components/org-chart/org-node.tsx');
    assert.match(card, /<div className="flex min-w-0 items-center gap-1\.5 pr-12">/);
    assert.doesNotMatch(card, /resigned \? 'pr-12' : 'pr-9'/);
});

test('the badge reuses the existing word', () => {
    assert.equal(thCommon.resigned, 'ลาออก');
    assert.equal(enCommon.resigned, 'Resigned');
});

test('a resigned person with no team still wears the badge on the focused card in the employee view', () => {
    const pane = read('modules/employee/components/org-pane.tsx');
    assert.match(
        pane,
        /rootFocus: \{ id: number; name: string; nameTh\?: string \| null; title\?: string \| null; deptCode\?: string \| null; resigned\?: boolean \}/,
    );
    assert.match(pane, /resigned: rootFocus\.resigned \?\? false,/);
    assert.match(
        read('modules/employee/components/employee-view-drawer.tsx'),
        /const resigned = emp\.status === 'resigned';[\s\S]*rootFocus=\{\{[^}]*\bresigned,?\s*\}\}/,
    );
});
