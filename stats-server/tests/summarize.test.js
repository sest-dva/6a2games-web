import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from '../tools/summarize.js';

const TODAY = '2027-03-30'; // těsně po přechodu na letní čas (28. 3.)

/** Řádek databáze; vyplní se jen to, na čem v testu záleží. */
function row(values) {
  return {
    day: TODAY, page: 'hub', visitor_group: 'active', source: 'direct', country: 'CZ', device: 'desktop',
    opens: 0, visits: 0, plays: 0, last_at: 1000, ...values,
  };
}

test('návštěvy se sčítají zvlášť pro lidi, neověřené a všechny druhy robotů dohromady', () => {
  const { visits } = summarize([
    row({ visits: 5 }),
    row({ visits: 2, country: 'SK' }),
    row({ visits: 3, visitor_group: 'unverified' }),
    row({ visits: 1, visitor_group: 'bot-ai' }),
    row({ visits: 4, visitor_group: 'bot-search' }),
  ], { today: TODAY });

  assert.deepEqual(visits, { people: 7, unverified: 3, bots: 5 });
});

test('období 7 dní zahrne dnešek a šest dní před ním', () => {
  const rows = [row({ day: '2027-03-23', visits: 100 }), row({ day: '2027-03-24', visits: 10 }), row({ visits: 1 })];

  assert.equal(summarize(rows, { today: TODAY, days: 7 }).visits.people, 11);
  assert.equal(summarize(rows, { today: TODAY }).visits.people, 111);
});

test('dny bez záznamu jsou v grafu nulové, dny před začátkem měření v něm nejsou', () => {
  const { periods } = summarize([row({ day: '2027-03-27', visits: 2 }), row({ visits: 1 })], { today: TODAY, days: 30 });

  assert.deepEqual(periods, [
    { start: '2027-03-27', people: 2, unverified: 0, bots: 0 },
    { start: '2027-03-28', people: 0, unverified: 0, bots: 0 },
    { start: '2027-03-29', people: 0, unverified: 0, bots: 0 },
    { start: '2027-03-30', people: 1, unverified: 0, bots: 0 },
  ]);
});

test('delší období než čtvrt roku se kreslí po měsících', () => {
  const { periods, periodUnit } = summarize([
    row({ day: '2026-11-15', visits: 1 }), row({ day: '2026-11-30', visits: 2 }), row({ visits: 4 }),
  ], { today: TODAY });

  assert.equal(periodUnit, 'month');
  assert.deepEqual(periods.map(({ start, people }) => [start, people]),
    [['2026-11-01', 3], ['2026-12-01', 0], ['2027-01-01', 0], ['2027-02-01', 0], ['2027-03-01', 4]]);
});

test('hry ukazují otevření a hraní pravděpodobných lidí, ostatní stránky jen otevření', () => {
  const { pages, games } = summarize([
    row({ page: 'hub', opens: 9 }),
    row({ page: 'pong', opens: 8, plays: 6 }),
    row({ page: 'pong', opens: 50, visitor_group: 'unverified' }),
    row({ page: 'party-survivors', opens: 4, plays: 1 }),
  ], { today: TODAY });

  assert.deepEqual(pages, [{ key: 'hub', count: 9 }, { key: 'pong', count: 8 }, { key: 'party-survivors', count: 4 }]);
  assert.deepEqual(games, [{ key: 'pong', opens: 8, plays: 6 }, { key: 'party-survivors', opens: 4, plays: 1 }]);
});

test('hraní po půlnoci se neztratí, i když otevření patří k předchozímu dni', () => {
  const rows = [row({ day: '2027-03-23', page: 'pong', opens: 1 }), row({ day: '2027-03-24', page: 'pong', plays: 1 })];

  assert.deepEqual(summarize(rows, { today: TODAY, days: 7 }).games, [{ key: 'pong', opens: 0, plays: 1 }]);
});

test('zdroje, země a zařízení počítají návštěvy pravděpodobných lidí od nejčastějších', () => {
  const { sources, countries, devices } = summarize([
    row({ source: 'direct', country: 'SK', visits: 2 }),
    row({ source: 'instagram', device: 'mobile', visits: 5 }),
    row({ source: 'internal', opens: 7 }), // proklik uvnitř webu není návštěva
    row({ source: 'search', visits: 30, visitor_group: 'bot-other' }),
  ], { today: TODAY });

  assert.deepEqual(sources, [{ key: 'instagram', count: 5 }, { key: 'direct', count: 2 }]);
  assert.deepEqual(countries, [{ key: 'CZ', count: 5 }, { key: 'SK', count: 2 }]);
  assert.deepEqual(devices, [{ key: 'mobile', count: 5 }, { key: 'desktop', count: 2 }]);
});

test('bez jediného záznamu jsou všude nuly a prázdné seznamy', () => {
  assert.deepEqual(summarize([], { today: TODAY, days: 7 }), {
    visits: { people: 0, unverified: 0, bots: 0 },
    periodUnit: 'day',
    periods: [{ start: TODAY, people: 0, unverified: 0, bots: 0 }],
    pages: [], games: [], sources: [], countries: [], devices: [],
  });
});
