// ============================================================
// Test chování stránky ve skutečném prohlížeči (soubory *.browser.js vedle).
// ------------------------------------------------------------
// Všechny testy sdílí jeden Chrome, každý má vlastní záložku a úložiště. Proto běží
// v jednom procesu (--test-isolation=none, viz scripts/check.js).
// ============================================================
'use strict';
const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { openSite, openTab } = require('./site');

let sitePromise = null;

/** Web a Chrome společný všem testům; otevře se s prvním testem. */
function sharedSite() {
  sitePromise ??= openSite();
  return sitePromise;
}

after(async () => {
  if (sitePromise) await (await sitePromise).close();
});

/**
 * Otevře stránku, provede scénář a ověří, že stránka přitom neohlásila žádnou chybu.
 * @param {string} name chování, které test hlídá
 * @param {{ device: object, path: string,
 *   beforeLoad?: (page: import('playwright-core').Page, site: { baseUrl: string }) => Promise<void> }} setup
 *   path je cesta na místním webu, nebo celá adresa, kterou beforeLoad podstrčí
 * @param {(page: import('playwright-core').Page, t: import('node:test').TestContext) => Promise<void>} scenario
 *   t jen pro případ, že scénář musí test přeskočit (t.skip) kvůli prostředí, ne kvůli stránce
 */
function browserTest(name, { device, path, beforeLoad }, scenario) {
  test(name, async t => {
    const site = await sharedSite();
    const { page, errors } = await openTab(site, device);
    try {
      if (beforeLoad) await beforeLoad(page, site);
      await page.goto(new URL(path, site.baseUrl).href, { waitUntil: 'load' });
      await scenario(page, t);
    } catch (err) {
      // Scénář často jen vyprší; skutečná příčina bývá v chybách, které stránka ohlásila.
      if (errors.length) throw new Error(`${err.message}\nChyby stránky:\n${errors.join('\n')}`, { cause: err });
      throw err;
    } finally {
      await page.context().close();
    }
    assert.deepEqual(errors, []);
  });
}

module.exports = { browserTest, sharedSite };
