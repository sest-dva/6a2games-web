// Součty pro přehled návštěvnosti — čistá logika nad řádky databáze (viz schema.sql).
// Co čísla znamenají, vysvětluje docs/mereni.md.

/**
 * @typedef {{ day: string, page: string, visitor_group: string, source: string, country: string,
 *   device: string, opens: number, visits: number, plays: number, last_at: number }} CountRow
 * @typedef {'people' | 'unverified' | 'bots'} Audience
 * @typedef {{ start: string } & Record<Audience, number>} Period den nebo měsíc v grafu
 * @typedef {{ key: string, count: number }} RankedCount
 */

// Delší období by po dnech mělo sloupce tenčí než čáru.
const MAX_DAILY_PERIODS = 92;
const PAGES_WITHOUT_PLAY = new Set(['hub', 'soukromi']);

/** @param {CountRow} row @returns {Audience} */
function getAudience(row) {
  if (row.visitor_group === 'active') return 'people';
  return row.visitor_group === 'unverified' ? 'unverified' : 'bots';
}

/** Posune den o daný počet dní; počítá v UTC, aby nevadil přechod na letní čas. @param {string} day @param {number} count */
function addDays(day, count) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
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

/** @param {CountRow[]} rows @param {string} firstDay @param {string} today */
function countVisitsOverTime(rows, firstDay, today) {
  const isMonthly = addDays(firstDay, MAX_DAILY_PERIODS) <= today;
  /** @param {string} day */
  const toPeriodStart = day => isMonthly ? `${day.slice(0, 7)}-01` : day;

  /** @type {Map<string, Period>} */
  const periods = new Map();
  for (let day = firstDay; day <= today; day = addDays(day, 1)) {
    const start = toPeriodStart(day);
    if (!periods.has(start)) periods.set(start, { start, people: 0, unverified: 0, bots: 0 });
  }
  for (const row of rows) {
    const period = periods.get(toPeriodStart(row.day));
    if (period) period[getAudience(row)] += row.visits;
  }
  return { periodUnit: isMonthly ? 'month' : 'day', periods: [...periods.values()] };
}

// Hra může mít hraní bez otevření: otevřela se před půlnocí a hrálo se po ní.
/** @param {CountRow[]} peopleRows */
function countGames(peopleRows) {
  /** @type {Map<string, { key: string, opens: number, plays: number }>} */
  const games = new Map();
  for (const { page, opens, plays } of peopleRows) {
    if (PAGES_WITHOUT_PLAY.has(page)) continue;
    const game = games.get(page) || { key: page, opens: 0, plays: 0 };
    games.set(page, { key: page, opens: game.opens + opens, plays: game.plays + plays });
  }
  return [...games.values()].sort((a, b) => b.opens - a.opens);
}

/**
 * Sečte období končící dneškem. Stránky, hry, zdroje, země a zařízení počítají jen
 * pravděpodobné lidi; rozdělení na lidi, neověřené a roboty mají návštěvy.
 * @param {CountRow[]} allRows
 * @param {{ today: string, days?: number }} range bez days celá doba měření
 */
export function summarize(allRows, { today, days }) {
  const firstMeasuredDay = allRows.reduce((first, row) => row.day < first ? row.day : first, today);
  const rangeStart = days ? addDays(today, 1 - days) : firstMeasuredDay;
  const firstDay = rangeStart > firstMeasuredDay ? rangeStart : firstMeasuredDay;

  const rows = allRows.filter(row => row.day >= firstDay && row.day <= today);
  const peopleRows = rows.filter(row => getAudience(row) === 'people');
  const visits = { people: 0, unverified: 0, bots: 0 };
  for (const row of rows) visits[getAudience(row)] += row.visits;

  return {
    visits,
    ...countVisitsOverTime(rows, firstDay, today),
    pages: rankBy(peopleRows, row => row.page, 'opens'),
    games: countGames(peopleRows),
    sources: rankBy(peopleRows, row => row.source, 'visits'),
    countries: rankBy(peopleRows, row => row.country, 'visits'),
    devices: rankBy(peopleRows, row => row.device, 'visits'),
  };
}
