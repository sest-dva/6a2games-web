// ============================================================
// Měření návštěvnosti: celá cesta od kliknutí na stránce po číslo v databázi.
// ------------------------------------------------------------
// Stránka běží pod ostrou adresou webu a posílá na ostrou adresu serveru, jen je obojí
// podstrčené: web z místních souborů, server přímo z jeho kódu s databází v paměti.
// Výjimkou je test odchodu, který běží na místní adrese (viz startLocalServer).
// ============================================================
'use strict';
/* global window, document, history, CanvasRenderingContext2D, PS -- funkce předané do stránky běží v prohlížeči */
const assert = require('node:assert/strict');
const http = require('node:http');
const { describe } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { browserTest } = require('./browser-test');
const { MOBILE_LANDSCAPE, PC } = require('./site');

const WEB = 'https://6a2games.cz/';
const SERVER = 'https://6a2games-stats.6a2.workers.dev/';
const LIVE_ORIGINS = 'https://6a2games.cz,https://www.6a2games.cz';
const LOCAL_SERVER_PORT = 8787; // kam posílá stats.js s ?mereni=test
const BLANK_SPOT = { x: 5, y: 5 };
const PONG_URL = '**/games/pong/index.html';
const EXTRA_TIME_MS = 300; // čas na případný záznam navíc

// Ovládaný Chrome se sám hlásí jako robot; tady hraje obyčejného návštěvníka.
const VISITOR_PC = { ...PC, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36' };
const VISITOR_INSTAGRAM = {
  ...MOBILE_LANDSCAPE,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0',
};

async function createDatabase() {
  return (await import('../../stats-server/tests/memory-database.js')).createDatabase();
}

/** Předá záznam kódu serveru a vrátí stavový kód odpovědi. */
async function callServer({ url, method, headers, body }, db, allowedOrigins) {
  const { default: worker } = await import('../../stats-server/src/worker.js');
  const response = await worker.fetch(
    new Request(url, { method, headers, body }), { DB: db, ALLOWED_ORIGINS: allowedOrigins });
  return response.status;
}

const hideAutomation = page => page.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
});

// Test může skončit uprostřed načítání stránky. Odpověď, která dorazí až po jejím zavření,
// už není komu dát; bez tohohle by její chyba shodila celý běh testů, i když všechny prošly.
const answerWhileOpen = (page, answer) => async route => {
  try {
    await answer(route);
  } catch (err) {
    if (!page.isClosed()) throw err;
  }
};

/** Stránka na ostré adrese; scénář dostane i databázi, do které server zapisuje. */
function statsTest(name, { device, path }, scenario) {
  let db;
  const beforeLoad = async (page, site) => {
    db = await createDatabase();
    await hideAutomation(page);
    await page.route(WEB + '**', answerWhileOpen(page, async route => {
      const { pathname } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: site.baseUrl + pathname.slice(1) }) });
    }));
    await page.route(SERVER + '**', answerWhileOpen(page, async route => {
      const request = route.request();
      const record = { url: request.url(), method: request.method(), headers: await request.allHeaders(), body: request.postData() };
      await route.fulfill({ status: await callServer(record, db, LIVE_ORIGINS) });
    }));
  };
  browserTest(name, { device, path: WEB + path, beforeLoad }, page => scenario(page, db));
}

// Záznam dorazí až po odeslání na pozadí, proto se na očekávaný počet čeká.
async function waitForCounts(db, expected) {
  const { COUNT_COLUMNS } = await import('../../stats-server/src/classify.js');
  const readCounts = () => db.readRows().map(row => {
    const counts = COUNT_COLUMNS.filter(column => row[column]).map(column => `${column} ${row[column]}`);
    return `${row.page} ${row.visitor_group} ${row.source} ${row.device}: ${counts.join(', ')}`;
  });
  const deadline = Date.now() + 5000;
  while (JSON.stringify(readCounts()) !== JSON.stringify(expected) && Date.now() < deadline) await sleep(50);
  await sleep(EXTRA_TIME_MS);
  assert.deepEqual(readCounts(), expected);
}

// Záznam odeslaný při zavírání stránky playwright podstrčit neumí, čeká na něj proto
// skutečný server na portu pro místní zkoušky.
async function startLocalServer(db, allowedOrigin) {
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { method, headers } = request;
    const record = { url: 'http://localhost' + request.url, method, headers, body: Buffer.concat(chunks) };
    response.writeHead(await callServer(record, db, allowedOrigin)).end();
  });
  await new Promise((resolve, reject) => {
    server.once('error', err => reject(new Error(
      `Port ${LOCAL_SERVER_PORT} nejde otevřít — neběží místní server počítadla (npm run dev)?`, { cause: err })));
    server.listen(LOCAL_SERVER_PORT, resolve);
  });
  return server;
}

// Pong svůj stav neprozradí, obrazovka se pozná podle textu nakresleného na plátno.
function watchPongScreen() {
  const { fillText } = CanvasRenderingContext2D.prototype;
  let lastScreenText = '';
  CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
    if (text === 'VYBER REŽIM HRY' || text === 'STISKNI MEZERNÍK PRO START') lastScreenText = text;
    fillText.call(this, text, ...args);
  };
  window.isMenuShown = () => lastScreenText === 'VYBER REŽIM HRY';
  window.isMatchReady = () => lastScreenText === 'STISKNI MEZERNÍK PRO START';
}

// Očekávaná čísla: stránka, skupina, zdroj, zařízení a všechny nenulové sloupce řádku.
describe('měření návštěvnosti', { concurrency: 3 }, () => {
  statsTest('příchod z Instagramu a proklik do Pongu: jedna návštěva, dvě otevření, jedno hraní',
    { device: VISITOR_INSTAGRAM, path: 'index.html' }, async (page, db) => {
      const game = await page.locator('.menu-item[data-game="pong"]').boundingBox();
      const tapGame = () => page.touchscreen.tap(game.x + game.width / 2, game.y + game.height / 2);
      await page.touchscreen.tap(BLANK_SPOT.x, BLANK_SPOT.y);
      await waitForCounts(db, ['hub active instagram mobile: opens 1, visits 1']);

      await tapGame(); // první ťuknutí hru jen vybere (rozcestník, docs/rozcestnik.md)
      await tapGame();
      await page.waitForURL(PONG_URL);
      await page.locator('#tm-options').getByRole('button', { name: 'Multiplayer', exact: true }).tap();
      await page.locator('#tm-options').getByRole('button', { name: '1', exact: true }).tap();

      await waitForCounts(db, ['hub active instagram mobile: opens 1, visits 1', 'pong active instagram mobile: opens 1, plays 1']);
    });

  statsTest('další zápas Pongu na stejné stránce se jako hraní znovu nepočítá',
    { device: VISITOR_PC, path: 'games/pong/index.html' }, async (page, db) => {
      const startMatch = async () => {
        for (const key of ['2', '1']) await page.keyboard.press(key); // dva hráči, hra do 1 bodu
        await page.waitForFunction(() => window.isMatchReady());
      };
      await page.evaluate(watchPongScreen);
      await startMatch();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.isMenuShown());
      await startMatch();

      await waitForCounts(db, ['pong active direct desktop: opens 1, visits 1, plays 1']);
    });

  statsTest('dohraný zápas Pongu se započte jako dohrání',
    { device: VISITOR_PC, path: 'games/pong/index.html' }, async (page, db) => {
      for (const key of ['2', '1']) await page.keyboard.press(key); // dva hráči, hra do 1 bodu
      for (const key of ['w', 'ArrowUp']) await page.keyboard.down(key); // obě pálky pryč od míčku
      await page.keyboard.press(' ');
      await page.locator('#end-overlay.visible').waitFor();

      await waitForCounts(db, ['pong active direct desktop: opens 1, visits 1, plays 1, finishes 1']);
    });

  const startPartySurvivors = async page => {
    await page.waitForFunction(() => window.__psGame && window.__psGame.isBooted && window.__psGame.scene.isActive('Menu'));
    await page.evaluate(() => {
      window.__psGame.scene.stop('Menu');
      window.__psGame.scene.start('Game', { heroId: PS.HEROES[0].id });
    });
  };

  statsTest('spuštěná hra Party Survivors se započte jako hraní, smrt jako dohrání',
    { device: VISITOR_PC, path: 'games/party-survivors/partysurvivors.html' }, async (page, db) => {
      await startPartySurvivors(page);

      await waitForCounts(db, ['party-survivors active direct desktop: opens 1, visits 1, plays 1']);

      await page.evaluate(() => { window.__psGame.scene.getScene('Game').gameOver(); });

      await waitForCounts(db, ['party-survivors active direct desktop: opens 1, visits 1, plays 1, finishes 1']);
    });

  statsTest('vzdaná hra Party Survivors se jako dohraná nezapočte',
    { device: VISITOR_PC, path: 'games/party-survivors/partysurvivors.html' }, async (page, db) => {
      await startPartySurvivors(page);
      await page.waitForFunction(() => window.__psGame.scene.isActive('HUD'));

      await page.evaluate(() => { window.__psGame.scene.getScene('HUD').concede(); });
      await page.waitForFunction(() => window.__psGame.scene.isActive('GameOver'));

      await waitForCounts(db, ['party-survivors active direct desktop: opens 1, visits 1, plays 1']);
    });

  statsTest('po vypnutí na stránce o soukromí se nepočítá nic, po zapnutí zase ano',
    { device: VISITOR_PC, path: 'soukromi.html' }, async (page, db) => {
      await page.locator('#opt-out').click();
      await page.locator('#opt-in').waitFor({ state: 'visible' });
      const rowBeforeOptOut = 'soukromi active direct desktop: opens 1, visits 1';
      await page.goto(WEB + 'index.html');
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);
      await waitForCounts(db, [rowBeforeOptOut]);

      await page.goto(WEB + 'soukromi.html');
      await page.locator('#opt-in').click();
      await page.locator('#opt-out').waitFor({ state: 'visible' });
      await page.mouse.click(BLANK_SPOT.x, BLANK_SPOT.y);

      await waitForCounts(db, [rowBeforeOptOut, 'soukromi active internal desktop: opens 1']);
    });

  statsTest('návrat tlačítkem Zpět vypnutí měření nezruší a stránka ukáže správný stav',
    { device: VISITOR_PC, path: 'soukromi.html' }, async page => {
      const showsOptedOut = () => document.getElementById('opt-out').hidden && !document.getElementById('opt-in').hidden;
      await page.locator('#opt-out').click();
      await page.locator('#opt-in').click();
      await page.locator('#opt-out').click();
      await page.waitForFunction(showsOptedOut);

      await page.evaluate(() => { window.isPageLeft = true; history.back(); });
      await page.waitForFunction(() => window.SiteStats && !window.isPageLeft);

      await page.waitForFunction(showsOptedOut);
      await page.reload(); // kdyby v adrese zůstala stará volba, teď by se použila znovu
      assert.equal(await page.evaluate(showsOptedOut), true);
    });
});

// Po jednom, protože oba testy potřebují stejný port.
describe('měření při zavření stránky', () => {
  // Záznamy z otevřené stránky by zablokovala kontrola cizích spojení (viz site.js).
  const beforeLoad = async page => {
    await hideAutomation(page);
    await page.route(`http://localhost:${LOCAL_SERVER_PORT}/**`, route => route.continue());
  };

  function leaveTest(name, path, scenario, expected) {
    browserTest(name, { device: VISITOR_PC, path: path + '?mereni=test', beforeLoad }, async page => {
      const db = await createDatabase();
      const server = await startLocalServer(db, new URL(page.url()).origin);
      try {
        await scenario(page);
        await page.close({ runBeforeUnload: true }); // jako křížkem na záložce

        await waitForCounts(db, expected);
      } finally {
        server.close();
      }
    });
  }

  leaveTest('odchod bez jediného kliknutí skončí v neověřených', 'index.html', async () => {},
    ['hub unverified direct desktop: opens 1, visits 1']);

  leaveTest('zavření rozehrané hry pošle, jak dlouho se hrálo', 'games/pong/index.html', async page => {
    for (const key of ['2', '1']) await page.keyboard.press(key);
  }, ['pong active direct desktop: opens 1, visits 1, plays 1, plays_under_1_min 1']);
});
