import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNT_COLUMNS } from '../src/classify.js';
import { DURATION_COLUMNS, getFirstDay, summarize } from '../tools/summarize.js';
import { createCountRow } from './count-row.js';

const TODAY = '2027-03-30'; // těsně po přechodu na letní čas (28. 3.)
const DAY = { from: TODAY, to: TODAY };

const row = values => createCountRow({ day: TODAY, page: 'hub', ...values });

test('návštěvy se sčítají zvlášť pro lidi, neověřené a všechny druhy robotů dohromady', () => {
  const { visits } = summarize([
    row({ visits: 5 }),
    row({ visits: 2, country: 'SK' }),
    row({ visits: 3, visitor_group: 'unverified' }),
    row({ visits: 1, visitor_group: 'bot-ai' }),
    row({ visits: 4, visitor_group: 'bot-search' }),
  ], DAY);

  assert.deepEqual(visits, { people: 7, unverified: 3, bots: 5 });
});

test('období zahrne oba krajní dny a nic mimo ně', () => {
  const rows = [
    row({ day: '2027-03-23', visits: 1000 }), row({ day: '2027-03-24', visits: 100 }),
    row({ day: '2027-03-26', visits: 10 }), row({ day: '2027-03-27', visits: 1 }),
  ];

  assert.equal(summarize(rows, { from: '2027-03-24', to: '2027-03-26' }).visits.people, 110);
});

test('dny bez záznamu jsou v grafu nulové', () => {
  const { periods, periodUnit } = summarize([row({ day: '2027-03-27', visits: 2 }), row({ visits: 1 })], { from: '2027-03-27', to: TODAY });

  assert.equal(periodUnit, 'day');
  assert.deepEqual(periods.map(({ from, people }) => [from, people]),
    [['2027-03-27', 2], ['2027-03-28', 0], ['2027-03-29', 0], ['2027-03-30', 1]]);
});

test('sloupec po týdnech sečte celý týden včetně obou krajních dnů', () => {
  const { periods, periodUnit } = summarize([
    row({ day: '2026-12-07', visits: 1 }), row({ day: '2026-12-13', visits: 2, visitor_group: 'unverified' }), row({ day: '2026-12-14', visits: 4 }),
  ], { from: '2026-12-01', to: TODAY });

  assert.equal(periodUnit, 'week');
  assert.deepEqual(periods.slice(0, 3), [
    { from: '2026-12-01', to: '2026-12-06', people: 0, unverified: 0, bots: 0 },
    { from: '2026-12-07', to: '2026-12-13', people: 1, unverified: 2, bots: 0 },
    { from: '2026-12-14', to: '2026-12-20', people: 4, unverified: 0, bots: 0 },
  ]);
});

test('první den měření je nejstarší záznam, bez záznamů dnešek', () => {
  assert.equal(getFirstDay([row({}), row({ day: '2026-11-15' }), row({ day: '2027-01-01' })], TODAY), '2026-11-15');
  assert.equal(getFirstDay([], TODAY), TODAY);
});

test('hry ukazují otevření a hraní pravděpodobných lidí, ostatní stránky jen otevření', () => {
  const { pages, games } = summarize([
    row({ page: 'hub', opens: 9 }),
    row({ page: 'pong', opens: 8, plays: 6 }),
    row({ page: 'pong', opens: 50, visitor_group: 'unverified' }),
    row({ page: 'party-survivors', opens: 4, plays: 1 }),
  ], DAY);

  assert.deepEqual(pages, [{ key: 'hub', count: 9 }, { key: 'pong', count: 8 }, { key: 'party-survivors', count: 4 }]);
  assert.deepEqual(games.map(({ key, opens, plays }) => ({ key, opens, plays })),
    [{ key: 'pong', opens: 8, plays: 6 }, { key: 'party-survivors', opens: 4, plays: 1 }]);
});

test('dohrání a délky hraní se u hry sčítají přes zařízení, jen pravděpodobní lidé', () => {
  const { games } = summarize([
    row({ page: 'pong', plays: 5, finishes: 3, plays_under_1_min: 1, plays_1_to_5_min: 2 }),
    row({ page: 'pong', device: 'mobile', plays: 9, finishes: 4, plays_1_to_5_min: 1, plays_5_to_15_min: 3, plays_over_15_min: 5 }),
    row({ page: 'pong', visitor_group: 'bot-other', plays: 9, finishes: 9, plays_under_1_min: 9 }),
  ], DAY);

  assert.deepEqual(games, [{ key: 'pong', opens: 0, plays: 14, finishes: 7, durations: [1, 3, 3, 5] }]);
});

test('délky v přehledu odpovídají sloupcům serveru i pořadím', () => {
  assert.deepEqual([...DURATION_COLUMNS], COUNT_COLUMNS.filter(column => column.startsWith('plays_')));
});

test('chyby se počítají zvlášť pro stránku a zařízení, i u neověřených, bez robotů', () => {
  const { errors } = summarize([
    row({ page: 'pong', device: 'mobile', opens: 10, errors: 1 }),
    row({ page: 'pong', device: 'mobile', opens: 5, errors: 2, visitor_group: 'unverified' }),
    row({ page: 'pong', device: 'mobile', opens: 7, errors: 7, visitor_group: 'bot-other' }),
    row({ page: 'pong', opens: 30 }),
    row({ page: 'hub', opens: 9, errors: 4 }),
  ], DAY);

  assert.deepEqual(errors, [
    { page: 'hub', device: 'desktop', errors: 4, opens: 9 },
    { page: 'pong', device: 'mobile', errors: 3, opens: 15 },
  ]);
});

test('hraní po půlnoci se neztratí, i když otevření patří k předchozímu dni', () => {
  const rows = [row({ day: '2027-03-23', page: 'pong', opens: 1 }), row({ day: '2027-03-24', page: 'pong', plays: 1 })];

  assert.deepEqual(summarize(rows, { from: '2027-03-24', to: TODAY }).games,
    [{ key: 'pong', opens: 0, plays: 1, finishes: 0, durations: [0, 0, 0, 0] }]);
});

test('zdroje, země a zařízení počítají návštěvy pravděpodobných lidí od nejčastějších', () => {
  const { sources, countries, devices } = summarize([
    row({ source: 'direct', country: 'SK', visits: 2 }),
    row({ source: 'instagram', device: 'mobile', visits: 5 }),
    row({ source: 'internal', opens: 7 }), // proklik uvnitř webu není návštěva
    row({ source: 'search', visits: 30, visitor_group: 'bot-other' }),
  ], DAY);

  assert.deepEqual(sources, [{ key: 'instagram', count: 5 }, { key: 'direct', count: 2 }]);
  assert.deepEqual(countries, [{ key: 'CZ', count: 5 }, { key: 'SK', count: 2 }]);
  assert.deepEqual(devices, [{ key: 'mobile', count: 5 }, { key: 'desktop', count: 2 }]);
});

test('bez jediného záznamu jsou všude nuly a prázdné seznamy', () => {
  assert.deepEqual(summarize([], DAY), {
    visits: { people: 0, unverified: 0, bots: 0 },
    periodUnit: 'day',
    periods: [{ from: TODAY, to: TODAY, people: 0, unverified: 0, bots: 0 }],
    pages: [], games: [], errors: [], sources: [], countries: [], devices: [],
  });
});
