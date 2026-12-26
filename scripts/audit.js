// ============================================================
// Známé zranitelnosti knihoven — npm audit nad každou složkou s package-lock.json.
// ------------------------------------------------------------
// Nález se řeší novější verzí knihovny. Když oprava neexistuje a chyba se nás netýká,
// patří do ACCEPTED_ADVISORIES i s důvodem. Potřebuje připojení k internetu.
//
// Spuštění:  node scripts/audit.js   (nebo v rámci npm run check)
//   exit 0 = bez nálezu, exit 1 = nález nebo se kontrola nepovedla.
// ============================================================
'use strict';
const { exec } = require('child_process');
const path = require('path');
const { findUnacceptedAdvisories } = require('./lib/advisories');
const { ROOT, listRepoFiles } = require('./lib/repo-files');

/** Výjimky: adresa nálezu → proč nám nevadí. @type {Record<string, string>} */
const ACCEPTED_ADVISORIES = {};

// Všechny naše knihovny jsou vývojové; bez --include=dev je npm při NODE_ENV=production vynechá.
const AUDIT_COMMAND = 'npm audit --json --include=dev';
const AUDIT_TIMEOUT_MS = 30000;

/**
 * @param {string} folder
 * @returns {Promise<import('./lib/advisories').AuditReport>}
 */
function readAuditReport(folder) {
  return new Promise((resolve, reject) => {
    // Přes shell, protože npm je na Windows dávkový soubor. Kód ukončení se nečte:
    // nenulový znamená i nález, a ten je v JSON.
    exec(AUDIT_COMMAND, { cwd: path.join(ROOT, folder), timeout: AUDIT_TIMEOUT_MS }, (err, stdout) => {
      if (err && err.killed) {
        reject(new Error(`npm audit neodpověděl do ${AUDIT_TIMEOUT_MS / 1000} s`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (parseError) {
        reject(err || parseError);
      }
    });
  });
}

/** @param {string} folder */
async function auditFolder(folder) {
  const advisories = findUnacceptedAdvisories(await readAuditReport(folder), ACCEPTED_ADVISORIES);
  for (const { severity, name, title, url } of advisories) {
    console.error(`✗ ${folder}: ${name} (${severity}) — ${title}\n    ${url}`);
  }
  return advisories.length === 0;
}

async function main() {
  const folders = listRepoFiles('package-lock.json', '*/package-lock.json').map(file => path.dirname(file));
  const results = await Promise.all(folders.map(folder => auditFolder(folder).catch(err => {
    throw new Error(`složka ${folder}: ${err.message}`);
  })));
  return results.every(Boolean) ? 0 : 1;
}

main().then(code => process.exit(code), err => {
  console.error(`Kontrola zranitelností se nepovedla (je připojení k internetu?): ${err.message}`);
  process.exit(1);
});
