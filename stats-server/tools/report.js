// ============================================================
// Přehled návštěvnosti — stáhne denní součty z databáze a otevře místní stránku s grafy.
// ------------------------------------------------------------
// Spuštění:  node stats-server/tools/report.js [--ukazka | --mistni] [--neotevirat]
//   --ukazka      smyšlená čísla, na databázi nesahá
//   --mistni      místní zkušební databáze (npm run dev) místo ostré
//   --neotevirat  stránku jen uloží
// Výstup je v _interni/mereni/prehled/ (mimo git). Když se čísla stáhnout nepovede,
// ukáže naposledy stažená i s radou, co udělat.
// ============================================================
import { exec, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DOWNLOAD_HELP, renderReport } from './report-page.js';
import { createSampleRows } from './sample-rows.js';

/** @typedef {{ rows: import('./summarize.js').CountRow[], downloadedAt: Date, isStale?: boolean }} ReportData */

const SERVER_FOLDER = fileURLToPath(new URL('..', import.meta.url));
const OUTPUT_FOLDER = path.join(SERVER_FOLDER, '..', '_interni', 'mereni', 'prehled');
const WRANGLER = path.join(SERVER_FOLDER, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const DATABASE = '6a2games-stats';
const DOWNLOAD_TIMEOUT_MS = 60 * 1000;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const FLAGS = ['--ukazka', '--mistni', '--neotevirat'];

const CACHE_FILE = path.join(OUTPUT_FOLDER, 'posledni-cisla.json');

/** Přepíše soubor až po úspěšném zápisu, aby při chybě nezůstal prázdný. @param {string} file @param {string} content */
function writeFileSafely(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, content);
  fs.renameSync(`${file}.tmp`, file);
}

/** @param {boolean} isLocal @returns {Promise<import('./summarize.js').CountRow[]>} */
async function downloadRows(isLocal) {
  const { stdout } = await promisify(execFile)(process.execPath, [
    WRANGLER, 'd1', 'execute', DATABASE, isLocal ? '--local' : '--remote', '--json',
    '--command', 'SELECT * FROM daily_counts ORDER BY day',
  ], { cwd: SERVER_FOLDER, timeout: DOWNLOAD_TIMEOUT_MS, maxBuffer: MAX_DOWNLOAD_BYTES });
  return JSON.parse(stdout)[0].results;
}

/** Ostrá čísla; když nejdou stáhnout, naposledy stažená. @returns {Promise<ReportData>} */
async function loadLiveData() {
  let rows;
  try {
    rows = await downloadRows(false);
  } catch (err) {
    console.error(`Čísla se nepodařilo stáhnout. ${DOWNLOAD_HELP}\n`);
    if (!fs.existsSync(CACHE_FILE)) throw err;
    console.error(err instanceof Error ? err.message : err);
    const cached = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    return { rows: cached.rows, downloadedAt: new Date(cached.downloadedAt), isStale: true };
  }
  const data = { rows, downloadedAt: new Date() };
  writeFileSafely(CACHE_FILE, JSON.stringify(data));
  return data;
}

/** @param {string} file */
function openInBrowser(file) {
  // Prázdné uvozovky jsou titulek okna; bez nich by start za titulek vzal cestu.
  exec(`start "" "${file}"`);
}

async function main() {
  const args = process.argv.slice(2);
  const unknownArgs = args.filter(arg => !FLAGS.includes(arg));
  if (unknownArgs.length) throw new Error(`Neznámý parametr: ${unknownArgs.join(' ')} (platí ${FLAGS.join(', ')})`);

  const now = new Date();
  let fileName, html;
  if (args.includes('--ukazka')) {
    fileName = 'ukazka.html';
    html = renderReport(createSampleRows(now), { now, downloadedAt: now, isSample: true });
  } else if (args.includes('--mistni')) {
    fileName = 'prehled-mistni.html';
    html = renderReport(await downloadRows(true), { now, downloadedAt: now, isLocal: true });
  } else {
    const { rows, ...status } = await loadLiveData();
    fileName = 'prehled.html';
    html = renderReport(rows, { now, ...status });
  }
  const file = path.join(OUTPUT_FOLDER, fileName);
  writeFileSafely(file, html);
  console.log(`Přehled je v ${file}`);
  if (!args.includes('--neotevirat')) openInBrowser(file);
}

main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
