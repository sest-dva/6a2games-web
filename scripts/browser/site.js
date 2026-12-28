// ============================================================
// Web pro kontroly v prohlížeči — společný základ kouřového testu a testů chování.
// ------------------------------------------------------------
// Malý statický server nad soubory v gitu a otevření stránky v nainstalovaném Google
// Chromu. Požadavky mimo web se blokují, takže testy nic nezapíšou naostro; spojení se
// službou, o které návštěvník neví ze soukromi.html, je chyba stránky.
// ============================================================
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright-core');
const { ROOT } = require('../lib/repo-files');

const PAGE_TIMEOUT_MS = 15000; // nejdelší čekání na cokoli na stránce

// Služby, které web smí volat; nová patří i na soukromi.html
const DISCLOSED_SERVICES = [
  'https://party-survivors-lb.6a2.workers.dev/',
  'https://6a2games-stats.6a2.workers.dev/',
  'https://static.cloudflareinsights.com/',
];

const PC = { viewport: { width: 1280, height: 720 } };
const MOBILE_LANDSCAPE = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };

/** @type {Record<string, string>} */
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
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
    const repoPath = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname).slice(1);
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

// ---------- Web = server + prohlížeč ----------
/** @typedef {{ browser: import('playwright-core').Browser, baseUrl: string, close(): Promise<void> }} Site */

/**
 * Spustí server a Chrome. Běžně bez okna; `visible` otevře maximalizované okno, ve kterém může
 * hrát člověk (zkušební okno hry).
 * @param {{ visible?: boolean }} [options]
 * @returns {Promise<Site>}
 */
async function openSite({ visible = false } = {}) {
  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: !visible,
      args: visible ? ['--start-maximized'] : [],
      // Paměť stránek (bfcache) playwright běžně vypíná; návrat ze hry do menu na ní stojí.
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error('Nepodařilo se spustit Google Chrome — je nainstalovaný?\n' + reason, { cause: err });
  }
  const server = await startServer();
  return {
    browser,
    baseUrl: `http://127.0.0.1:${server.address().port}/`,
    async close() {
      // Viditelné okno mohl člověk zavřít sám; server se zastaví, i kdyby zavírání prohlížeče selhalo.
      try {
        if (browser.isConnected()) await browser.close();
      } finally {
        server.close();
      }
    },
  };
}

/**
 * Zapisuje do errors každou chybu, kterou stránka od téhle chvíle ohlásí.
 * @param {import('playwright-core').Page} page @param {string} baseUrl @param {string[]} errors
 */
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
}

/**
 * Prázdná záložka s vlastním úložištěm. Chyby stránky se sbírají do errors;
 * záložku zavírá volající přes page.context().close().
 * @param {Site} site @param {import('playwright-core').BrowserContextOptions} device
 */
async function openTab(site, device) {
  /** @type {string[]} */
  const errors = [];
  const context = await site.browser.newContext(device);
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(site.baseUrl)) return route.continue();
    if (!DISCLOSED_SERVICES.some(prefix => url.startsWith(prefix))) {
      errors.push(`Stránka se spojuje se službou, která není na soukromi.html: ${url}`);
    }
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_TIMEOUT_MS);
  collectErrors(page, site.baseUrl, errors);
  return { page, errors };
}

module.exports = { MOBILE_LANDSCAPE, PC, openSite, openTab };
