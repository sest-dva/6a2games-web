// ============================================================
// Počítadlo návštěvnosti webu 6&2 Games (Cloudflare Worker + D1)
// ------------------------------------------------------------
// Endpoint:
//   POST /record  <- { type: 'open' | 'play' | …, … }  (tvar viz StatsRecord v classify.js)
//
// Ukládají se jen denní součty, žádné adresy ani jednotlivé návštěvy. Žádný tajný klíč:
// čísla podvrhnout jde, ale díky pevným výčtům a dennímu stropu jen v omezené míře.
// ============================================================
import { classifyRecord, COUNT_COLUMNS, toCzechDay } from './classify.js';

/** @typedef {{ DB: D1Database, ALLOWED_ORIGINS: string }} Env nastavení z wrangler.toml */

// Podíl měření na bezplatném limitu zápisů, který je společný pro celý účet Cloudflare
// (sdílí ho žebříček Party Survivors). Jeden záznam = jeden zápis. Strop je přibližný: každá
// běžící kopie serveru počítá zvlášť a limit se obnovuje jindy než český den; rezerva to unese.
const DAILY_WRITE_CAP = 20000;
// Součet dne se nečte při každém záznamu: při zaplavení by čtení vyčerpalo jiný společný limit.
const WRITE_COUNT_MAX_AGE_MS = 60 * 1000;

// Návštěva se zapisuje spolu s otevřením, ostatní sloupce mají každý svůj zápis.
const WRITE_TOTAL_SQL = `SELECT SUM(${COUNT_COLUMNS.filter(column => column !== 'visits').join(' + ')}) AS total
  FROM daily_counts WHERE day = ?`;
const ADD_COUNTS_SQL = `
  INSERT INTO daily_counts (day, page, visitor_group, source, country, device, last_at, ${COUNT_COLUMNS.join(', ')})
  VALUES (?, ?, ?, ?, ?, ?, ?, ${COUNT_COLUMNS.map(() => '?').join(', ')})
  ON CONFLICT DO UPDATE SET last_at = excluded.last_at,
    ${COUNT_COLUMNS.map(column => `${column} = ${column} + excluded.${column}`).join(', ')}`;

const MAX_BODY_LENGTH = 2000;
const HOUR_MS = 60 * 60 * 1000;

/** Kolik zápisů dnes proběhlo — odhad v paměti, mezi čteními z databáze se jen přičítá. */
const writeCount = { day: '', total: 0, readAt: 0 };

/** @param {number} status */
function emptyResponse(status) {
  return new Response(null, { status });
}

/** @param {string} body @returns {Record<string, unknown> | null} */
function parseRecord(body) {
  if (body.length > MAX_BODY_LENGTH) return null;
  try {
    const record = JSON.parse(body);
    return record && typeof record === 'object' ? record : null;
  } catch (e) {
    return null;
  }
}

/** @param {D1Database} db @param {string} day @param {number} now */
async function isOverDailyCap(db, day, now) {
  const isStale = now - writeCount.readAt > WRITE_COUNT_MAX_AGE_MS;
  if (writeCount.day !== day || isStale) {
    const total = await db.prepare(WRITE_TOTAL_SQL).bind(day).first('total');
    Object.assign(writeCount, { day, total: Number(total) || 0, readAt: now });
  }
  return writeCount.total >= DAILY_WRITE_CAP;
}

/** @param {D1Database} db @param {string} day @param {import('./classify.js').ClassifiedRecord} classified
 *  @param {number} now */
async function addToDailyCounts(db, day, classified, now) {
  // Jen hodina: u řádku s jedinou návštěvou by přesný čas byl záznamem o té návštěvě.
  const lastHour = now - now % HOUR_MS;
  const { page, visitorGroup, source, country, device, counts } = classified;
  await db.prepare(ADD_COUNTS_SQL)
    .bind(day, page, visitorGroup, source, country, device, lastHour,
      ...COUNT_COLUMNS.map(column => counts.includes(column) ? 1 : 0))
    .run();
  writeCount.total++;
}

/** @param {Request} request @param {Env} env */
async function handleRecord(request, env) {
  if (!env.ALLOWED_ORIGINS.split(',').includes(request.headers.get('Origin') || '')) return emptyResponse(403);

  const record = parseRecord(await request.text());
  if (!record) return emptyResponse(400);
  const classified = classifyRecord(record, {
    userAgent: request.headers.get('User-Agent') || '',
    country: request.cf?.country,
  });
  if (!classified) return emptyResponse(400);

  const now = Date.now();
  const day = toCzechDay(new Date(now));
  if (await isOverDailyCap(env.DB, day, now)) return emptyResponse(429);
  await addToDailyCounts(env.DB, day, classified, now);
  return emptyResponse(204);
}

export default {
  /** @param {Request} request @param {Env} env */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST' || pathname !== '/record') return emptyResponse(404);
    try {
      return await handleRecord(request, env);
    } catch (err) {
      // Do logu Cloudflare (wrangler tail); návštěvníkovi se chyba programu neukazuje.
      console.error(err);
      return emptyResponse(500);
    }
  },
};
