// ============================================================
// Zámek orientace obrazovky v testech her (celá obrazovka na mobilu).
// ------------------------------------------------------------
// Chrome na počítači zámek odmítá, proto ho testy nahrazují záznamem: kdy o něj stránka
// požádala a jestli už v tu chvíli byla zapnutá celá obrazovka. Bez ní zámek odmítne
// i skutečný telefon.
// ============================================================
'use strict';
/* global window, document -- funkce předané do stránky běží v prohlížeči */

/** Od téhle chvíle zapisuje každou žádost stránky o zámek orientace. */
const recordOrientationLocks = page => page.evaluate(() => {
  window.orientationLocks = [];
  window.screen.orientation.lock = orientation => {
    window.orientationLocks.push({ orientation, isFullscreen: document.fullscreenElement !== null });
    return Promise.resolve();
  };
});

/**
 * Počká, až je stránka v celé obrazovce a požádala o zámek, a vrátí zapsané žádosti.
 * @returns {Promise<{ orientation: string, isFullscreen: boolean }[]>}
 */
async function waitForOrientationLocks(page) {
  await page.waitForFunction(() => document.fullscreenElement !== null && window.orientationLocks.length > 0);
  return page.evaluate(() => window.orientationLocks);
}

module.exports = { recordOrientationLocks, waitForOrientationLocks };
