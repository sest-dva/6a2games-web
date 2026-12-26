// Součty pro přehled návštěvnosti — čistá logika nad řádky databáze (viz schema.sql).
// Co čísla znamenají, vysvětluje docs/mereni.md.
// Běží i v prohlížeči (vkládá ho report-page.js), proto nesmí používat nic z Node.
import { getChartPeriods } from './ranges.js';

/**
 * @typedef {{ day: string, page: string, visitor_group: string, source: string, country: string,
 *   device: string, last_at: number, opens: number, visits: number, plays: number, finishes: number, errors: number,
 *   plays_under_1_min: number, plays_1_to_5_min: number, plays_5_to_15_min: number, plays_over_15_min: number }} CountRow
 * @typedef {{ key: string, opens: number, plays: number, finishes: number, durations: number[] }} GameCounts
 *   durations: počty hraní podle délky v pořadí DURATION_COLUMNS
 * @typedef {'people' | 'unverified' | 'bots'} Audience
 * @typedef {import('./ranges.js').DayRange} DayRange
 * @typedef {{ key: string, count: number }} RankedCount
 */

const PAGES_WITHOUT_PLAY = new Set(['hub', 'soukromi']);
// Od nejkratší, stejně jako DURATION_RANGES v src/classify.js a DURATION_NAMES v range-view.js.
export const DURATION_COLUMNS = /** @type {const} */ (['plays_under_1_min', 'plays_1_to_5_min', 'plays_5_to_15_min', 'plays_over_15_min']);

/** @param {CountRow} row @returns {Audience} */
function getAudience(row) {
  if (row.visitor_group === 'active') return 'people';
  return row.visitor_group === 'unverified' ? 'unverified' : 'bots';
}

/** @param {CountRow[]} rows @param {(row: CountRow) => string} getKey @param {'opens' | 'visits'} column */
function rankBy(rows, getKey, column) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const row of rows) counts.set(getKey(row), (counts.get(getKey(row)) || 0) + row[column]);
  return [...counts].map(([key, count]) => ({ key, count }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
}

/** @param {CountRow[]} rows @param {DayRange} range */
function countVisitsOverTime(rows, range) {
  const { unit, periods } = getChartPeriods(range);
  const counts = periods.map(period => ({ ...period, people: 0, unverified: 0, bots: 0 }));
  for (const row of rows) {
    const period = counts.find(({ to }) => row.day <= to);
    if (period) period[getAudience(row)] += row.visits;
  }
  return { periodUnit: unit, periods: counts };
}

// Hra může mít hraní bez otevření: otevřela se před půlnocí a hrálo se po ní.
/** @param {CountRow[]} peopleRows */
function countGames(peopleRows) {
  /** @type {Map<string, GameCounts>} */
  const games = new Map();
  for (const row of peopleRows) {
    if (PAGES_WITHOUT_PLAY.has(row.page)) continue;
    const game = games.get(row.page) || { key: row.page, opens: 0, plays: 0, finishes: 0, durations: DURATION_COLUMNS.map(() => 0) };
    game.opens += row.opens;
    game.plays += row.plays;
    game.finishes += row.finishes;
    DURATION_COLUMNS.forEach((column, i) => { game.durations[i] += row[column]; });
    games.set(row.page, game);
  }
  return [...games.values()].sort((a, b) => b.opens - a.opens);
}

// Neověření sem patří: na rozbité stránce často není na co kliknout. Roboti ne, chyby dělají sami.
/** @param {CountRow[]} rows */
function countErrors(rows) {
  /** @type {Map<string, { page: string, device: string, errors: number, opens: number }>} */
  const places = new Map();
  for (const row of rows) {
    if (getAudience(row) === 'bots') continue;
    const key = `${row.page} ${row.device}`;
    const place = places.get(key) || { page: row.page, device: row.device, errors: 0, opens: 0 };
    place.errors += row.errors;
    place.opens += row.opens;
    places.set(key, place);
  }
  return [...places.values()].filter(({ errors }) => errors > 0).sort((a, b) => b.errors - a.errors);
}

/** První den měření; bez jediného záznamu dnešek. @param {CountRow[]} rows @param {string} today */
export function getFirstDay(rows, today) {
  return rows.reduce((first, { day }) => day < first ? day : first, today);
}

/**
 * Sečte vybrané období. Stránky, hry, zdroje, země a zařízení počítají jen pravděpodobné lidi,
 * chyby i neověřené; návštěvy se rozdělují na lidi, neověřené a roboty.
 * @param {CountRow[]} allRows @param {DayRange} range
 */
export function summarize(allRows, range) {
  const rows = allRows.filter(({ day }) => day >= range.from && day <= range.to);
  const peopleRows = rows.filter(row => getAudience(row) === 'people');
  const visits = { people: 0, unverified: 0, bots: 0 };
  for (const row of rows) visits[getAudience(row)] += row.visits;

  return {
    visits,
    ...countVisitsOverTime(rows, range),
    pages: rankBy(peopleRows, row => row.page, 'opens'),
    games: countGames(peopleRows),
    errors: countErrors(rows),
    sources: rankBy(peopleRows, row => row.source, 'visits'),
    countries: rankBy(peopleRows, row => row.country, 'visits'),
    devices: rankBy(peopleRows, row => row.device, 'visits'),
  };
}
