// Party Survivors: cesta z menu do hry, pauza a nastavení z ní, výběr vylepšení, Runda panclů,
// barva zasažených nepřátel, žebříček, smrt a výzva k otočení.
// Co se děje ve hře, čtou testy přímo ze scén Phaseru (window.__psGame).
'use strict';
/* global window, PS -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const GAME_PATH = 'games/party-survivors/partysurvivors.html';
const ON_PC = { device: PC, path: GAME_PATH };
const ON_MOBILE = { device: MOBILE_LANDSCAPE, path: GAME_PATH };

const PAUSE_CHECK_MS = 400;   // dost na to, aby se posunul čas hry, která stát neměla
const HIT_FLASH_DONE_MS = 300; // bílý záblesk po zásahu už odezněl
const KEY_LISTEN_GUARD_MS = 150; // nastavení ignoruje klávesu hned po Enteru, kterým se začalo čekat
const PAUSE_KEY = 'p';
const LEVEL_2_STRENGTH = 6;   // síla, od které je nepřítel druhé úrovně (zabarvený)
const SETTINGS_ROW = { pause: 4 }; // pořadí řádků v nastavení kláves
const MENU_ITEM = { settings: 2 }; // pořadí položek hlavního menu

const LEADERBOARD_URL = 'https://party-survivors-lb.6a2.workers.dev/leaderboard';
const SLOW_ANSWER_MS = 500; // žebříček odpoví až po návratu na obrazovku
const SAMPLE_SCORE = { rank: 1, name: 'PEPA', time: 600, hero: 'Kaar', date: Date.UTC(2027, 0, 1) };

const waitForScene = (page, key) => page.waitForFunction(sceneKey => {
  const game = window.__psGame;
  return game && game.isBooted && game.scene.isActive(sceneKey);
}, key);

const waitForSceneClosed = (page, key) => page.waitForFunction(
  sceneKey => !window.__psGame.scene.isActive(sceneKey), key);

const isSceneActive = (page, key) => page.evaluate(sceneKey => window.__psGame.scene.isActive(sceneKey), key);

async function waitForNextFrame(page) {
  const frame = await page.evaluate(() => window.__psGame.loop.frame);
  await page.waitForFunction(before => window.__psGame.loop.frame > before + 1, frame);
}

// Každou událost klávesy nechá hru zpracovat ve vlastním snímku: víc událostí v jednom
// snímku Phaser projde opakovaně a na zatíženém počítači by se stisk zdvojil.
async function pressKey(page, key) {
  await page.keyboard.down(key);
  await waitForNextFrame(page);
  await page.keyboard.up(key);
  await waitForNextFrame(page);
}

// Rovnou do hry; cestu přes menu hlídá první test, ostatní ji kvůli času přeskakují.
async function startGame(page) {
  await waitForScene(page, 'Menu');
  await page.evaluate(() => {
    window.__psGame.scene.stop('Menu');
    window.__psGame.scene.start('Game', { heroId: PS.HEROES[0].id });
  });
  await waitForScene(page, 'HUD');
}

const readGame = page => page.evaluate(() => {
  const sum = numbers => numbers.reduce((total, number) => total + number, 0);
  const game = window.__psGame.scene.getScene('Game');
  const weaponLevels = game.weapons.map(weapon => weapon.level);
  const perkLevels = game.weapons.flatMap(weapon => (PS.WEAPON_PERKS[weapon.id] || []).map(perk => weapon.perk(perk.id)));
  const passiveLevels = Object.values(game.passiveLevels);
  return {
    time: game.elapsed,
    level: game.level,
    // každá volba z nabídky zvedne právě jedno z těchhle čísel
    upgrades: sum(weaponLevels) + sum(perkLevels) + sum(passiveLevels),
  };
});

async function assertGameTimeStopped(page) {
  const { time } = await readGame(page);
  await page.waitForTimeout(PAUSE_CHECK_MS);
  assert.equal((await readGame(page)).time, time);
}

const waitForGameTimeAfter = (page, time) => page.waitForFunction(
  before => window.__psGame.scene.getScene('Game').elapsed > before, time);

// Položí hráči pod nohy XP právě na jeden level nebo Rundu panclů; sebere je v příštím snímku.
// Obojí naráz = v jednom snímku.
async function giveToPlayer(page, { level = false, runda = false }) {
  await page.evaluate(({ giveLevel, giveRunda }) => {
    const game = window.__psGame.scene.getScene('Game');
    if (giveRunda) {
      game.spawnRunda();
      Object.assign(game.runda, { x: game.player.x, y: game.player.y });
    }
    // sebrání XP násobí bonusem hrdiny, proto se dělí
    if (giveLevel) game.dropGem(game.player.x, game.player.y, game.xpNext / game.stats.xpMult);
  }, { giveLevel: level, giveRunda: runda });
}
const giveLevel = page => giveToPlayer(page, { level: true });

async function openSettingsFromPause(page) {
  await pressKey(page, PAUSE_KEY);
  await page.evaluate(() => window.__psGame.scene.getScene('HUD').openSettings());
  await waitForScene(page, 'Settings');
}

// V nastavení kláves dojede šipkami na řádek a přiřadí mu novou klávesu.
async function remapKey(page, row, newKey) {
  for (let i = 0; i < row; i++) await pressKey(page, 'ArrowDown');
  await pressKey(page, 'Enter');
  await page.waitForTimeout(KEY_LISTEN_GUARD_MS);
  await pressKey(page, newKey);
}

// Dvě klávesy v jednom snímku hra obslouží dvěma voláními po sobě. Skutečné klávesy by Playwright
// mohl rozložit do dvou snímků, proto se volá obsluha scény přímo, obě v jedné úloze stránky.
async function callTwiceInOneFrame(page, sceneKey, method, firstArg, secondArg) {
  await page.evaluate(({ key, name, args }) => {
    const scene = window.__psGame.scene.getScene(key);
    args.forEach(arg => scene[name](arg));
  }, { key: sceneKey, name: method, args: [firstArg, secondArg] });
  await waitForNextFrame(page);
}

// Čeká skutečný čas na podmínku v testu (ne ve stránce), nejdéle timeoutMs.
async function waitUntil(isDone, timeoutMs, failure) {
  const POLL_MS = 50;
  for (let waited = 0; !isDone(); waited += POLL_MS) {
    if (waited > timeoutMs) throw new Error(failure);
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}

describe('Party Survivors', { concurrency: 2 }, () => {
  browserTest('klávesnicí se z menu přes jméno a výběr hrdiny dojde až do hry a jméno se uloží', ON_PC, async page => {
    await waitForScene(page, 'Menu');
    await pressKey(page, 'Enter');
    await waitForScene(page, 'Name');
    for (const letter of 'Pepa') await pressKey(page, letter);
    await pressKey(page, 'Enter');
    await waitForScene(page, 'HeroSelect');
    await pressKey(page, 'Enter'); // vybere hrdinu
    await pressKey(page, 'Enter'); // potvrdí start

    await waitForScene(page, 'Game');

    assert.equal(await page.evaluate(() => window.localStorage.getItem(PS.STORAGE.name)), 'Pepa');
  });

  browserTest('pauza zastaví čas a po pokračování běží dál', ON_PC, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);

    await pressKey(page, PAUSE_KEY);
    await assertGameTimeStopped(page);
    const { time } = await readGame(page);
    await pressKey(page, PAUSE_KEY);

    await waitForGameTimeAfter(page, time);
  });

  browserTest('nový level zastaví hru, výběr přidá právě jedno vylepšení a hra pokračuje', ON_PC, async page => {
    await startGame(page);
    const before = await readGame(page);

    await giveLevel(page);
    await waitForScene(page, 'LevelUp');
    await assertGameTimeStopped(page);
    const { time } = await readGame(page);
    await pressKey(page, '2');

    await waitForGameTimeAfter(page, time);
    const after = await readGame(page);
    assert.equal(after.level, before.level + 1);
    assert.equal(after.upgrades, before.upgrades + 1);
  });

  browserTest('dvě volby v jednom snímku přidají jen jedno vylepšení a další level se neztratí', ON_PC, async page => {
    await startGame(page);
    const before = await readGame(page);
    await giveLevel(page);
    await waitForScene(page, 'LevelUp');

    await callTwiceInOneFrame(page, 'LevelUp', 'pick', 0, 1); // klávesy 1 a 2 naráz

    await waitForSceneClosed(page, 'LevelUp');
    assert.equal((await readGame(page)).upgrades, before.upgrades + 1);
    await giveLevel(page);
    await waitForScene(page, 'LevelUp');
  });

  browserTest('šipka vlevo při dvou kartách přejde na druhou kartu', ON_PC, async page => {
    await startGame(page);
    await giveLevel(page);
    await waitForScene(page, 'LevelUp');
    await page.evaluate(() => {
      const levelUp = window.__psGame.scene.getScene('LevelUp');
      levelUp.showChoices(levelUp.choices.slice(0, 2));
    });

    await pressKey(page, 'ArrowLeft');

    assert.equal(await page.evaluate(() => window.__psGame.scene.getScene('LevelUp').selectedIndex), 1);
  });

  browserTest('level a Runda panclů sebrané naráz se ukážou po sobě a hra pod nimi stojí', ON_PC, async page => {
    await startGame(page);
    await giveToPlayer(page, { level: true, runda: true });

    await waitForScene(page, 'LevelUp');
    assert.equal(await isSceneActive(page, 'Runda'), false);
    await pressKey(page, '1');

    await waitForScene(page, 'Runda');
    assert.equal(await isSceneActive(page, 'LevelUp'), false);
    await assertGameTimeStopped(page);
  });

  browserTest('Runda panclů potvrzená dvěma klávesami naráz připíše odměny jen jednou', ON_PC, async page => {
    await startGame(page);
    const before = await readGame(page);
    await giveToPlayer(page, { runda: true });
    await waitForScene(page, 'Runda');
    await page.waitForFunction(() => window.__psGame.scene.getScene('Runda').canClose);
    const rundaUpgrades = await page.evaluate(
      () => window.__psGame.scene.getScene('Runda').rewards.filter(reward => reward.kind === 'upgrade').length);

    await callTwiceInOneFrame(page, 'Runda', 'close'); // Enter a mezerník naráz

    await waitForSceneClosed(page, 'Runda');
    assert.equal((await readGame(page)).upgrades, before.upgrades + rundaUpgrades);
  });

  browserTest('silnější nepřítel si po zásahu nechá barvu své úrovně', ON_PC, async page => {
    await startGame(page);
    const levelTint = await page.evaluate(strength => {
      const game = window.__psGame.scene.getScene('Game');
      window.testEnemy = game.spawner.spawnEnemyAt(strength, game.player.x + 300, game.player.y);
      return window.testEnemy.tintTopLeft;
    }, LEVEL_2_STRENGTH);

    await page.evaluate(() => window.__psGame.scene.getScene('Game').dealDamage(window.testEnemy, 1, { noCrit: true }));
    await page.waitForTimeout(HIT_FLASH_DONE_MS);

    const enemy = await page.evaluate(() => ({ tint: window.testEnemy.tintTopLeft, isWhiteFill: window.testEnemy.tintFill }));
    assert.deepEqual(enemy, { tint: levelTint, isWhiteFill: false });
  });

  browserTest('klávesa pauzy přemapovaná v nastavení z pauzy platí hned, ne až v dalším běhu', ON_PC, async page => {
    await startGame(page);
    await openSettingsFromPause(page);
    await remapKey(page, SETTINGS_ROW.pause, 'l');
    await pressKey(page, 'Escape');
    await waitForSceneClosed(page, 'Settings');
    const { time } = await readGame(page);

    await pressKey(page, 'l');

    await waitForGameTimeAfter(page, time);
    assert.equal(await page.evaluate(() => window.__psGame.scene.getScene('Game').bind.pause), 'KeyL');
  });

  browserTest('nastavení otevřené z pauzy a potom z hlavního menu vrátí tlačítko zpět do menu', ON_PC, async page => {
    await startGame(page);
    await openSettingsFromPause(page);
    await pressKey(page, 'Escape');
    await waitForSceneClosed(page, 'Settings');
    await page.evaluate(() => window.__psGame.scene.getScene('HUD').concede());
    await waitForScene(page, 'GameOver');
    await pressKey(page, 'Escape');
    await waitForScene(page, 'Menu');
    for (let i = 0; i < MENU_ITEM.settings; i++) await pressKey(page, 'ArrowDown');
    await pressKey(page, 'Enter');
    await waitForScene(page, 'Settings');

    await pressKey(page, 'Escape');

    await waitForScene(page, 'Menu');
  });

  browserTest('rychlý odchod ze žebříčku a návrat ukáže výsledky jen jednou', ON_PC, async page => {
    let answers = 0;
    await page.route(LEADERBOARD_URL, async route => {
      await new Promise(resolve => setTimeout(resolve, SLOW_ANSWER_MS));
      await route.fulfill({ json: { scores: [SAMPLE_SCORE] } });
      answers++;
    });
    const openLeaderboard = async () => {
      await page.evaluate(() => window.__psGame.scene.getScene('Menu').scene.start('Leaderboard'));
      await waitForScene(page, 'Leaderboard');
    };
    await waitForScene(page, 'Menu');
    await openLeaderboard();
    await pressKey(page, 'Escape');
    await waitForScene(page, 'Menu');

    await openLeaderboard();
    await page.waitForFunction(() => window.__psGame.scene.getScene('Leaderboard').children.list.some(o => o.text === 'PEPA'));
    // počkat i na první, opožděnou odpověď (patří obrazovce, ze které se odešlo)
    await waitUntil(() => answers === 2, 4 * SLOW_ANSWER_MS, 'Žebříček nedostal obě odpovědi.');
    await waitForNextFrame(page);

    const shownNames = await page.evaluate(
      () => window.__psGame.scene.getScene('Leaderboard').children.list.filter(o => o.text === 'PEPA').length);
    assert.equal(shownNames, 1);
  });

  browserTest('smrt ukončí běh, uloží rekord a „hrát znovu" vrátí na výběr hrdiny', ON_PC, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);

    const timeOfDeath = await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.invulnUntil = 0;
      game.hitPlayer(game.hp * 100);
      return game.elapsed;
    });
    await waitForScene(page, 'GameOver');
    const record = await page.evaluate(() => JSON.parse(window.localStorage.getItem(PS.STORAGE.record)));
    assert.equal(record && record.time, timeOfDeath);
    await pressKey(page, 'Enter');

    await waitForScene(page, 'HeroSelect');
  });

  browserTest('otočení mobilu na výšku hru pozastaví a ukáže výzvu', ON_MOBILE, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);
    const { width, height } = MOBILE_LANDSCAPE.viewport;

    await page.setViewportSize({ width: height, height: width });

    await page.locator('#rotate').waitFor({ state: 'visible' });
    await assertGameTimeStopped(page);
  });
});
