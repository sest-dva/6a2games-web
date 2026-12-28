// ============================================================
// Party Survivors — zkušební okno hry: hraje člověk, průběh her se zapisuje
// ------------------------------------------------------------
// Otevře místní hru ve viditelném okně Chromu (scripts/browser/site.js — spojení ven je
// zablokované, do ostrého žebříčku ani do měření návštěvnosti se nic nezapíše) a vloží do ní
// zapisovač z bot.js. Člověk hraje jako obvykle; každou dohranou nebo vzdanou hru skript hned
// připíše jako řádek JSON do výstupního souboru — se stejnými údaji jako hry automatického hráče
// (run.js), takže jdou porovnat. Končí se zavřením okna.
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
const { GAME_PATH, closeLastLine, describeEnd, gameVersion, injectBot, parseArgs, patchLabel } = require('./run');

/**
 * @typedef {import('./run').GamePage} GamePage
 * @typedef {import('./run').HumanRecord} HumanRecord
 * @typedef {{ commit: string, patch: string | null }} GameVariant podoba hry (viz run.js)
 *
 * Řádek výstupního souboru: záznam hry z bot.js a k němu podoba hry, na které se hrálo.
 * @typedef {HumanRecord & GameVariant & { id: string, mobile: boolean, cutOff: boolean,
 *   pageErrors: string[] }} HumanGame
 *
 * Otevřené zkušební okno a všechno, co skript potřebuje k zápisu jeho her. pageErrors: chyby,
 * které stránka ohlásila od poslední dohrané hry; variant: podoba hry, která je ve stránce
 * právě načtená (null, dokud se hra nenačte poprvé); waitingGames: dohrané hry, které se ještě
 * nepodařilo zapsat; writeFailed: poslední zápis selhal (selhání se hlásí jen jednou, ne při
 * každém dalším pokusu).
 * @typedef {{ page: import('playwright-core').Page, pageErrors: string[], outFile: string,
 *   patchFile?: string, log: (message: string) => void, variant: GameVariant | null,
 *   waitingGames: HumanGame[], savedCount: number, writeFailed: boolean }} RecordedWindow
 */

const PLAY_PARAMS = ['out', 'patch'];
const POLL_MS = 1000;                        // jak často skript kontroluje, že zapisovač ve stránce běží
const MAX_FAILED_POLLS = 5;                  // tolikrát po sobě smí kontrola selhat (stránka se zrovna načítá)
const WINDOW_DEVICE = { viewport: null };    // záložka bez pevné velikosti: hra vyplní okno, jak ho má člověk roztažené
const SAVE_GAME_BINDING = 'psSaveHumanGame'; // funkce ve stránce, kterou zapisovač předává dohranou hru skriptu
const RECORDER_BACK_MESSAGE = 'Hra se načetla znovu — zapisování pokračuje.';
const RUNNING_GAME_SKIPPED_MESSAGE = 'Rozehraná hra se nezapíše — začala dřív, než se zapisování vrátilo. Další už ano.';
const SAVED_MESSAGE_START = 'Uloženo:';
const WRITE_FAILED_MESSAGE_START = 'Hru se nepodařilo zapsat';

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
  // Minulý pokus na téhle stránce skončil napůl: začít na čistě načtené stránce, ať se úprava
  // dat neuplatní podruhé.
  if (recorder === 'failed') await page.reload({ waitUntil: 'load' });
  // Úprava dat se čte jednou: z téhož obsahu je otisk v záznamu i to, co se ve stránce spustí.
  const patchBytes = patchFile ? fs.readFileSync(patchFile) : null;
  recorded.variant = { commit: gameVersion(), patch: patchFile && patchBytes ? patchLabel(patchFile, patchBytes) : null };
  await injectBot(page, patchBytes ? patchBytes.toString('utf8') : undefined);
  const skipsRunningGame = await page.evaluate(binding => {
    const gamePage = /** @type {any} */ (window);
    return gamePage.PSBot.recordHumanGames((/** @type {HumanRecord} */ record) => gamePage[binding](record));
  }, SAVE_GAME_BINDING);
  if (skipsRunningGame) recorded.log(RUNNING_GAME_SKIPPED_MESSAGE);
  return true;
}

/**
 * Otevře hru v nové záložce a pustí v ní zapisovač: každou dohranou hru zapíše do `outFile`
 * a ohlásí přes `log`.
 * @param {import('../../../../scripts/browser/site').Site} site
 * @param {import('playwright-core').BrowserContextOptions} device
 * @param {string} outFile
 * @param {{ patchFile?: string, log?: (message: string) => void }} [options]
 * @returns {Promise<RecordedWindow>}
 */
async function openRecordedGame(site, device, outFile, { patchFile, log = console.log } = {}) {
  closeLastLine(outFile);
  const { page, errors } = await openTab(site, device);
  /** @type {RecordedWindow} */
  const recorded = {
    page, pageErrors: errors, outFile, patchFile, log, variant: null, waitingGames: [], savedCount: 0, writeFailed: false,
  };
  try {
    // Stránka předává hru sama hned, jak skončí: kdyby se na ni skript jen ptal, hra dohraná
    // těsně před zavřením okna nebo novým načtením stránky by se ztratila.
    await page.exposeFunction(SAVE_GAME_BINDING, (/** @type {HumanRecord} */ record) => {
      // hru předává zapisovač a ten se pouští až po určení podoby hry (ensureRecorder)
      const variant = /** @type {GameVariant} */ (recorded.variant);
      recorded.waitingGames.push({
        ...record, id: `human|${record.heroId}|${new Date().toISOString()}`, mobile: false, cutOff: false,
        pageErrors: recorded.pageErrors.splice(0), ...variant,
      });
      writeWaitingGames(recorded);
    });
    await page.goto(new URL(GAME_PATH, site.baseUrl).href, { waitUntil: 'load' });
    await ensureRecorder(recorded);
  } catch (err) {
    await page.context().close();
    throw err;
  }
  return recorded;
}

// ---------- Zápis her ----------
/**
 * Jak hra dopadla, pro výpis člověku u okna.
 * @param {HumanGame} game
 */
function describeGame(game) {
  const end = game.conceded ? 'vzdaná hra' : describeEnd(game);
  return `${game.heroId}: ${formatTime(game.survivalSec)}, level ${game.level}, ${end}`;
}

/**
 * Zapíše do výstupu hry, které na zápis čekají. Hra, kterou se zapsat nepodařilo (soubor má
 * zrovna otevřený jiný program), čeká dál a zkusí se při dalším volání. Vrací, jestli je
 * zapsáno všechno.
 * @param {RecordedWindow} recorded
 */
function writeWaitingGames(recorded) {
  const { waitingGames, outFile, log } = recorded;
  while (waitingGames.length) {
    try {
      // zápis, který selhal v půlce, po sobě mohl nechat kus řádku; hra se k němu nesmí přilepit
      if (recorded.writeFailed) closeLastLine(outFile);
      fs.appendFileSync(outFile, JSON.stringify(waitingGames[0]) + '\n');
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (!recorded.writeFailed) log(`${WRITE_FAILED_MESSAGE_START} (${reason}). Zkouším to dál — okno zatím nezavírej.`);
      recorded.writeFailed = true;
      return false;
    }
    recorded.writeFailed = false;
    recorded.savedCount++;
    log(`${SAVED_MESSAGE_START} ${describeGame(/** @type {HumanGame} */ (waitingGames.shift()))}`);
  }
  return true;
}

// ---------- Celý běh ----------
/**
 * Hlídá otevřené okno, dokud ho člověk nezavře: po novém načtení stránky vrací zapisovač
 * a znovu zkouší zápis her, který se nepovedl. Vrací počet uložených her; hra, kterou se
 * nepodařilo zapsat ani po zavření okna, je chyba.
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
        writeWaitingGames(recorded);
        throw err;
      }
    }
    writeWaitingGames(recorded);
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  if (!writeWaitingGames(recorded)) {
    throw new Error(`Do souboru ${recorded.outFile} se nepodařilo zapsat dohrané hry (${recorded.waitingGames.length}).`);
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
    console.log('Zkušební okno hry je otevřené. Hraj jako obvykle — každá dohraná hra se sama uloží.');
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
  RECORDER_BACK_MESSAGE, RUNNING_GAME_SKIPPED_MESSAGE, SAVED_MESSAGE_START, WRITE_FAILED_MESSAGE_START,
  openRecordedGame, watchWindow, writeWaitingGames,
};
