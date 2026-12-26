// Pong: odraz od počítače, konec zápasu, návrat do menu a pauza na výšku.
// Čas stojí a posouvá ho jen test, náhoda je pevná — zápas proběhne za chvilku a vždy stejně.
'use strict';
/* global window, CanvasRenderingContext2D -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

// Herní čas, který test nechá uběhnout
const REDRAW_MS = 50;               // pár snímků, aby se změna vykreslila
const TO_PADDLE_AND_BACK_MS = 2500; // míček doletí k pálce vpravo a kus zpátky
const PADDLE_ESCAPE_MS = 2000;      // pálka dojede od středu k okraji
const POINT_MS = 4000;              // výměna, kterou nikdo nevrací, i s gólem
const END_SCREEN_MS = 1000;         // hra ukazuje závěrečnou obrazovku se zpožděním

const PAGE_OPENED_AT = new Date('2027-01-01T12:00:00Z');
const TIME_STOPPED_AT = new Date('2027-01-01T13:00:00Z');

const START_PROMPT = 'STISKNI MEZERNÍK PRO START';

async function controlTimeAndChance(page) {
  await page.clock.install({ time: PAGE_OPENED_AT });
  await page.addInitScript(() => {
    Math.random = () => 0.7; // první míček letí doprava a šikmo dolů, mimo stojící pálku
    // Skóre a menu jsou jen nakreslené na plátně — čte se text posledního snímku.
    const { clearRect, fillText } = CanvasRenderingContext2D.prototype;
    window.drawnTexts = [];
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      window.drawnTexts = [];
      clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.drawnTexts.push(text);
      fillText.call(this, text, ...args);
    };
  });
}

function pongTest(name, device, scenario) {
  browserTest(name, { device, path: 'games/pong/index.html', beforeLoad: controlTimeAndChance }, async page => {
    await page.clock.pauseAt(TIME_STOPPED_AT);
    await scenario(page);
  });
}

async function press(page, ...keys) {
  for (const key of keys) await page.keyboard.press(key);
  await page.clock.runFor(REDRAW_MS);
}

const readTexts = page => page.evaluate(() => window.drawnTexts);

// Při zápase se kreslí nejdřív obě skóre: levý hráč, pravý hráč.
const readScore = async page => (await readTexts(page)).slice(0, 2).join(':');

// Volby v menu: 1 = proti počítači, 3 = nejtěžší; pak počet bodů.
const startSoloMatch = (page, winScore) => press(page, '1', '3', String(winScore));
// Volby v menu: 2 = dva hráči; pak počet bodů.
const startTwoPlayerMatch = (page, winScore) => press(page, '2', String(winScore));

// Pravý hráč drží pálku nahoře, body tak získává levý.
async function moveRightPaddleAway(page) {
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(PADDLE_ESCAPE_MS);
}

async function playPoint(page) {
  await press(page, ' ');
  await page.clock.runFor(POINT_MS);
}

describe('Pong', { concurrency: 2 }, () => {
  pongTest('počítač k míčku dojede a vrátí ho, bod nepadne', PC, async page => {
    await startSoloMatch(page, 1);
    assert.ok((await readTexts(page)).includes(START_PROMPT));

    await press(page, ' ');
    await page.clock.runFor(TO_PADDLE_AND_BACK_MS);

    assert.equal((await readTexts(page)).includes(START_PROMPT), false, 'míček nevyletěl');
    assert.equal(await readScore(page), '0:0');
  });

  pongTest('zápas dvou hráčů končí až dosažením zvoleného počtu bodů', PC, async page => {
    const endScreen = page.locator('#end-overlay');
    await startTwoPlayerMatch(page, 2);
    await moveRightPaddleAway(page);

    await playPoint(page);
    assert.equal(await readScore(page), '1:0');
    assert.equal(await endScreen.isVisible(), false);
    await playPoint(page);
    await page.clock.runFor(END_SCREEN_MS);

    assert.equal(await readScore(page), '2:0');
    assert.equal(await endScreen.isVisible(), true);
    assert.equal(await page.locator('#end-title-left').textContent(), 'Hráč 1 – approved by 6&2');
    assert.equal(await page.locator('#end-title-right').textContent(), 'Hráč 2 – si k hovnu');
  });

  pongTest('Esc ze zápasu vede do menu a další zápas začíná od nuly', PC, async page => {
    await startTwoPlayerMatch(page, 3);
    await moveRightPaddleAway(page);
    await playPoint(page);
    assert.equal(await readScore(page), '1:0');

    await press(page, 'Escape');
    assert.ok((await readTexts(page)).includes('VYBER REŽIM HRY'));
    await startTwoPlayerMatch(page, 3);

    assert.equal(await readScore(page), '0:0');
  });

  pongTest('na mobilu zápas spustí ťukání, na výšku se pozastaví a na šířku pokračuje', MOBILE_LANDSCAPE, async page => {
    const { width, height } = MOBILE_LANDSCAPE.viewport;
    const rotatePrompt = page.locator('#rotate');
    for (const option of ['Multiplayer', '1']) {
      await page.clock.runFor(REDRAW_MS);
      await page.locator('#tm-options').getByRole('button', { name: option, exact: true }).tap();
    }
    await moveRightPaddleAway(page);
    await page.locator('#play-area').tap();

    await page.setViewportSize({ width: height, height: width });
    await page.clock.runFor(POINT_MS); // na šířku by za tu dobu bod padl
    assert.equal(await rotatePrompt.isVisible(), true);
    assert.equal(await readScore(page), '0:0');
    await page.setViewportSize({ width, height });
    await page.clock.runFor(POINT_MS);

    assert.equal(await rotatePrompt.isVisible(), false);
    assert.equal(await readScore(page), '1:0');
  });
});
