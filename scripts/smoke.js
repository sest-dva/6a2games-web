// ============================================================
// Kouřový test webu — každá stránka se načte a hry chvíli hrají bez chyby.
// ------------------------------------------------------------
// V nainstalovaném Google Chromu (bez okna, web viz browser/site.js) otevře rozcestník
// a každou hru na PC i jako mobil na šířku s dotykem. Hry navíc spustí a nechá pár
// sekund běžet, protože většina kódu běží až ve hře, ne v menu.
//
// Chyba = nezachycená výjimka nebo zamítnutý promise na stránce, console.error,
// nebo soubor webu, který chybí v gitu (na ostrém webu by nebyl).
//
// Co test nepozná: jestli se stránky chovají správně (sleduje jen chyby). Hlavní
// chování hlídají testy v browser/*.browser.js.
//
// Nová hra ve složce games/ musí mít záznam v GAME_PAGES, jinak test selže.
//
// Spuštění:  node scripts/smoke.js   (nebo v rámci npm run check)
//   exit 0 = vše prošlo, exit 1 = chyba (vypíše stránku a hlášku).
// ============================================================
'use strict';
/* global window, PS -- funkce předané do page.evaluate běží v prohlížeči */
const fs = require('fs');
const path = require('path');
const { MOBILE_LANDSCAPE, PC, openSite, openTab } = require('./browser/site');
const { ROOT } = require('./lib/repo-files');

const SETTLE_MS = 1000;           // po načtení: doběhnou úvodní animace a časovače
const HUB_PLAY_MS = 1000;         // rozcestník: jak dlouho běží zvuk a klip po výběru hry
const PONG_PLAY_MS = 4000;        // Pong: jak dlouho běží zápas
const SURVIVORS_PLAY_PER_HERO_MS = 1500; // Party Survivors: každý hrdina (jiný útok) hraje zvlášť

const VIEWPORTS = [
  { name: 'PC', device: PC },
  { name: 'mobil na šířku', device: MOBILE_LANDSCAPE },
];

// ---------- Stránky a jak se na nich „hraje" ----------
const HUB_PAGE = {
  name: 'Rozcestník',
  path: 'index.html',
  // Gesto rozezní zvuk; najetí na poslední hru ji vybere (tón a její klip).
  async play(page) {
    await page.mouse.click(5, 5);
    await page.hover('.menu-item:last-child');
    await page.waitForTimeout(HUB_PLAY_MS);
  },
};

const PRIVACY_PAGE = {
  name: 'Soukromí',
  path: 'soukromi.html',
  async play() { /* stránka jen k přečtení */ },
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
      });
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

// ---------- Kontrola stránek ----------
// Každá složka v games/ musí mít v testu záznam — jinak by nová hra prošla netestovaná.
function findUntestedGames() {
  return fs.readdirSync(path.join(ROOT, 'games'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !GAME_PAGES[entry.name])
    .map(entry => entry.name);
}

// Otevře stránku v dané velikosti, zahraje ji a vrátí seznam nalezených chyb.
async function checkPage(site, pageDef, viewport) {
  const { page, errors } = await openTab(site, viewport.device);
  try {
    await page.goto(site.baseUrl + pageDef.path, { waitUntil: 'load' });
    await page.waitForTimeout(SETTLE_MS);
    await pageDef.play(page);
  } catch (err) {
    errors.push(err.message);
  } finally {
    await page.context().close();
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

  const site = await openSite();
  let anyFailed = false;
  try {
    for (const pageDef of [HUB_PAGE, PRIVACY_PAGE, ...Object.values(GAME_PAGES)]) {
      // Obě velikosti naráz kvůli času; víc stránek najednou ne, šetří se paměť.
      const errorsByViewport = await Promise.all(
        VIEWPORTS.map(viewport => checkPage(site, pageDef, viewport)));
      VIEWPORTS.forEach((viewport, i) => {
        if (!reportResult(`${pageDef.name} (${viewport.name})`, errorsByViewport[i])) anyFailed = true;
      });
    }
  } finally {
    await site.close();
  }
  return anyFailed ? 1 : 0;
}

main().then(code => process.exit(code), err => {
  console.error(err);
  process.exit(1);
});
