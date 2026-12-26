// Rozcestník: úvodní překryv, zvuk po prvním gestu a návrat ze hry (viz docs/rozcestnik.md).
'use strict';
/* global window, document, history, MenuAmbient -- funkce předané do page.evaluate běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const HUB = 'index.html';
const PONG_URL = '**/games/pong/index.html';
const BLANK_SPOT = { x: 5, y: 5 };
const SOUND_SETTLE_MS = 1200;    // náběh zvuku do ustálené hlasitosti
const LOUDNESS_SAMPLES = 6;
const SAMPLE_INTERVAL_MS = 50;
const SWELL_RATIO = 1.5;         // zesílený zvuk je proti klidu aspoň o tolik hlasitější

// Spustí funkci na stránce tak, aby ji prohlížeč nepokládal za gesto uživatele. Běžné
// page.evaluate i locator gestem jsou — samy by povolily zvuk a test by nepoznal, že
// ho ťuknutí nezapnulo. Před prvním gestem proto na stránku sahat jen přes tuhle funkci.
async function runWithoutGesture(page, pageFunction) {
  const session = await page.context().newCDPSession(page);
  const { result } = await session.send('Runtime.evaluate', {
    expression: `(${pageFunction})()`, returnByValue: true, userGesture: false,
  });
  await session.detach();
  return result.value;
}

const isOverlayHidden = page => runWithoutGesture(page,
  () => document.getElementById('enter-overlay').classList.contains('hidden'));

const getFirstItemCenter = page => runWithoutGesture(page, () => {
  const box = document.querySelector('.menu-item').getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
});

// Okamžitá hlasitost kolísá, bere se proto nejvyšší z několika měření.
async function measureSettledLoudness(page) {
  await page.waitForTimeout(SOUND_SETTLE_MS);
  let loudest = 0;
  for (let i = 0; i < LOUDNESS_SAMPLES; i++) {
    loudest = Math.max(loudest, await page.evaluate(() => MenuAmbient.rms()));
    await page.waitForTimeout(SAMPLE_INTERVAL_MS);
  }
  return loudest;
}

async function openGameFrom(page, position) {
  await page.evaluate(() => { window.isRememberedPage = true; });
  await page.mouse.click(position.x, position.y);
  await page.waitForURL(PONG_URL);
}

// Návrat historií obnoví rozcestník z paměti prohlížeče. Playwright o takové obnově neví
// (goBack by čekal marně); pozná se podle proměnné, kterou by nové načtení ztratilo.
async function goBackToRememberedHub(page) {
  await page.evaluate(() => { history.back(); });
  await page.waitForFunction(() => window.isRememberedPage === true);
}

// Čtyři záložky naráz: stránka je lehká a většinu času se jen čeká na zvuk.
describe('rozcestník', { concurrency: 4 }, () => {
  browserTest('první ťuknutí nad hrou jen zavře překryv a zapne zvuk, druhé hru otevře',
    { device: MOBILE_LANDSCAPE, path: HUB }, async page => {
      const item = await getFirstItemCenter(page);

      await page.touchscreen.tap(item.x, item.y);
      await page.waitForTimeout(SOUND_SETTLE_MS); // čas na případné chybné otevření hry
      assert.equal(new URL(page.url()).pathname, '/' + HUB, 'první ťuknutí otevřelo hru');
      assert.equal(await isOverlayHidden(page), true);
      assert.ok(await measureSettledLoudness(page) > 0, 'zvuk po prvním ťuknutí nehraje');
      await page.touchscreen.tap(item.x, item.y);

      await page.waitForURL(PONG_URL);
    });

  // Čtečka obrazovky pošle jen click, bez předchozího dotyku nebo stisku myši.
  browserTest('samotný click zavře překryv a zpřístupní menu',
    { device: PC, path: HUB }, async page => {
      const isMenuInert = () => runWithoutGesture(page, () => document.querySelector('nav').hasAttribute('inert'));
      assert.equal(await isMenuInert(), true);

      await runWithoutGesture(page, () => document.getElementById('enter-overlay').click());

      assert.equal(await isOverlayHidden(page), true);
      assert.equal(await isMenuInert(), false);
    });

  browserTest('Esc ani Shift překryv nezavřou, Enter ano i se zvukem',
    { device: PC, path: HUB }, async page => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift');
      assert.equal(await isOverlayHidden(page), false);

      await page.keyboard.press('Enter');

      assert.equal(await isOverlayHidden(page), true);
      assert.ok(await measureSettledLoudness(page) > 0, 'zvuk po klávese nehraje');
    });

  browserTest('zvuk zesílí na položce pod myší a po návratu ze hry je zase v klidu',
    { device: PC, path: HUB }, async page => {
      const item = await getFirstItemCenter(page);
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      const calm = await measureSettledLoudness(page);

      await page.mouse.move(item.x, item.y);
      const hovered = await measureSettledLoudness(page);
      await openGameFrom(page, item);
      await page.mouse.move(BLANK_SPOT.x, BLANK_SPOT.y); // myš odjede ve hře, rozcestník se to nedozví
      await goBackToRememberedHub(page);
      const returned = await measureSettledLoudness(page);

      assert.ok(hovered > calm * SWELL_RATIO, `zvuk nezesílil: ${calm} → ${hovered}`);
      assert.ok(returned > 0, 'zvuk po návratu nehraje');
      assert.ok(returned < calm * SWELL_RATIO, `zvuk po návratu zůstal zesílený: ${calm} → ${returned}`);
    });

  browserTest('zvuk zesílí i na položce, nad kterou myš stála už při zavření překryvu',
    { device: PC, path: HUB }, async page => {
      const item = await getFirstItemCenter(page);
      await page.mouse.click(item.x, item.y);
      const hovered = await measureSettledLoudness(page);

      await page.mouse.move(BLANK_SPOT.x, BLANK_SPOT.y);
      const calm = await measureSettledLoudness(page);

      assert.ok(hovered > calm * SWELL_RATIO, `zvuk nezesílil: ${calm} → ${hovered}`);
    });

  browserTest('po návratu tlačítkem prohlížeče nezůstane značka from-hub',
    { device: PC, path: HUB }, async page => {
      const readMark = () => page.evaluate(() => window.sessionStorage.getItem('from-hub'));
      const item = await getFirstItemCenter(page);
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      await page.locator('#enter-overlay').waitFor({ state: 'hidden' });
      await openGameFrom(page, item);
      assert.equal(await readMark(), '1');

      await goBackToRememberedHub(page);

      assert.equal(await readMark(), null);
    });
});
