// Repair targets on the Ticket & SLA tab: fixed case type × technician rows, ticked rows saved, new ticks start at Medium.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { settings as en } from '../../resources/js/lang/en/settings.ts';
import { settings as th } from '../../resources/js/lang/th/settings.ts';
import {
    cellsFrom,
    rebaseCells,
    repairChanges,
    repairFieldId,
    repairPairs,
    repairPayload,
    setCell,
    tickCell,
    tickedCount,
    untickCell,
} from '../../resources/js/modules/settings/lib/sla-repair-pairs.ts';

const CATEGORIES = ['hardware', 'software', 'network', 'cctv', 'telephone', 'other'] as const;
const PAIRS = repairPairs(CATEGORIES);
const MEDIUM = { resolve: 24, clock: 'business' as const };
const hardwareIn = PAIRS[0];
const cctvOut = PAIRS.find((p) => p.category === 'cctv' && p.work_class === 'repair_vendor')!;
const softwareIn = PAIRS.find((p) => p.category === 'software' && p.work_class === 'repair_internal')!;

const STORED = [
    { category: 'hardware', work_class: 'repair_internal', resolve: 8, clock: 'business', enabled: true },
    { category: 'cctv', work_class: 'repair_vendor', resolve: 120, clock: 'calendar', enabled: true },
    { category: 'network', work_class: 'repair_internal', resolve: 40, clock: 'business', enabled: false },
] as const;

test('every case type shows once under each technician, in-house first', () => {
    assert.equal(PAIRS.length, 12);
    assert.deepEqual(
        PAIRS.slice(0, 6).map((p) => p.work_class),
        Array(6).fill('repair_internal'),
    );
    assert.deepEqual(
        PAIRS.slice(6).map((p) => p.category),
        [...CATEGORIES],
    );
    assert.equal(repairFieldId(cctvOut), 'sla-rep-cctv-repair_vendor');
});

test('stored rows load ticked, and a switched-off row loads unticked', () => {
    const cells = cellsFrom([...STORED]);
    assert.equal(tickedCount(cells, PAIRS), 2);
    assert.deepEqual(repairPayload(cells, PAIRS), [
        { category: 'hardware', work_class: 'repair_internal', resolve: 8, clock: 'business', enabled: true },
        { category: 'cctv', work_class: 'repair_vendor', resolve: 120, clock: 'calendar', enabled: true },
    ]);
});

test('a new tick starts at the Medium target, an old one gets its saved target back', () => {
    const opening = cellsFrom([...STORED]);
    const ticked = tickCell(opening, opening, softwareIn, MEDIUM);
    assert.deepEqual(ticked['software:repair_internal'], { resolve: 24, clock: 'business', enabled: true });
    // Switched off in storage: treated as new, so Medium
    const network = tickCell(opening, opening, { category: 'network', work_class: 'repair_internal' }, MEDIUM);
    assert.equal(network['network:repair_internal'].resolve, 24);
    // Unticked by mistake and ticked again
    const back = tickCell(untickCell(opening, opening, cctvOut), opening, cctvOut, MEDIUM);
    assert.deepEqual(back['cctv:repair_vendor'], { resolve: 120, clock: 'calendar', enabled: true });
});

test('unticking leaves the pair out of the save, so the server deletes it', () => {
    const opening = cellsFrom([...STORED]);
    const cells = untickCell(opening, opening, hardwareIn);
    assert.deepEqual(
        repairPayload(cells, PAIRS).map((r) => r.category),
        ['cctv'],
    );
});

test('ticking a pair on and off again leaves the cells as they opened, so fresh server values still come in', () => {
    const opening = cellsFrom([...STORED]);
    const network = { category: 'network', work_class: 'repair_internal' } as const;
    for (const pair of [softwareIn, network]) {
        const back = untickCell(tickCell(opening, opening, pair, MEDIUM), opening, pair);
        assert.equal(JSON.stringify(back), JSON.stringify(opening), pair.category);
    }
    assert.equal(untickCell(opening, opening, softwareIn), opening);
});

test('changes count per pair, and an unticked pair hides its numbers', () => {
    const opening = cellsFrom([...STORED]);
    assert.equal(repairChanges(opening, opening, PAIRS), 0);
    const edited = setCell(opening, hardwareIn, { resolve: 16 });
    assert.equal(repairChanges(edited, opening, PAIRS), 1);
    const unticked = untickCell(edited, opening, hardwareIn);
    assert.equal(repairChanges(unticked, opening, PAIRS), 1);
    // Ticked again: its saved target comes back, so nothing changed
    assert.equal(repairChanges(tickCell(unticked, opening, hardwareIn, MEDIUM), opening, PAIRS), 0);
    // An unticked pair can't be edited
    assert.equal(setCell(opening, softwareIn, { resolve: 5 }), opening);
});

test("a refresh rebases per pair, so another admin's new pair is kept while a pair is ticked here", () => {
    const opening = cellsFrom([...STORED]);
    const ticked = tickCell(opening, opening, softwareIn, MEDIUM);
    const fresh = cellsFrom([...STORED, { category: 'hardware', work_class: 'repair_vendor', resolve: 16, clock: 'business', enabled: true }]);
    const rebased = rebaseCells(opening, ticked, fresh);
    assert.equal(repairChanges(rebased, fresh, PAIRS), 1);
    const back = untickCell(rebased, fresh, softwareIn);
    assert.equal(repairChanges(back, fresh, PAIRS), 0);
    assert.deepEqual(
        repairPayload(back, PAIRS).map((r) => `${r.category}:${r.work_class}`),
        ['hardware:repair_internal', 'hardware:repair_vendor', 'cctv:repair_vendor'],
    );
});

test('a pair edited here keeps its value through a refresh, and an untouched pair the server removed goes', () => {
    const opening = cellsFrom([...STORED]);
    const edited = setCell(opening, hardwareIn, { resolve: 12 });
    const rebased = rebaseCells(opening, edited, cellsFrom([{ ...STORED[0], resolve: 6 }]));
    assert.equal(rebased['hardware:repair_internal'].resolve, 12);
    assert.equal(rebased['cctv:repair_vendor'], undefined);
    assert.equal(rebased['network:repair_internal'], undefined);
});

test('a pair unticked here reads as off like a missing one, so a later tick by another admin comes in', () => {
    const opening = cellsFrom([...STORED]);
    const unticked = untickCell(opening, opening, cctvOut);
    const deleted = cellsFrom(STORED.filter((row) => row.category !== 'cctv'));
    const afterDelete = rebaseCells(opening, unticked, deleted);
    assert.equal(repairChanges(afterDelete, deleted, PAIRS), 0);
    const retick = cellsFrom([
        ...STORED.filter((row) => row.category !== 'cctv'),
        { category: 'cctv', work_class: 'repair_vendor', resolve: 16, clock: 'business', enabled: true },
    ]);
    const afterRetick = rebaseCells(deleted, afterDelete, retick);
    assert.equal(repairChanges(afterRetick, retick, PAIRS), 0);
    assert.deepEqual(afterRetick['cctv:repair_vendor'], { resolve: 16, clock: 'business', enabled: true });
});

test('the tab rebases repair cells per pair, and the summary reads None with no pair ticked', () => {
    const tab = readFileSync(new URL('../../resources/js/modules/settings/components/tickets-sla-tab.tsx', import.meta.url), 'utf8');
    assert.match(tab, /draft: rebaseTargets\(base\.draft, prev\.draft, fresh\.draft\),/);
    assert.match(tab, /reqTargets: rebaseRequestRows\(base\.reqTargets, prev\.reqTargets, fresh\.reqTargets\),/);
    assert.match(tab, /workTargets: rebaseCells\(base\.workTargets, prev\.workTargets, fresh\.workTargets\),/);
    assert.match(tab, /useFormRebase\(\{ fresh, base, setBase, setForm: setSlaRebased \}\)/);
    assert.match(tab, /repairCount > 0 \? fill\(t\('set_sla_sum_repair_n'\), \{ n: repairCount \}\) : t\('set_sla_sum_repair_none'\)/);
    assert.equal(en.set_sla_sum_repair_none, 'None');
    assert.equal(th.set_sla_sum_repair_none, 'ยังไม่ตั้ง');
});

test('the repair and request tables share their columns, and the old add, remove and picker words are gone', () => {
    const tab = readFileSync(new URL('../../resources/js/modules/settings/components/tickets-sla-tab.tsx', import.meta.url), 'utf8');
    const table = readFileSync(new URL('../../resources/js/modules/settings/components/sla-repair-targets.tsx', import.meta.url), 'utf8');
    assert.match(table, /className=\{cn\(ROW, HEAD_ROW, TYPE_COLS\)\}/);
    assert.match(tab, /className=\{cn\(ROW, HEAD_ROW, TYPE_COLS\)\}/);
    assert.ok(!/REQ_COLS|REP_COLS/.test(tab));
    for (const key of ['set_sla_work_add', 'set_sla_work_remove', 'set_sla_pair_taken', 'set_sla_col_work_class', 'set_empty_sla_repair_targets']) {
        assert.ok(!(key in en) && !(key in th), key);
    }
    // Screen readers count three columns on every row: the technician heading and an unticked name span all three
    assert.match(table, /<span role="cell" aria-colspan=\{3\}/);
    assert.match(table, /role="rowheader" aria-colspan=\{on \? undefined : 3\}/);
    assert.match(en.set_sla_work_desc, /ticked/);
    assert.match(th.set_sla_work_desc, /ติ๊ก/);
});
