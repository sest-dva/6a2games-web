// ============================================================
// Zařazení otevření stránky — čistá logika bez sítě a databáze.
// ------------------------------------------------------------
// Prohlížeč pošle záznam, tady se z něj stanou hodnoty z pevných výčtů. Nic, co
// prohlížeč poslal, se neukládá doslova: neznámá hodnota skončí jako „ostatní",
// nebo se záznam odmítne. Pojmy (otevření, návštěva, skupiny) vysvětluje docs/mereni.md.
// ============================================================

/**
 * Záznam z prohlížeče. Může v něm být cokoli, proto jsou všechny hodnoty neznámé.
 * @typedef {Object} StatsRecord
 * @property {unknown} [type] druh záznamu (viz classifyCounts)
 * @property {unknown} [seconds] jen u druhu 'duration': jak dlouho se hrálo
 * @property {unknown} [page] stránka webu (viz PAGES)
 * @property {unknown} [navigation] druh navigace podle Performance API
 * @property {unknown} [referrerHost] doména odkazující stránky, prázdná u přímého příchodu
 * @property {unknown} [tag] značka zdroje z adresy (viz SOURCE_BY_TAG)
 * @property {unknown} [interacted] návštěvník klikl, ťukl nebo stiskl klávesu
 * @property {unknown} [automated] prohlížeč hlásí, že ho ovládá program
 * @property {unknown} [touch] obrazovka pozná víc prstů naráz
 */
/**
 * @typedef {{ page: string, visitorGroup: string, source: string, country: string, device: string,
 *   counts: string[] }} ClassifiedRecord counts: sloupce z COUNT_COLUMNS, které záznam zvýší o jedna
 */

export const PAGES = new Set(['hub', 'pong', 'party-survivors', 'soukromi']);

// Délka hraní se ukládá jen jako jeden ze čtyř sloupců, od nejkratší.
const DURATION_RANGES = [
  { column: 'plays_under_1_min', belowSeconds: 60 },
  { column: 'plays_1_to_5_min', belowSeconds: 5 * 60 },
  { column: 'plays_5_to_15_min', belowSeconds: 15 * 60 },
  { column: 'plays_over_15_min', belowSeconds: Infinity },
];
/** Sloupce tabulky daily_counts, které se sčítají (význam viz schema.sql). */
export const COUNT_COLUMNS = [
  'opens', 'visits', 'plays', 'finishes', 'errors', ...DURATION_RANGES.map(({ column }) => column),
];

const OWN_HOSTS = new Set(['6a2games.cz', 'www.6a2games.cz']);

// ---------- Roboti, kteří se přiznají v označení prohlížeče ----------
// AI roboti se zkoušejí před vyhledávači: Applebot-Extended by jinak skončil jako Applebot.
const AI_BOT = new RegExp([
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'Claude-Web',
  'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'Applebot-Extended', 'Bytespider', 'CCBot', 'Amazonbot',
  'meta-externalagent', 'meta-externalfetcher', 'cohere-ai', 'MistralAI-User', 'DuckAssistBot', 'YouBot', 'Diffbot',
].join('|'), 'i');
const SEARCH_BOT = new RegExp([
  'Googlebot', 'Google-InspectionTool', 'bingbot', 'SeznamBot', 'DuckDuckBot', 'YandexBot', 'Baiduspider',
  'Applebot', 'Slurp', 'PetalBot', 'Qwantbot',
].join('|'), 'i');
// Cubot je značka telefonů, ne robot.
const OTHER_BOT = /(?<!cu)bot\b|crawler|spider|headless|facebookexternalhit|lighthouse/i;

// ---------- Odkud návštěvník přišel ----------
// Značka v adrese (?z=…) říká, kde přesně odkaz visí; sama se neukládá.
const SOURCE_BY_TAG = new Map([
  ['ig', 'instagram'], ['ig-profil', 'instagram-profile'], ['ig-story', 'instagram-story'], ['fb', 'facebook'],
  ['plakat', 'poster'], ['samolepka', 'sticker'],
]);
const SOURCE_BY_IN_APP_BROWSER = [
  { pattern: /\bInstagram\b/, source: 'instagram' },
  { pattern: /\bFBA[NV]\//, source: 'facebook' },
];
// Doména sama nebo její poddoména (l.instagram.com, m.facebook.com).
const SOURCE_BY_REFERRER = [
  { pattern: /(^|\.)instagram\.com$/, source: 'instagram' },
  { pattern: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/, source: 'facebook' },
  // Jiné poddomény ne: mail.google.com nebo email.seznam.cz jsou pošta, ne hledání.
  {
    pattern: /^(www\.)?(google\.[a-z.]{2,6}|bing\.com|seznam\.cz|duckduckgo\.com|yandex\.[a-z.]{2,6}|ecosia\.org|qwant\.com|startpage\.com)$/,
    source: 'search',
  },
  { pattern: /(^|\.)search\.(seznam\.cz|yahoo\.com|brave\.com)$/, source: 'search' },
  { pattern: /^com\.google\.android\.googlequicksearchbox$/, source: 'search' }, // aplikace Google v Androidu
];

/** Zdroje, které může mít návštěva; k nim ještě 'internal' (proklik uvnitř webu), který návštěva není. */
export const VISIT_SOURCES = new Set([
  'direct', 'other-site', ...SOURCE_BY_TAG.values(), ...SOURCE_BY_REFERRER.map(({ source }) => source),
]);

const MOBILE_DEVICE = /Mobi|Android|iPhone|iPad/i;
const MAC = /Macintosh/;

// Druhy navigace, kterými někdo na stránku přišel; obnovení a návrat historií ne.
const ARRIVAL_NAVIGATIONS = new Set(['navigate', 'prerender']);

/** @param {unknown} value */
function toText(value) {
  return typeof value === 'string' ? value : '';
}

/** @param {StatsRecord} record @param {string} userAgent */
function classifyVisitorGroup(record, userAgent) {
  if (AI_BOT.test(userAgent)) return 'bot-ai';
  if (SEARCH_BOT.test(userAgent)) return 'bot-search';
  if (OTHER_BOT.test(userAgent) || record.automated === true) return 'bot-other';
  return record.interacted === true ? 'active' : 'unverified';
}

/** @param {StatsRecord} record @param {string} userAgent */
function classifySource(record, userAgent) {
  const tagSource = SOURCE_BY_TAG.get(toText(record.tag));
  if (tagSource) return tagSource;
  const inAppBrowser = SOURCE_BY_IN_APP_BROWSER.find(({ pattern }) => pattern.test(userAgent));
  if (inAppBrowser) return inAppBrowser.source;

  const referrerHost = toText(record.referrerHost).toLowerCase();
  if (!referrerHost) return 'direct';
  if (OWN_HOSTS.has(referrerHost)) return 'internal';
  const referrer = SOURCE_BY_REFERRER.find(({ pattern }) => pattern.test(referrerHost));
  return referrer ? referrer.source : 'other-site';
}

/** @param {StatsRecord} record @param {string} userAgent */
function classifyDevice(record, userAgent) {
  // iPad se hlásí jako Mac; skutečný Mac dotykovou obrazovku nemá.
  const isTablet = MAC.test(userAgent) && record.touch === true;
  return isTablet || MOBILE_DEVICE.test(userAgent) ? 'mobile' : 'desktop';
}

/** @param {StatsRecord} record */
function isVisit(record) {
  return ARRIVAL_NAVIGATIONS.has(toText(record.navigation)) &&
    !OWN_HOSTS.has(toText(record.referrerHost).toLowerCase());
}

/** Co se záznamem zvýší; null = neznámý druh nebo nesmyslná délka. @param {StatsRecord} record @returns {string[] | null} */
function classifyCounts(record) {
  switch (record.type) {
    case 'open': return isVisit(record) ? ['opens', 'visits'] : ['opens'];
    case 'play': return ['plays'];
    case 'finish': return ['finishes'];
    case 'error': return ['errors'];
    case 'duration': {
      const { seconds } = record;
      if (typeof seconds !== 'number' || seconds < 0) return null;
      const range = DURATION_RANGES.find(({ belowSeconds }) => seconds < belowSeconds); // Infinity se nevejde nikam
      return range ? [range.column] : null;
    }
    default: return null;
  }
}

/**
 * Zařadí záznam; vrátí null, když neznáme stránku nebo druh záznamu nebo nedává smysl délka
 * hraní (takový se nepočítá).
 * @param {StatsRecord} record
 * @param {{ userAgent: string, country: unknown }} request co o dotazu ví server sám
 * @returns {ClassifiedRecord | null}
 */
export function classifyRecord(record, { userAgent, country }) {
  const page = toText(record.page);
  const counts = classifyCounts(record);
  if (!PAGES.has(page) || !counts) return null;
  return {
    page,
    visitorGroup: classifyVisitorGroup(record, userAgent),
    source: classifySource(record, userAgent),
    country: /^[A-Z]{2}$/.test(toText(country)) ? toText(country) : 'XX',
    device: classifyDevice(record, userAgent),
    counts,
  };
}

const CZECH_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague', dateStyle: 'short' });

/**
 * Den v českém čase jako RRRR-MM-DD (švédský zápis data má právě tenhle tvar).
 * @param {Date} date
 */
export function toCzechDay(date) {
  return CZECH_DAY.format(date);
}
