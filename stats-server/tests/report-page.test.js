import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { renderReport } from '../tools/report-page.js';
import { createSampleRows } from '../tools/sample-rows.js';
import { createCountRow } from './count-row.js';

const NOW = new Date('2027-03-30T10:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

const row = values => createCountRow({ last_at: NOW.getTime() - HOUR_MS, opens: 4, visits: 3, plays: 2, ...values });
const render = (rows, options = {}) => renderReport(rows, { now: NOW, downloadedAt: NOW, ...options });

test('poslední záznam se ukáže s přesností na hodinu', () => {
  const html = render([row({ last_at: Date.parse('2027-03-30T08:00:00Z') })]);

  assert.match(html, /Poslední záznam 30\. 3\. 2027 po 10\. hodině/);
});

test('varování se ukáže, když dva dny nepřišel záznam, a po čerstvém záznamu ne', () => {
  assert.equal(render([row()]).includes('class="notice warning"'), false);
  assert.match(render([row({ last_at: NOW.getTime() - 49 * HOUR_MS })]), /class="notice warning".*Měření možná neběží/s);
});

test('prázdná databáze má místo grafů vysvětlení a varování', () => {
  const html = render([]);

  assert.match(html, /Zatím nepřišel žádný záznam/);
  assert.equal(html.includes('id="range-preset"'), false);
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

test('data ve stránce jsou celá a žádná hodnota z databáze je nemůže ukončit', () => {
  const rows = [row({ page: '</script><img src=x>' }), row({ day: '2027-01-01' })];
  const html = render(rows);

  assert.equal(html.includes('<img src=x>'), false);
  const [, json] = html.match(/id="report-data">(.*?)<\/script>/s);
  assert.deepEqual(JSON.parse(json), { today: '2027-03-30', rows });
});

test('skript stránky je po spojení modulů platný', () => {
  const [, script] = render([row()]).match(/<script>(.*?)<\/script>/s);

  assert.doesNotThrow(() => new vm.Script(script));
  assert.equal(/^(import|export) /m.test(script), false);
});
