// Every print button in the stock module reads "Print" and opens its PDF in a new tab.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const stock = join(dirname(fileURLToPath(import.meta.url)), '../../resources/js/modules/stock');
const files = readdirSync(stock, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'));

test('all 11 print links use the one word and open a new tab', () => {
    let links = 0;
    for (const file of files) {
        const source = readFileSync(join(stock, file), 'utf8');
        for (const link of source.match(/<a\b(?:(?!<\/a>)[\s\S])*<Printer(?:(?!<\/a>)[\s\S])*<\/a>/g) ?? []) {
            assert.match(link, /t\('stock_print'\)/, file);
            assert.match(link, /target="_blank"/, file);
            links++;
        }
    }
    assert.equal(links, 11);
});
