// Pong: odraz od počítače, konec zápasu a odveta, návrat do menu, česká klávesnice, nastavení
// kláves, rychlost hry na rychlém displeji, čas krabic, šetření dat, mobilní závěrečná obrazovka,
// pauza na výšku a celá obrazovka.
// Čas stojí a posouvá ho jen test, náhoda je pevná — zápas proběhne za chvilku a vždy stejně.
'use strict';
/* global window, document, CanvasRenderingContext2D, KeyboardEvent -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { recordOrientationLocks, waitForOrientationLocks } = require('./orientation-lock');
const { MOBILE_LANDSCAPE, PC } = require('./site');

// Herní čas, který test nechá uběhnout
const REDRAW_MS = 50;               // pár snímků, aby se změna vykreslila
const TO_PADDLE_AND_BACK_MS = 2500; // míček doletí k pálce vpravo a kus zpátky
const PADDLE_ESCAPE_MS = 2000;      // pálka dojede od středu k okraji
const POINT_MS = 4000;              // výměna, kterou nikdo nevrací, i s gólem
const END_SCREEN_MS = 1000;         // hra ukazuje závěrečnou obrazovku se zpožděním
const FIRST_BOX_MS = 3000;          // první krabice smí vzniknout až po téhle době hry od podání
// Totéž bez toho, co se odehrálo před měřením (podání, pár kroků dohnaných po skoku času, překreslení).
const BOX_NOT_BEFORE_MS = FIRST_BOX_MS - 300;
// Míček, který nikdo nevrací, doletí od podání za čáru za necelé dvě sekundy.
const UNRETURNED_GOAL_MS = { min: 1500, max: 2100 };
const BALL_SAMPLE_MS = 300;         // úsek letu míčku, ve kterém se sleduje poloha snímek po snímku
const BALL_SIDE_PX = 12;            // míček je jediný čtverec téhle velikosti, který hra kreslí

// Displej se 144 snímky za sekundu kreslí zhruba po 7 ms; běžný (a hodiny testu) po 16 ms.
const FAST_DISPLAY_FRAME_MS = 7;

// Pevná hodnota Math.random pro test krabic: podává pravý hráč, doleva a skoro rovně, levá pálka
// míček vrátí — výměna tak trvá dost dlouho na to, aby vznikla první krabice.
const FIXED_RANDOM_RETURNED_SERVE = 0.45;
// Nápisy efektů krabic (README hry, Mystery boxy)
const BOX_EFFECT_LABEL = /RYCHLEJI|OBRAT|ROZDVOJENÍ|PLOŠINA|ZMĚNA SMĚRU|PEVNÁ ZEĎ/;

const PAGE_OPENED_AT = new Date('2027-01-01T12:00:00Z');
const TIME_STOPPED_AT = new Date('2027-01-01T13:00:00Z');

const PONG_PATH = 'games/pong/index.html';
const START_PROMPT = 'STISKNI MEZERNÍK PRO START';
const MENU_TITLE = 'VYBER REŽIM HRY';
// Česká klávesnice: horní řada bez Shiftu píše tyhle znaky, číslo pozná hra jen z kódu klávesy.
const CZECH_TOP_ROW = '+ěščřžýáí';
const END_PHOTO = /\/games\/pong\/foto\/(win|lose)\//;
const BOX_IMAGE = /\/games\/pong\/foto\/mystery_box\.png$/;
const VOICE_CLIP = /\/games\/pong\/sounds\//;

async function controlTimeAndChance(page) {
  await page.clock.install({ time: PAGE_OPENED_AT });
  await page.addInitScript(ballSide => {
    Math.random = () => 0.7; // první míček letí doprava a šikmo dolů, mimo stojící pálku
    // Skóre, menu a krabice jsou jen nakreslené na plátně — čte se text a počet obrázků
    // posledního snímku (jediný obrázek, který hra na plátno kreslí, je krabice).
    const { clearRect, fillText, drawImage, fillRect } = CanvasRenderingContext2D.prototype;
    window.drawnTexts = [];
    window.drawnBoxes = 0;
    window.ballXs = []; // vodorovná poloha míčku v každém snímku od začátku (nemaže se)
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      window.drawnTexts = [];
      window.drawnBoxes = 0;
      clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.drawnTexts.push(text);
      fillText.call(this, text, ...args);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      window.drawnBoxes++;
      drawImage.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
      if (width === ballSide && height === ballSide) window.ballXs.push(x);
      fillRect.call(this, x, y, width, height);
    };
  }, BALL_SIDE_PX);
}

/** Scénář dostane i seznam adres všech souborů, o které stránka od začátku požádala. */
function pongTest(name, device, scenario) {
  const requestedUrls = [];
  async function beforeLoad(page) {
    await controlTimeAndChance(page);
    page.on('request', request => requestedUrls.push(request.url()));
  }
  browserTest(name, { device, path: PONG_PATH, beforeLoad }, async page => {
    await page.clock.pauseAt(TIME_STOPPED_AT);
    await scenario(page, requestedUrls);
  });
}

async function press(page, ...keys) {
  for (const key of keys) await page.keyboard.press(key);
  await page.clock.runFor(REDRAW_MS);
}

// Playwright píše jako anglická klávesnice; českou napodobí událost s jiným znakem.
async function pressCzechDigit(page, digit) {
  await page.evaluate(({ key, code }) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
  }, { key: CZECH_TOP_ROW[digit - 1], code: 'Digit' + digit });
  await page.clock.runFor(REDRAW_MS);
}

// Žádosti o soubory dorazí do testu se zpožděním; čeká se skutečný čas, herní stojí.
async function waitForRequests(requestedUrls, isDone) {
  const POLL_MS = 20;
  const TIMEOUT_MS = 5000;
  const deadline = Date.now() + TIMEOUT_MS;
  while (!isDone(requestedUrls)) {
    if (Date.now() > deadline) throw new Error('Stránka o očekávané soubory nepožádala:\n' + requestedUrls.join('\n'));
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}

const readTexts = page => page.evaluate(() => window.drawnTexts);

// Vznikla už krabice? Buď na hřišti leží, nebo ji míček právě trefil a svítí nápis jejího efektu
// (krabice, která vznikne přímo pod míčkem, se nestihne ani nakreslit).
async function hasBoxAppeared(page) {
  const { boxes, texts } = await page.evaluate(() => ({ boxes: window.drawnBoxes, texts: window.drawnTexts }));
  return boxes > 0 || texts.some(text => BOX_EFFECT_LABEL.test(text));
}

// Hraje po malých kouscích času, dokud nevznikne krabice; vrátí, jak dlouho to trvalo.
async function playUntilBoxAppears(page) {
  for (let playedMs = 0; playedMs < POINT_MS; playedMs += REDRAW_MS) {
    if (await hasBoxAppeared(page)) return playedMs;
    await page.clock.runFor(REDRAW_MS);
  }
  throw new Error('Krabice nevznikla.');
}

// Displej s vyšší frekvencí: další snímek přijde dřív než na běžném.
const useFastDisplay = page => page.evaluate(frameMs => {
  window.requestAnimationFrame = callback => window.setTimeout(() => callback(window.performance.now()), frameMs);
}, FAST_DISPLAY_FRAME_MS);

// Při zápase se kreslí nejdřív obě skóre: levý hráč, pravý hráč.
const readScore = async page => (await readTexts(page)).slice(0, 2).join(':');

// Volby v menu: 1 = proti počítači, 3 = nejtěžší; pak počet bodů.
const startSoloMatch = (page, winScore) => press(page, '1', '3', String(winScore));
// Volby v menu: 2 = dva hráči; pak počet bodů.
const startTwoPlayerMatch = (page, winScore) => press(page, '2', String(winScore));

// Totéž ťukáním do dotykového menu.
async function tapTwoPlayerMatch(page, winScore) {
  for (const option of ['Multiplayer', String(winScore)]) {
    await page.clock.runFor(REDRAW_MS); // dotykové menu se přestaví až v herní smyčce
    await page.locator('#tm-options').getByRole('button', { name: option, exact: true }).tap();
  }
}

const readBindingLabel = (page, action) => page.locator(`[data-binding="${action}"]`).textContent();

// Pravý hráč drží pálku nahoře až do konce testu, body tak získává levý.
async function holdRightPaddleAtTop(page) {
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(PADDLE_ESCAPE_MS);
}

async function playPoint(page) {
  await press(page, ' ');
  await page.clock.runFor(POINT_MS);
}

// Posouvá čas po malých kouscích, dokud nepadne gól; hned po něm vrátí, jak dlouho to trvalo.
async function runUntilGoal(page) {
  for (let elapsedMs = REDRAW_MS; elapsedMs <= POINT_MS; elapsedMs += REDRAW_MS) {
    await page.clock.runFor(REDRAW_MS);
    if (await readScore(page) !== '0:0') return elapsedMs;
  }
  throw new Error('Gól nepadl.');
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
    await holdRightPaddleAtTop(page);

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
    await holdRightPaddleAtTop(page);
    await playPoint(page);
    assert.equal(await readScore(page), '1:0');

    await press(page, 'Escape');
    assert.ok((await readTexts(page)).includes(MENU_TITLE));
    await startTwoPlayerMatch(page, 3);

    assert.equal(await readScore(page), '0:0');
  });

  pongTest('Esc hned po vítězném gólu vede do menu a závěrečná obrazovka se už neukáže', PC, async page => {
    await startTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);
    await press(page, ' ');
    await runUntilGoal(page);

    await press(page, 'Escape');
    await page.clock.runFor(END_SCREEN_MS);

    assert.equal(await page.locator('#end-overlay').isVisible(), false);
    assert.ok((await readTexts(page)).includes(MENU_TITLE));
  });

  pongTest('mezerník na závěrečné obrazovce spustí odvetu se stejným počtem bodů', PC, async page => {
    const endScreen = page.locator('#end-overlay');
    await startTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);
    await playPoint(page);
    await page.clock.runFor(END_SCREEN_MS);
    assert.equal(await endScreen.isVisible(), true);

    // Držený mezerník: druhá událost je opakování a míček podat nesmí.
    await page.keyboard.down(' ');
    await page.keyboard.down(' ');
    await page.clock.runFor(REDRAW_MS);
    await page.keyboard.up(' ');
    assert.equal(await endScreen.isVisible(), false);
    assert.ok((await readTexts(page)).includes(START_PROMPT));
    assert.equal(await readScore(page), '0:0');
    await playPoint(page);
    await page.clock.runFor(END_SCREEN_MS);

    assert.equal(await endScreen.isVisible(), true, 'odveta skončila po jednom bodu jako první zápas');
  });

  pongTest('menu jde ovládat čísly v horní řadě české klávesnice', PC, async page => {
    await pressCzechDigit(page, 2); // dva hráči
    await pressCzechDigit(page, 1); // na jeden bod

    assert.ok((await readTexts(page)).includes(START_PROMPT));
  });

  pongTest('klávesa přiřazená v nastavení, kterou už má jiná akce, se s ní prohodí', PC, async page => {
    await press(page, '3'); // nastavení
    await page.locator('[data-binding="p1Up"]').click();

    await press(page, 's'); // klávesa, kterou má „Hráč 1 dolů"

    assert.equal(await readBindingLabel(page, 'p1Up'), 'S');
    assert.equal(await readBindingLabel(page, 'p1Down'), 'W');
  });

  pongTest('na displeji s vyšší frekvencí letí míček stejně rychle jako na běžném', PC, async page => {
    await useFastDisplay(page);
    await startTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);
    await press(page, ' ');

    const goalAfterMs = await runUntilGoal(page);

    assert.ok(goalAfterMs > UNRETURNED_GOAL_MS.min && goalAfterMs < UNRETURNED_GOAL_MS.max, `gól padl po ${goalAfterMs} ms`);
  });

  pongTest('na běžném displeji letí míček, který nikdo nevrací, za čáru necelé dvě sekundy', PC, async page => {
    await startTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);
    await press(page, ' ');

    const goalAfterMs = await runUntilGoal(page);

    assert.ok(goalAfterMs > UNRETURNED_GOAL_MS.min && goalAfterMs < UNRETURNED_GOAL_MS.max, `gól padl po ${goalAfterMs} ms`);
  });

  pongTest('na displeji s vyšší frekvencí se letící míček posune v každém snímku', PC, async page => {
    await useFastDisplay(page);
    await startTwoPlayerMatch(page, 1);
    await press(page, ' ');
    const framesBefore = await page.evaluate(() => window.ballXs.length);

    await page.clock.runFor(BALL_SAMPLE_MS);

    const ballXs = (await page.evaluate(() => window.ballXs)).slice(framesBefore);
    const framesWithoutMove = ballXs.filter((x, frame) => frame > 0 && x <= ballXs[frame - 1]).length;
    assert.ok(ballXs.length > BALL_SAMPLE_MS / FAST_DISPLAY_FRAME_MS / 2, `snímků s míčkem: ${ballXs.length}`);
    assert.equal(framesWithoutMove, 0);
  });

  pongTest('čas, kdy hra nekreslila, se krabicím nepočítá — první vznikne až po třech sekundách hry', PC, async page => {
    await page.evaluate(value => { Math.random = () => value; }, FIXED_RANDOM_RETURNED_SERVE);
    await startTwoPlayerMatch(page, 1);
    await press(page, ' ');

    // fastForward přeskočí čas bez snímků, jako když se hned po podání zavře notebook
    await page.clock.fastForward(FIRST_BOX_MS);
    await page.clock.runFor(REDRAW_MS);
    assert.equal(await hasBoxAppeared(page), false, 'krabice vznikla za čas, kdy se nehrálo');

    assert.ok(await playUntilBoxAppears(page) >= BOX_NOT_BEFORE_MS);
  });

  pongTest('stránka hlasy nestahuje dřív než zápas a zápas stáhne jen dvě fotky na konec', PC, async (page, requestedUrls) => {
    const endPhotos = urls => urls.filter(url => END_PHOTO.test(url));
    await page.waitForLoadState('networkidle'); // vše, o co stránka při otevření požádala, už dorazilo
    assert.deepEqual(requestedUrls.filter(url => VOICE_CLIP.test(url) || END_PHOTO.test(url)), []);

    await startSoloMatch(page, 1);
    await waitForRequests(requestedUrls, urls => urls.some(url => BOX_IMAGE.test(url)) && endPhotos(urls).length >= 2);

    // jedna pro výhru, jedna pro prohru — víc se jich na konci neukáže
    assert.equal(endPhotos(requestedUrls).length, 2);
  });

  pongTest('na mobilu závěrečná obrazovka neradí klávesy, jen ukáže dotyková tlačítka', MOBILE_LANDSCAPE, async page => {
    await tapTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);

    await page.locator('#play-area').tap();
    await page.clock.runFor(POINT_MS + END_SCREEN_MS);

    assert.equal(await page.locator('#end-overlay').isVisible(), true);
    assert.equal(await page.locator('#end-restart').isVisible(), false);
    assert.equal(await page.locator('#end-touch-actions').isVisible(), true);
  });

  // Bez řízených hodin: celá obrazovka se zapíná ve skutečném čase.
  browserTest('zámek na šířku se žádá až v zapnuté celé obrazovce', { device: MOBILE_LANDSCAPE, path: PONG_PATH }, async page => {
    await recordOrientationLocks(page);
    await page.locator('#tm-options').getByRole('button', { name: 'Nastavení', exact: true }).tap();

    await page.locator('#settings-fullscreen').tap();

    assert.deepEqual(await waitForOrientationLocks(page), [{ orientation: 'landscape', isFullscreen: true }]);
  });

  pongTest('na mobilu zápas spustí ťukání, na výšku se pozastaví a na šířku pokračuje', MOBILE_LANDSCAPE, async page => {
    const { width, height } = MOBILE_LANDSCAPE.viewport;
    const rotatePrompt = page.locator('#rotate');
    await tapTwoPlayerMatch(page, 1);
    await holdRightPaddleAtTop(page);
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
