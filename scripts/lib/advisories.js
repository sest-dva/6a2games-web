// ============================================================
// Vyhodnocení výpisu `npm audit --json` — které nálezy je potřeba řešit.
// ============================================================
'use strict';

/**
 * @typedef {{ url: string, title: string, severity: string, name: string }} Advisory
 * @typedef {{ vulnerabilities?: Record<string, { via: (string | Advisory)[] }> }} AuditReport
 */

/**
 * Vrátí nálezy bez výjimky, každý u každé postižené knihovny jednou. Knihovna, která zranitelnost jen dědí,
 * má ve `via` místo nálezu jméno jiné knihovny — ta je v přehledu sama.
 * @param {AuditReport} report
 * @param {Record<string, string>} acceptedAdvisories adresa nálezu → důvod výjimky
 * @returns {Advisory[]}
 */
function findUnacceptedAdvisories(report, acceptedAdvisories) {
  // Bez připojení vrátí npm jiný JSON; ten nesmí projít jako „žádný nález".
  if (!report.vulnerabilities) throw new Error(`npm audit nevrátil přehled: ${JSON.stringify(report)}`);

  /** @type {Map<string, Advisory>} */
  const advisories = new Map();
  for (const { via } of Object.values(report.vulnerabilities)) {
    for (const source of via) {
      if (typeof source === 'string' || Object.hasOwn(acceptedAdvisories, source.url)) continue;
      advisories.set(`${source.name} ${source.url}`, source);
    }
  }
  return [...advisories.values()];
}

module.exports = { findUnacceptedAdvisories };
