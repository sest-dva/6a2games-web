// ============================================================
// Přehled návštěvnosti ve skutečném prohlížeči: výběr období.
// ------------------------------------------------------------
// Stránku vyrobí stats-server/tools/report-page.js z vymyšlených řádků, databáze není potřeba.
// ============================================================
/* global document -- funkce předané page.evaluate běží v prohlížeči */
'use strict';
const assert = require('node:assert/strict');
const { describe } = require('node:test');
const { browserTest } = require('./browser-test');
const { PC } = require('./site');

const NOW = new Date('2027-03-30T10:00:00Z');
const REPORT_PATH = 'prehled-zkouska.html';

// Každý den má jinou mocninu dvou, takže součet prozradí, které dny se sečetly.
const VISITS_BY_DAY = { '2027-01-10': 1, '2027-02-01': 2, '2027-02-28': 4, '2027-03-01': 8, '2027-03-29': 16, '2027-03-30': 32 };

/** Připraví přehled, jako by se otevřel v daný čas. */
const serveReportAt = now => async (page, { baseUrl }) => {
  const { renderReport } = await import('../../stats-server/tools/report-page.js');
  const { createCountRow } = await import('../../stats-server/tests/count-row.js');
  const rows = Object.entries(VISITS_BY_DAY).map(([day, visits]) =>
    createCountRow({ day, page: 'hub', last_at: now.getTime(), opens: visits, visits }));
  const body = renderReport(rows, { now, downloadedAt: now });
  await page.route(new URL(REPORT_PATH, baseUrl).href, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body }));
};

/** Co je na stránce vidět: zvolená položka nabídky, obě data a počet návštěv. */
const readView = page => page.evaluate(() => [
  document.getElementById('range-preset').selectedOptions[0].text,
  document.getElementById('range-from').value,
  document.getElementById('range-to').value,
  Number(document.querySelector('.tile strong').textContent),
]);

const reportTest = (name, scenario, now = NOW) =>
  browserTest(name, { device: PC, path: REPORT_PATH, beforeLoad: serveReportAt(now) }, scenario);

describe('přehled návštěvnosti', () => {
  reportTest('po otevření je vidět posledních 30 dní a nabídka období přepíná', async page => {
    assert.deepEqual(await readView(page), ['Posledních 30 dní', '2027-03-01', '2027-03-30', 56]);

    await page.locator('#range-preset').selectOption('last-month');
    assert.deepEqual(await readView(page), ['Minulý měsíc', '2027-02-01', '2027-02-28', 6]);
    await page.locator('#range-preset').selectOption('all');
    assert.deepEqual(await readView(page), ['Celá doba měření', '2027-01-10', '2027-03-30', 63]);
  });

  reportTest('vlastní období se zadá dvěma daty', async page => {
    await page.locator('#range-from').fill('2027-02-28');
    await page.locator('#range-to').fill('2027-03-29');

    assert.deepEqual(await readView(page), ['Vlastní období', '2027-02-28', '2027-03-29', 28]);
  });

  reportTest('datum mimo dobu měření čísla nezmění', async page => {
    await page.locator('#range-from').fill('0002-02-01');
    await page.locator('#range-to').fill('2027-03-29');

    assert.deepEqual(await readView(page), ['Vlastní období', '2027-03-01', '2027-03-29', 24]);
  });

  reportTest('šipky procházejí měsíce a na krajích měření se vypnou', async page => {
    await page.locator('#range-preset').selectOption('this-month');
    assert.equal(await page.locator('#range-forward').isDisabled(), true);

    await page.locator('#range-back').click();
    assert.deepEqual(await readView(page), ['Vlastní období', '2027-02-01', '2027-02-28', 6]);
    await page.locator('#range-back').click();
    assert.deepEqual(await readView(page), ['Vlastní období', '2027-01-10', '2027-01-31', 1]);
    assert.equal(await page.locator('#range-back').isDisabled(), true);
    assert.equal(await page.locator('#range-forward').isDisabled(), false);
  });

  // 1.–3. března 2027 je zároveň začátek týdne, z dat samotných by šipka skočila o týden.
  reportTest('šipky drží jednotku zvolenou v nabídce i na začátku měsíce', async page => {
    await page.locator('#range-preset').selectOption('this-month');

    await page.locator('#range-back').click();
    assert.deepEqual(await readView(page), ['Vlastní období', '2027-02-01', '2027-02-28', 6]);
    await page.locator('#range-forward').click();
    assert.deepEqual((await readView(page)).slice(0, 3), ['Vlastní období', '2027-03-01', '2027-03-03']);
  }, new Date('2027-03-03T10:00:00Z'));

  reportTest('bublina nad sloupcem ukáže den a hodnoty i po změně období', async page => {
    await page.locator('#range-preset').selectOption('yesterday');
    await page.locator('.column').hover();

    assert.equal(await page.locator('#tooltip').textContent(), '29. 3. 2027\n16 pravděpodobně lidé\n0 neověřené\n0 roboti');
  });
});
