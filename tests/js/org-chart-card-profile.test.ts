// Org chart cards: one name in the chosen language, and a click (or Enter) opens the person's profile for viewers who may read it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { employee as en } from '../../resources/js/lang/en/employee.ts';
import { employee as th } from '../../resources/js/lang/th/employee.ts';

const root = join(import.meta.dirname, '../../resources/js');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const tab = () => read('modules/employee/components/org-chart/org-chart-tab.tsx');

test('a card shows only the name in the chosen language, plus the other one while a search matched it', () => {
    const src = read('modules/employee/components/org-chart/org-node.tsx');
    assert.match(src, /const name = localName\(d, lang\);/);
    assert.doesNotMatch(src, /otherName/);
    assert.match(src, /\{d\.searchName && <span className="text-muted-foreground ml-2 font-normal">\{d\.searchName\}<\/span>\}/);
    // Only a hit that the shown name and labels cannot explain brings the other name in
    assert.match(
        tab(),
        /searchName:\s+matchSet\?\.has\(n\.id\) && !matchesAllWords\(orgSearchText\(\{ \.\.\.n, name: localName\(n, lang\), name_th: null \}\), q\)\s+\? otherName\(n, lang\)\s+: null,/,
    );
});

test('the page hands the profile opener only to viewers of the employee list', () => {
    const src = read('modules/employee/pages/index.tsx');
    assert.match(src, /const canViewDirectory = can\('employees\.view'\);/);
    assert.match(src, /<OrgChartTab onOpenProfile=\{canViewDirectory \? openFromChart : undefined\} \/>/);
});

test('a second card picked before the profile shows swaps it in place instead of stacking Back steps', () => {
    assert.match(
        read('modules/employee/pages/index.tsx'),
        /const openFromChart = \(id: number\) => \(openId != null \? swapView\(id\) : setView\(id\)\);/,
    );
    // A held-down Enter opens once
    assert.match(tab(), /e\.key === 'Enter' && !e\.repeat && canOpenProfile/);
});

test('a click or Enter on a card opens its profile through handlers that stay the same across page renders', () => {
    const src = tab();
    assert.match(src, /openProfileFrom\(cardOf\(e\.target\), Number\(node\.id\)\)/);
    assert.match(src, /card\.classList\.contains\('react-flow__node'\) && card\.dataset\.id\) \{\s*openProfileFrom\(card, /);
    assert.match(src, /useLayoutEffect\(\(\) => \{\s*openProfileRef\.current = onOpenProfile;\s*\}\);/);
    assert.match(src, /openProfileRef\.current\?\.\(id\);\s*\}, \[\]\);/);
    assert.match(src, /t\(canOpenProfile \? 'org_subtitle_profile' : 'org_subtitle'\)/);
});

test('the profile is read ahead on hover, press and focus, with the shared retry rule', () => {
    const src = tab();
    assert.match(src, /onNodeMouseEnter=\{canOpenProfile \? onNodeMouseEnter : undefined\}/);
    assert.match(src, /onPointerDownCapture=\{canOpenProfile \? onCanvasPointerDownCapture : undefined\}/);
    assert.match(src, /onFocusCapture=\{canOpenProfile \? onCanvasFocusCapture : undefined\}/);
    const hook = read('modules/employee/hooks/use-employees.ts');
    const prefetch = hook.slice(hook.indexOf('export function usePrefetchEmployee'), hook.indexOf('/** Assets the employee'));
    assert.match(prefetch, /queryKey: \['employee', id\]/);
    assert.doesNotMatch(prefetch, /retry:/);
});

test('a data refresh keeps the view; only a fold or a direction change moves the camera', () => {
    assert.match(tab(), /\}, \[layoutDir, collapsed, fitChart, rf\]\);/);
    assert.doesNotMatch(tab(), /visibleIds\.size, runFit/);
});

test('closing the profile puts focus back on the card that opened it', () => {
    const src = tab();
    assert.match(src, /if \(card\) \{\s*rememberMenuTrigger\(card\);\s*markMenuItemPicked\(\);\s*\}\s*openProfileRef\.current\?\.\(id\);/);
    // The profile dialog is the shared DialogContent, which claims the remembered card on open
    assert.match(read('modules/employee/components/employee-view-drawer.tsx'), /import \{[^}]*\bDialogContent\b[^}]*\} from '@\/shared\/ui\/dialog'/);
    assert.match(read('shared/ui/dialog.tsx'), /useMenuReturnFocus\(onOpenAutoFocus, onCloseAutoFocus\)/);
});

test('the hints read in both languages and use the branch words of the chart buttons', () => {
    for (const key of ['org_subtitle_profile', 'org_node_a11y_profile'] as const) {
        assert.ok(th[key], `th ${key}`);
        assert.ok(en[key], `en ${key}`);
    }
    assert.match(th.org_subtitle_profile, /คลิกการ์ดเพื่อดูโปรไฟล์ คลิกตัวเลขลูกน้องเพื่อยุบหรือขยายสาย$/);
    assert.match(en.org_subtitle_profile, /view the profile, or click the report count to collapse or expand a branch\.$/);
    for (const text of [th.org_subtitle, th.org_subtitle_profile]) assert.doesNotMatch(text, /กิ่ง|ทั่วทั้ง/);
    for (const text of [en.org_subtitle, en.org_subtitle_profile]) assert.doesNotMatch(text, /fold/);
});
