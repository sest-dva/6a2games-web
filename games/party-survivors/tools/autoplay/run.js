// ============================================================
// Party Survivors — automatický hráč: spouštění her a zápis výsledků
// ------------------------------------------------------------
// Otevře skutečnou hru v Chromu (scripts/browser/site.js — spojení ven je zablokované, do
// ostrého žebříčku se nic nezapíše), vloží do ní hráče z bot.js a odehraje zadané hry po
// jedné. Výsledek každé hry připíše jako řádek JSON do výstupního souboru; hry, které
// v něm už jsou, přeskočí, takže běh jde přerušit a pustit znovu.
//
// Spuštění z kořene repa:
//   node games/party-survivors/tools/autoplay/run.js --plan <plán.json> --out <výsledky.jsonl>
//   node games/party-survivors/tools/autoplay/run.js --hero fjodor --out <výsledky.jsonl>
//       [--skill average] [--policy focus] [--seed 1] [--prefer-card passive:kebab]
//       [--mobile] [--realtime] [--trace]
// K oběma jde přidat (parametry jedné hry se s plánem kombinovat nedají):
//   --max-min <minut>   delší hru běh utne (pojistka proti hře, která neskončí); utne i hru,
//                       které se zastavil čas;
//   --run-min <minut>   po téhle době běh nezačne další hru a čistě skončí (další spuštění naváže);
//   --patch <soubor.js> vloží do stránky před začátkem hry skript, který upraví herní data
//                       (PS.BALANCE, PS.ATTACKS…) — zkouška navržené změny balancu bez zásahu do
//                       hry. Název souboru s otiskem obsahu se zapíše do výsledku a název se
//                       přidá k id hry.
// Jeden výstupní soubor patří jedné podobě hry (verze hry a hráče, úprava dat): na výstup
// z jiné podoby běh nenaváže a skončí chybou.
// Hry, které hraje člověk, zapisuje stejným záznamem zkušební okno (play.js vedle).
// Plán = pole her { id, heroId, skill, policy, seed, part?, mobile?, preferCard?, realtime?, trace? }.
// Bez --realtime běží hra zrychleně pevným krokem a bez kreslení.
// ============================================================
'use strict';
/* global window -- funkce předané do stránky běží v prohlížeči */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { MOBILE_LANDSCAPE, PC, openSite, openTab } = require('../../../../scripts/browser/site');
const { ROOT } = require('../../../../scripts/lib/repo-files');
const { formatTime, parseResults } = require('./report');

/**
 * Hra k odehrání: položka plánu, nebo hra složená z parametrů.
 * @typedef {{ id: string, heroId: string, skill: string, policy: string, seed: number, part?: string,
 *   mobile?: boolean, realtime?: boolean, trace?: boolean, preferCard?: string, patch?: string }} PlannedGame
 *
 * Zadání hry pro hráče ve stránce (bot.js, start).
 * @typedef {{ heroId: string, skill: string, policy: string, seed: number, preferCard?: string,
 *   joystick: boolean, trace: boolean, realtime: boolean }} BotOptions
 *
 * Souboj s bossem, jak ho zapisuje bot.js. bossHpLeft (díl životů bosse, 0–1) má jen souboj,
 * který hráč nedohrál.
 * @typedef {{ number: number, startedAt: number, survivalTime: number, hpAtStart: number, level: number,
 *   hpLost: number, won: boolean, durationSec: number, ringRadiusAtEnd: number, boss: string | null,
 *   bossHpLeft?: number }} BossFight
 *
 * Záznam hry z bot.js. diedInBossFight: číslo souboje, ve kterém hráč umřel (0 = mimo souboj,
 * nebo hra neskončila smrtí); hp: vzorky [sekunda, životy, nejvíc životů, nepřátel].
 * @typedef {BotOptions & { survivalSec: number, gameSec: number, level: number, kills: number,
 *   diedInBossFight: number, stalemate?: boolean, bossFights: BossFight[],
 *   damageTaken: Record<string, number>, hp: number[][], fightTrace?: number[][],
 *   picks: { level: number, atSec: number, picked: string, offered: string[] }[],
 *   powerups: { atSec: number, id: string }[], rundas: { atSec: number, rewards: string[] }[],
 *   lastHits: { at: number, source: string, lost: number }[],
 *   weapons: { id: string, level: number, perks: Record<string, number>, damage: number, kills: number }[],
 *   passives: Record<string, number> }} BotRecord
 *
 * Odehraná hra: záznam z bot.js a k němu, co se hrálo a jak běh dopadl. cutOff: hru utnul běh
 * (trvala přes --max-min, nebo se jí zastavil čas); pageErrors: chyby, které stránka během hry
 * ohlásila.
 * @typedef {BotRecord & { id: string, part?: string, mobile: boolean, cutOff: boolean,
 *   wallSec: number, pageErrors: string[] }} PlayedGame
 *
 * Řádek výstupního souboru: odehraná hra a podoba hry, na které se hrála. commit: verze hry
 * a hráče (viz gameVersion); patch: úprava dat (viz patchLabel), nebo null.
 * @typedef {PlayedGame & GameVariant} GameRecord
 *
 * Podoba hry. commit: verze hry i hráče dohromady (ladění hráče ji mění); gameCommit: verze
 * samotné hry — podle ní se pozná, že člověk a automat hráli tutéž hru; patch: úprava dat.
 * @typedef {{ commit: string, gameCommit: string, patch: string | null }} GameVariant
 *
 * Záznam hry, kterou hrál člověk (zkušební okno, play.js): stejný jako u automatu, jen bez
 * semínka náhody, s dotykovým displejem podle skutečnosti a s příznakem vzdané hry. traceError:
 * chyba, na které skončila podrobná stopa (trace.js).
 * @typedef {Omit<BotRecord, 'seed'> & { seed: null, mobile: boolean, finished: boolean,
 *   conceded?: boolean, traceError?: string }} HumanRecord
 *
 * Část zápisu hry člověka, jak ji stránka průběžně předává: nové záznamy stopy (popis
 * v hlavičce trace.js) a dosavadní, na konci hry hotový záznam.
 * @typedef {{ entries: { type: string, t: number }[], record: HumanRecord, isFinished: boolean }} HumanBatch
 *
 * Stránka hry, jak ji vidí funkce posílané do prohlížeče: hra z main.js a hráč vložený z bot.js.
 * @typedef {{ start(options: BotOptions): void, runFast(maxSteps: number): boolean,
 *   isFinished(): boolean, gameSec(): number, takeRecord(): BotRecord,
 *   recordHumanGames(onBatch: (batch: HumanBatch) => void): boolean,
 *   isRecordingHumanGames(): boolean }} PSBot
 * @typedef {typeof window & { PSBot: PSBot, __psGame: any }} GamePage
 */

const GAME_PATH = 'games/party-survivors/partysurvivors.html';
const PAGE_SCRIPTS = ['trace.js', 'bot.js'].map(name => path.join(__dirname, name)); // bot.js si při načtení bere funkce z trace.js
const FAST_STEPS_PER_CALL = 600;   // 10 s hry na jedno volání stránky — prohlížeč mezi nimi stihne dýchat
const REALTIME_POLL_MS = 2000;
const MAX_STUCK_POLLS = 5;         // tolikrát po sobě smí hra hlásit stejný čas (překryv Rundy chvíli trvá)
const MAX_FAILURES_IN_ROW = 3;     // po tolika hrách, které spadly za sebou, běh skončí (chyba je v zadání nebo prohlížeči)
const DEFAULT_MAX_GAME_MIN = 40;
const DEFAULTS = { skill: 'average', policy: 'focus', seed: 1 };
const SWITCHES = ['mobile', 'realtime', 'trace'];                        // parametry bez hodnoty
const VALUE_PARAMS = ['plan', 'out', 'hero', 'skill', 'policy', 'seed',  // parametry s hodnotou
  'prefer-card', 'max-min', 'run-min', 'patch'];
const RUN_PARAMS = ['plan', 'out', 'max-min', 'run-min', 'patch'];       // platí pro celý běh; ostatní zadávají jednu hru
const PLAN_KEYS = ['id', 'part', 'heroId', 'skill', 'policy', 'seed', 'mobile', 'realtime', 'trace', 'preferCard'];
// soubory, které určují, co se měří: hra s Phaserem a hráč sám
const GAME_PATHS = ['games/party-survivors/js', 'games/party-survivors/partysurvivors.html', 'vendor/phaser'];
const PLAYER_PATH = 'games/party-survivors/tools/autoplay';

// ---------- Parametry příkazové řádky ----------
/**
 * Rozebere parametry: `values` jsou hodnoty parametrů (--klíč hodnota), `switches` zadané přepínače.
 * Neznámý parametr je chyba — překlep by jinak tiše spustil jiné měření.
 * @param {string[]} argv
 */
function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const values = {};
  /** @type {Set<string>} */
  const switches = new Set();
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].startsWith('--') ? argv[i].slice(2) : '';
    const hasValue = i + 1 < argv.length && !argv[i + 1].startsWith('--');
    if (SWITCHES.includes(key)) switches.add(key);
    else if (!VALUE_PARAMS.includes(key)) throw new Error(`Neznámý parametr: ${argv[i]}`);
    else if (!hasValue) throw new Error(`Parametr ${argv[i]} potřebuje hodnotu.`);
    else values[key] = argv[++i];
  }
  return { values, switches };
}

/**
 * Číselná hodnota parametru; když parametr chybí, `fallback`.
 * @param {Record<string, string>} values @param {string} key @param {number} fallback
 */
function numberParam(values, key, fallback) {
  if (values[key] === undefined) return fallback;
  const number = Number(values[key]);
  if (Number.isNaN(number)) throw new Error(`Parametr --${key} musí být číslo, ne „${values[key]}“.`);
  return number;
}

/**
 * Seznam her k odehrání: z plánu, nebo jedna hra z parametrů.
 * @param {ReturnType<typeof parseArgs>} args
 * @returns {PlannedGame[]}
 */
function readGames({ values, switches }) {
  if (values.plan) {
    const gameParams = [...Object.keys(values).filter(key => !RUN_PARAMS.includes(key)), ...switches];
    // plán zadává hry celé; parametr navíc by se tiše ztratil
    if (gameParams.length) throw new Error(`S --plan nejde kombinovat: ${gameParams.map(key => '--' + key).join(', ')}`);
    return checkPlan(JSON.parse(fs.readFileSync(values.plan, 'utf8')));
  }
  if (!values.hero) throw new Error('Chybí --plan <soubor> nebo --hero <id hrdiny>.');
  const game = {
    heroId: values.hero,
    skill: values.skill || DEFAULTS.skill,
    policy: values.policy || DEFAULTS.policy,
    seed: numberParam(values, 'seed', DEFAULTS.seed),
    mobile: switches.has('mobile'),
    realtime: switches.has('realtime'),
    trace: switches.has('trace'),
    preferCard: values['prefer-card'],
  };
  const id = [game.heroId, game.skill, game.policy, game.preferCard, game.mobile ? 'mobil' : 'pc',
    game.realtime ? 'realtime' : 'fast', game.trace ? 'trace' : undefined, game.seed]
    .filter(part => part !== undefined).join('|');
  return [{ ...game, id }];
}

/**
 * Ověří plán měření: překlep v něm by jinak tiše spustil jiné měření, stejně jako překlep
 * v parametru. Hrdinu, šikovnost, strategii a kartu ověří až hráč ve stránce.
 * @param {any} plan
 * @returns {PlannedGame[]}
 */
function checkPlan(plan) {
  if (!Array.isArray(plan)) throw new Error('Plán musí být pole her.');
  const ids = new Set();
  plan.forEach((game, index) => {
    const where = `Hra č. ${index + 1} v plánu`;
    if (typeof game.id !== 'string' || !game.id) throw new Error(`${where} nemá id.`);
    if (ids.has(game.id)) throw new Error(`${where} má stejné id jako jiná: ${game.id}`);
    ids.add(game.id);
    if (typeof game.seed !== 'number') throw new Error(`${where} (${game.id}) nemá číselné semínko.`);
    const unknownKeys = Object.keys(game).filter(key => !PLAN_KEYS.includes(key));
    if (unknownKeys.length) throw new Error(`${where} (${game.id}) má neznámé pole: ${unknownKeys.join(', ')}`);
  });
  return plan;
}

// ---------- Podoba hry a výstupní soubor ----------
/** @param {string | Buffer} content */
const shortHash = content => crypto.createHash('sha1').update(content).digest('hex').slice(0, 6);

/**
 * Verze souborů na daných cestách: poslední commit, který je změnil, a za plusem otisk změn,
 * které v gitu ještě nejsou (hraje se z pracovní složky) — dvě různé rozdělané podoby tak mají
 * různou verzi.
 * @param {string[]} paths
 */
function filesVersion(paths) {
  /** @param {string[]} args */
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  const lastCommit = git(['log', '-1', '--format=%h', '--', ...paths]).trim();
  const uncommitted = git(['diff', 'HEAD', '--', ...paths]);
  return uncommitted ? `${lastCommit}+${shortHash(uncommitted)}` : lastCommit;
}

/**
 * Podoba hry, jaká je právě v pracovní složce.
 * @param {string | null} patch jméno úpravy dat (viz patchLabel)
 * @returns {GameVariant}
 */
function currentVariant(patch) {
  return { commit: filesVersion([...GAME_PATHS, PLAYER_PATH]), gameCommit: filesVersion(GAME_PATHS), patch };
}

/**
 * Jméno úpravy dat pro výsledky: název souboru a otisk obsahu — upravený soubor se stejným
 * názvem je jiná úprava. Obsah předá volající, který soubor už přečetl a chce otisk téhož čtení.
 * @param {string} patchFile
 * @param {Buffer} [content]
 */
const patchLabel = (patchFile, content = fs.readFileSync(patchFile)) => `${path.basename(patchFile)}@${shortHash(content)}`;

/**
 * Běh zabitý uprostřed zápisu nechá poslední řádek výstupu nedopsaný; další záznam se k němu
 * nesmí přilepit. Výstup, který ještě není, nechá být.
 * @param {string} outFile
 */
function closeLastLine(outFile) {
  if (!fs.existsSync(outFile)) return;
  const text = fs.readFileSync(outFile, 'utf8');
  if (text && !text.endsWith('\n')) fs.appendFileSync(outFile, '\n');
}

/**
 * Id her, které už ve výstupu jsou. Výstup s hrami z jiné podoby hry (verze, úprava dat)
 * odmítne — navázáním by se v něm smíchaly.
 * @param {string} outFile
 * @param {Pick<GameVariant, 'commit' | 'patch'>} variant podoba hry, která se teď měří
 * @returns {Set<string>}
 */
function readFinishedIds(outFile, variant) {
  if (!fs.existsSync(outFile)) return new Set();
  closeLastLine(outFile);
  const { games: records, damagedLines } = parseResults(fs.readFileSync(outFile, 'utf8'));
  if (damagedLines) console.warn(`Výstup má nečitelné řádky (${damagedLines}, přerušený zápis) — jejich hry se odehrají znovu.`);
  const other = records.find(record => record.commit !== variant.commit || (record.patch || null) !== variant.patch);
  if (other) {
    throw new Error(`Výstup ${outFile} obsahuje hry z jiné podoby hry (verze ${other.commit}, úprava dat `
      + `${other.patch || 'žádná'}); teď se měří verze ${variant.commit}, úprava dat ${variant.patch || 'žádná'}. `
      + 'Pro jinou podobu hry použij jiný soubor.');
  }
  return new Set(records.map(record => record.id));
}

/**
 * Jak hra skončila, pro výpis průběhu běhu.
 * @param {Pick<PlayedGame, 'cutOff' | 'stalemate' | 'bossFights' | 'diedInBossFight'>} record
 */
function describeEnd(record) {
  if (record.cutOff) return 'UTNUTO';
  if (record.stalemate) return `pat u bosse č. ${record.bossFights.length}`;
  return record.diedInBossFight ? `smrt u bosse č. ${record.diedInBossFight}` : 'smrt mimo souboj';
}

// ---------- Jedna hra ----------
/**
 * Na načtené stránce hry počká na menu a vloží do ní automatického hráče se zapisovačem
 * (PAGE_SCRIPTS), případně i úpravu dat.
 * @param {import('playwright-core').Page} page
 * @param {string} [patchSource] text úpravy herních dat (obsah souboru z --patch)
 */
async function injectBot(page, patchSource) {
  // Hra je připravená, jakmile běží jiná scéna než načítací (po načtení stránky je to menu).
  await page.waitForFunction(() => {
    const phaserGame = /** @type {GamePage} */ (window).__psGame;
    return phaserGame && phaserGame.isBooted
      && phaserGame.scene.getScenes(true).some((/** @type {any} */ scene) => scene.scene.key !== 'Boot');
  });
  for (const script of PAGE_SCRIPTS) await page.addScriptTag({ path: script });
  // Úprava dat se spouští tak, aby její chyba shodila hru: napůl provedená úprava by jinak
  // dala výsledky, které se tváří jako platné. Text skriptu jde jako argument — samotný text
  // by Playwright vyhodnotil a výsledek, je-li to funkce, ještě zavolal.
  if (patchSource) await page.evaluate(source => { (0, eval)(source); }, patchSource);
}

/**
 * Na načtené stránce hry spustí zadanou hru s automatickým hráčem.
 * @param {import('playwright-core').Page} page
 * @param {PlannedGame} game
 */
async function startBot(page, game) {
  await injectBot(page, game.patch ? fs.readFileSync(game.patch, 'utf8') : undefined);
  await page.evaluate(options => /** @type {GamePage} */ (window).PSBot.start(options), {
    heroId: game.heroId, skill: game.skill, policy: game.policy, preferCard: game.preferCard,
    joystick: !!game.mobile, seed: game.seed, trace: !!game.trace, realtime: !!game.realtime,
  });
}

/**
 * Odehraje jednu hru ve vlastní záložce a vrátí její záznam (podobu hry k němu doplní main).
 * @param {import('../../../../scripts/browser/site').Site} site
 * @param {PlannedGame} game
 * @param {number} maxGameMin delší hru utne
 * @returns {Promise<PlayedGame>}
 */
async function playGame(site, game, maxGameMin) {
  const { page, errors } = await openTab(site, game.mobile ? MOBILE_LANDSCAPE : PC);
  const startedAt = Date.now();
  try {
    await page.goto(new URL(GAME_PATH, site.baseUrl).href, { waitUntil: 'load' });
    await startBot(page, game);

    const maxGameSec = maxGameMin * 60;
    let finished = false, cutOff = false, lastGameSec = 0, stuckPolls = 0;
    while (!finished && !cutOff) {
      if (game.realtime) {
        await page.waitForTimeout(REALTIME_POLL_MS);
        finished = await page.evaluate(() => /** @type {GamePage} */ (window).PSBot.isFinished());
      } else {
        finished = await page.evaluate(steps => /** @type {GamePage} */ (window).PSBot.runFast(steps), FAST_STEPS_PER_CALL);
      }
      const gameSec = await page.evaluate(() => /** @type {GamePage} */ (window).PSBot.gameSec());
      // Hra, které stojí čas (nespustila se, nebo uvízla za překryvem), by jinak visela do nekonečna.
      stuckPolls = gameSec === lastGameSec ? stuckPolls + 1 : 0;
      lastGameSec = gameSec;
      const isStuck = stuckPolls >= MAX_STUCK_POLLS;
      if (isStuck && gameSec === 0) throw new Error(`Hra ${game.id} se nespustila.\n${errors.join('\n')}`);
      cutOff = !finished && (isStuck || gameSec > maxGameSec);
    }
    const record = await page.evaluate(() => /** @type {GamePage} */ (window).PSBot.takeRecord());
    return {
      ...record, id: game.id, part: game.part, mobile: !!game.mobile, cutOff,
      wallSec: Math.round((Date.now() - startedAt) / 100) / 10, pageErrors: errors,
    };
  } finally {
    await page.context().close();
  }
}

// ---------- Celý běh ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { out, patch } = args.values;
  if (!out) throw new Error('Chybí --out <soubor s výsledky>.');
  const games = readGames(args).map(game => (patch
    ? { ...game, patch, id: `${game.id}|${path.basename(patch, '.js')}` }
    : game));
  const variant = currentVariant(patch ? patchLabel(patch) : null);
  const finishedIds = readFinishedIds(out, variant);
  const maxGameMin = numberParam(args.values, 'max-min', DEFAULT_MAX_GAME_MIN);
  const stopAt = Date.now() + numberParam(args.values, 'run-min', Infinity) * 60000;
  let played = 0, failed = 0, failuresInRow = 0;
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });

  const site = await openSite();
  try {
    for (const game of games) {
      if (finishedIds.has(game.id)) continue;
      if (Date.now() > stopAt || failuresInRow >= MAX_FAILURES_IN_ROW) break;
      try {
        const record = await playGame(site, game, maxGameMin);
        played++;
        failuresInRow = 0;
        fs.appendFileSync(out, JSON.stringify({ ...record, ...variant }) + '\n');
        console.log(`${game.id}: ${formatTime(record.survivalSec)}, level ${record.level}, `
          + `${describeEnd(record)}, ${record.wallSec} s`);
        if (record.pageErrors.length) console.log(`  CHYBY STRÁNKY (${record.pageErrors.length}): ${record.pageErrors[0]}`);
      } catch (err) {
        // Jedna hra, která spadne, nesmí zastavit celé měření; nezapíše se a příští spuštění ji zkusí znovu.
        failed++;
        failuresInRow++;
        console.error(`${game.id}: SELHALA — ${err instanceof Error ? err.message : err}`);
      }
    }
  } finally {
    await site.close();
  }
  const left = games.filter(game => !finishedIds.has(game.id)).length - played;
  console.log(`Odehráno ${played}, selhalo ${failed}, zbývá ${left}.`);
  if (failed) process.exitCode = 1;
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  GAME_PATH, checkPlan, closeLastLine, currentVariant, describeEnd, injectBot, parseArgs, patchLabel, playGame,
  readFinishedIds, readGames, startBot,
};
