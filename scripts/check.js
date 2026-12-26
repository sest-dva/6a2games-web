// ============================================================
// Všechny kontroly kódu najednou — jediný zdroj pravdy (viz docs/kod.md).
// ------------------------------------------------------------
// Spouští se ručně (npm run check) a hooky gitu v .githooks/ před commitem,
// sloučením a pushem na main, které mění kód. Proběhnou všechny kontroly,
// i když některá předchozí selže, aby jeden běh ohlásil všechny problémy.
//
// Spuštění:  node scripts/check.js [--rychle]
//   --rychle  vynechá pomalé kontroly v prohlížeči a tu, která potřebuje internet (výpadek
//             připojení není chyba v kódu); pouští je tak hook na konci odpovědi
//   exit 0 = vše prošlo, exit 1 = něco selhalo (vypíše co).
// ============================================================
'use strict';
const { spawnSync } = require('child_process');
const { ESLint } = require('eslint');
const { ROOT, listRepoFiles } = require('./lib/repo-files');

const QUICK_FLAG = '--rychle';

async function lint() {
  const files = listRepoFiles('*.js', '*.cjs', '*.html', ':!vendor/'); // cizí kód se nekontroluje
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(files);
  const formatter = await eslint.loadFormatter('stylish');
  const output = await formatter.format(results);
  if (output) console.log(output);
  return results.every(r => r.errorCount === 0);
}

function runNode(script, ...args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: ROOT, stdio: 'inherit' }).status === 0;
}

function checkTypes() {
  // Server má vlastní nastavení: prostředí Cloudflare a Node popisují tytéž názvy různě.
  // Proběhnou obě kontroly, i když první selže.
  return ['tsconfig.json', 'stats-server/tsconfig.json']
    .map(project => runNode('node_modules/typescript/bin/tsc', '--project', project))
    .every(Boolean);
}

function runBrowserTests() {
  // Jeden proces pro všechny soubory, aby sdílely jeden Chrome (viz browser/browser-test.js).
  return runNode('--test', '--test-isolation=none', ...listRepoFiles('*.browser.js'));
}

const CHECKS = [
  { name: 'lint', run: lint },
  { name: 'typy', run: checkTypes },
  { name: 'testy a pokrytí', run: () => runNode('scripts/run-tests.js') },
  { name: 'zranitelnosti knihoven', isSkippedInQuick: true, run: () => runNode('scripts/audit.js') },
  { name: 'shoda hrdinů hry a žebříčku', run: () => runNode('games/party-survivors/tools/check-heroes.js') },
  { name: 'kouřový test', isSkippedInQuick: true, run: () => runNode('scripts/smoke.js') },
  { name: 'chování v prohlížeči', isSkippedInQuick: true, run: runBrowserTests },
];

async function main() {
  const args = process.argv.slice(2);
  const unknownArgs = args.filter(arg => arg !== QUICK_FLAG);
  if (unknownArgs.length) {
    console.error(`Neznámý parametr: ${unknownArgs.join(' ')} (platí jen ${QUICK_FLAG})`);
    return 1;
  }
  const isQuick = args.includes(QUICK_FLAG);
  const checksToRun = isQuick ? CHECKS.filter(check => !check.isSkippedInQuick) : CHECKS;

  const failed = [];
  for (const check of checksToRun) {
    console.log(`==> ${check.name}`);
    try {
      if (!(await check.run())) failed.push(check.name);
    } catch (err) {
      console.error(err);
      failed.push(check.name);
    }
  }
  if (failed.length) {
    console.error(`Kontroly selhaly: ${failed.join(', ')}`);
    return 1;
  }
  console.log(isQuick ? 'Rychlé kontroly prošly (bez prohlížeče a zranitelností knihoven).' : 'Všechny kontroly prošly.');
  return 0;
}

main().then(code => process.exit(code), err => {
  console.error(err);
  process.exit(1);
});
