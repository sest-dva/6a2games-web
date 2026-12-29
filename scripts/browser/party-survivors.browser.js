// Party Survivors: cesta z menu do hry, zadání jména, pauza a nastavení z ní, výběr vylepšení,
// Runda panclů a šipka k ní, krok hrdiny a nepřátel, barva zasažených nepřátel, ring kolem bosse
// a útoky bossů, útoky hrdiny (zpomalení, dým, vajgly, chcaní, lahváč, míření blití a piva),
// žebříček, smrt, celá obrazovka a výzva k otočení.
// Co se děje ve hře, čtou testy přímo ze scén Phaseru (window.__psGame).
'use strict';
/* global window, PS, Phaser -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { recordOrientationLocks, waitForOrientationLocks } = require('./orientation-lock');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const GAME_PATH = 'games/party-survivors/partysurvivors.html';
const ON_PC = { device: PC, path: GAME_PATH };
const ON_MOBILE = { device: MOBILE_LANDSCAPE, path: GAME_PATH };
const { width: MOBILE_LONG_SIDE, height: MOBILE_SHORT_SIDE } = MOBILE_LANDSCAPE.viewport;
const ON_MOBILE_PORTRAIT = {
  device: { ...MOBILE_LANDSCAPE, viewport: { width: MOBILE_SHORT_SIDE, height: MOBILE_LONG_SIDE } },
  path: GAME_PATH,
};

// ----- pauza, klávesy, menu -----
const PAUSE_CHECK_MS = 400;   // dost na to, aby se posunul čas hry, která stát neměla
const KEY_LISTEN_GUARD_MS = 150; // nastavení ignoruje klávesu hned po Enteru, kterým se začalo čekat
// Klávesy pro události podstrčené stránce naráz (pressKeysInOneFrame); skutečný stisk stačí znakem.
const KEY = {
  a: { key: 'a', code: 'KeyA', keyCode: 65 },
  b: { key: 'b', code: 'KeyB', keyCode: 66 },
  c: { key: 'c', code: 'KeyC', keyCode: 67 },
  pause: { key: 'p', code: 'KeyP', keyCode: 80 },
};
const PAUSE_KEY = KEY.pause.key;
const SETTINGS_ROW = { pause: 4 }; // pořadí řádků v nastavení kláves
const MENU_ITEM = { settings: 2, leaderboard: 3 }; // pořadí položek hlavního menu
const FULLSCREEN_BUTTON = 'CELÁ OBRAZOVKA';

// ----- nepřátelé a zásahy -----
const HIT_FLASH_DONE_MS = 300; // záblesk po zásahu (bílý u nepřítele, červený u hráče) už odezněl
const LEVEL_1_STRENGTH = 1;
const LEVEL_2_STRENGTH = 6;   // síla, od které je nepřítel druhé úrovně (zabarvený); vydrží víc ran
const ENEMY_AWAY_PX = 300;    // nepřítel tak daleko, že k hrdinovi během testu nedojde
const STEP_CHANGES_MS = 300;  // za tu dobu se u kráčející postavy vymění aspoň dva snímky kroku
const SLOW = { pct: 0.3, longSec: 2, shortSec: 0.5 };

// ----- bossové -----
// Ring kolem bosse: tři nepřátelé seskupení po jedné straně hráče a jeden skoro naproti; do ringu
// se smějí posunout jen o kus, ne jinam po kruhu.
const RING_TEST_ANGLES = [-0.2, 0, 0.2, -2.8];
const RING_TEST_DISTANCE = 200;
const RING_PUSH_PX = 8;           // kousek za mezí, od které je nepřítel na svém místě v ringu
const RING_FAR_PX = 40;
const RING_ANGLE_TOLERANCE = 0.2; // radiány, zhruba dva sousední sloty
const SWING_DISTANCE = 100;       // Churaq stojí tak blízko, že by ho švih zasáhl
const SWING_DAMAGE = 10;          // libovolné nenulové poškození; test hlídá, že žádné nedopadne
const SWING_LANDED_MS = 1100;     // náběh švihu (GameScene.bossSwing) i s rezervou
const SWING_WARNING_CHECK_MS = 400; // uprostřed náběhu švihu: krátký záblesk efektu by už zhasl

// ----- útoky hrdiny -----
const STEEP_ATTACK = 'list';      // útok se strmějším růstem poškození než ostatní (dmgPerLevel v data.js)
const DOUBLE_BEAM = { attack: 'chcani', perk: 'dvojity' };
// vzdálenosti nepřátel od hrdiny: tři na dosah proudu a jeden mimo něj, ale pořád v dosahu míření
const BEAM_TARGET = { nearPx: 50, behindNearPx: 60, otherSidePx: 70, outOfReachPx: 300 };
const CROWD_ATTACK = 'bliti';     // míří tam, kde zasáhne nejvíc nepřátel
const TOUGHEST_ATTACK = 'pivo';   // míří na nejodolnějšího nepřítele v dosahu
// Vzdálenosti nepřátel od hrdiny: blízký a o kus vzdálenější (oba na dosah obou útoků; členové
// shluku stojí spreadPx od sebe) a nepřítel mimo dosah útoku, ale pořád v dosahu míření. Hrdina
// po startu kouká doprava, proto správný cíl stojí v testech vlevo — míření směrem chůze ho mine.
const AIM_TARGET = { nearPx: 40, fartherPx: 70, spreadPx: 15, outOfReachPx: 300 };
const AIM_TOLERANCE = 0.01;       // radiány — o tolik se směr útoku smí lišit od směru na nepřítele
const BOTTLE_ATTACK = 'lahvac';
const BOTTLE_THROW_PX = 200;
const SLOW_MOTION = 0.25;         // animace čtyřikrát pomaleji = čtyřikrát víc snímků na jeden let
const ROTATION_TOLERANCE = 0.15;  // radiány; natočení je za polohou o snímek pozadu a snímky nejsou stejně dlouhé

// ----- šipka k Rundě -----
const RUNDA_JUST_OFF_SCREEN = 1.05; // násobek vzdálenosti od středu k okraji bezpečné oblasti
const CROPPED_LEFT_PX = 400;        // o tolik je obraz v testu oříznutý jen zleva
const RUNDA_IN_CROPPED_PART_PX = 300; // vodorovná poloha Rundy na obrazovce, v oříznuté části

// ----- žebříček -----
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

// Stisk i puštění klávesy nechá hru odbavit ve vlastním snímku, než test pokračuje.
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

/** Postaví do prázdné arény bosse s daným id a úrovní; předchozí souboj ukončí. */
async function placeBoss(page, { id = 'kato', level = 1 } = {}) {
  await removeAllEnemies(page);
  await page.evaluate(({ bossId, bossLevel }) => {
    const game = window.__psGame.scene.getScene('Game');
    if (game.bossFight) game.endBossFight();
    game.startBossFight(game.player.x, game.player.y);
    game.spawner.placeBoss(PS.BOSSES.find(boss => boss.id === bossId), bossLevel, PS.BALANCE.bossStrengthStep);
  }, { bossId: id, bossLevel: level });
}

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

// Tři a víc kláves, než hra stihne odbavit po jedné (zásek počítače): přijdou v jednom snímku.
// Playwright by je mohl rozložit do víc snímků, proto je stránka dostane naráz v jedné úloze.
const pressKeysInOneFrame = (page, keys) => page.evaluate(pressed => {
  pressed.forEach(keyInit => window.dispatchEvent(new window.KeyboardEvent('keydown', keyInit)));
}, keys);

// Přeskočí menu rovnou na jinou obrazovku (Name, Settings…).
async function openSceneFromMenu(page, key) {
  await waitForScene(page, 'Menu');
  await page.evaluate(sceneKey => window.__psGame.scene.getScene('Menu').scene.start(sceneKey), key);
  await waitForScene(page, key);
}

// Střed tlačítka s daným nápisem v souřadnicích obrazovky (pro ťuknutí).
const findButtonOnScreen = (page, sceneKey, label) => page.evaluate(({ key, text }) => {
  const scene = window.__psGame.scene.getScene(key);
  const button = scene.children.list.find(child => child.list && child.list.some(part => part.text === text));
  const canvas = window.__psGame.canvas.getBoundingClientRect();
  return {
    x: canvas.left + button.x * canvas.width / scene.scale.width,
    y: canvas.top + button.y * canvas.height / scene.scale.height,
  };
}, { key: sceneKey, text: label });

// Hrdina s dvojitým proudem chcaní jednou vystřelí na nepřátele rozestavěné v řadě kolem něj
// (dx = o kolik vpravo od hrdiny) a vrátí počet proudů. Každý proud nechá na zemi právě jednu kaluž.
async function countBeamsOfDoubleShot(page, enemies) {
  await startGame(page, DOUBLE_BEAM.attack);
  await removeAllEnemies(page);
  return page.evaluate(({ perk, placed }) => {
    const game = window.__psGame.scene.getScene('Game');
    const weapon = game.weapons[0];
    weapon.applyPerk(perk);
    placed.forEach(({ dx, strength }) => game.spawner.spawnEnemyAt(strength, game.player.x + dx, game.player.y));
    const puddlesBefore = game.zones.length;
    weapon.cooldownAcc = Infinity; // útok je nabitý, vystřelí hned
    weapon.update(0);
    return game.zones.length - puddlesBefore;
  }, { perk: DOUBLE_BEAM.perk, placed: enemies });
}

// Hrdina s daným útokem jednou zaútočí na rozestavěné nepřátele (dx, dy = poloha vůči hrdinovi;
// položka s `boss` místo síly je první boss hry). Vrací, na kterého z nich útok zamířil (pořadí
// v `enemies`, −1 = na žádného) a kteří přišli o životy.
async function aimAttackAt(page, attackId, enemies) {
  await startGame(page, attackId);
  await removeAllEnemies(page);
  return page.evaluate(({ placed, tolerance }) => {
    const game = window.__psGame.scene.getScene('Game');
    const weapon = game.weapons[0], player = game.player;

    // rozestavení
    const spawned = placed.map(({ dx, dy = 0, strength, boss = false }) => {
      const x = player.x + dx, y = player.y + dy;
      if (!boss) return game.spawner.spawnEnemyAt(strength, x, y);
      // boss musí být v seznamu první: jeho příchod promění nepřátele, kteří už na mapě jsou,
      // ve zeď ringu, a tu míření přehlíží
      game.startBossFight(player.x, player.y);
      game.spawner.placeBoss(PS.BOSSES[0], 1, PS.BALANCE.bossStrengthStep);
      return game.bossFight.boss.setPosition(x, y);
    });

    // směr útoku se čte z jeho efektu (kužel blití, vlna piva) — tam ho vidí hráč
    let attackDir = null;
    for (const effect of ['fxVomit', 'fxBeerSweep']) {
      const draw = game[effect].bind(game);
      game[effect] = (dir, ...rest) => { attackDir = dir; draw(dir, ...rest); };
    }

    // útok
    weapon.tickAcc = weapon.cooldownAcc = Infinity; // nabitý útok zaútočí hned
    weapon.update(0);

    // vyhodnocení
    const dirTo = enemy => Phaser.Math.Angle.Between(player.x, player.y, enemy.x, enemy.y);
    const isAimedAt = enemy => attackDir !== null && Math.abs(Phaser.Math.Angle.Wrap(dirTo(enemy) - attackDir)) < tolerance;
    return { aimedAt: spawned.findIndex(isAimedAt), hit: spawned.map(enemy => enemy.hp < enemy.maxHp) };
  }, { placed: enemies, tolerance: AIM_TOLERANCE });
}

// Hrdina hodí lahváč vodorovně; animace běží zpomaleně, takže na let připadne víc snímků
// (jako na displeji s vyšší frekvencí).
const throwBottleInSlowMotion = page => page.evaluate(({ distance, slowMotion }) => {
  const game = window.__psGame.scene.getScene('Game');
  game.tweens.timeScale = slowMotion;
  game.weapons[0].throwBottle(game.player.x + distance, game.player.y);
  window.testBottle = game.children.list.findLast(child => child.texture && child.texture.key === 'proj-lahvac');
  window.testBottleStartX = window.testBottle.x;
}, { distance: BOTTLE_THROW_PX, slowMotion: SLOW_MOTION });

// Uletěný díl dráhy a natočení hozeného lahváče ve chvíli, kdy má za sebou aspoň daný díl letu.
const readBottleAfter = async (page, flownPart) => (await page.waitForFunction(({ distance, part }) => {
  const flown = (window.testBottle.x - window.testBottleStartX) / distance;
  return flown >= part && { flown, rotation: window.testBottle.rotation };
}, { distance: BOTTLE_THROW_PX, part: flownPart })).jsonValue();

// Úhel převedený do rozsahu −π až π (natočení se počítá v kruhu).
const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// Počet varovných výsečí švihu, které právě svítí u zkušebního bosse (window.testBoss).
const countSwingWarningsAtBoss = page => page.evaluate(() => {
  const { x, y } = window.testBoss;
  return window.__psGame.scene.getScene('Game').children.list
    .filter(child => child.type === 'Graphics' && child.x === x && child.y === y && child.alpha > 0).length;
});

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

  browserTest('hrdina při chůzi střídá snímky kroku a po zastavení zase stojí', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    const texture = await page.evaluate(() => window.__psGame.scene.getScene('Game').player.texture.key);
    const waitForAnimation = name => page.waitForFunction(({ key }) => {
      const { anims } = window.__psGame.scene.getScene('Game').player;
      // druhý snímek = animace opravdu běží, ne jen začíná pořád znovu
      return anims.getName() === key && anims.currentFrame.index > 1;
    }, { key: name + '-' + texture });

    await waitForAnimation('stand');
    await page.keyboard.down('ArrowRight');
    await waitForAnimation('walk');
    await page.keyboard.up('ArrowRight');
    await waitForAnimation('stand');
  });

  browserTest('nepřítel kráčí a omráčený stojí', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    const enemyTexture = await page.evaluate(({ distance, strength }) => {
      const game = window.__psGame.scene.getScene('Game');
      window.testEnemy = game.spawner.spawnEnemyAt(strength, game.player.x + distance, game.player.y);
      return window.testEnemy.texture.key;
    }, { distance: ENEMY_AWAY_PX, strength: LEVEL_1_STRENGTH });
    const readAnimation = () => page.evaluate(() => window.testEnemy.anims.getName());

    await waitTwoFrames(page);
    assert.equal(await readAnimation(), 'walk-' + enemyTexture);

    await page.evaluate(() => { window.testEnemy.stunUntil = Infinity; });
    await waitTwoFrames(page);
    assert.equal(await readAnimation(), 'stand-' + enemyTexture);
  });

  browserTest('boss, který převezme místo po kráčejícím nepříteli, má vlastní obrázek a krok', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.startBossFight(game.player.x, game.player.y); // obsadí volné sprity ringem kolem arény
    });
    await waitTwoFrames(page);

    const recycled = await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      // boss dostane první volný sprite ze skupiny, proto se uvolní jediný
      const enemy = game.enemies.getChildren().find(candidate => candidate.active);
      const wasAnimated = enemy.anims.isPlaying;
      enemy.disableBody(true, true);
      game.spawner.placeBoss(PS.BOSSES[0], 1, PS.BALANCE.bossStrengthStep);
      return { isSameSprite: game.bossFight.boss === enemy, wasAnimated };
    });
    assert.deepEqual(recycled, { isSameSprite: true, wasAnimated: true });

    await page.waitForTimeout(STEP_CHANGES_MS);
    const boss = await page.evaluate(() => {
      const { texture, anims } = window.__psGame.scene.getScene('Game').bossFight.boss;
      const key = 'boss-' + PS.BOSSES[0].id;
      return { hasOwnTexture: texture.key === key, isWalking: anims.getName() === 'walk-' + key && anims.isPlaying };
    });
    assert.deepEqual(boss, { hasOwnTexture: true, isWalking: true });
  });

  browserTest('tělo bosse je ve hře velké podle tabulky a na středu obrázku, vyšší úroveň je větší', ON_PC, async page => {
    await startGame(page);
    for (const level of [1, 2]) {
      await placeBoss(page, { level });
      await waitTwoFrames(page);
      const { size, expected, offCenter } = await page.evaluate(bossLevel => {
        const { boss } = window.__psGame.scene.getScene('Game').bossFight;
        const { w, h } = PS.BALANCE.bodies.boss;
        const growth = 1 + (bossLevel - 1) * PS.LEVEL_LOOK.bossScalePerLevel;
        return {
          size: [boss.body.width, boss.body.height], expected: [w * growth, h * growth],
          offCenter: Math.hypot(boss.body.center.x - boss.x, boss.body.center.y - boss.y),
        };
      }, level);
      size.forEach((side, i) => assert.ok(Math.abs(side - expected[i]) < 0.5, `úroveň ${level}: ${size}, čeká se ${expected}`));
      assert.ok(offCenter < 3, `tělo je ${offCenter} px od středu obrázku`);
    }
  });

  browserTest('boss s nápisem má pro pohled doleva vlastní snímky, ostatní bossové ne', ON_PC, async page => {
    await startGame(page);
    const readAnimations = async id => {
      await placeBoss(page, { id });
      return page.evaluate(() => {
        const game = window.__psGame.scene.getScene('Game');
        const { boss } = game.bossFight;
        return [false, true].map(facesLeft => {
          boss.anims.play('stand-' + boss.texture.key); // chybějící animaci hra tiše přeskočí a nechá předchozí
          boss.setFlipX(facesLeft);
          game.animateFigure(boss, true);
          return boss.anims.getName();
        });
      });
    };

    assert.deepEqual(await readAnimations('rohony'), ['walk-boss-rohony', 'walk-left-boss-rohony']);
    assert.deepEqual(await readAnimations('kato'), ['walk-boss-kato', 'walk-boss-kato']);
  });

  browserTest('zasažený boss jen krátce zesvětlí, běžný nepřítel zbělá', ON_PC, async page => {
    await startGame(page);
    await placeBoss(page);
    const hit = await page.evaluate(strength => {
      const game = window.__psGame.scene.getScene('Game');
      const { boss } = game.bossFight;
      const enemy = game.spawner.spawnEnemyAt(strength, game.player.x + 200, game.player.y);
      game.weapons = []; // ať bosse nezasáhne i útok hrdiny
      [boss, enemy].forEach(target => game.dealDamage(target, 1, { noCrit: true }));
      game.updateBossFlash(); // rozsvítí hned; o snímek později by už mohl zhasínat
      return { bossTurnsWhite: boss.tintFill, bossIsLit: game.bossFlash.visible, enemyTurnsWhite: enemy.tintFill };
    }, LEVEL_1_STRENGTH);
    assert.deepEqual(hit, { bossTurnsWhite: false, bossIsLit: true, enemyTurnsWhite: true });

    await page.waitForFunction(() => {
      const game = window.__psGame.scene.getScene('Game');
      return game.gameTime > game.bossFlashUntil;
    });
    await waitTwoFrames(page);
    const afterFlash = await page.evaluate(() => {
      const { bossFight, bossFlash } = window.__psGame.scene.getScene('Game');
      return { isBossAlive: bossFight.boss.active, isLit: bossFlash.visible }; // s koncem souboje by zhaslo tak jako tak
    });
    assert.deepEqual(afterFlash, { isBossAlive: true, isLit: false });
  });

  browserTest('nepřítel v ringu při drobném postrčení nepřešlapuje, daleko od místa zase kráčí', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    const animationAtDistance = distance => page.evaluate(fromSlot => {
      const game = window.__psGame.scene.getScene('Game');
      const enemy = window.testEnemy;
      enemy.setPosition(enemy.ringX + fromSlot, enemy.ringY);
      game.moveRingWallEnemy(enemy, game.gameTime);
      return enemy.anims.getName().split('-')[0];
    }, distance);
    await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.startBossFight(game.player.x, game.player.y);
      window.testEnemy = game.enemies.getChildren().find(enemy => enemy.active && enemy.ringWall);
    });

    assert.equal(await animationAtDistance(0), 'stand');
    assert.equal(await animationAtDistance(RING_PUSH_PX), 'stand');
    assert.equal(await animationAtDistance(RING_FAR_PX), 'walk');
    assert.equal(await animationAtDistance(RING_PUSH_PX), 'walk'); // dojde až na místo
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

  browserTest('varování před Churaqovým švihem vychází od bosse a svítí i uprostřed náběhu', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    await page.evaluate(({ distance, damage }) => {
      const game = window.__psGame.scene.getScene('Game');
      window.testBoss = { active: true, x: game.player.x - distance, y: game.player.y, dmg: damage };
      game.bossSwing(window.testBoss);
    }, { distance: SWING_DISTANCE, damage: SWING_DAMAGE });

    await page.waitForTimeout(SWING_WARNING_CHECK_MS);

    assert.equal(await countSwingWarningsAtBoss(page), 1);
  });

  browserTest('varování před švihem zhasne, když boss během náběhu zmrzne', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);
    await page.evaluate(({ distance, damage }) => {
      const game = window.__psGame.scene.getScene('Game');
      window.testBoss = { active: true, x: game.player.x - distance, y: game.player.y, dmg: damage };
      game.bossSwing(window.testBoss);
      game.applyPowerup(PS.POWERUPS.find(powerup => powerup.effect.type === 'freeze'));
    }, { distance: SWING_DISTANCE, damage: SWING_DAMAGE });

    await waitTwoFrames(page);

    assert.equal(await countSwingWarningsAtBoss(page), 0);
  });

  browserTest('nesmrtelného hrdinu hypnóza nezraní ani neomráčí', ON_PC, async page => {
    await startGame(page);

    const player = await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      game.applyPowerup(PS.POWERUPS.find(powerup => powerup.effect.type === 'immortal'));
      const hpBefore = game.hp;
      game.bossHypnosis({ dmg: 1 });
      return { isStunned: game.gameTime < game.playerStunUntil, lostHp: hpBefore - game.hp };
    });

    assert.deepEqual(player, { isStunned: false, lostHp: 0 });
  });

  browserTest('vajgl vystřelený po dýmu vypadá i zasahuje jako vajgl, ne jako obláček', ON_PC, async page => {
    await startGame(page);
    await removeAllEnemies(page);

    const shot = await page.evaluate(() => {
      const game = window.__psGame.scene.getScene('Game');
      const activeProjectiles = () => game.projectiles.getChildren().filter(projectile => projectile.active);
      const fire = texture => game.fireProjectile({ texture, dir: 0, speed: 0, life: 1, dmg: 1, pierce: 0 });
      fire('smoke');
      game.recycle(activeProjectiles()[0]); // obláček dohořel; další střela si vezme jeho místo v zásobě
      fire('proj-vajgl');
      const [butt] = activeProjectiles();
      const frame = game.textures.getFrame('proj-vajgl');
      return {
        texture: butt.texture.key,
        body: { width: butt.body.width, height: butt.body.height },
        expectedBody: { width: frame.width, height: frame.height },
      };
    });

    assert.equal(shot.texture, 'proj-vajgl');
    assert.deepEqual(shot.body, shot.expectedBody);
  });

  browserTest('druhý proud chcaní nevystřelí na nepřítele, na kterého nedosáhne', ON_PC, async page => {
    const beams = await countBeamsOfDoubleShot(page, [
      { dx: BEAM_TARGET.nearPx, strength: LEVEL_2_STRENGTH },
      { dx: -BEAM_TARGET.outOfReachPx, strength: LEVEL_2_STRENGTH },
    ]);

    assert.equal(beams, 1);
  });

  browserTest('druhý proud chcaní si najde dalšího nepřítele na dosah, i když první proud dva nejbližší zabije', ON_PC, async page => {
    const beams = await countBeamsOfDoubleShot(page, [
      // dva slabí v řadě za sebou: první proud je jednou ranou probodne oba
      { dx: BEAM_TARGET.nearPx, strength: LEVEL_1_STRENGTH },
      { dx: BEAM_TARGET.behindNearPx, strength: LEVEL_1_STRENGTH },
      { dx: -BEAM_TARGET.otherSidePx, strength: LEVEL_2_STRENGTH },
    ]);

    assert.equal(beams, 2);
  });

  browserTest('blití míří do největšího davu, ne na nejbližšího nepřítele', ON_PC, async page => {
    const { aimedAt, hit } = await aimAttackAt(page, CROWD_ATTACK, [
      { dx: AIM_TARGET.nearPx, strength: LEVEL_2_STRENGTH },
      { dx: -AIM_TARGET.fartherPx, dy: -AIM_TARGET.spreadPx, strength: LEVEL_2_STRENGTH },
      { dx: -AIM_TARGET.fartherPx, strength: LEVEL_2_STRENGTH },
      { dx: -AIM_TARGET.fartherPx, dy: AIM_TARGET.spreadPx, strength: LEVEL_2_STRENGTH },
    ]);

    // Míří na prostředního ze shluku: směr na kteréhokoli z těch tří zasáhne všechny tři
    // a při shodě vyhrává ten nejbližší.
    assert.deepEqual({ aimedAt, hit }, { aimedAt: 2, hit: [false, true, true, true] });
  });

  browserTest('blití míří na bosse, i když je jinde o jednoho obyčejného nepřítele víc', ON_PC, async page => {
    const { aimedAt, hit } = await aimAttackAt(page, CROWD_ATTACK, [
      { dx: -AIM_TARGET.fartherPx, boss: true },
      { dx: AIM_TARGET.fartherPx, dy: -AIM_TARGET.spreadPx, strength: LEVEL_2_STRENGTH },
      { dx: AIM_TARGET.fartherPx, dy: AIM_TARGET.spreadPx, strength: LEVEL_2_STRENGTH },
    ]);

    assert.deepEqual({ aimedAt, hit }, { aimedAt: 0, hit: [true, false, false] });
  });

  browserTest('pivo máchne po nejodolnějším nepříteli v dosahu, ne po nejbližším', ON_PC, async page => {
    const { aimedAt, hit } = await aimAttackAt(page, TOUGHEST_ATTACK, [
      { dx: AIM_TARGET.nearPx, strength: LEVEL_1_STRENGTH },
      { dx: -AIM_TARGET.fartherPx, strength: LEVEL_2_STRENGTH },
    ]);

    assert.deepEqual({ aimedAt, hit }, { aimedAt: 1, hit: [false, true] });
  });

  for (const attack of [CROWD_ATTACK, TOUGHEST_ATTACK]) {
    browserTest(`útok ${attack} bez nepřátel v dosahu míří na nejbližšího nepřítele`, ON_PC, async page => {
      const { aimedAt, hit } = await aimAttackAt(page, attack, [
        { dx: -AIM_TARGET.outOfReachPx, strength: LEVEL_2_STRENGTH },
      ]);

      assert.deepEqual({ aimedAt, hit }, { aimedAt: 0, hit: [false] });
    });
  }

  browserTest('lahváč se mezi čtvrtinou a polovinou letu otočí o čtvrt otáčky, i když na let připadne víc snímků', ON_PC, async page => {
    await startGame(page, BOTTLE_ATTACK);
    await removeAllEnemies(page);
    await throwBottleInSlowMotion(page);

    const atQuarter = await readBottleAfter(page, 0.25);
    const atHalf = await readBottleAfter(page, 0.5);

    const flownBetween = atHalf.flown - atQuarter.flown;
    const rotationError = wrapAngle(atHalf.rotation - atQuarter.rotation - flownBetween * 2 * Math.PI);
    assert.ok(Math.abs(rotationError) < ROTATION_TOLERANCE,
      `za ${flownBetween.toFixed(2)} letu se lahváč otočil o ${rotationError.toFixed(2)} rad jinak, než měl`);
  });

  browserTest('šipka k Rundě se na mobilu ukáže, i když je Runda jen kousek za okrajem obrazu', ON_MOBILE, async page => {
    await startGame(page);

    const isArrowShown = await page.evaluate(offScreen => {
      const game = window.__psGame.scene.getScene('Game');
      const hud = window.__psGame.scene.getScene('HUD');
      const camera = game.cameras.main;
      const shownHalfWidth = hud.safe.width / 2 / camera.zoom; // kamera je na mobilu přiblížená
      game.spawnRunda();
      Object.assign(game.runda, { x: camera.midPoint.x + shownHalfWidth * offScreen, y: camera.midPoint.y });
      hud.updateRundaArrow(game);
      return hud.rundaArrow.visible;
    }, RUNDA_JUST_OFF_SCREEN);

    assert.equal(isArrowShown, true);
  });

  browserTest('šipka k Rundě se ukáže i pro Rundu v části obrazu oříznuté jen z jedné strany', ON_PC, async page => {
    await startGame(page);

    const isArrowShown = await page.evaluate(({ croppedLeft, rundaScreenX }) => {
      const game = window.__psGame.scene.getScene('Game');
      const hud = window.__psGame.scene.getScene('HUD');
      const camera = game.cameras.main;
      const { safe } = hud;
      hud.safe = { ...safe, left: croppedLeft, centerX: (croppedLeft + safe.right) / 2, width: safe.right - croppedLeft };
      game.spawnRunda();
      Object.assign(game.runda, { x: camera.midPoint.x - hud.scale.width / 2 + rundaScreenX, y: camera.midPoint.y });
      hud.updateRundaArrow(game);
      return hud.rundaArrow.visible;
    }, { croppedLeft: CROPPED_LEFT_PX, rundaScreenX: RUNDA_IN_CROPPED_PART_PX });

    assert.equal(isArrowShown, true);
  });

  browserTest('tři písmena napsaná v jednom snímku se do jména zapíšou každé jednou', ON_PC, async page => {
    await openSceneFromMenu(page, 'Name');

    await pressKeysInOneFrame(page, [KEY.a, KEY.b, KEY.c]);

    assert.equal(await page.evaluate(() => window.__psGame.scene.getScene('Name').name), 'abc');
  });

  browserTest('klávesa pauzy stisknutá v jednom snímku s dalšími dvěma hru pozastaví', ON_PC, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);

    await pressKeysInOneFrame(page, [KEY.pause, KEY.a, KEY.b]);

    await assertGameTimeStopped(page);
  });

  browserTest('v nastavení otevřeném z pauzy klávesy pauzy a zvuku neovládají hru pod ním', ON_PC, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);
    await openSettingsFromPause(page);
    const wasMuted = await page.evaluate(() => PS.Audio.muted);

    await pressKey(page, PAUSE_KEY);
    await pressKey(page, 'm');

    await assertGameTimeStopped(page);
    assert.equal(await page.evaluate(() => PS.Audio.muted), wasMuted);
  });

  browserTest('zámek na šířku se žádá až v zapnuté celé obrazovce', ON_MOBILE, async page => {
    await openSceneFromMenu(page, 'Settings');
    await recordOrientationLocks(page);
    const button = await findButtonOnScreen(page, 'Settings', FULLSCREEN_BUTTON);

    await page.touchscreen.tap(button.x, button.y);

    assert.deepEqual(await waitForOrientationLocks(page), [{ orientation: 'landscape', isFullscreen: true }]);
  });

  browserTest('otočení mobilu na výšku hru pozastaví a ukáže výzvu', ON_MOBILE, async page => {
    await startGame(page);
    await waitForGameTimeAfter(page, 0);

    await page.setViewportSize({ width: MOBILE_SHORT_SIDE, height: MOBILE_LONG_SIDE });

    await page.locator('#rotate').waitFor({ state: 'visible' });
    await assertGameTimeStopped(page);
  });

  browserTest('hra spuštěná na mobilu na výšku rovnou ukáže výzvu k otočení a stojí', ON_MOBILE_PORTRAIT, async page => {
    await startGame(page);

    await page.locator('#rotate').waitFor({ state: 'visible' });
    await assertGameTimeStopped(page);
  });
});
