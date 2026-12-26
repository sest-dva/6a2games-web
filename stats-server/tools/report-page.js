// Stránka přehledu návštěvnosti: z řádků databáze jeden HTML soubor, který nic nenačítá.
import fs from 'node:fs';
import { toCzechDay } from '../src/classify.js';
import { escapeHtml, formatCount, renderBars, renderColumnChart, renderLegend, renderTable } from './charts.js';
import { summarize } from './summarize.js';

/** @param {string} file */
const readPageFile = file => fs.readFileSync(new URL(`./page/${file}`, import.meta.url), 'utf8');
const STYLE = readPageFile('style.css');
const CLIENT_SCRIPT = readPageFile('client.js');

const CLOUDFLARE_URL = 'https://dash.cloudflare.com/?to=/:account/web-analytics';
const SILENCE_WARNING_HOURS = 48;
export const DOWNLOAD_HELP = 'Nejspíš vypršelo přihlášení: ve složce _interni\\mereni dvojklikni na ' +
  '„Přihlásit ke Cloudflare.bat“, v prohlížeči potvrď přístup a přehled spusť znovu. Může to být i výpadek internetu.';
const MAX_COUNTRIES = 8;

const RANGES = [
  { id: '7', name: '7 dní', days: 7 },
  { id: '30', name: '30 dní', days: 30 },
  { id: '90', name: '90 dní', days: 90 },
  { id: 'vse', name: 'Celá doba', days: undefined },
];
const DEFAULT_RANGE = '30';

const AUDIENCES = [
  { key: /** @type {const} */ ('people'), name: 'pravděpodobně lidé', className: 'series-1' },
  { key: /** @type {const} */ ('unverified'), name: 'neověřené', className: 'series-2' },
  { key: /** @type {const} */ ('bots'), name: 'roboti', className: 'series-3' },
];

/** @type {Record<string, string>} */
export const PAGE_NAMES = { hub: 'Úvodní stránka', pong: '6&2 Pong', 'party-survivors': 'Party Survivors', soukromi: 'Soukromí' };
/** @type {Record<string, string>} */
const SOURCE_NAMES = {
  direct: 'Přímo (adresa, záložka, zpráva)', instagram: 'Instagram', facebook: 'Facebook', search: 'Vyhledávač',
  'other-site': 'Jiný web', // proklik uvnitř webu (internal) není návštěva, mezi zdroji se neukáže
};
/** @type {Record<string, string>} */
const DEVICE_NAMES = { mobile: 'Mobil', desktop: 'Počítač' };

const COUNTRY_NAMES = new Intl.DisplayNames('cs', { type: 'region' });
/** @param {string} code */
const getCountryName = code => code === 'XX' ? 'neznámá země' : COUNTRY_NAMES.of(code) || code;

const DATE_TIME = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
/** @param {Date} date */
const formatDateTime = date => DATE_TIME.format(date).replaceAll('\u00a0', ' ');

/** Hodina, na kterou je čas záznamu zaokrouhlený dolů. @param {number} time */
function formatHour(time) {
  const [date, clock] = formatDateTime(new Date(time)).split(/ (?=\d+:)/);
  return `${date} po ${parseInt(clock, 10)}. hodině`;
}

/** @param {string} start RRRR-MM-DD @param {string} unit */
function formatPeriod(start, unit) {
  const [year, month, day] = start.split('-').map(Number);
  return unit === 'month' ? `${month}/${year}` : `${day}. ${month}.`;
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
  if (!counts.length) return renderCard(title, note, '<p class="empty">V tomhle období nic.</p>');
  return renderCard(title, note, renderBars(counts.map(({ key, count }) => ({ name: getName(key), count }))));
}

/** @param {import('./summarize.js').RankedCount[]} countries */
function foldSmallCountries(countries) {
  if (countries.length <= MAX_COUNTRIES) return countries;
  const rest = countries.slice(MAX_COUNTRIES - 1).reduce((sum, { count }) => sum + count, 0);
  return [...countries.slice(0, MAX_COUNTRIES - 1), { key: 'other', count: rest }];
}

/** @param {{ key: string, opens: number, plays: number }[]} games */
function renderGames(games) {
  const note = 'Jen pravděpodobní lidé. Víc zápasů při jednom otevření se počítá jednou.';
  if (!games.length) return renderCard('Kolik otevření her skončilo hraním', note, '<p class="empty">V tomhle období nic.</p>');
  const rows = games.map(({ key, opens, plays }) => {
    // Hraní po půlnoci patří k otevření z předchozího dne, proto jich může být víc než otevření.
    const share = Math.round(Math.min(1, plays / Math.max(opens, 1)) * 100);
    return `<li><span class="name">${escapeHtml(PAGE_NAMES[key] || key)}</span>` +
      `<span class="meter"><span style="width:${share}%"></span></span>` +
      `<span class="value"><strong>${share} %</strong> hrálo se ${formatCount(plays)}× z ${formatCount(opens)} otevření</span></li>`;
  });
  return renderCard('Kolik otevření her skončilo hraním', note, `<ul class="games">${rows.join('')}</ul>`);
}

/** @param {ReturnType<typeof summarize>} summary */
function renderVisits({ periods, periodUnit }) {
  const columns = periods.map(period => ({
    label: formatPeriod(period.start, periodUnit),
    values: AUDIENCES.map(({ key }) => period[key]),
  }));
  const title = periodUnit === 'month' ? 'Návštěvy po měsících' : 'Návštěvy po dnech';
  return renderCard(title, 'Kolikrát někdo na web přišel. Obnovení stránky a proklik uvnitř webu se nepočítají.',
    renderLegend(AUDIENCES) + renderColumnChart(columns, AUDIENCES, title),
    renderTable([periodUnit === 'month' ? 'Měsíc' : 'Den', ...AUDIENCES.map(({ name }) => name)],
      columns.map(({ label, values }) => [label, ...values]).reverse()));
}

/** @param {import('./summarize.js').CountRow[]} rows @param {typeof RANGES[number]} range @param {string} today */
function renderRange(rows, { id, days }, today) {
  const summary = summarize(rows, { today, days });
  const plays = summary.games.reduce((sum, game) => sum + game.plays, 0);
  const visitsNote = 'návštěvy pravděpodobných lidí';
  return `<div class="range" data-range="${id}"${id === DEFAULT_RANGE ? '' : ' hidden'}>
<div class="tiles">
${renderTile('Návštěvy', summary.visits.people, 'pravděpodobně lidé')}
${renderTile('Hrálo se', plays, 'otevření her, která skončila hraním, jen pravděpodobní lidé')}
${renderTile('Neověřené návštěvy', summary.visits.unverified, 'odešli bez kliknutí, lidé i roboti')}
${renderTile('Roboti', summary.visits.bots, 'přiznali se, nebo je prozradil prohlížeč')}
</div>
${renderVisits(summary)}
<div class="pair">
${renderRanking('Otevření podle stránek', 'jen pravděpodobní lidé', summary.pages, key => PAGE_NAMES[key] || key)}
${renderGames(summary.games)}
${renderRanking('Odkud přišli', visitsNote, summary.sources, key => SOURCE_NAMES[key] || key)}
${renderRanking('Země', visitsNote, foldSmallCountries(summary.countries), key => key === 'other' ? 'ostatní' : getCountryName(key))}
${renderRanking('Mobil a počítač', visitsNote, summary.devices, key => DEVICE_NAMES[key] || key)}
</div>
</div>`;
}

/** @param {number | null} lastRecordAt @param {ReportOptions} options */
function renderNotices(lastRecordAt, { downloadedAt, isStale, isSample, isLocal }) {
  const notices = [];
  if (isSample) notices.push(['', 'Ukázka. Všechno na téhle stránce je smyšlené, ukazuje jen podobu přehledu.']);
  if (isLocal) notices.push(['', 'Čísla z místní zkušební databáze, ne z ostrého webu.']);
  if (isStale) {
    notices.push(['warning', `Nová čísla se nepodařilo stáhnout, tahle jsou z ${formatDateTime(downloadedAt)}. ${DOWNLOAD_HELP}`]);
  }
  if (lastRecordAt === null) {
    notices.push(['warning', 'Zatím nepřišel žádný záznam. Jestli je měření nasazené déle než den, něco nefunguje.']);
  } else if (downloadedAt.getTime() - lastRecordAt > SILENCE_WARNING_HOURS * 60 * 60 * 1000) {
    notices.push(['warning', `Poslední záznam je starší než ${SILENCE_WARNING_HOURS} hodin. Měření možná neběží.`]);
  }
  return notices.map(([kind, text]) =>
    `<p class="notice${kind && ' ' + kind}">${kind ? '<span aria-hidden="true">⚠</span> ' : ''}${escapeHtml(text)}</p>`).join('');
}

function renderRangeSwitch() {
  return `<div class="ranges" role="group" aria-label="Období">${RANGES.map(({ id, name }) =>
    `<button type="button" data-show-range="${id}" aria-pressed="${id === DEFAULT_RANGE}">${name}</button>`).join('')}</div>`;
}

/**
 * @typedef {{ now: Date, downloadedAt: Date, isStale?: boolean, isSample?: boolean, isLocal?: boolean }} ReportOptions
 *   isStale: čísla se nepodařilo stáhnout a ukazují se naposledy stažená; isSample: smyšlená čísla;
 *   isLocal: čísla z místní zkušební databáze
 */

/** @param {import('./summarize.js').CountRow[]} rows @param {ReportOptions} options */
export function renderReport(rows, options) {
  const lastRecordAt = rows.length ? Math.max(...rows.map(row => row.last_at)) : null;
  const today = toCzechDay(options.isStale ? options.downloadedAt : options.now);
  const status = lastRecordAt === null ? '' : `Poslední záznam ${formatHour(lastRecordAt)} · `;
  return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Návštěvnost 6&amp;2 Games</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>Návštěvnost 6&amp;2 Games</h1>
<p class="note">${status}staženo ${formatDateTime(options.downloadedAt)} · <a href="${CLOUDFLARE_URL}">grafy Cloudflare</a></p>
</header>
${renderNotices(lastRecordAt, options)}
${rows.length ? renderRangeSwitch() + RANGES.map(range => renderRange(rows, range, today)).join('') : ''}
<footer class="note">Počítají se návštěvy a otevření, ne jednotliví lidé. Kdo přišel a odešel bez kliknutí, je v neověřených.
Roboti, kteří nespouštějí skripty, v číslech nejsou vůbec. S grafy Cloudflare čísla přesně sedět nebudou.</footer>
<div id="tooltip" role="status" hidden></div>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>
`;
}
