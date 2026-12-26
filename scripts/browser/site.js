// ============================================================
// Web pro kontroly v prohlížeči — společný základ kouřového testu a testů chování.
// ------------------------------------------------------------
// Malý statický server nad soubory v gitu a otevření stránky v nainstalovaném Google
// Chromu. Phaser se načítá ze skutečného CDN (ověří se i SRI hash); ostatní externí
// požadavky (fonty, žebříček, měření) se blokují, takže testy nic nezapíšou naostro.
// ============================================================
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright-core');
const { ROOT } = require('../lib/repo-files');

const PAGE_TIMEOUT_MS = 15000; // nejdelší čekání na cokoli na stránce

// Externí požadavky, které smí projít (vše ostatní se zablokuje)
const ALLOWED_EXTERNAL = ['https://cdn.jsdelivr.net/npm/phaser@'];

const PC = { viewport: { width: 1280, height: 720 } };
const MOBILE_LANDSCAPE = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };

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

// ---------- Web = server + prohlížeč ----------
async function openSite() {
  let browser;
  try {
    // Paměť stránek (bfcache) playwright běžně vypíná; návrat ze hry do menu na ní stojí.
    browser = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
  } catch (err) {
    throw new Error('Nepodařilo se spustit Google Chrome — je nainstalovaný?\n' + err.message, { cause: err });
  }
  const server = await startServer();
  return {
    browser,
    baseUrl: `http://127.0.0.1:${server.address().port}/`,
    async close() {
      await browser.close();
      server.close();
    },
  };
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

// Prázdná záložka s vlastním úložištěm. Chyby stránky se sbírají do errors;
// záložku zavírá volající přes page.context().close().
async function openTab(site, device) {
  const context = await site.browser.newContext(device);
  await context.route('**/*', route => {
    const url = route.request().url();
    return url.startsWith(site.baseUrl) || isAllowedExternal(url) ? route.continue() : route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_TIMEOUT_MS);
  const errors = [];
  collectErrors(page, site.baseUrl, errors);
  return { page, errors };
}

module.exports = { MOBILE_LANDSCAPE, PC, openSite, openTab };
