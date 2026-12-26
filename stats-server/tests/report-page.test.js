import assert from 'node:assert/strict';
import test from 'node:test';
import { PAGES } from '../src/classify.js';
import { PAGE_NAMES, renderReport } from '../tools/report-page.js';
import { createSampleRows } from '../tools/sample-rows.js';

const NOW = new Date('2027-03-30T10:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

function row(values) {
  return {
    day: '2027-03-30', page: 'pong', visitor_group: 'active', source: 'instagram', country: 'CZ', device: 'mobile',
    opens: 4, visits: 3, plays: 2, last_at: NOW.getTime() - HOUR_MS, ...values,
  };
}
const render = (rows, options = {}) => renderReport(rows, { now: NOW, downloadedAt: NOW, ...options });

test('přehled ukazuje česky pojmenované stránky, zdroje, země a zařízení', () => {
  const html = render([row(), row({ page: 'hub', source: 'direct', country: 'XX', device: 'desktop' })]);

  for (const name of ['6&amp;2 Pong', 'Úvodní stránka', 'Instagram', 'Přímo (adresa, záložka, zpráva)', 'Česko', 'neznámá země', 'Mobil', 'Počítač']) {
    assert.ok(html.includes(`<span class="name">${name}</span>`), `chybí ${name}`);
  }
});

test('každá stránka, kterou server přijímá, má v přehledu české jméno', () => {
  assert.deepEqual(Object.keys(PAGE_NAMES).sort(), [...PAGES].sort());
});

test('u hry je podíl otevření, která skončila hraním', () => {
  assert.match(render([row({ opens: 4, plays: 1 })]), /25 %/);
});

test('hraní bez otevření ve stejném období je sto procent, ne nesmysl', () => {
  const html = render([row({ opens: 0, visits: 0, plays: 1 })]);

  assert.match(html, /100 %/);
  assert.equal(/NaN|Infinity/.test(html), false);
});

test('poslední záznam se ukáže s přesností na hodinu', () => {
  const html = render([row({ last_at: Date.parse('2027-03-30T08:00:00Z') })]);

  assert.match(html, /Poslední záznam 30\. 3\. 2027 po 10\. hodině/);
});

test('nová stránka bez českého jména se ukáže pod svým označením', () => {
  assert.match(render([row({ page: 'bedna' })]), /bedna/);
});

test('zemí se ukáže nejvýš osm, zbytek se sečte do ostatních', () => {
  const countries = ['CZ', 'SK', 'DE', 'AT', 'PL', 'FR', 'IT', 'ES', 'PT'];
  const html = render(countries.map(country => row({ country, visits: 1 })));

  assert.ok(html.includes('Itálie'));
  assert.equal(html.includes('Portugalsko'), false);
  assert.match(html, /ostatní<\/span>.*?<span class="value">2</s);
});

test('hodnoty z databáze se do stránky vkládají jako text, ne jako HTML', () => {
  const html = render([row({ page: '<img src=x>' })]);

  assert.equal(html.includes('<img src=x>'), false);
  assert.ok(html.includes('&lt;img src=x&gt;'));
});

test('varování se ukáže, když dva dny nepřišel záznam, a po čerstvém záznamu ne', () => {
  assert.equal(render([row()]).includes('class="notice warning"'), false);
  assert.match(render([row({ last_at: NOW.getTime() - 49 * HOUR_MS })]), /class="notice warning".*Měření možná neběží/s);
});

test('prázdná databáze má místo grafů vysvětlení a varování', () => {
  const html = render([]);

  assert.match(html, /Zatím nepřišel žádný záznam/);
  assert.equal(html.includes('<svg'), false);
});

test('starší stažená čísla mají datum stažení a radu, co udělat', () => {
  const html = render([row()], { downloadedAt: new Date('2027-03-28T08:05:00Z'), isStale: true });

  assert.match(html, /tahle jsou z 28\. 3\. 2027 10:05\..*Přihlásit ke Cloudflare\.bat/);
});

test('ukázka a místní databáze jsou zřetelně označené, ostrá čísla ne', () => {
  assert.match(render(createSampleRows(NOW), { isSample: true }), /class="notice">Ukázka\. Všechno .* smyšlené/);
  assert.match(render([row()], { isLocal: true }), /class="notice">Čísla z místní zkušební databáze/);
  assert.equal(render([row()]).includes('class="notice"'), false);
});

test('stránka nic nenačítá z internetu', () => {
  const html = render(createSampleRows(NOW));

  assert.equal(/(src|href)="(?!https:\/\/dash\.cloudflare\.com)[^#]/.test(html), false);
  assert.equal(/@import|url\(/.test(html), false);
});
