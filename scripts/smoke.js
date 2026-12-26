// ============================================================
// Kouřový test webu — každá stránka se načte a hry chvíli hrají bez chyby.
// ------------------------------------------------------------
// Spustí malý statický server nad soubory v gitu a v nainstalovaném Google Chromu
// (bez okna, přes playwright-core) otevře rozcestník a každou hru na PC i jako
// mobil na šířku s dotykem. Hry navíc spustí a nechá pár sekund běžet, protože
// většina kódu běží až ve hře, ne v menu.
//
// Chyba = nezachycená výjimka nebo zamítnutý promise na stránce, console.error,
// nebo soubor webu, který chybí v gitu (na ostrém webu by nebyl). Phaser se načítá ze skutečného CDN (ověří se i SRI hash);
// ostatní externí požadavky (fonty, žebříček) se blokují, hlášky o nich se
// ignorují.
//
// Co test nepozná: jestli se hra opravdu rozběhla (sleduje jen chyby) a jestli
// funguje ovládání dotykem (mobil se jen vykreslí, hraje se myší a klávesami).
//
// Nová hra ve složce games/ musí mít záznam v GAME_PAGES, jinak test selže.
//
// Spuštění:  node scripts/smoke.js   (nebo v rámci npm run check)
//   exit 0 = vše prošlo, exit 1 = chyba (vypíše stránku a hlášku).
// ============================================================
'use strict';
/* global window, PS -- funkce předané do page.evaluate běží v prohlížeči */
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const LOAD_TIMEOUT_MS = 15000;
const SETTLE_MS = 1000;           // po načtení: doběhnou úvodní animace a časovače
const HUB_PLAY_MS = 1000;         // rozcestník: jak dlouho zní swell po najetí na položku
const PONG_PLAY_MS = 4000;        // Pong: jak dlouho běží zápas
const SURVIVORS_PLAY_PER_HERO_MS = 1500; // Party Survivors: každý hrdina (jiný útok) hraje zvlášť

// Externí požadavky, které smí projít (vše ostatní se zablokuje)
const ALLOWED_EXTERNAL = ['https://cdn.jsdelivr.net/npm/phaser@'];

const VIEWPORTS = [
  { name: 'PC', options: { viewport: { width: 1280, height: 720 } } },
  {
    name: 'mobil na šířku',
    options: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
  },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

// ---------- Stránky a jak se na nich „hraje" ----------
const HUB_PAGE = {
  name: 'Rozcestník',
  path: 'index.html',
  // Gesto zhasne úvodní překryv a rozezní ambient; najetí na položku spustí swell.
  async play(page) {
    await page.mouse.click(5, 5);
    await page.hover('.menu-item');
    await page.waitForTimeout(HUB_PLAY_MS);
  },
};

// Klíč = složka v games/
const GAME_PAGES = {
  pong: {
    name: 'Pong',
    path: 'games/pong/index.html',
    // Klávesy menu: 1 = proti počítači, 2 = střední obtížnost, 3 = hra do 3 bodů;
    // mezerník rozehraje míček, šipka hýbe pálkou.
    async play(page) {
      for (const key of ['1', '2', '3', ' ']) await page.keyboard.press(key);
      await page.keyboard.down('ArrowUp');
      await page.waitForTimeout(PONG_PLAY_MS);
      await page.keyboard.up('ArrowUp');
    },
  },
  'party-survivors': {
    name: 'Party Survivors',
    path: 'games/party-survivors/partysurvivors.html',
    // Počká, až doběhne Boot, a pak spustí hru (scéna Game) postupně s každým
    // hrdinou — stejně jako HeroSelectScene, jen bez klikání v menu.
    async play(page) {
      await page.waitForFunction(() => {
        const game = window.__psGame;
        return game && game.isBooted && !game.scene.isActive('Boot') && game.scene.getScenes(true).length > 0;
      }, null, { timeout: LOAD_TIMEOUT_MS });
      const heroIds = await page.evaluate(() => PS.HEROES.map(h => h.id));
      for (const heroId of heroIds) {
        await page.evaluate(id => {
          const scenes = window.__psGame.scene;
          scenes.getScenes(true).forEach(s => scenes.stop(s.scene.key));
          scenes.start('Game', { heroId: id });
        }, heroId);
        await page.waitForTimeout(SURVIVORS_PLAY_PER_HERO_MS);
      }
    },
  },
};

// ---------- Statický server nad soubory v gitu ----------
// Cesty s lomítky a přesnou velikostí písmen, jak je bude rozlišovat i GitHub Pages.
function listTrackedFiles() {
  return new Set(execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean));
}

// Soubor mimo git server nevydá, i když na disku je — na webu by taky chyběl.
function startServer() {
  const trackedFiles = listTrackedFiles();
  const server = http.createServer((req, res) => {
    const repoPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1);
    if (!trackedFiles.has(repoPath)) {
      res.writeHead(404).end();
      return;
    }
    fs.readFile(path.join(ROOT, repoPath), (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      const type = MIME_TYPES[path.extname(repoPath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type }).end(data);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------- Kontrola stránek ----------
// Každá složka v games/ musí mít v testu záznam — jinak by nová hra prošla netestovaná.
function findUntestedGames() {
  return fs.readdirSync(path.join(ROOT, 'games'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !GAME_PAGES[entry.name])
    .map(entry => entry.name);
}

function isAllowedExternal(url) {
  return ALLOWED_EXTERNAL.some(prefix => url.startsWith(prefix));
}

// Zapisuje do errors každou chybu, kterou stránka od téhle chvíle ohlásí.
function collectErrors(page, baseUrl, errors) {
  page.on('pageerror', err => errors.push(err.stack || err.message));
  page.on('console', msg => {
    // Zablokované externí zdroje hlásí prohlížeč jako console.error — ty nejsou chybou webu.
    // Stejnou hlášku má i chybějící soubor webu, ten zachytí (i se jménem) 'response' níž.
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) errors.push(msg.text());
  });
  page.on('response', response => {
    if (response.url().startsWith(baseUrl) && response.status() >= 400) {
      errors.push(`Soubor webu chybí nebo není v gitu: ${response.url().slice(baseUrl.length)} (${response.status()})`);
    }
  });
  page.on('requestfailed', req => {
    if (isAllowedExternal(req.url())) {
      errors.push(`Nenačetl se ${req.url()} (${req.failure().errorText}) — zkontroluj připojení k internetu.`);
    }
  });
}

// Otevře stránku v dané velikosti, zahraje ji a vrátí seznam nalezených chyb.
async function checkPage(browser, baseUrl, pageDef, viewport) {
  const context = await browser.newContext(viewport.options);
  const errors = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    return url.startsWith(baseUrl) || isAllowedExternal(url) ? route.continue() : route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  collectErrors(page, baseUrl, errors);

  try {
    await page.goto(baseUrl + pageDef.path, { waitUntil: 'load', timeout: LOAD_TIMEOUT_MS });
    await page.waitForTimeout(SETTLE_MS);
    await pageDef.play(page);
  } catch (err) {
    errors.push(err.message);
  } finally {
    await context.close();
  }
  return errors;
}

// ---------- Běh ----------
// Vypíše výsledek jedné stránky a vrátí, jestli prošla.
function reportResult(label, errors) {
  if (!errors.length) {
    console.log(`✓ ${label}`);
    return true;
  }
  console.error(`✗ ${label}`);
  errors.forEach(e => console.error('    ' + e));
  return false;
}

async function main() {
  const untested = findUntestedGames();
  if (untested.length) {
    console.error(`Hra bez kouřového testu: ${untested.join(', ')} — doplň ji do GAME_PAGES ve scripts/smoke.js.`);
    return 1;
  }

  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
  } catch (err) {
    console.error('Nepodařilo se spustit Google Chrome — je nainstalovaný?\n' + err.message);
    return 1;
  }
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;

  let anyFailed = false;
  try {
    for (const pageDef of [HUB_PAGE, ...Object.values(GAME_PAGES)]) {
      // Obě velikosti naráz kvůli času; víc stránek najednou ne, šetří se paměť.
      const errorsByViewport = await Promise.all(
        VIEWPORTS.map(viewport => checkPage(browser, baseUrl, pageDef, viewport)));
      VIEWPORTS.forEach((viewport, i) => {
        if (!reportResult(`${pageDef.name} (${viewport.name})`, errorsByViewport[i])) anyFailed = true;
      });
    }
  } finally {
    await browser.close();
    server.close();
  }
  return anyFailed ? 1 : 0;
}

main().then(code => process.exit(code), err => {
  console.error(err);
  process.exit(1);
});
