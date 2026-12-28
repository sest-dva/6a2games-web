// ============================================================
// Party Survivors — zkušební okno hry: hraje člověk, průběh her se zapisuje
// ------------------------------------------------------------
// Otevře místní hru ve viditelném okně Chromu (scripts/browser/site.js — spojení ven je
// zablokované, do ostrého žebříčku ani do měření návštěvnosti se nic nezapíše) a vloží do ní
// zapisovač (bot.js a trace.js). Člověk hraje jako obvykle a skript zapisuje dvojí:
//  - výstupní soubor: jeden řádek JSON za hru, hned jak skončí — stejné údaje jako u her
//    automatického hráče (run.js), takže jdou porovnat;
//  - stopu každé hry (složka vedle výstupu, jméno souboru je v řádku hry jako traceFile): kudy
//    člověk šel a co kolem sebe viděl, průběžně během hry. Co záznamy stopy znamenají, popisuje
//    hlavička trace.js. Po zápisu, který napoprvé selhal v půlce (plný disk), může stopa mít
//    jeden nečitelný řádek a po něm několik záznamů podruhé.
// Hra, která se nedohraje (zavřené okno, nové načtení stránky, pád prohlížeče), se zapíše
// v podobě z posledního průběžného zápisu a má cutOff. Končí se zavřením okna.
//
// Spuštění z kořene repa:
//   node games/party-survivors/tools/autoplay/play.js --out <výsledky.jsonl> [--patch <soubor.js>]
// --patch vloží do hry úpravu herních dat jako u run.js — zkouška navržené změny dřív, než se
// udělá ve hře. Výstup smí míchat hry z různých podob hry: každý řádek nese svou (commit, patch).
// Souhrn report.js je jen pro hry automatu a takový soubor nečte.
// ============================================================
'use strict';
/* global window -- funkce předané do stránky běží v prohlížeči */
const fs = require('fs');
const path = require('path');
const { errors: playwrightErrors } = require('playwright-core');
const { openSite, openTab } = require('../../../../scripts/browser/site');
const { formatTime } = require('./report');
const { GAME_PATH, closeLastLine, currentVariant, describeEnd, injectBot, parseArgs, patchLabel } = require('./run');

/**
 * @typedef {import('./run').GamePage} GamePage
 * @typedef {import('./run').HumanRecord} HumanRecord
 * @typedef {import('./run').HumanBatch} HumanBatch
 * @typedef {import('./run').GameVariant} GameVariant
 *
 * Řádek výstupního souboru: záznam hry z bot.js a k němu podoba hry, na které se hrálo. cutOff:
 * hra se nedohrála; traceFile: soubor se stopou hry, cesta od složky výstupu.
 * @typedef {HumanRecord & GameVariant & { id: string, cutOff: boolean, traceFile: string,
 *   pageErrors: string[] }} HumanGame
 *
 * Právě hraná hra: cesta k souboru stopy, podoba hry, na které začala, a její poslední průběžně
 * předaný záznam.
 * @typedef {{ id: string, tracePath: string, variant: GameVariant, record: HumanRecord }} OpenGame
 *
 * Text, který čeká na připsání do souboru; game = hra, kterou tím člověk bude mít uloženou.
 * @typedef {{ file: string, text: string, game?: HumanGame }} WaitingWrite
 *
 * Otevřené zkušební okno a všechno, co skript potřebuje k zápisu jeho her. pageErrors: chyby,
 * které stránka ohlásila od poslední uložené hry; variant: podoba hry, která je ve stránce
 * právě načtená (null, dokud se hra nenačte poprvé); writeFailed: poslední zápis selhal
 * (selhání se hlásí jen jednou, ne při každém dalším pokusu).
 * @typedef {{ page: import('playwright-core').Page, pageErrors: string[], outFile: string,
 *   patchFile?: string, log: (message: string) => void, variant: GameVariant | null,
 *   openGame: OpenGame | null, waitingWrites: WaitingWrite[], savedCount: number,
 *   writeFailed: boolean }} RecordedWindow
 */

const PLAY_PARAMS = ['out', 'patch'];
const POLL_MS = 1000;                        // jak často skript kontroluje, že zapisovač ve stránce běží
const MAX_FAILED_POLLS = 5;                  // tolikrát po sobě smí kontrola selhat (stránka se zrovna načítá)
const WINDOW_DEVICE = { viewport: null };    // záložka bez pevné velikosti: hra vyplní okno, jak ho má člověk roztažené
const SAVE_BATCH_BINDING = 'psSaveHumanBatch'; // funkce ve stránce, kterou zapisovač předává části zápisu skriptu
const TRACE_DIR_SUFFIX = '-stopy';           // složka se stopami her = jméno výstupního souboru a tahle přípona
const RECORDER_BACK_MESSAGE = 'Hra se načetla znovu — zapisování pokračuje.';
const RUNNING_GAME_SKIPPED_MESSAGE = 'Rozehraná hra se nezapíše — začala dřív, než se zapisování vrátilo. Další už ano.';
const SAVED_MESSAGE_START = 'Uloženo:';
const WRITE_FAILED_MESSAGE_START = 'Hru se nepodařilo zapsat';
const TRACE_FAILED_MESSAGE = 'Pozor: podrobná stopa téhle hry není celá (chyba je v záznamu hry). Dej o tom vědět Claudovi.';

// ---------- Zapisovač ve stránce ----------
/**
 * Pustí ve stránce hry zapisovač her člověka (a úpravu dat), pokud v ní ještě neběží. Po novém
 * načtení stránky — F5, návrat z rozcestníku — je potřeba znovu; hra i úprava dat se mezitím
 * na disku mohly změnit, proto se znovu určí i podoba hry. Hru, kterou člověk mezitím stihl
 * rozehrát, zapisovač přeskočí a okno to ohlásí. Vrací, jestli zapisovač pouštěl.
 * @param {RecordedWindow} recorded
 */
async function ensureRecorder(recorded) {
  const { page, patchFile } = recorded;
  if (!new URL(page.url()).pathname.endsWith(GAME_PATH)) return false;
  // Samotný window.PSBot nestačí: po úpravě dat, která spadla, ve stránce je, ale nezapisuje.
  const recorder = await page.evaluate(() => {
    const bot = /** @type {GamePage} */ (window).PSBot;
    return !bot ? 'missing' : bot.isRecordingHumanGames() ? 'recording' : 'failed';
  });
  if (recorder === 'recording') return false;
  // Nová stránka bez zapisovače: hra rozehraná na té předchozí už pokračovat nebude.
  saveUnfinishedGame(recorded);
  // Minulý pokus na téhle stránce skončil napůl: začít na čistě načtené stránce, ať se úprava
  // dat neuplatní podruhé.
  if (recorder === 'failed') await page.reload({ waitUntil: 'load' });
  // Úprava dat se čte jednou: z téhož obsahu je otisk v záznamu i to, co se ve stránce spustí.
  const patchBytes = patchFile ? fs.readFileSync(patchFile) : null;
  recorded.variant = currentVariant(patchFile && patchBytes ? patchLabel(patchFile, patchBytes) : null);
  await injectBot(page, patchBytes ? patchBytes.toString('utf8') : undefined);
  const skipsRunningGame = await page.evaluate(binding => {
    const gamePage = /** @type {any} */ (window);
    return gamePage.PSBot.recordHumanGames((/** @type {HumanBatch} */ batch) => gamePage[binding](batch));
  }, SAVE_BATCH_BINDING);
  if (skipsRunningGame) recorded.log(RUNNING_GAME_SKIPPED_MESSAGE);
  return true;
}

/**
 * Otevře hru v nové záložce a pustí v ní zapisovač: každou hru zapíše do `outFile`, její stopu
 * do složky vedle něj a uložení ohlásí přes `log`.
 * @param {import('../../../../scripts/browser/site').Site} site
 * @param {import('playwright-core').BrowserContextOptions} device
 * @param {string} outFile
 * @param {{ patchFile?: string, log?: (message: string) => void }} [options]
 * @returns {Promise<RecordedWindow>}
 */
async function openRecordedGame(site, device, outFile, { patchFile, log = console.log } = {}) {
  closeLastLine(outFile);
  fs.mkdirSync(traceDir(outFile), { recursive: true });
  const { page, errors } = await openTab(site, device);
  /** @type {RecordedWindow} */
  const recorded = {
    page, pageErrors: errors, outFile, patchFile, log, variant: null,
    openGame: null, waitingWrites: [], savedCount: 0, writeFailed: false,
  };
  try {
    // Stránka předává zápis sama: kdyby se na něj skript jen ptal, konec hry těsně před zavřením
    // okna nebo novým načtením stránky by se ztratil.
    await page.exposeFunction(SAVE_BATCH_BINDING, (/** @type {HumanBatch} */ batch) => receiveBatch(recorded, batch));
    await page.goto(new URL(GAME_PATH, site.baseUrl).href, { waitUntil: 'load' });
    await ensureRecorder(recorded);
  } catch (err) {
    await page.context().close();
    throw err;
  }
  return recorded;
}

// ---------- Převzetí zápisu ze stránky ----------
/** @param {string} outFile */
const traceDir = outFile => path.join(path.dirname(outFile), path.basename(outFile, path.extname(outFile)) + TRACE_DIR_SUFFIX);

/**
 * Převezme od stránky část zápisu hry; první část novou hru zakládá, poslední ji uzavírá.
 * @param {RecordedWindow} recorded
 * @param {HumanBatch} batch
 */
function receiveBatch(recorded, { entries, record, isFinished }) {
  if (!recorded.openGame) {
    const startedAt = new Date().toISOString();
    recorded.openGame = {
      id: `human|${record.heroId}|${startedAt}`,
      tracePath: path.join(traceDir(recorded.outFile), `${startedAt.replaceAll(':', '-')}-${record.heroId}.jsonl`),
      // zápis předává zapisovač a ten se pouští až po určení podoby hry (ensureRecorder)
      variant: /** @type {GameVariant} */ (recorded.variant),
      record,
    };
  }
  recorded.openGame.record = record;
  if (entries.length) {
    recorded.waitingWrites.push({
      file: recorded.openGame.tracePath, text: entries.map(entry => JSON.stringify(entry) + '\n').join(''),
    });
  }
  if (isFinished) closeOpenGame(recorded, { cutOff: false });
  writeWaiting(recorded);
}

/**
 * Uzavře právě hranou hru (je-li nějaká) a zařadí ji k zápisu do výstupu; další část zápisu už
 * založí novou.
 * @param {RecordedWindow} recorded @param {{ cutOff: boolean }} end
 */
function closeOpenGame(recorded, { cutOff }) {
  if (!recorded.openGame) return;
  const { id, tracePath, variant, record } = recorded.openGame;
  /** @type {HumanGame} */
  const game = {
    ...record, id, cutOff, traceFile: path.relative(path.dirname(recorded.outFile), tracePath).replaceAll('\\', '/'),
    pageErrors: recorded.pageErrors.splice(0), ...variant,
  };
  recorded.waitingWrites.push({ file: recorded.outFile, text: JSON.stringify(game) + '\n', game });
  recorded.openGame = null;
}

/**
 * Uloží hru, která se už nedohraje (je-li nějaká), v podobě z posledního průběžného zápisu.
 * Vrací, jestli je zapsáno všechno, co na zápis čekalo.
 * @param {RecordedWindow} recorded
 */
function saveUnfinishedGame(recorded) {
  closeOpenGame(recorded, { cutOff: true });
  return writeWaiting(recorded);
}

// ---------- Zápis na disk ----------
/**
 * Jak hra dopadla, pro výpis člověku u okna.
 * @param {HumanGame} game
 */
function describeGame(game) {
  const end = game.cutOff ? 'nedohraná hra' : game.conceded ? 'vzdaná hra' : describeEnd(game);
  return `${game.heroId}: ${formatTime(game.survivalSec)}, level ${game.level}, ${end}`;
}

/**
 * Zapíše po řadě všechno, co na zápis čeká. Co se zapsat nepodařilo (soubor má zrovna otevřený
 * jiný program), čeká dál a zkusí se při dalším volání. Vrací, jestli je zapsáno všechno.
 * @param {RecordedWindow} recorded
 */
function writeWaiting(recorded) {
  const { waitingWrites, log } = recorded;
  while (waitingWrites.length) {
    const { file, text, game } = waitingWrites[0];
    try {
      // zápis, který selhal v půlce, po sobě mohl nechat kus řádku; další text se k němu nesmí přilepit
      if (recorded.writeFailed) closeLastLine(file);
      fs.appendFileSync(file, text);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (!recorded.writeFailed) log(`${WRITE_FAILED_MESSAGE_START} (${reason}). Zkouším to dál — okno zatím nezavírej.`);
      recorded.writeFailed = true;
      return false;
    }
    recorded.writeFailed = false;
    waitingWrites.shift();
    if (!game) continue;
    recorded.savedCount++;
    log(`${SAVED_MESSAGE_START} ${describeGame(game)}`);
    if (game.traceError) log(TRACE_FAILED_MESSAGE);
  }
  return true;
}

// ---------- Celý běh ----------
/**
 * Hlídá otevřené okno, dokud ho člověk nezavře: po novém načtení stránky vrací zapisovač
 * a znovu zkouší zápis, který se nepovedl. Hru, kterou člověk zavřením okna přerušil, uloží
 * jako nedohranou. Vrací počet uložených her; co se nepodařilo zapsat ani po zavření okna, je chyba.
 * @param {RecordedWindow} recorded
 * @param {{ pollMs?: number }} [options]
 */
async function watchWindow(recorded, { pollMs = POLL_MS } = {}) {
  const { page, log } = recorded;
  let failedPolls = 0;
  while (!page.isClosed()) {
    try {
      if (await ensureRecorder(recorded)) log(RECORDER_BACK_MESSAGE);
      failedPolls = 0;
    } catch (err) {
      // Kontrola selže, když se stránka zrovna načítá nebo zavírá. Hra, která se jen dlouho
      // načítá (schované okno nekreslí), chyba není. Trvalé selhání (třeba úprava dat, která po
      // novém načtení spadne) chyba je — jinak by se hrálo bez zápisu.
      if (page.isClosed()) break;
      const isStillLoading = err instanceof playwrightErrors.TimeoutError;
      if (!isStillLoading && ++failedPolls >= MAX_FAILED_POLLS) {
        saveUnfinishedGame(recorded);
        throw err;
      }
    }
    writeWaiting(recorded);
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  if (!saveUnfinishedGame(recorded)) {
    throw new Error(`Do souboru ${recorded.waitingWrites[0].file} se nepodařilo zapsat odehrané hry.`);
  }
  return recorded.savedCount;
}

async function main() {
  const { values, switches } = parseArgs(process.argv.slice(2));
  const unknown = [...Object.keys(values).filter(key => !PLAY_PARAMS.includes(key)), ...switches];
  if (unknown.length) throw new Error(`Zkušební okno nezná parametry: ${unknown.map(key => '--' + key).join(', ')}`);
  const { out, patch } = values;
  if (!out) throw new Error('Chybí --out <soubor s výsledky>.');
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });

  const site = await openSite({ visible: true });
  try {
    const recorded = await openRecordedGame(site, WINDOW_DEVICE, out, { patchFile: patch });
    console.log('Zkušební okno hry je otevřené. Hraj jako obvykle — každá hra se sama uloží.');
    console.log(patch ? `Hraje se s úpravou ${path.basename(patch)}.` : 'Hraje se hra bez úprav.');
    console.log('Až skončíš, zavři okno prohlížeče.');
    const savedCount = await watchWindow(recorded);
    console.log(`Uloženo her: ${savedCount} (${out}).`);
  } finally {
    await site.close();
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  RECORDER_BACK_MESSAGE, RUNNING_GAME_SKIPPED_MESSAGE, SAVED_MESSAGE_START, TRACE_FAILED_MESSAGE, WRITE_FAILED_MESSAGE_START,
  openRecordedGame, watchWindow, writeWaiting,
};
