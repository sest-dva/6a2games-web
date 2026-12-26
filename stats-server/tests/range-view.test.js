import assert from 'node:assert/strict';
import test from 'node:test';
import { PAGES, VISIT_SOURCES } from '../src/classify.js';
import { formatDayCount, PAGE_NAMES, renderRange, SOURCE_NAMES } from '../tools/range-view.js';
import { createCountRow } from './count-row.js';

const DAY = '2027-03-30';

const row = values => createCountRow({ day: DAY, source: 'instagram', device: 'mobile', opens: 4, visits: 3, plays: 2, ...values });
const render = (rows, range = { from: DAY, to: DAY }) => renderRange(rows, range);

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
  const html = render([row({ opens: 0, visits: 0, plays: 2, errors: 2 })]);

  assert.match(html, /<span style="width:100%"><\/span><\/span><span class="value"><strong>100 %/);
  assert.match(getCard(html, 'Kdy se stránka rozbila'), /<td>100 %<\/td>/);
  assert.equal(/NaN|Infinity/.test(html), false);
});

test('hra, ze které přišel jen konec hraní, nemá místo čísel nesmysl', () => {
  assert.equal(/NaN|Infinity/.test(render([row({ opens: 0, visits: 0, plays: 0, finishes: 1 })])), false);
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

/** Karta s daným nadpisem. */
function getCard(html, title) {
  return html.match(new RegExp(`<section class="card"><h2>${title}</h2>.*?</section>`, 's'))[0];
}
const getBars = card => [...card.matchAll(/class="name">([^<]+)<.*?class="value">([^<]+)</g)].map(([, name, value]) => [name, value]);

test('délka hraní ukáže všechny čtyři délky a zbytek jako nezjištěný', () => {
  const card = getCard(render([row({ plays: 10, plays_under_1_min: 1, plays_1_to_5_min: 2, plays_over_15_min: 4 })]), 'Jak dlouho se hrálo');

  assert.ok(card.includes('<h3>6&amp;2 Pong</h3>'));
  assert.deepEqual(getBars(card),
    [['do 1 minuty', '1'], ['1–5 minut', '2'], ['5–15 minut', '0'], ['přes 15 minut', '4'], ['nezjištěno', '3']]);
});

test('hra, kterou nikdo nehrál, v délkách hraní není', () => {
  assert.equal(getCard(render([row({ plays: 0 })]), 'Jak dlouho se hrálo').includes('Pong'), false);
});

test('u hry je počet dohraných hraní a jejich podíl', () => {
  assert.match(render([row({ opens: 20, plays: 8, finishes: 2 })]), /aspoň jednou dohráno 2× \(25 % hraní\)/);
});

test('chyby mají stránku, zařízení, počet a podíl; bez chyb je to napsané', () => {
  const title = 'Kdy se stránka rozbila';

  assert.match(getCard(render([row({ opens: 400, errors: 3 })]), title),
    /<td>6&amp;2 Pong<\/td><td>Mobil<\/td><td class="number">3<\/td><td>0,8 %<\/td>/);
  assert.match(getCard(render([row({})]), title), /žádná chyba/);
});

test('každý zdroj, který může mít návštěva, má v přehledu české jméno', () => {
  assert.deepEqual(Object.keys(SOURCE_NAMES).sort(), [...VISIT_SOURCES].sort());
});

test('dlaždice sečtou lidi, hraní, neověřené a roboty zvlášť', () => {
  const html = render([
    row({ visits: 11, plays: 5 }), row({ page: 'party-survivors', visits: 2, plays: 2 }),
    row({ visitor_group: 'unverified', visits: 6, plays: 0 }), row({ visitor_group: 'bot-ai', visits: 8, plays: 0 }),
  ]);

  const tiles = [...html.matchAll(/class="label">([^<]+)<\/span><strong>([^<]+)</g)].map(([, label, value]) => [label, value]);
  assert.deepEqual(tiles, [['Návštěvy', '13'], ['Hrálo se', '7'], ['Neověřené návštěvy', '6'], ['Roboti', '8']]);
});

const PERIOD_CASES = [
  { title: 'Návštěvy po dnech', range: { from: '2027-03-01', to: DAY }, label: '1. 3. 2027' },
  { title: 'Návštěvy po týdnech', range: { from: '2026-12-01', to: DAY }, label: '7. 12. – 13. 12. 2026' },
  { title: 'Návštěvy po měsících', range: { from: '2025-11-20', to: DAY }, label: '11/2025' },
];
for (const { title, range, label } of PERIOD_CASES) {
  test(`graf „${title}“ popisuje sloupce celým obdobím`, () => {
    const html = render([row()], range);

    assert.ok(html.includes(`<h2>${title}</h2>`));
    assert.ok(html.includes(`data-tip="${label}\n`));
  });
}

test('tabulka návštěv začíná nejnovějším dnem', () => {
  const html = render([row()], { from: '2027-03-29', to: DAY });

  assert.match(html, /<td>30\. 3\. 2027<\/td>.*<td>29\. 3\. 2027<\/td>/s);
});

test('počet dní se skloňuje', () => {
  const texts = ['2027-03-30', '2027-03-29', '2027-03-26'].map(from => formatDayCount({ from, to: DAY }));

  assert.deepEqual(texts, ['1 den', '2 dny', '5 dní']);
});
