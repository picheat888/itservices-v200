// Common assets: which labels in use the transfer dialog offers, when a new one is offered, and where the label shows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { commonLabelChoices } from '../../resources/js/modules/asset/lib/common-label.ts';

const row = (label: string, assets_count = 1) => ({ label, assets_count });
const LABELS = [row('Rack 10'), row('Rack 2', 7), row('ห้องประชุม ชั้น 3'), row('Rack 1', 4)];
const names = (query: string, labels = LABELS) => commonLabelChoices(labels, query).matches.map((m) => m.label);

test('with nothing typed every label in use is listed by name, Thai first and numbers in order, and no new one is offered', () => {
    assert.deepEqual(names(''), ['ห้องประชุม ชั้น 3', 'Rack 1', 'Rack 2', 'Rack 10']);
    assert.equal(commonLabelChoices(LABELS, '   ').newLabel, null);
});

test('typing filters the labels and offers the typed text as a new one', () => {
    const { matches, newLabel } = commonLabelChoices(LABELS, 'rack');
    assert.deepEqual(
        matches.map((m) => m.label),
        ['Rack 1', 'Rack 2', 'Rack 10'],
    );
    assert.equal(newLabel, 'rack');
    assert.deepEqual(names('ประชุม 3'), ['ห้องประชุม ชั้น 3']);
});

test('text that differs from a label only in case or spaces gives that label, not a new one', () => {
    for (const typed of ['rack2', 'RACK 2', '  Rack   2 ', 'r a c k 2']) {
        assert.deepEqual(names(typed), ['Rack 2'], typed);
        assert.equal(commonLabelChoices(LABELS, typed).newLabel, null, typed);
    }
});

test('a new label is saved trimmed, with single spaces, and no longer than the server takes', () => {
    assert.equal(commonLabelChoices([], '  Meeting   room  A ').newLabel, 'Meeting room A');
    assert.equal(commonLabelChoices([], 'x'.repeat(250)).newLabel?.length, 200);
});

test('the detail dialog shows an employee code only when an employee holds the asset, never a Common label', () => {
    const drawer = readFileSync(new URL('../../resources/js/modules/asset/components/asset-detail-drawer.tsx', import.meta.url), 'utf8');
    assert.ok(drawer.includes("<KV label={t('asset_employee_id')} value={a.owner_employee_id ? a.owner : null} />"));
});
