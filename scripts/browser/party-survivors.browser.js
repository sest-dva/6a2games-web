// Party Survivors: cesta z menu do hry, pauza a nastavení z ní, výběr vylepšení, Runda panclů,
// barva zasažených nepřátel, ring kolem bosse a útoky bossů, zpomalení a dým, žebříček, smrt
// a výzva k otočení.
// Co se děje ve hře, čtou testy přímo ze scén Phaseru (window.__psGame).
'use strict';
/* global window, PS, Phaser -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const GAME_PATH = 'games/party-survivors/partysurvivors.html';
const ON_PC = { device: PC, path: GAME_PATH };
const ON_MOBILE = { device: MOBILE_LANDSCAPE, path: GAME_PATH };

const PAUSE_CHECK_MS = 400;   // dost na to, aby se posunul čas hry, která stát neměla
const HIT_FLASH_DONE_MS = 300; // záblesk po zásahu (bílý u nepřítele, červený u hráče) už odezněl
const KEY_LISTEN_GUARD_MS = 150; // nastavení ignoruje klávesu hned po Enteru, kterým se začalo čekat
const PAUSE_KEY = 'p';
const LEVEL_1_STRENGTH = 1;
const LEVEL_2_STRENGTH = 6;   // síla, od které je nepřítel druhé úrovně (zabarvený)
const SETTINGS_ROW = { pause: 4 }; // pořadí řádků v nastavení kláves
const MENU_ITEM = { settings: 2, leaderboard: 3 }; // pořadí položek hlavního menu

// Ring kolem bosse: tři nepřátelé seskupení po jedné straně hráče a jeden skoro naproti; do ringu
// se smějí posunout jen o kus, ne jinam po kruhu.
const RING_TEST_ANGLES = [-0.2, 0, 0.2, -2.8];
const RING_TEST_DISTANCE = 200;
const RING_ANGLE_TOLERANCE = 0.2; // radiány, zhruba dva sousední sloty

const SWING_DISTANCE = 100;       // Churaq stojí tak blízko, že by ho švih zasáhl
const SWING_DAMAGE = 10;          // libovolné nenulové poškození; test hlídá, že žádné nedopadne
const SWING_LANDED_MS = 1100;     // náběh švihu (GameScene.bossSwing) i s rezervou
const SLOW = { pct: 0.3, longSec: 2, shortSec: 0.5 };
const STEEP_ATTACK = 'list';      // útok se strmějším růstem poškození než ostatní (dmgPerLevel v data.js)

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

// Počká, až hra odbaví celý snímek po tom, co se něco stalo. Běžící snímek mohl začít
// ještě předtím, proto se čeká, až proběhnou dva.
async function waitTwoFrames(page) {
  const frame = await page.evaluate(() => window.__psGame.loop.frame);
  await page.waitForFunction(before => window.__psGame.loop.frame > before + 1, frame);
}

// Každou událost klávesy nechá hru zpracovat ve vlastním snímku: víc událostí v jednom
// snímku Phaser projde opakovaně a na zatíženém počítači by se stisk zdvojil.
async function pressKey(page, key) {
  await page.keyboard.down(key);
  await waitTwoFrames(page);
  await page.keyboard.up(key);
  await waitTwoFrames(page);
}

// Rovnou do hry; cestu přes menu hlídá první test, ostatní ji kvůli času přeskakují.
// Bez útoku hraje první hrdina, s útokem ten, kdo s ním začíná.
async function startGame(page, attackId = null) {
  await waitForScene(page, 'Menu');
  await page.evaluate(startingAttack => {
    const hero = PS.HEROES.find(candidate => candidate.attackId === startingAttack) || PS.HEROES[0];
    window.__psGame.scene.stop('Menu');
    window.__psGame.scene.start('Game', { heroId: hero.id });
  }, attackId);
  await waitForScene(page, 'HUD');
}

const readGame = page => page.evaluate(() => {
  const sum = numbers => numbers.reduce((total, number) => total + number, 0);
  const game = window.__psGame.scene.getScene('Game');
  const weaponLevels = game.weapons.map(weapon => weapon.level);
  const perkLevels = game.weapons.flatMap(weapon => (PS.WEAPON_PERKS[weapon.id] || []).map(perk => weapon.perk(perk.id)));
  const passiveLevels = Object.values(game.passiveLevels);
  return {
    time: game.survivalTime,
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
  before => window.__psGame.scene.getScene('Game').survivalTime > before, time);

// Položí hráči pod nohy XP na zadaný počet levelů nebo Rundu panclů; sebere je v příštím snímku.
// Obojí naráz = v jednom snímku.
async function giveToPlayer(page, { levels = 0, runda = false }) {
  await page.evaluate(gift => {
    const game = window.__psGame.scene.getScene('Game');
    if (gift.runda) {
      game.spawnRunda();
      Object.assign(game.runda, { x: game.player.x, y: game.player.y });
    }
    if (gift.levels === 0) return;
    let xpNeeded = game.xpNext;
    for (let i = 1; i < gift.levels; i++) xpNeeded += PS.BALANCE.xpForLevel(game.level + i);
    // sebrání XP násobí bonusem hrdiny, proto se dělí; zaokrouhlení nahoru, ať level nechybí o drobek
    game.dropGem(game.player.x, game.player.y, Math.ceil(xpNeeded / game.stats.xpMult));
  }, { levels, runda });
}
const giveLevel = page => giveToPlayer(page, { levels: 1 });

// Odklidí z mapy všechny nepřátele, ať testu nic nepřekáží ani hráče nezraní.
const removeAllEnemies = page => page.evaluate(() => {
  window.__psGame.scene.getScene('Game').enemies.children.iterate(enemy => {
    if (enemy && enemy.active) enemy.disableBody(true, true);
  });
});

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
  await waitTwoFrames(page);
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
    await giveToPlayer(page, { levels: 1, runda: true });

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

  browserTest('při příchodu bosse se nepřítel zařadí do ringu na své straně, ne naproti', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);

    const slotOffsets = await page.evaluate(({ angles, distance, strength }) => {
      const game = window.__psGame.scene.getScene('Game');
      const { x, y } = game.player;
      const enemies = angles.map(angle =>
        game.spawner.spawnEnemyAt(strength, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance));
      game.startBossFight(x, y);
      return enemies.map((enemy, i) => Math.abs(Phaser.Math.Angle.Wrap(enemy.ringAngle - angles[i])));
    }, { angles: RING_TEST_ANGLES, distance: RING_TEST_DISTANCE, strength: LEVEL_1_STRENGTH });

    assert.ok(slotOffsets.every(offset => offset < RING_ANGLE_TOLERANCE),
      `slot je od nepřítele o tolik radiánů: ${slotOffsets.map(offset => offset.toFixed(2)).join(', ')}`);
  });

  browserTest('fialový záblesk hypnózy vydrží celé omráčení, zásah ho nesmaže', ON_PC, async page => {
    await startGame(page);
    await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.invulnUntil = 0; // hráč je po startu chvíli nezranitelný; zásah hypnózy musí dopadnout
      game.bossHypnosis({ dmg: 1 });
    });

    await page.waitForTimeout(HIT_FLASH_DONE_MS); // omráčení hypnózou trvá déle než záblesk zásahu

    const { player, hypnosisTint } = await page.evaluate(() => {
      const { tintTopLeft, tintFill } = window.__psGame.scene.getScene('Game').player;
      return { player: { tint: tintTopLeft, isFill: tintFill }, hypnosisTint: PS.COLORS.purple };
    });
    assert.deepEqual(player, { tint: hypnosisTint, isFill: true });
  });

  browserTest('klíč zmrazení sebraný během náběhu Churaqova švihu švih zruší', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    const hpBefore = await page.evaluate(({ distance, damage }) => {
      const game = window.__psGame.scene.getScene('Game');
      game.invulnUntil = 0; // hráč je po startu chvíli nezranitelný; švih by jinak nezasáhl ani bez zmrazení
      game.bossSwing({ active: true, x: game.player.x - distance, y: game.player.y, dmg: damage });
      game.applyPowerup(PS.POWERUPS.find(powerup => powerup.effect.type === 'freeze'));
      return game.hp;
    }, { distance: SWING_DISTANCE, damage: SWING_DAMAGE });

    await page.waitForTimeout(SWING_LANDED_MS);

    assert.equal(await page.evaluate(() => window.__psGame.scene.getScene('Game').hp), hpBefore);
  });

  browserTest('vylepšení útoku s vlastním růstem poškození ukáže v nabídce i v Rundě jeho procento', ON_PC, async page => {
    await startGame(page, STEEP_ATTACK);
    await giveLevel(page);
    await waitForScene(page, 'LevelUp');

    const texts = await page.evaluate(attackId => {
      const game = window.__psGame.scene.getScene('Game');
      const weapon = game.weapons[0];
      // Runda vylosuje z toho, co jde vylepšit; s pasivkami i perky na stropu zbude jen útok
      PS.UPGRADES.forEach(upgrade => { game.passiveLevels[upgrade.id] = PS.BALANCE.passiveMaxLevel; });
      (PS.WEAPON_PERKS[attackId] || []).forEach(perk => { weapon.perkLevels[perk.id] = perk.cap; });
      return {
        expected: `Poškození +${Math.round(PS.ATTACKS[attackId].dmgPerLevel * 100)} %`,
        card: window.__psGame.scene.getScene('LevelUp').cardData({ type: 'weaponUp', id: attackId }).desc,
        runda: game.rollRundaRewards().find(reward => reward.kind === 'upgrade').desc,
      };
    }, STEEP_ATTACK);

    assert.ok(texts.card.startsWith(texts.expected), `karta: ${texts.card}`);
    assert.ok(texts.runda.startsWith(texts.expected), `Runda: ${texts.runda}`);
  });

  browserTest('dým zasáhne nepřítele i na úplném začátku hry', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);

    const hp = await page.evaluate(strength => {
      const game = window.__psGame.scene.getScene('Game');
      const smoke = Object.values(PS.ATTACKS).find(attack => attack.archetype === 'ricochet');
      game.gameTime = 0;
      game.fireProjectile({
        texture: 'smoke', dir: 0, speed: 0, life: smoke.life, dmg: 1, pierce: Infinity,
        effects: { noFlash: true }, boxBounce: { half: smoke.box, rehit: smoke.rehit },
      });
      // opakovaný zásah (rehit) má ze střel jen dým
      const cloud = game.projectiles.getChildren().find(projectile => projectile.active && projectile.rehit);
      const enemy = game.spawner.spawnEnemyAt(strength, game.player.x, game.player.y);
      const before = enemy.hp;
      game.projectileHit(cloud, enemy);
      return { before, after: enemy.hp };
    }, LEVEL_1_STRENGTH);

    assert.ok(hp.after < hp.before, `životy nepřítele: ${hp.before} → ${hp.after}`);
  });

  browserTest('kratší zpomalení stejné síly nezkrátí běžící delší', ON_PC, async page => {
    await startGame(page);

    const slowEnds = await page.evaluate(({ slow, strength }) => {
      const game = window.__psGame.scene.getScene('Game');
      const enemy = game.spawner.spawnEnemyAt(strength, game.player.x + 300, game.player.y);
      game.applySlow(enemy, slow.pct, slow.longSec);
      const longEnd = enemy.slowUntil;
      game.applySlow(enemy, slow.pct, slow.shortSec);
      return { longEnd, after: enemy.slowUntil };
    }, { slow: SLOW, strength: LEVEL_1_STRENGTH });

    assert.equal(slowEnds.after, slowEnds.longEnd);
  });

  browserTest('držená klávesa 1 vybere vylepšení jen jednou, další nabídka počká', ON_PC, async page => {
    await startGame(page);
    const before = await readGame(page);
    await giveToPlayer(page, { levels: 2 });
    await waitForScene(page, 'LevelUp');

    await page.keyboard.down('1');
    await waitTwoFrames(page);
    await page.keyboard.down('1'); // opakování držené klávesy
    await waitTwoFrames(page);
    await page.keyboard.up('1');

    assert.equal((await readGame(page)).upgrades, before.upgrades + 1);
    assert.equal(await isSceneActive(page, 'LevelUp'), true);
  });

  browserTest('držený Enter, kterým se z menu otevřel žebříček, žebříček hned nezavře', ON_PC, async page => {
    await waitForScene(page, 'Menu');
    for (let i = 0; i < MENU_ITEM.leaderboard; i++) await pressKey(page, 'ArrowDown');

    await page.keyboard.down('Enter');
    await waitForScene(page, 'Leaderboard');
    await page.keyboard.down('Enter'); // opakování držené klávesy
    await waitTwoFrames(page);
    await page.keyboard.up('Enter');

    assert.equal(await isSceneActive(page, 'Leaderboard'), true);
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
    assert.equal(await page.evaluate(() => window.__psGame.scene.getScene('Game').keyBinds.pause), 'KeyL');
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
    await waitTwoFrames(page);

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
      return game.survivalTime;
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
