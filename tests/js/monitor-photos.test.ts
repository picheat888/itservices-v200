// Monitor TV photos: fetched once per photo with the TV's token header, shown in the person's circle, initials until then.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '../../resources/js/modules/monitor', rel), 'utf8');

test('the board says whether each person has a photo, by fingerprint', () => {
    assert.match(
        read('types.ts'),
        /export interface MonitorPerson \{\s*id: number;\s*name: string;\s*initials: string;\s*(?:\/\*\*[^*]*\*\/\s*)?photo: string \| null;\s*\}/,
    );
});

test('a photo is fetched as a blob with the TV token in the header, never in the link', () => {
    const api = read('api/monitorApi.ts');
    assert.match(
        api,
        /photo: \(id: number, version: string, token: string\) =>\s*tv\s*\.get<Blob>\(`\/monitor\/people\/\$\{id\}\/photo`, \{\s*params: \{ v: version \},\s*headers: \{ \[MONITOR_TOKEN_HEADER\]: token \},\s*responseType: 'blob',\s*\}\)/,
    );
});

test("a changed photo gets its own link, so the browser's 5-minute cache never hands back the old picture", () => {
    const hooks = read('hooks/use-monitor.ts');
    const hook = hooks.slice(hooks.indexOf('export function useMonitorPhoto'));
    assert.match(hook, /monitorApi\.photo\(person\.id, person\.photo as string, token as string\)/);
    assert.match(read('api/monitorApi.ts'), /params: \{ v: version \}/);
});

test('each photo is fetched once per fingerprint and kept, and a failure stays on initials', () => {
    const hooks = read('hooks/use-monitor.ts');
    const hook = hooks.slice(hooks.indexOf('export function useMonitorPhoto'));
    assert.match(hook, /queryKey: \['monitor', 'photo', person\.id, person\.photo\]/);
    assert.match(hook, /URL\.createObjectURL\(await monitorApi\.photo\(person\.id, person\.photo as string, token as string\)\)/);
    assert.match(hook, /enabled: person\.photo !== null && token !== null/);
    assert.match(hook, /staleTime: Infinity/);
    assert.match(hook, /gcTime: Infinity/);
    assert.match(hook, /retry: false/);
    assert.match(hook, /refetchOnMount: false/);
});

test("the person's circle shows the photo once loaded and the initials until then", () => {
    const avatar = read('components/monitor-avatar.tsx');
    assert.match(avatar, /const photo = useMonitorPhoto\(person\);/);
    assert.match(avatar, /\{photo \? <img src=\{photo\} alt="" className="size-full object-cover" \/> : person\.initials\}/);
    assert.match(avatar, /overflow-hidden/);
});
