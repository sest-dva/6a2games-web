// Obsah přehledu pro vybrané období: dlaždice, graf a žebříčky jako hotové HTML.
// Běží v prohlížeči (vkládá ho report-page.js), proto nesmí používat nic z Node.
import { escapeHtml, formatCount, renderBars, renderColumnChart, renderLegend, renderTable } from './charts.js';
import { countDays } from './ranges.js';
import { summarize } from './summarize.js';

const MAX_COUNTRIES = 8;

const AUDIENCES = [
  { key: /** @type {const} */ ('people'), name: 'pravděpodobně lidé', className: 'series-1' },
  { key: /** @type {const} */ ('unverified'), name: 'neověřené', className: 'series-2' },
  { key: /** @type {const} */ ('bots'), name: 'roboti', className: 'series-3' },
];

/** @type {Record<string, string>} */
export const PAGE_NAMES = { hub: 'Úvodní stránka', pong: '6&2 Pong', 'party-survivors': 'Party Survivors', soukromi: 'Soukromí' };
/** @type {Record<string, string>} */
export const SOURCE_NAMES = {
  direct: 'Přímo (adresa, záložka, zpráva)', instagram: 'Instagram', 'instagram-profile': 'Instagram – odkaz v profilu',
  'instagram-story': 'Instagram – story', facebook: 'Facebook', poster: 'Plakát (QR kód)', sticker: 'Samolepka (QR kód)',
  search: 'Vyhledávač',
  'other-site': 'Jiný web', // proklik uvnitř webu (internal) není návštěva, mezi zdroji se neukáže
};
/** @type {Record<string, string>} */
const DEVICE_NAMES = { mobile: 'Mobil', desktop: 'Počítač' };
// Ve stejném pořadí jako DURATION_COLUMNS v summarize.js.
const DURATION_NAMES = ['do 1 minuty', '1–5 minut', '5–15 minut', 'přes 15 minut'];
const NOTHING = '<p class="empty">V tomhle období nic.</p>';

const COUNTRY_NAMES = new Intl.DisplayNames('cs', { type: 'region' });
/** @param {string} code */
const getCountryName = code => code === 'XX' ? 'neznámá země' : COUNTRY_NAMES.of(code) || code;

// ---------- Datum slovy ----------
/** @param {string} day RRRR-MM-DD */
export function formatDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  return `${date}. ${month}. ${year}`;
}
/** @param {string} day */
const formatShortDay = day => formatDay(day).replace(/ \d+$/, '');

const PLURAL = new Intl.PluralRules('cs');
/** @param {import('./ranges.js').DayRange} range */
export function formatDayCount(range) {
  const count = countDays(range);
  const word = { one: 'den', few: 'dny' }[/** @type {string} */ (PLURAL.select(count))] || 'dní';
  return `${formatCount(count)} ${word}`;
}

/** Popis sloupce grafu: celý do bubliny a tabulky, krátký na osu. @param {import('./ranges.js').DayRange} period @param {string} unit */
function getPeriodLabels({ from, to }, unit) {
  if (unit === 'month') {
    const [year, month] = from.split('-').map(Number);
    return { label: `${month}/${year}`, axisLabel: `${month}/${year}` };
  }
  return { label: from === to ? formatDay(from) : `${formatShortDay(from)} – ${formatDay(to)}`, axisLabel: formatShortDay(from) };
}

// ---------- Části stránky ----------
/** @param {string} title @param {string} note @param {string} content @param {string} [table] */
function renderCard(title, note, content, table) {
  return `<section class="card"><h2>${escapeHtml(title)}</h2><p class="note">${escapeHtml(note)}</p>${content}` +
    `${table ? `<details><summary>Zobrazit jako tabulku</summary>${table}</details>` : ''}</section>`;
}

/** @param {string} label @param {number} value @param {string} note */
function renderTile(label, value, note) {
  return `<div class="tile"><span class="label">${escapeHtml(label)}</span><strong>${formatCount(value)}</strong>` +
    `<span class="note">${escapeHtml(note)}</span></div>`;
}

/** @param {string} title @param {string} note @param {import('./summarize.js').RankedCount[]} counts
 *  @param {(key: string) => string} getName */
function renderRanking(title, note, counts, getName) {
  if (!counts.length) return renderCard(title, note, NOTHING);
  return renderCard(title, note, renderBars(counts.map(({ key, count }) => ({ name: getName(key), count }))));
}

/** @param {import('./summarize.js').RankedCount[]} countries */
function foldSmallCountries(countries) {
  if (countries.length <= MAX_COUNTRIES) return countries;
  const rest = countries.slice(MAX_COUNTRIES - 1).reduce((sum, { count }) => sum + count, 0);
  return [...countries.slice(0, MAX_COUNTRIES - 1), { key: 'other', count: rest }];
}

// Hraní nebo chyba po půlnoci patří k otevření z předchozího dne, proto jich může být víc než otevření.
/** Podíl v procentech, nejvýš 100. @param {number} part @param {number} whole @param {number} [decimals] */
function formatPercent(part, whole, decimals = 0) {
  const share = Math.min(1, part / Math.max(whole, 1));
  return `${(share * 100).toLocaleString('cs-CZ', { maximumFractionDigits: decimals })} %`;
}

/** @param {import('./summarize.js').GameCounts[]} games */
function renderGames(games) {
  const note = 'Jen pravděpodobní lidé. Víc zápasů při jednom otevření se počítá jednou.';
  if (!games.length) return renderCard('Kolik otevření her skončilo hraním', note, NOTHING);
  const rows = games.map(({ key, opens, plays, finishes }) => {
    const share = formatPercent(plays, opens);
    return `<li><span class="name">${escapeHtml(PAGE_NAMES[key] || key)}</span>` +
      `<span class="meter"><span style="width:${share.replace(' ', '')}"></span></span>` +
      `<span class="value"><strong>${share}</strong> hrálo se ${formatCount(plays)}× z ${formatCount(opens)} otevření,` +
      ` aspoň jednou dohráno ${formatCount(finishes)}× (${formatPercent(finishes, plays)} hraní)</span></li>`;
  });
  return renderCard('Kolik otevření her skončilo hraním', note, `<ul class="games">${rows.join('')}</ul>`);
}

/** @param {import('./summarize.js').GameCounts[]} games */
function renderDurations(games) {
  const title = 'Jak dlouho se hrálo';
  const note = 'Čas hraní při jednom otevření hry, jen pravděpodobní lidé. Skrytá záložka a menu se nepočítají.';
  const playedGames = games.filter(({ plays }) => plays > 0);
  if (!playedGames.length) return renderCard(title, note, NOTHING);
  return renderCard(title, note, playedGames.map(({ key, plays, durations }) => {
    const unknown = Math.max(0, plays - durations.reduce((sum, count) => sum + count, 0));
    const bars = [...DURATION_NAMES.map((name, i) => ({ name, count: durations[i] })), { name: 'nezjištěno', count: unknown }];
    return `<h3>${escapeHtml(PAGE_NAMES[key] || key)}</h3>${renderBars(bars)}`;
  }).join(''));
}

/** @param {ReturnType<typeof summarize>['errors']} errors */
function renderErrors(errors) {
  const title = 'Kdy se stránka rozbila';
  const note = 'Otevření, při kterých stránka ohlásila chybu. Lidé i neověření, bez robotů.';
  if (!errors.length) return renderCard(title, note, '<p class="empty">V tomhle období žádná chyba.</p>');
  return renderCard(title, note, renderTable(['Stránka', 'Zařízení', 'Chyby', 'Podíl otevření'], errors.map(place => [
    PAGE_NAMES[place.page] || place.page, DEVICE_NAMES[place.device] || place.device, place.errors,
    formatPercent(place.errors, place.opens, 1),
  ])));
}

/** @type {Record<string, { title: string, name: string }>} */
const PERIOD_UNITS = {
  day: { title: 'Návštěvy po dnech', name: 'Den' },
  week: { title: 'Návštěvy po týdnech', name: 'Týden' },
  month: { title: 'Návštěvy po měsících', name: 'Měsíc' },
};

/** @param {ReturnType<typeof summarize>} summary */
function renderVisits({ periods, periodUnit }) {
  const columns = periods.map(period => ({
    ...getPeriodLabels(period, periodUnit),
    values: AUDIENCES.map(({ key }) => period[key]),
  }));
  const { title, name: unitName } = PERIOD_UNITS[periodUnit];
  return renderCard(title, 'Kolikrát někdo na web přišel. Obnovení stránky a proklik uvnitř webu se nepočítají.',
    renderLegend(AUDIENCES) + renderColumnChart(columns, AUDIENCES, title),
    renderTable([unitName, ...AUDIENCES.map(({ name }) => name)],
      columns.map(({ label, values }) => [label, ...values]).reverse()));
}

/** @param {import('./summarize.js').CountRow[]} rows @param {import('./ranges.js').DayRange} range */
export function renderRange(rows, range) {
  const summary = summarize(rows, range);
  const plays = summary.games.reduce((sum, game) => sum + game.plays, 0);
  const visitsNote = 'návštěvy pravděpodobných lidí';
  return `<div class="tiles">
${renderTile('Návštěvy', summary.visits.people, 'pravděpodobně lidé')}
${renderTile('Hrálo se', plays, 'otevření her, která skončila hraním, jen pravděpodobní lidé')}
${renderTile('Neověřené návštěvy', summary.visits.unverified, 'odešli bez kliknutí, lidé i roboti')}
${renderTile('Roboti', summary.visits.bots, 'přiznali se, nebo je prozradil prohlížeč')}
</div>
${renderVisits(summary)}
<div class="pair">
${renderRanking('Otevření podle stránek', 'jen pravděpodobní lidé', summary.pages, key => PAGE_NAMES[key] || key)}
${renderGames(summary.games)}
${renderDurations(summary.games)}
${renderRanking('Odkud přišli', visitsNote, summary.sources, key => SOURCE_NAMES[key] || key)}
${renderRanking('Země', visitsNote, foldSmallCountries(summary.countries), key => key === 'other' ? 'ostatní' : getCountryName(key))}
${renderRanking('Mobil a počítač', visitsNote, summary.devices, key => DEVICE_NAMES[key] || key)}
${renderErrors(summary.errors)}
</div>`;
}
