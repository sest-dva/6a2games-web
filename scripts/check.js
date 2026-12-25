// ============================================================
// Všechny kontroly kódu najednou — jediný zdroj pravdy (viz docs/kod.md).
// ------------------------------------------------------------
// Spouští se ručně (npm run check) a hooky gitu v .githooks/ před commitem,
// sloučením a pushem na main, které mění kód. Proběhnou všechny kontroly,
// i když některá předchozí selže, aby jeden běh ohlásil všechny problémy.
//
// Spuštění:  node scripts/check.js
//   exit 0 = vše prošlo, exit 1 = něco selhalo (vypíše co).
// ============================================================
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const { ESLint } = require('eslint');

const ROOT = path.resolve(__dirname, '..');

// Lintují se jen soubory v gitu — lokální složky mimo git (.wrangler/, _interni/…) ne.
async function lint() {
  // -z: bez něj git názvy s diakritikou vypíše v uvozovkách a zakódované
  const files = execFileSync('git', ['ls-files', '-z', '*.js', '*.cjs', '*.html'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(files);
  const formatter = await eslint.loadFormatter('stylish');
  const output = await formatter.format(results);
  if (output) console.log(output);
  return results.every(r => r.errorCount === 0);
}

function runNode(script) {
  return spawnSync(process.execPath, [script], { cwd: ROOT, stdio: 'inherit' }).status === 0;
}

const CHECKS = [
  { name: 'lint', run: lint },
  { name: 'hrdinové', run: () => runNode('games/party-survivors/tools/check-heroes.js') },
  { name: 'kouřový test', run: () => runNode('scripts/smoke.js') },
];

async function main() {
  const failed = [];
  for (const check of CHECKS) {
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
  console.log('Všechny kontroly prošly.');
  return 0;
}

main().then(code => process.exit(code), err => {
  console.error(err);
  process.exit(1);
});
