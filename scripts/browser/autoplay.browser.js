// Automatický hráč Party Survivors (games/party-survivors/tools/autoplay): zrychlený běh je
// opakovatelný (stejné zadání dá stejnou hru) a hra v něm vidí totéž co při kreslení. Hlídá tím
// i hru: zásah navázaný na skutečný čas by se ve zrychleném běhu pokaždé trefil jinam.
// Zkušební okno (play.js): hry, které hraje člověk, se zapíšou stejným záznamem.
'use strict';
/* global window, PS, Phaser -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, test } = require('node:test');
const {
  RECORDER_BACK_MESSAGE, RUNNING_GAME_SKIPPED_MESSAGE, SAVED_MESSAGE_START, WRITE_FAILED_MESSAGE_START,
  openRecordedGame, watchWindow, writeWaitingGames,
} = require('../../games/party-survivors/tools/autoplay/play');
const { GAME_PATH, playGame, startBot } = require('../../games/party-survivors/tools/autoplay/run');
const { browserTest, sharedSite } = require('./browser-test');
const { PC } = require('./site');

// Kaar hází lahváč: jeho zásah stojí na konci tweenu, který Phaser posouvá podle Date.now.
const GAME = { id: 'opakovani', heroId: 'kaar', skill: 'average', policy: 'focus', seed: 3 };
const GAME_MINUTES = 1.5;     // stačí na desítky hodů a první vylepšení; po téhle době běh hru utne
const WALK_STEPS = 1800;      // půl minuty hry — hrdina se za tu dobu od startu vzdálí
const CAMERA_LAG_PX = 60;     // kamera jde za hrdinou plynule, o pár desítek bodů se smí opozdit

// ----- zkušební okno -----
const FIRST_HERO = 'fjodor', SECOND_HERO = 'sajmic';
const SMALL_HIT = 10;         // zásah, který hráče nezabije
const DEADLY_HIT = 1e6;       // zásah, který zabije i přes brnění
const FAST_POLL_MS = 20;      // hlídání okna v testu kontroluje stránku častěji, ať test nečeká
const MESSAGE_TIMEOUT_MS = 10000;
const TEST_TIMEOUT_MS = 30000; // hlídání okna, které by neskončilo, nesmí test nechat viset
const PATCH_FILE = 'uprava.js';
const PATCHED_HP = [150, 200]; // životy hrdiny po první a po druhé podobě zkušební úpravy dat
const hpPatch = hp => `window.PS.BALANCE.player.hp = ${hp};`;
const BROKEN_PATCH = 'throw new Error("úprava dat spadla");';
// Úprava, která hrdinovi přidá životy za každé své spuštění na stránce a při prvním spuštění
// v záložce potom spadne (příznak v sessionStorage přežije nové načtení stránky).
const HP_PER_PATCH_RUN = 130;
const PATCH_FAILING_ONCE = `window.patchRuns = (window.patchRuns || 0) + 1;
window.PS.BALANCE.player.hp = ${HP_PER_PATCH_RUN} * window.patchRuns;
if (!window.sessionStorage.getItem('uprava-uz-spadla')) {
  window.sessionStorage.setItem('uprava-uz-spadla', '1');
  throw new Error('úprava dat spadla napoprvé');
}`;
const MAX_HP_IN_SAMPLE = 2;   // pořadí „nejvíc životů“ ve vzorku životů ze záznamu hry
const HALF_WRITTEN_LINE = '{"heroId":"zlom';
const SHORT_PAGE_TIMEOUT_MS = 100; // jak dlouho stránka v testu čeká, než čekání vyprší
const RELOAD_TIMEOUT_MS = 15000;   // samotné nové načtení stránky smí trvat jako jindy
const MANY_TIMEOUTS_MS = 1500;     // za tu dobu vyprší přes deset čekání po SHORT_PAGE_TIMEOUT_MS

test('automatický hráč: stejné zadání dá ve zrychleném běhu stejnou hru', async () => {
  const site = await sharedSite();

  const first = await playGame(site, GAME, GAME_MINUTES);
  const second = await playGame(site, GAME, GAME_MINUTES);

  assert.deepEqual(first.pageErrors, []);
  assert.ok(first.weapons[0].kills > 0, 'lahváč během hry někoho zabil');
  assert.ok(first.picks.length > 0, 'hráč si vybral vylepšení');
  assert.deepEqual({ ...second, wallSec: 0 }, { ...first, wallSec: 0 });
});

// Podle výřezu kamery ničí nepřátele klíč-čistka; ve zrychleném běhu se nekreslí, a kamera se
// ve Phaseru posouvá právě při kreslení.
browserTest('automatický hráč: kamera ve zrychleném běhu sleduje hrdinu', { device: PC, path: GAME_PATH }, async page => {
  await startBot(page, GAME);

  await page.evaluate(steps => window.PSBot.runFast(steps), WALK_STEPS);

  const { fromStart, fromCamera } = await page.evaluate(() => {
    const game = window.__psGame.scene.getScene('Game');
    const camera = game.cameras.main, player = game.player;
    const start = PS.BALANCE.mapSize / 2; // hrdina začíná uprostřed mapy
    return {
      fromStart: Phaser.Math.Distance.Between(start, start, player.x, player.y),
      fromCamera: Phaser.Math.Distance.Between(camera.midPoint.x, camera.midPoint.y, player.x, player.y),
    };
  });
  assert.ok(fromStart > 2 * CAMERA_LAG_PX, `hrdina se od startu vzdálil (${Math.round(fromStart)} bodů)`);
  assert.ok(fromCamera < CAMERA_LAG_PX, `kamera je u hrdiny (${Math.round(fromCamera)} bodů od něj)`);
});

// ---------- zkušební okno: hraje člověk ----------
// Rozehraje hru tak, jak ji rozehraje člověk výběrem hrdiny (z menu i z obrazovky konce hry),
// a počká, až si jí zapisovač všimne — dělá to na začátku snímku, ve kterém už běží HUD.
async function startHumanGame(page, heroId) {
  await page.evaluate(id => {
    const scenes = window.__psGame.scene;
    scenes.getScenes(true).forEach(scene => scenes.stop(scene.scene.key));
    scenes.start('Game', { heroId: id });
  }, heroId);
  await page.waitForFunction(() => window.__psGame.scene.isActive('HUD'));
  const frame = await page.evaluate(() => window.__psGame.loop.frame);
  await page.waitForFunction(before => window.__psGame.loop.frame > before + 1, frame);
}

// Dá hráči zkušenosti na další level a první kartu z nabídky vybere klávesou jako člověk.
async function levelUpAndPickFirstCard(page) {
  await page.evaluate(() => {
    const game = window.__psGame.scene.getScene('Game');
    game.dropGem(game.player.x, game.player.y, Math.ceil(game.xpNext / game.stats.xpMult));
  });
  await page.waitForFunction(() => window.__psGame.scene.isActive('LevelUp'));
  await page.keyboard.press('1');
  await page.waitForFunction(() => !window.__psGame.scene.isActive('LevelUp'));
}

// Zasáhne hráče, jakmile není nezranitelný po předchozím zásahu, a vrátí, kolik životů ztratil.
// Čekání i zásah proběhnou v jednom kroku stránky, ať mezi ně nevklouzne dotek nepřítele.
async function hitPlayer(page, damage) {
  const hit = await page.waitForFunction(dmg => {
    const game = window.__psGame.scene.getScene('Game');
    if (game.gameTime < game.invulnUntil) return false;
    const hpBefore = game.hp;
    game.hitPlayer(dmg);
    return { lost: hpBefore - game.hp };
  }, damage);
  return (await hit.jsonValue()).lost;
}

// Počká, až zkušební okno ohlásí aspoň `count` zpráv, které začínají daným textem.
async function waitForMessages(messages, start, count = 1) {
  const deadline = Date.now() + MESSAGE_TIMEOUT_MS;
  while (messages.filter(message => message.startsWith(start)).length < count) {
    assert.ok(Date.now() < deadline, `okno neohlásilo ${count}× „${start}…“; ohlásilo: ${JSON.stringify(messages)}`);
    await new Promise(resolve => setTimeout(resolve, FAST_POLL_MS));
  }
}

const readSavedGames = outFile => fs.readFileSync(outFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));

/**
 * Otevře zkušební okno (bez viditelného okna, jako ostatní testy), provede scénář a uklidí.
 * Scénář dostane otevřené okno (recorded), jeho stránku, zprávy, které okno ohlásilo, výstupní
 * soubor a soubor úpravy dat. patch: text úpravy dat, se kterou se okno otevře; outputBefore:
 * co je ve výstupním souboru už před otevřením okna.
 */
async function withRecordedGame(scenario, { patch, outputBefore } = {}) {
  const site = await sharedSite();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-zkusebni-okno-'));
  const outFile = path.join(outDir, 'hry.jsonl'), patchFile = path.join(outDir, PATCH_FILE);
  const messages = [];
  let recorded = null;
  try {
    if (patch !== undefined) fs.writeFileSync(patchFile, patch);
    if (outputBefore !== undefined) fs.writeFileSync(outFile, outputBefore);
    recorded = await openRecordedGame(site, PC, outFile, {
      patchFile: patch === undefined ? undefined : patchFile, log: message => messages.push(message),
    });
    await scenario({ recorded, page: recorded.page, messages, outFile, patchFile });
  } finally {
    if (recorded) await recorded.page.context().close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

describe('zkušební okno', { concurrency: 3, timeout: TEST_TIMEOUT_MS }, () => {
  test('dohraná hra člověka se uloží hned po svém konci, i s kartou, kterou si vybral', async () => {
    await withRecordedGame(async ({ page, messages, outFile }) => {
      await startHumanGame(page, FIRST_HERO);
      await levelUpAndPickFirstCard(page);
      await hitPlayer(page, DEADLY_HIT);

      await waitForMessages(messages, SAVED_MESSAGE_START);
      const [game, ...others] = readSavedGames(outFile);
      assert.deepEqual(others, []);
      assert.deepEqual(
        { heroId: game.heroId, skill: game.skill, policy: game.policy, level: game.level, conceded: game.conceded, patch: game.patch },
        { heroId: FIRST_HERO, skill: 'human', policy: 'human', level: 2, conceded: undefined, patch: null });
      assert.ok(game.id.startsWith(`human|${FIRST_HERO}|`) && game.commit, 'hra má id a verzi hry');
      assert.equal(game.picks.length, 1);
      assert.equal(game.picks[0].picked, game.picks[0].offered[0], 'vybraná je první karta z nabídky');
      assert.equal(game.lastHits.at(-1).source, 'other', 'smrtelný zásah je v záznamu');
      assert.ok(game.hp.length > 0, 'záznam nese životy v čase');
      assert.deepEqual(game.pageErrors, []);
    });
  });

  // Scény hry zůstávají mezi hrami stejné objekty: kdyby je zapisovač při druhé hře obalil
  // znovu, započítal by každý zásah dvakrát.
  test('druhá hra ve stejném okně má vlastní záznam a zásahy se nepočítají dvakrát', async () => {
    await withRecordedGame(async ({ page, messages, outFile }) => {
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);

      await startHumanGame(page, SECOND_HERO);
      const lostBySmallHit = await hitPlayer(page, SMALL_HIT);
      const lostByDeadlyHit = await hitPlayer(page, DEADLY_HIT);

      await waitForMessages(messages, SAVED_MESSAGE_START, 2);
      const games = readSavedGames(outFile);
      assert.deepEqual(games.map(game => game.heroId), [FIRST_HERO, SECOND_HERO]);
      const second = games[1];
      assert.ok(lostBySmallHit > 0, 'malý zásah hráče zranil');
      assert.equal(second.damageTaken.other, Math.round(lostBySmallHit + lostByDeadlyHit));
      // jen zásahy z testu; dotek nepřítele, který by mezi ně vklouzl, má jiný zdroj
      assert.deepEqual(
        second.lastHits.filter(hit => hit.source === 'other').map(hit => hit.lost),
        [Math.round(lostBySmallHit), Math.round(lostByDeadlyHit)]);
      assert.deepEqual(second.picks, []);
    });
  });

  test('po novém načtení stránky zapisuje dál, už s nově načtenou úpravou dat, a hlídání skončí se zavřením okna', async () => {
    await withRecordedGame(async ({ recorded, page, messages, outFile, patchFile }) => {
      const watching = watchWindow(recorded, { pollMs: FAST_POLL_MS });
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);
      await waitForMessages(messages, SAVED_MESSAGE_START);

      fs.writeFileSync(patchFile, hpPatch(PATCHED_HP[1]));
      await page.reload({ waitUntil: 'load' });
      await waitForMessages(messages, RECORDER_BACK_MESSAGE);
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);
      await waitForMessages(messages, SAVED_MESSAGE_START, 2);
      await page.close();

      assert.equal(await watching, 2);
      const games = readSavedGames(outFile);
      assert.deepEqual(games.map(game => game.hp[0][MAX_HP_IN_SAMPLE]), PATCHED_HP, 'každá hra se hrála se svou úpravou dat');
      assert.ok(games.every(game => game.patch.startsWith(`${PATCH_FILE}@`)), 'hry nesou jméno úpravy dat');
      assert.notEqual(games[0].patch, games[1].patch, 'změněná úprava dat má v záznamu jiný otisk');
    }, { patch: hpPatch(PATCHED_HP[0]) });
  });

  // Po novém načtení stránky se zapisovač a úprava dat vracejí s malým zpožděním. Hra rozehraná
  // v té mezeře mohla začít bez úpravy dat a chybí jí začátek záznamu.
  test('hra rozehraná dřív, než se po novém načtení stránky vrátil zapisovač, se nezapíše — další už ano', async () => {
    await withRecordedGame(async ({ recorded, page, messages, outFile }) => {
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => window.__psGame && window.__psGame.scene.isActive('Menu'));
      await startHumanGame(page, FIRST_HERO);
      const watching = watchWindow(recorded, { pollMs: FAST_POLL_MS });
      await waitForMessages(messages, RUNNING_GAME_SKIPPED_MESSAGE);
      await hitPlayer(page, DEADLY_HIT);

      await startHumanGame(page, SECOND_HERO);
      await hitPlayer(page, DEADLY_HIT);
      await waitForMessages(messages, SAVED_MESSAGE_START);
      await page.close();

      assert.equal(await watching, 1);
      assert.deepEqual(readSavedGames(outFile).map(game => game.heroId), [SECOND_HERO]);
    });
  });

  test('vzdaná hra se zapíše jako vzdaná — ani v souboji s bossem ne jako smrt v něm', async () => {
    await withRecordedGame(async ({ page, messages, outFile }) => {
      await startHumanGame(page, FIRST_HERO);
      await page.evaluate(() => {
        const game = window.__psGame.scene.getScene('Game');
        game.startBossFight(game.player.x, game.player.y);
      });

      await page.evaluate(() => window.__psGame.scene.getScene('HUD').concede());

      await waitForMessages(messages, SAVED_MESSAGE_START);
      const [game] = readSavedGames(outFile);
      assert.equal(game.conceded, true);
      assert.equal(game.bossFights.length, 1, 'hra skončila v souboji s bossem');
      assert.equal(game.diedInBossFight, 0);
    });
  });

  test('hra, kterou se nepodařilo zapsat, se nezahodí a zapíše se, jakmile to jde — na vlastní řádek', async () => {
    await withRecordedGame(async ({ recorded, page, messages, outFile }) => {
      fs.mkdirSync(outFile); // na místě výstupního souboru je složka — zápis selže
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);
      await waitForMessages(messages, WRITE_FAILED_MESSAGE_START);

      fs.rmdirSync(outFile);
      fs.writeFileSync(outFile, HALF_WRITTEN_LINE); // zápis, který selhal v půlce, po sobě nechal kus řádku
      const allWritten = writeWaitingGames(recorded);

      assert.equal(allWritten, true);
      const [fragment, gameLine, ...others] = fs.readFileSync(outFile, 'utf8').trim().split('\n');
      assert.deepEqual({ fragment, others }, { fragment: HALF_WRITTEN_LINE, others: [] });
      assert.equal(JSON.parse(gameLine).heroId, FIRST_HERO);
    });
  });

  test('hra, která se po novém načtení stránky dlouho načítá, hlídání neukončí', async () => {
    await withRecordedGame(async ({ recorded, page }) => {
      page.setDefaultTimeout(SHORT_PAGE_TIMEOUT_MS);
      await page.route('**/js/main.js', route => route.abort()); // bez main.js hra nenaběhne
      const watching = watchWindow(recorded, { pollMs: FAST_POLL_MS });

      await page.reload({ waitUntil: 'load', timeout: RELOAD_TIMEOUT_MS });
      // Čeká se skutečný čas: hlídání o vypršených pokusech nic nehlásí. Za tu dobu jich vyprší
      // víc, než kolik by hlídání sneslo opravdových chyb.
      const stillWatching = Symbol('hlídání běží');
      const outcome = await Promise.race([
        watching,
        new Promise(resolve => setTimeout(() => resolve(stillWatching), MANY_TIMEOUTS_MS)),
      ]);
      await page.close();

      assert.equal(outcome, stillWatching);
      assert.equal(await watching, 0);
    });
  });

  // Úprava dat napoprvé spadne až po tom, co data změnila. Další pokus nesmí změnit data podruhé.
  test('po úpravě dat, která napoprvé spadla, se hraje na čistě načtené stránce — úprava se neuplatní dvakrát', async () => {
    await withRecordedGame(async ({ recorded, page, messages, outFile, patchFile }) => {
      const watching = watchWindow(recorded, { pollMs: FAST_POLL_MS });

      fs.writeFileSync(patchFile, PATCH_FAILING_ONCE);
      await page.reload({ waitUntil: 'load' });
      await waitForMessages(messages, RECORDER_BACK_MESSAGE);
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);
      await waitForMessages(messages, SAVED_MESSAGE_START);
      await page.close();

      assert.equal(await watching, 1);
      const [game] = readSavedGames(outFile);
      assert.equal(game.hp[0][MAX_HP_IN_SAMPLE], HP_PER_PATCH_RUN, 'úprava dat se na stránce spustila jednou');
    }, { patch: hpPatch(PATCHED_HP[0]) });
  });

  test('první hra se nepřilepí k nedopsanému poslednímu řádku staršího výstupu', async () => {
    await withRecordedGame(async ({ page, messages, outFile }) => {
      await startHumanGame(page, FIRST_HERO);
      await hitPlayer(page, DEADLY_HIT);

      await waitForMessages(messages, SAVED_MESSAGE_START);
      assert.deepEqual(readSavedGames(outFile).map(game => game.heroId), ['starsi', FIRST_HERO]);
    }, { outputBefore: '{"heroId":"starsi"}' });
  });

  test('úprava dat, která spadne, okno neotevře', async () => {
    await assert.rejects(withRecordedGame(async () => {}, { patch: BROKEN_PATCH }), /úprava dat spadla/);
  });

  test('když úprava dat spadne po novém načtení stránky, hlídání skončí chybou — nehraje se potichu bez zápisu', async () => {
    await withRecordedGame(async ({ recorded, page, patchFile }) => {
      const watching = watchWindow(recorded, { pollMs: FAST_POLL_MS });

      fs.writeFileSync(patchFile, BROKEN_PATCH);
      await page.reload({ waitUntil: 'load' });

      await assert.rejects(watching, /úprava dat spadla/);
    }, { patch: hpPatch(PATCHED_HP[0]) });
  });
});
