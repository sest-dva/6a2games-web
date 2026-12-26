// Party Survivors: cesta z menu do hry, pauza, výběr vylepšení, smrt a výzva k otočení.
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

const PAUSE_CHECK_MS = 400; // dost na to, aby se posunul čas hry, která stát neměla
const PAUSE_KEY = 'p';

const waitForScene = (page, key) => page.waitForFunction(sceneKey => {
  const game = window.__psGame;
  return game && game.isBooted && game.scene.isActive(sceneKey);
}, key);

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

    await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.dropGem(game.player.x, game.player.y, game.xpNext / game.stats.xpMult);
    });
    await waitForScene(page, 'LevelUp');
    await assertGameTimeStopped(page);
    const { time } = await readGame(page);
    await pressKey(page, '2');

    await waitForGameTimeAfter(page, time);
    const after = await readGame(page);
    assert.equal(after.level, before.level + 1);
    assert.equal(after.upgrades, before.upgrades + 1);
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
