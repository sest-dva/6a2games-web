// Automatický hráč Party Survivors (games/party-survivors/tools/autoplay): zrychlený běh je
// opakovatelný (stejné zadání dá stejnou hru) a hra v něm vidí totéž co při kreslení. Hlídá tím
// i hru: zásah navázaný na skutečný čas by se ve zrychleném běhu pokaždé trefil jinam.
'use strict';
/* global window, PS, Phaser -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { GAME_PATH, playGame, startBot } = require('../../games/party-survivors/tools/autoplay/run');
const { browserTest, sharedSite } = require('./browser-test');
const { PC } = require('./site');

// Kaar hází lahváč: jeho zásah stojí na konci tweenu, který Phaser posouvá podle Date.now.
const GAME = { id: 'opakovani', heroId: 'kaar', skill: 'average', policy: 'focus', seed: 3 };
const GAME_MINUTES = 1.5;     // stačí na desítky hodů a první vylepšení; po téhle době běh hru utne
const WALK_STEPS = 1800;      // půl minuty hry — hrdina se za tu dobu od startu vzdálí
const CAMERA_LAG_PX = 60;     // kamera jde za hrdinou plynule, o pár desítek bodů se smí opozdit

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
