// ============================================================
// Laťka pokrytí testy — platí pro každý soubor zvlášť.
// ============================================================
'use strict';

/**
 * @typedef {{ path: string, coveredLinePercent: number, coveredBranchPercent: number,
 *   coveredFunctionPercent: number }} FileCoverage
 * @typedef {{ lines: number, branches: number, functions: number }} CoverageFloor
 */

/**
 * Vrátí popis každého souboru, který laťku nesplnil. Soubor, který žádný test nenačetl,
 * v přehledu z Node chybí — proto se porovnává se seznamem očekávaných souborů.
 * @param {string[]} expectedPaths absolutní cesty souborů, které mají mít testy
 * @param {FileCoverage[]} coveredFiles
 * @param {CoverageFloor} floor nejnižší přípustné pokrytí v procentech
 * @returns {string[]}
 */
function findCoverageGaps(expectedPaths, coveredFiles, floor) {
  const coverageByPath = new Map(coveredFiles.map(file => [file.path, file]));
  const gaps = [];
  for (const expectedPath of expectedPaths) {
    const file = coverageByPath.get(expectedPath);
    if (!file) {
      gaps.push(`${expectedPath}: nenačetl ho žádný test`);
      continue;
    }
    const shortfalls = [
      { label: 'řádky', actual: file.coveredLinePercent, minimum: floor.lines },
      { label: 'větve', actual: file.coveredBranchPercent, minimum: floor.branches },
      { label: 'funkce', actual: file.coveredFunctionPercent, minimum: floor.functions },
    ].filter(({ actual, minimum }) => actual < minimum);
    if (shortfalls.length) {
      const details = shortfalls.map(({ label, actual, minimum }) => `${label} ${actual.toFixed(1)} % (laťka ${minimum} %)`);
      gaps.push(`${expectedPath}: ${details.join(', ')}`);
    }
  }
  return gaps;
}

module.exports = { findCoverageGaps };
