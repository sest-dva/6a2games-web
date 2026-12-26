// ============================================================
// Hook Claude Code — rychlé kontroly na konci odpovědi.
// ------------------------------------------------------------
// Claude Code ho volá, když chce Claude skončit odpověď (událost Stop; nastavení je
// v .claude/settings.local.json, mimo git). Je-li v pracovní složce necommitnutá změna
// kódu, pustí rychlé kontroly a při chybě vrátí jejich výpis Claudovi, ať ji opraví.
//
//   exit 0 = bez chyb, nebo se kód nezměnil,
//   exit 2 = kontroly selhaly (výpis na stderr dostane Claude),
//   exit 1 = hook nebo kontroly se nespustily (nečitelný vstup, chybí node_modules).
// ============================================================
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { hasCodeChanges } = require('./lib/changes');
const { ROOT } = require('./lib/repo-files');

const EXIT_OK = 0;
const EXIT_HOOK_FAILED = 1;
const EXIT_CHECKS_FAILED = 2;

const STDIN_FD = 0;

function main() {
  const payload = JSON.parse(fs.readFileSync(STDIN_FD, 'utf8'));
  // Claude už jednou kvůli tomuhle hooku pokračoval — podruhé ho nezdržovat, ať nevznikne smyčka.
  if (payload.stop_hook_active) return EXIT_OK;

  const gitStatus = execFileSync('git', ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'],
    { cwd: ROOT, encoding: 'utf8' });
  if (!hasCodeChanges(gitStatus)) return EXIT_OK;

  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    throw new Error('chybí node_modules — spusť v kořeni repa: npm install');
  }
  const checks = spawnSync(process.execPath, ['scripts/check.js', '--rychle'], { cwd: ROOT, encoding: 'utf8' });
  if (checks.status === null) throw checks.error || new Error('kontroly byly ukončeny zvenčí');
  if (checks.status === 0) return EXIT_OK;
  console.error(`Rychlé kontroly kódu selhaly:\n${checks.stdout}${checks.stderr}`);
  return EXIT_CHECKS_FAILED;
}

try {
  process.exitCode = main();
} catch (err) {
  console.error(`Hook na konci odpovědi selhal: ${err instanceof Error ? err.message : err}`);
  process.exitCode = EXIT_HOOK_FAILED;
}
