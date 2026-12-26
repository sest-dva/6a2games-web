// ============================================================
// Testy logiky a laťka pokrytí (viz docs/kod.md, oddíl Testy).
// ------------------------------------------------------------
// Pustí všechny soubory *.test.js v repu vestavěným během testů v Node a ověří, že
// každý soubor s testovatelnou logikou má dost řádků, větví a funkcí projitých testy.
//
// Spuštění:  node scripts/run-tests.js   (nebo v rámci npm run check)
//   exit 0 = vše prošlo, exit 1 = test selhal nebo soubor nesplnil laťku.
// ============================================================
'use strict';
const path = require('path');
const { run } = require('node:test');
const { spec: SpecReporter } = require('node:test/reporters');
const { findCoverageGaps } = require('./lib/coverage');
const { ROOT, listRepoFiles } = require('./lib/repo-files');

// Kde je logika, která jde spustit bez prohlížeče (vzory pro git ls-files).
const TESTED_LOGIC = ['scripts/lib/*.js', 'stats.js', 'stats-server/src/*.js', 'stats-server/tools/*.js'];
const WITHOUT_TESTS = new Set([
  'scripts/lib/repo-files.js',         // spouští git, ověřuje ho každý běh kontrol
  'stats-server/tools/report.js',      // spouští nástroj Cloudflare a otevírá prohlížeč
  'stats-server/tools/page/client.js', // běží jen v prohlížeči
]);

const COVERAGE_FLOOR = { lines: 90, branches: 85, functions: 90 };

/**
 * Pustí testy s výpisem na obrazovku.
 * @param {string[]} testPaths
 * @param {string[]} logicPaths soubory, u kterých se měří pokrytí
 */
function runTests(testPaths, logicPaths) {
  return new Promise((resolve, reject) => {
    let allPassed = true;
    /** @type {import('./lib/coverage').FileCoverage[]} */
    let coveredFiles = [];
    const events = run({ files: testPaths, coverage: true, coverageIncludeGlobs: logicPaths, cwd: ROOT });
    events.on('test:fail', () => { allPassed = false; });
    events.on('test:coverage', ({ summary }) => { coveredFiles = summary.files; });
    events.on('error', reject);
    const output = events.compose(new SpecReporter());
    output.on('end', () => resolve({ allPassed, coveredFiles }));
    output.pipe(process.stdout);
  });
}

async function main() {
  /** @param {string} file */
  const toAbsolute = file => path.join(ROOT, file);
  const testPaths = listRepoFiles('*.test.js').map(toAbsolute);
  const logicPaths = listRepoFiles(...TESTED_LOGIC).filter(file => !WITHOUT_TESTS.has(file)).map(toAbsolute);

  const { allPassed, coveredFiles } = await runTests(testPaths, logicPaths);
  const gaps = findCoverageGaps(logicPaths, coveredFiles, COVERAGE_FLOOR);
  if (gaps.length) console.error(`Málo pokryto testy:\n${gaps.map(gap => '  ' + gap).join('\n')}`);
  return allPassed && !gaps.length ? 0 : 1;
}

main().then(code => process.exit(code), err => {
  console.error(err);
  process.exit(1);
});
