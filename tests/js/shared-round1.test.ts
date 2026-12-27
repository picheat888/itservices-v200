// Shared round 1 (UI-5 UI-6 UI-11 + DataTable and UI store): pre-paint dark mode, touch tap areas, layer rule.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '../../resources');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

function filesUnder(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? filesUnder(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
}

// Runs the Blade shell's inline theme script against a fake localStorage and <html>
function runThemeScript(saved: string | null): string[] {
    const blade = read('views/app.blade.php');
    const script = blade.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const classes: string[] = [];
    const document = { documentElement: { classList: { add: (name: string) => classes.push(name) } } };
    const localStorage = { getItem: () => saved };
    new Function('document', 'localStorage', script)(document, localStorage);
    return classes;
}

// Class names in one string literal, so "relative" and "touch-hit" can be checked together
const classList = (literal: string) => literal.slice(1, -1).split(/\s+/);

test('the shell puts the saved dark mode on <html> before the bundle loads', () => {
    assert.deepEqual(runThemeScript(JSON.stringify({ state: { dark: true } })), ['dark']);
    assert.deepEqual(runThemeScript(JSON.stringify({ state: { dark: false } })), []);
    assert.deepEqual(runThemeScript(null), []);
    assert.deepEqual(runThemeScript('not json'), []);

    const blade = read('views/app.blade.php');
    assert.ok(blade.indexOf('itservices-ui') < blade.indexOf('@vite('), 'theme script runs before the bundle');
});

test('touch-hit gives a 40px tap area on touch screens only', () => {
    const utility = read('css/app.css').match(/@utility touch-hit \{[\s\S]*?\n\}/)?.[0] ?? '';
    assert.match(utility, /@media \(pointer: coarse\)/);
    assert.match(utility, /width: max\(100%, 40px\)/);
    assert.match(utility, /height: max\(100%, 40px\)/);
    assert.doesNotMatch(utility, /position: relative/, 'each button sets its own position');
});

test('small shared controls and every row menu use touch-hit', () => {
    const count = (rel: string) => read(rel).match(/touch-hit/g)?.length ?? 0;
    assert.equal(count('js/shared/components/data-table.tsx'), 1, 'rows per page');
    assert.equal(count('js/shared/components/pager.tsx'), 1, 'prev and next share one class list');
    assert.equal(count('js/shared/components/filter-popover.tsx'), 1, 'clear all');
    assert.equal(count('js/shared/ui/switch.tsx'), 1);

    let rowMenus = 0;
    for (const file of filesUnder(join(root, 'js/modules'))) {
        const source = readFileSync(file, 'utf8');
        for (const button of source.match(/<button[^>]*>\s*<MoreVertical/g) ?? []) {
            assert.match(button, /touch-hit/, file);
            rowMenus++;
        }
    }
    assert.equal(rowMenus, 7);
});

test('every touch-hit button is positioned, so the tap area sits on it', () => {
    let literals = 0;
    for (const file of filesUnder(join(root, 'js'))) {
        for (const literal of readFileSync(file, 'utf8').match(/['"`][^'"`]*touch-hit[^'"`]*['"`]/g) ?? []) {
            const classes = classList(literal);
            if (!classes.includes('touch-hit')) continue;
            assert.ok(classes.includes('relative'), `${file}: ${literal}`);
            literals++;
        }
    }
    assert.equal(literals, 11);
});

test('the page buttons are drawn in one place, the shared Pager', () => {
    const drawn = filesUnder(join(root, 'js')).filter((file) => /t\('page_(prev|next)'\)/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(
        drawn.map((file) => file.replaceAll('\\', '/').split('/').pop()),
        ['pager.tsx'],
    );
    for (const file of [
        'js/shared/components/data-table.tsx',
        'js/modules/asset/pages/index.tsx',
        'js/modules/contract/components/contract-form-drawer.tsx',
        'js/modules/employee/components/resign-modal.tsx',
        'js/modules/permission/components/group-pane.tsx',
        'js/modules/report/components/chart-parts.tsx',
    ]) {
        assert.match(read(file), /<Pager\b/, file);
    }
});

test('shared and stores do not import from modules or app', () => {
    for (const dir of ['js/shared', 'js/stores']) {
        for (const file of filesUnder(join(root, dir))) {
            assert.doesNotMatch(readFileSync(file, 'utf8'), /from '@\/(modules|app)(\/|')/, file);
        }
    }
});

test('the table empty state counts pinned rows and the page never drops below 1', () => {
    const table = read('js/shared/components/data-table.tsx');
    assert.match(table, /!loading && drawnRows\.length === 0/);
    assert.match(table, /const safePage = Math\.max\(1,/);
});

test('a filter panel inside a dialog opens in that dialog, fits the room below and Escape closes only the panel', () => {
    const popover = read('js/shared/components/filter-popover.tsx');
    assert.match(popover, /const dialog = trigger\.closest<HTMLElement>\('\[role="dialog"\]'\);/);
    assert.match(popover, /host \?\? document\.body,/);
    assert.match(popover, /'flex flex-col',\s*host \? 'absolute z-50' : 'fixed z-\[9999\]'/);
    assert.doesNotMatch(popover, /position: host|zIndex/, 'placement classes, not inline style');
    // In a dialog: opens upward when below is cramped and above is roomier, capped to the side it opens on
    assert.match(popover, /const up = below < MIN_PANEL && above > below;/);
    assert.match(popover, /bottom: up \? box\.bottom - r\.top \+ 4 : undefined/);
    assert.match(popover, /maxHeight: up \? above : below/);
    // On a page: the page rule (tests/js/panel-placement.test.ts)
    assert.match(popover, /if \(!dialog\) \{\s*const panel = panelRef\.current;\s*setPos\(\{ left, \.\.\.pagePanelSpot\(/);
    // Grows after opening (late options): measured again
    assert.match(popover, /new ResizeObserver\(measure\)/);
    assert.match(popover, /scrolls && 'min-h-0 overflow-y-auto'/);
    // Measured from the content, so a panel that already scrolls still counts as tall on the next open
    assert.match(popover, /part === body \? part\.scrollHeight : \(part as HTMLElement\)\.offsetHeight/);
    assert.match(popover, /el !== panel && /);
    assert.match(popover, /if \(!open \|\| !host\) return;[\s\S]*?window\.addEventListener\('keydown', onKey, true\)/);
    assert.match(popover, /panelRef\.current\?\.contains\(target\) \|\| pressedInside\.current/);
});

test('settings pickers use the shared SearchableSelect; SLA repair targets are tick rows with no pickers', () => {
    assert.ok(!filesUnder(join(root, 'js')).some((file) => file.endsWith('search-select.tsx')), 'the old SearchSelect is gone');
    const sla = read('js/modules/settings/components/tickets-sla-tab.tsx');
    const repair = read('js/modules/settings/components/sla-repair-targets.tsx');
    assert.ok(!sla.includes('<SearchableSelect') && !repair.includes('<SearchableSelect'));
    assert.match(repair, /<Checkbox id=\{`\$\{id\}-on`\}/);
    const settings = read('js/modules/settings/pages/index.tsx');
    assert.equal(settings.match(/<SearchableSelect/g)?.length, 2);
    // Built once at module level, not on every render
    assert.match(settings, /^const COUNTRY_CHOICES = countryOptions\.map/m);
    assert.match(settings, /options=\{COUNTRY_CHOICES\}/);
    assert.match(settings, /options=\{CURRENCY_CHOICES\}/);
    assert.match(read('js/shared/components/searchable-select.tsx'), /aria-label=\{ariaLabel\}/);
});

test('the UI store checks a saved copy before laying it over the defaults', () => {
    assert.match(read('js/stores/ui.ts'), /merge: \(persisted, current\) => \(\{ \.\.\.current, \.\.\.restoreUiPrefs\(persisted, current\) \}\)/);
});
