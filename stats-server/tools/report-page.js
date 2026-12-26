// Stránka přehledu návštěvnosti: jeden HTML soubor s denními součty, který nic nenačítá.
// Vybrané období z nich počítá až prohlížeč (page/client.js).
import fs from 'node:fs';
import { toCzechDay } from '../src/classify.js';
import { escapeHtml } from './charts.js';

/** @param {string} file */
const readToolFile = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const STYLE = readToolFile('page/style.css');

const CLOUDFLARE_URL = 'https://dash.cloudflare.com/?to=/:account/web-analytics';
const SILENCE_WARNING_HOURS = 48;
export const DOWNLOAD_HELP = 'Nejspíš vypršelo přihlášení: ve složce _interni\\mereni dvojklikni na ' +
  '„Přihlásit ke Cloudflare.bat“, v prohlížeči potvrď přístup a přehled spusť znovu. Může to být i výpadek internetu.';
/**
 * @typedef {{ now: Date, downloadedAt: Date, isStale?: boolean, isSample?: boolean, isLocal?: boolean }} ReportOptions
 *   isStale: čísla se nepodařilo stáhnout a ukazují se naposledy stažená; isSample: smyšlená čísla;
 *   isLocal: čísla z místní zkušební databáze
 */

// ---------- Skript stránky ----------
// Moduly pro prohlížeč, každý až za těmi, které používá. Skončí ve společném prostoru jmen, takže:
// import na jeden řádek a bez přejmenování, vyvážet jen const a function, jména na nejvyšší
// úrovni se mezi moduly nesmějí opakovat (hlídá test platnosti skriptu).
const CLIENT_MODULES = ['ranges.js', 'charts.js', 'summarize.js', 'range-view.js', 'page/client.js'];

/** Spojí moduly do jednoho skriptu: stránka se otevírá z disku a tam prohlížeč moduly nenačte. */
function bundleClientScript() {
  const sources = CLIENT_MODULES.map(file => readToolFile(file)
    .replace(/^import .*;$/gm, '')
    .replace(/^export (?=const|function)/gm, ''));
  return `(function () {\n'use strict';\n${sources.join('\n')}\n})();`;
}

/** Data do značky script; bez znaku < ji žádná hodnota nemůže předčasně ukončit. @param {unknown} data */
const toScriptJson = data => JSON.stringify(data).replaceAll('<', '\\u003c');

// ---------- Datum a čas ----------
const CZECH_DATE = { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' };
const DATE = new Intl.DateTimeFormat('cs-CZ', /** @type {Intl.DateTimeFormatOptions} */ (CZECH_DATE));
const DATE_TIME = new Intl.DateTimeFormat('cs-CZ',
  /** @type {Intl.DateTimeFormatOptions} */ ({ ...CZECH_DATE, hour: 'numeric', minute: '2-digit' }));
const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: 'numeric' });
/** @param {Date} date */
const formatDateTime = date => DATE_TIME.format(date).replaceAll('\u00a0', ' ');

/** Hodina, na kterou je čas záznamu zaokrouhlený dolů. @param {number} time */
function formatHour(time) {
  return `${DATE.format(time).replaceAll('\u00a0', ' ')} po ${Number(HOUR.format(time))}. hodině`;
}

// ---------- Upozornění ----------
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

// ---------- Stránka ----------
const RANGE_CONTROLS = `<div class="ranges" role="group" aria-label="Období">
<button type="button" id="range-back" aria-label="Předchozí období">‹</button>
<button type="button" id="range-forward" aria-label="Následující období">›</button>
<select id="range-preset" aria-label="Období z nabídky"></select>
<label>od <input type="date" id="range-from" required></label>
<label>do <input type="date" id="range-to" required></label>
<span class="note" id="range-note"></span>
</div>
<main id="range-content"></main>`;

/** @param {import('./summarize.js').CountRow[]} rows @param {ReportOptions} options */
export function renderReport(rows, options) {
  const lastRecordAt = rows.length ? Math.max(...rows.map(row => row.last_at)) : null;
  // U dříve stažených čísel by dny po stažení vypadaly jako dny bez návštěv.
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
${rows.length ? RANGE_CONTROLS : ''}
<footer class="note">Počítají se návštěvy a otevření, ne jednotliví lidé. Kdo přišel a odešel bez kliknutí, je v neověřených.
Roboti, kteří nespouštějí skripty, v číslech nejsou vůbec. S grafy Cloudflare čísla přesně sedět nebudou.</footer>
<div id="tooltip" role="status" hidden></div>
${rows.length ? `<script type="application/json" id="report-data">${toScriptJson({ today, rows })}</script>
<script>${bundleClientScript()}</script>` : ''}
</body>
</html>
`;
}
