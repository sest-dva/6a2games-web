// Smyšlená čísla pro ukázku přehledu bez ostré databáze (report.js --ukazka).
import { toCzechDay } from '../src/classify.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_COUNT = 400; // přes rok, ať jdou vyzkoušet i týdny a měsíce

// Průměrný den; každý den ukázky je jeho násobek.
const TYPICAL_DAY = [
  { page: 'hub', visitor_group: 'active', source: 'instagram', country: 'CZ', device: 'mobile', opens: 9, visits: 8, plays: 0 },
  { page: 'hub', visitor_group: 'active', source: 'instagram-story', country: 'CZ', device: 'mobile', opens: 3, visits: 3, plays: 0 },
  { page: 'hub', visitor_group: 'active', source: 'poster', country: 'CZ', device: 'mobile', opens: 2, visits: 1, plays: 0 },
  { page: 'hub', visitor_group: 'active', source: 'direct', country: 'CZ', device: 'desktop', opens: 9, visits: 6, plays: 0 },
  { page: 'hub', visitor_group: 'active', source: 'search', country: 'SK', device: 'desktop', opens: 3, visits: 2, plays: 0 },
  { page: 'party-survivors', visitor_group: 'active', source: 'internal', country: 'CZ', device: 'desktop', opens: 11, visits: 0, plays: 9 },
  { page: 'party-survivors', visitor_group: 'active', source: 'other-site', country: 'DE', device: 'mobile', opens: 2, visits: 1, plays: 1 },
  { page: 'pong', visitor_group: 'active', source: 'internal', country: 'CZ', device: 'mobile', opens: 9, visits: 0, plays: 5 },
  { page: 'soukromi', visitor_group: 'active', source: 'internal', country: 'CZ', device: 'desktop', opens: 1, visits: 0, plays: 0 },
  { page: 'hub', visitor_group: 'unverified', source: 'direct', country: 'US', device: 'desktop', opens: 7, visits: 7, plays: 0 },
  { page: 'hub', visitor_group: 'bot-search', source: 'direct', country: 'US', device: 'desktop', opens: 3, visits: 3, plays: 0 },
  { page: 'hub', visitor_group: 'bot-ai', source: 'direct', country: 'US', device: 'desktop', opens: 1, visits: 1, plays: 0 },
];

// Jak se rozdělí hraní: dohrané, pak podle délky; zbytek délku nestihl odeslat.
const PLAY_SHARES = { finishes: 0.6, plays_under_1_min: 0.2, plays_1_to_5_min: 0.35, plays_5_to_15_min: 0.25, plays_over_15_min: 0.1 };
const DAYS_BETWEEN_ERRORS = 11;

// Od pátku do neděle se hraje víc a jednou se na pár dní projeví příspěvek na sociální síti.
/** @param {Date} date @param {number} daysAgo */
function getTraffic(date, daysAgo) {
  const weekend = [0, 5, 6].includes(date.getUTCDay()) ? 1.6 : 1;
  const socialPost = daysAgo >= 12 && daysAgo <= 15 ? 2.4 : 1;
  return weekend * socialPost * (0.8 + 0.4 * Math.abs(Math.sin(daysAgo * 2.3)));
}

/** @param {Date} now @returns {import('./summarize.js').CountRow[]} */
export function createSampleRows(now) {
  return Array.from({ length: DAY_COUNT }, (_, daysAgo) => {
    const date = new Date(now.getTime() - daysAgo * DAY_MS);
    const traffic = getTraffic(date, daysAgo);
    return TYPICAL_DAY.map(row => {
      /** @param {number} share */
      const countPlays = share => Math.round(row.plays * traffic * share);
      return {
        ...row,
        day: toCzechDay(date),
        last_at: date.getTime(),
        opens: Math.round(row.opens * traffic),
        visits: Math.round(row.visits * traffic),
        plays: countPlays(1),
        finishes: countPlays(PLAY_SHARES.finishes),
        plays_under_1_min: countPlays(PLAY_SHARES.plays_under_1_min),
        plays_1_to_5_min: countPlays(PLAY_SHARES.plays_1_to_5_min),
        plays_5_to_15_min: countPlays(PLAY_SHARES.plays_5_to_15_min),
        plays_over_15_min: countPlays(PLAY_SHARES.plays_over_15_min),
        errors: row.page === 'pong' && daysAgo % DAYS_BETWEEN_ERRORS === 0 ? 1 : 0,
      };
    });
  }).flat();
}
