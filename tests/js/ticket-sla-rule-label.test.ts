// The drawer's Rule row names a case from a request as the request it came from: "คำขออุปกรณ์มือถือ", "Mobile device request".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { requests as enRequests } from '../../resources/js/lang/en/requests.ts';
import { ticket as en } from '../../resources/js/lang/en/ticket.ts';
import { requests as thRequests } from '../../resources/js/lang/th/requests.ts';
import { ticket as th } from '../../resources/js/lang/th/ticket.ts';
import { requestRuleLabel } from '../../resources/js/modules/ticket/lib/sla-rule-label.ts';

const tOf = (dicts: Record<string, string>[]) => (key: string) => dicts.find((d) => key in d)?.[key] ?? key;
const tTh = tOf([th as Record<string, string>, thRequests as Record<string, string>]);
const tEn = tOf([en as Record<string, string>, enRequests as Record<string, string>]);

test('a request type reads as the request, with คำขอ in front', () => {
    assert.equal(requestRuleLabel('mobile', tTh), 'คำขออุปกรณ์มือถือ');
    assert.equal(requestRuleLabel('computer', tTh), 'คำขอคอมพิวเตอร์');
    assert.equal(requestRuleLabel('hardware', tTh), 'คำขอฮาร์ดแวร์ / อุปกรณ์ต่อพ่วง');
    assert.equal(requestRuleLabel('mobile', tEn), 'Mobile device request');
});

test('types whose name already starts with ขอ or คำขอ have their own wording, never "คำขอขอ…"', () => {
    assert.equal(requestRuleLabel('social', tTh), 'คำขอใช้โซเชียลมีเดีย');
    assert.equal(requestRuleLabel('fileshare', tTh), 'คำขอเข้าถึงไฟล์แชร์');
    assert.equal(requestRuleLabel('other', tTh), 'คำขออื่น ๆ');
    assert.equal(requestRuleLabel('other', tEn), 'Other request');
    for (const type of [
        'computer',
        'hardware',
        'mobile',
        'email',
        'social',
        'fileshare',
        'mailgroup',
        'software',
        'recovery',
        'telephone',
        'network',
        'cctv',
        'other',
    ]) {
        assert.doesNotMatch(requestRuleLabel(type, tTh), /^คำขอ(ขอ|คำขอ)/, type);
        assert.doesNotMatch(requestRuleLabel(type, tEn), /request request/i, type);
    }
});

test('an unknown type falls back to the plain "request type" word', () => {
    assert.equal(requestRuleLabel('teleport', tTh), th.ticket_sla_target_request);
});

test('the drawer names the rule through requestRuleLabel', () => {
    const drawer = readFileSync(join(import.meta.dirname, '../../resources/js/modules/ticket/components/ticket-detail-drawer.tsx'), 'utf8');
    assert.match(drawer, /if \(target\.scope === 'request_type' && target\.value\) \{\s*return requestRuleLabel\(target\.value, t\);/);
});
