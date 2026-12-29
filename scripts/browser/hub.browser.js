// Rozcestník: výběr hry, spuštění, samo-střídání, zvuk po prvním gestu a návrat ze hry
// (viz docs/rozcestnik.md).
'use strict';
/* global window, document, history, MouseEvent, MenuSound -- funkce předané do page.evaluate běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const HUB = 'index.html';
const MAIN_GAME = 'party-survivors';
const MAIN_GAME_TITLE = 'Party Survivors';
const MAIN_GAME_PATH = 'games/party-survivors/partysurvivors.html';
const PONG = 'pong';
const PONG_TITLE = '6&2 Pong';
const PONG_PATH = 'games/pong/index.html';
const PONG_URL = '**/' + PONG_PATH;
const BLANK_SPOT = { x: 5, y: 5 };
const ROTATION_MS = 7000;        // shodně s ROTATION_MS v index.html
const SOUND_SETTLE_MS = 1200;    // náběh zvuku do ustálené hlasitosti
const LOUDNESS_SAMPLES = 6;
const SAMPLE_INTERVAL_MS = 50;
const SILENCE = 1e-4;            // hlasitost, kterou už nikdo neuslyší

// Spustí funkci na stránce tak, aby ji prohlížeč nepokládal za gesto uživatele. Běžné
// page.evaluate i locator gestem jsou — samy by povolily zvuk a test by nepoznal, že
// ho stránka nezapnula sama. Před prvním gestem proto na stránku sahat jen přes tuhle funkci.
async function runWithoutGesture(page, pageFunction, arg) {
  const session = await page.context().newCDPSession(page);
  const { result } = await session.send('Runtime.evaluate', {
    expression: `(${pageFunction})(${JSON.stringify(arg)})`, returnByValue: true, userGesture: false,
  });
  await session.detach();
  return result.value;
}

const readSelectedGame = page => runWithoutGesture(page,
  () => document.querySelector('.menu-item.selected').dataset.game);

const readScreen = page => runWithoutGesture(page, () => ({
  title: document.querySelector('.details > .active h2').textContent,
  playHref: document.querySelector('.play-button').getAttribute('href'),
  clipSources: Array.from(document.querySelectorAll('.clip'), video => video.getAttribute('src')),
}));

const readItemCenter = (page, game) => runWithoutGesture(page, id => {
  const box = document.querySelector(`.menu-item[data-game="${id}"]`).getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}, game);

const readFromHubMark = page => page.evaluate(() => window.sessionStorage.getItem('from-hub'));

const isHeard = loudness => loudness > SILENCE;

// Okamžitá hlasitost kolísá, bere se proto nejvyšší z několika měření.
async function measureSettledLoudness(page) {
  await page.waitForTimeout(SOUND_SETTLE_MS);
  let loudest = 0;
  for (let i = 0; i < LOUDNESS_SAMPLES; i++) {
    loudest = Math.max(loudest, await page.evaluate(() => MenuSound.measureLoudness()));
    await page.waitForTimeout(SAMPLE_INTERVAL_MS);
  }
  return loudest;
}

// Návrat historií obnoví rozcestník z paměti prohlížeče. Playwright o takové obnově neví
// (goBack by čekal marně); pozná se podle proměnné, kterou by nové načtení ztratilo.
// Proměnnou nastaví markHubForRestoreCheck ještě před odchodem do hry.
async function markHubForRestoreCheck(page) {
  await page.evaluate(() => { window.isRememberedPage = true; });
}

// Chrome zahodí uložené stránky, když počítači dochází paměť. To je vlastnost počítače, na kterém
// testy běží, ne chyba stránky — návrat z paměti se pak ověřit nedá (viz test níž).
const LOW_MEMORY_REASON = 'CacheLimitPrunedOnCriticalMemoryPressure';

class HubNotRememberedError extends Error {
  /** @param {string[]} reasons důvody od Chromu, proč stránku do paměti neuložil @param {Error} cause */
  constructor(reasons, cause) {
    super(`Rozcestník se neobnovil z paměti prohlížeče: ${reasons.join(', ') || 'důvod neznámý'}`, { cause });
    this.reasons = reasons;
  }
}

// Když prohlížeč stránku do paměti neuložil, test to řekne i s důvodem od Chromu.
async function goBackToRememberedHub(page) {
  const session = await page.context().newCDPSession(page);
  /** @type {string[]} */
  const notCachedReasons = [];
  session.on('Page.backForwardCacheNotUsed', event => {
    notCachedReasons.push(...event.notRestoredExplanations.map(reason => reason.reason));
  });
  await session.send('Page.enable');
  await page.evaluate(() => { history.back(); });
  try {
    await page.waitForFunction(() => window.isRememberedPage === true);
  } catch (err) {
    throw new HubNotRememberedError(notCachedReasons, err);
  } finally {
    await session.detach().catch(() => { /* stránka mezitím zanikla */ });
  }
}

const CLOCK_STEP_MS = 100;       // musí být kratší než ROTATION_GRACE_MS v index.html
const LAUNCH_WAIT_MS = 1000;     // déle než START_DELAY_MS v index.html

// Zastaví hodiny stránky (po page.clock.install běží dál ve skutečném čase) a posouvá je po
// krocích, dokud se hra sama nepřepne. Další stisk tak přijde těsně po přepnutí, i když je
// počítač vytížený.
async function runUntilRotation(page) {
  const startedWith = await readSelectedGame(page);
  await page.clock.pauseAt(await runWithoutGesture(page, () => Date.now()) + CLOCK_STEP_MS);
  for (let elapsed = 0; elapsed <= ROTATION_MS; elapsed += CLOCK_STEP_MS) {
    await page.clock.runFor(CLOCK_STEP_MS);
    if (await readSelectedGame(page) !== startedWith) return;
  }
  throw new Error('Hra se sama nepřepnula.');
}

const SLOW_SUSPEND_MS = 100;

/** Zpozdí uspání zvuku na stránce: kontext se uspí až chvíli po zavolání suspend(). */
async function delayAudioSuspend(page) {
  await page.addInitScript(delayMs => {
    const { suspend } = window.AudioContext.prototype;
    window.AudioContext.prototype.suspend = function () {
      return new Promise(resolve => setTimeout(resolve, delayMs)).then(() => suspend.call(this));
    };
  }, SLOW_SUSPEND_MS);
}

// Čtyři záložky naráz: stránka je lehká a většinu času se jen čeká na zvuk.
describe('rozcestník', { concurrency: 4 }, () => {
  browserTest('po načtení je vybraná hlavní hra, nic ji nepřekrývá a stránka je potichu',
    { device: PC, path: HUB }, async page => {
      const item = await readItemCenter(page, MAIN_GAME);

      const topItem = await runWithoutGesture(page,
        point => document.elementFromPoint(point.x, point.y).closest('.menu-item')?.dataset.game, item);
      const screen = await readScreen(page);

      assert.equal(await readSelectedGame(page), MAIN_GAME);
      assert.equal(topItem, MAIN_GAME, 'položku hry něco překrývá');
      assert.equal(screen.title, MAIN_GAME_TITLE);
      assert.equal(screen.playHref, MAIN_GAME_PATH);
      assert.deepEqual(screen.clipSources, ['media/party-survivors.mp4', null], 'stahuje se jen klip vybrané hry');
      assert.equal(await runWithoutGesture(page, () => MenuSound.hasStarted()), false);
    });

  browserTest('první ťuknutí na jinou hru ji jen vybere a zapne zvuk, druhé ji otevře',
    { device: MOBILE_LANDSCAPE, path: HUB }, async page => {
      const pong = await readItemCenter(page, PONG);

      await page.touchscreen.tap(pong.x, pong.y);
      const loudness = await measureSettledLoudness(page); // zároveň čas na případné chybné otevření hry

      assert.equal(new URL(page.url()).pathname, '/' + HUB, 'první ťuknutí otevřelo hru');
      assert.equal(await readSelectedGame(page), PONG);
      assert.equal((await readScreen(page)).playHref, PONG_PATH);
      assert.ok(isHeard(loudness), 'zvuk po prvním ťuknutí nehraje');

      await page.touchscreen.tap(pong.x, pong.y);

      await page.waitForURL(PONG_URL);
    });

  browserTest('Esc ani Shift zvuk nezapnou, kliknutí do prázdna ano',
    { device: PC, path: HUB }, async page => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift');

      assert.equal(await runWithoutGesture(page, () => MenuSound.hasStarted()), false);

      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);

      assert.ok(isHeard(await measureSettledLoudness(page)), 'zvuk po kliknutí nehraje');
    });

  browserTest('šipka dolů vybere další hru a Enter ji spustí',
    { device: PC, path: HUB }, async page => {
      await page.keyboard.press('ArrowDown');

      assert.equal(await readSelectedGame(page), PONG);

      await page.keyboard.press('Enter');

      await page.waitForURL(PONG_URL);
    });

  browserTest('dokud návštěvník nic neudělá, hry se střídají; po kliknutí přestanou',
    { device: PC, path: HUB, beforeLoad: page => page.clock.install() }, async page => {
      await page.clock.runFor(ROTATION_MS);

      assert.equal(await readSelectedGame(page), PONG);
      assert.equal((await readScreen(page)).title, PONG_TITLE);

      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      await page.clock.runFor(ROTATION_MS * 2);

      assert.equal(await readSelectedGame(page), PONG);
    });

  browserTest('ťuknutí těsně po samovolném přepnutí hru jen vybere, nespustí',
    { device: MOBILE_LANDSCAPE, path: HUB, beforeLoad: page => page.clock.install() }, async page => {
      const pong = await readItemCenter(page, PONG);
      await runUntilRotation(page);

      await page.touchscreen.tap(pong.x, pong.y);
      await page.clock.runFor(LAUNCH_WAIT_MS); // spuštění se zvukem čeká na znělku podle hodin stránky
      await page.waitForTimeout(SOUND_SETTLE_MS); // čas na případné chybné otevření hry

      assert.equal(new URL(page.url()).pathname, '/' + HUB, 'ťuknutí po přepnutí otevřelo hru');
      assert.equal(await readSelectedGame(page), PONG);
    });

  browserTest('Ctrl+kliknutí na nevybranou hru ji nechá otevřít v novém panelu',
    { device: PC, path: HUB }, async page => {
      // Posluchač na dokumentu přijde na řadu až po stránce: zapíše, jestli stránka otevření
      // zakázala, a pak ho zakáže sám, ať test nikam neodchází.
      await page.evaluate(() => {
        document.addEventListener('click', event => {
          window.clickBlockedByHub = event.defaultPrevented;
          event.preventDefault();
        });
      });

      await page.evaluate(game => {
        const item = document.querySelector(`.menu-item[data-game="${game}"]`);
        item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true, detail: 1 }));
      }, PONG);

      assert.equal(await page.evaluate(() => window.clickBlockedByHub), false, 'stránka otevření v novém panelu zakázala');
      assert.equal(await readSelectedGame(page), MAIN_GAME, 'Ctrl+kliknutí hru vybralo místo otevření');
    });

  browserTest('ztišení vydrží nové načtení rozcestníku',
    { device: PC, path: HUB }, async page => {
      await page.locator('#sound-toggle').click();

      await page.reload({ waitUntil: 'load' });
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);

      assert.equal(await page.locator('#sound-toggle').getAttribute('aria-pressed'), 'true');
      assert.ok(!isHeard(await measureSettledLoudness(page)), 'zvuk po novém načtení hraje, i když byl ztišený');
    });

  browserTest('tlačítko zvuku ztiší a znovu pustí',
    { device: PC, path: HUB }, async page => {
      const soundToggle = page.locator('#sound-toggle');
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      assert.ok(isHeard(await measureSettledLoudness(page)), 'zvuk po kliknutí nehraje');

      await soundToggle.click();
      const mutedLoudness = await measureSettledLoudness(page);
      const pressedWhenMuted = await soundToggle.getAttribute('aria-pressed');
      await soundToggle.click();
      const unmutedLoudness = await measureSettledLoudness(page);

      assert.equal(pressedWhenMuted, 'true');
      assert.ok(!isHeard(mutedLoudness), `ztišený zvuk je slyšet: ${mutedLoudness}`);
      assert.ok(isHeard(unmutedLoudness), 'zvuk se po druhém stisku nevrátil');
      assert.equal(await soundToggle.getAttribute('aria-pressed'), 'false');
    });

  // Uspání při skrytí může doběhnout až po návratu na záložku; zvuk se pak musí probudit znovu.
  // Chrome uspí kontext hned, proto test uspání zpozdí, jak to dělá Safari.
  browserTest('rychlé skrytí a návrat záložky zvuk neumlčí',
    { device: PC, path: HUB, beforeLoad: delayAudioSuspend }, async page => {
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      await measureSettledLoudness(page);

      await page.evaluate(() => {
        let hidden = true;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
      });

      assert.ok(isHeard(await measureSettledLoudness(page)), 'zvuk po návratu na záložku nehraje');
      assert.equal(await page.evaluate(() => MenuSound.isAudible()), true);
    });

  browserTest('při omezeném pohybu se klipy nestahují',
    { device: PC, path: HUB, beforeLoad: page => page.emulateMedia({ reducedMotion: 'reduce' }) }, async page => {
      assert.deepEqual((await readScreen(page)).clipSources, [null, null]);
    });

  browserTest('najetí myší hru vybere a kliknutí otevře; po návratu historií zvuk hraje a značka from-hub zmizí',
    { device: PC, path: HUB }, async (page, t) => {
      const pong = await readItemCenter(page, PONG);
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);

      // výběr najetím
      await page.mouse.move(pong.x, pong.y);
      assert.equal(await readSelectedGame(page), PONG);

      // otevření kliknutím
      await markHubForRestoreCheck(page);
      await page.mouse.click(pong.x, pong.y);
      await page.waitForURL(PONG_URL);
      assert.equal(await readFromHubMark(page), '1');

      // návrat historií
      try {
        await goBackToRememberedHub(page);
      } catch (err) {
        if (!(err instanceof HubNotRememberedError) || !err.reasons.includes(LOW_MEMORY_REASON)) throw err;
        t.skip('počítači dochází paměť a Chrome uloženou stránku zahodil — návrat z paměti tu nejde ověřit');
        return;
      }
      assert.equal(await readFromHubMark(page), null);
      assert.ok(isHeard(await measureSettledLoudness(page)), 'zvuk po návratu nehraje');
    });
});
