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
 * @property {unknown} [type] 'open' = otevření stránky, 'play' = začátek hraní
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
 *   isVisit: boolean }} ClassifiedRecord
 */

export const PAGES = new Set(['hub', 'pong', 'party-survivors', 'soukromi']);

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
const SOURCE_BY_TAG = new Map([['ig', 'instagram'], ['fb', 'facebook']]);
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

/**
 * Zařadí záznam (o otevření i o hraní); vrátí null, když stránku neznáme (takový záznam se nepočítá).
 * @param {StatsRecord} record
 * @param {{ userAgent: string, country: unknown }} request co o dotazu ví server sám
 * @returns {ClassifiedRecord | null}
 */
export function classifyRecord(record, { userAgent, country }) {
  const page = toText(record.page);
  if (!PAGES.has(page)) return null;
  return {
    page,
    visitorGroup: classifyVisitorGroup(record, userAgent),
    source: classifySource(record, userAgent),
    country: /^[A-Z]{2}$/.test(toText(country)) ? toText(country) : 'XX',
    device: classifyDevice(record, userAgent),
    isVisit: isVisit(record),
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
