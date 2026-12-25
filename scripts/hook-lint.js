// ============================================================
// Hook Claude Code — lint souboru hned po jeho úpravě.
// ------------------------------------------------------------
// Claude Code ho volá po každém zápisu nebo úpravě souboru (událost PostToolUse;
// nastavení je v .claude/settings.local.json, mimo git) a na standardní vstup
// pošle JSON s cestou souboru. Soubor repa, který hlídá ESLint, skript
// zkontroluje stejným nastavením jako npm run check a chyby vrátí Claudovi
// hned, ne až při commitu. Nic neopravuje ani neformátuje.
//
// Ruční zkouška (z kořene repa):
//   echo '{"tool_input":{"file_path":"menu-ambient.js"}}' | node scripts/hook-lint.js
//   exit 0 = bez chyb, nebo se souboru netýká,
//   exit 2 = chyby lintu (výpis na stderr dostane Claude),
//   exit 1 = kontrola sama selhala (nečitelný vstup, chybí node_modules) —
//            hlásí se nahlas, aby hook po změně formátu vstupu nepřestal potichu hlídat.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LINTED_EXTENSIONS = new Set(['.js', '.cjs', '.html']);
// Na rozdíl od check.js se neptáme gitu, které soubory hlídat: právě vytvořený soubor
// v něm ještě není, a zkontrolovat ho chceme. Složky, které do gitu nepatří a může v nich
// být JS nebo HTML (viz .gitignore), se proto vyjmenovávají ručně.
const SKIPPED_DIRS = new Set([
  '.claude', '.git', '.wrangler', '_interni', '_záloha', 'node_modules',
]);

const EXIT_OK = 0;
const EXIT_HOOK_FAILED = 1;
const EXIT_LINT_ERRORS = 2;

const STDIN_FD = 0;

// Cesta upraveného souboru ze vstupu hooku. Vstup, který ji nenese, je chyba hooku.
function parseEditedFilePath(hookInput) {
  const payload = JSON.parse(hookInput);
  const filePath = payload && payload.tool_input && payload.tool_input.file_path;
  if (typeof filePath !== 'string' || !filePath) {
    throw new Error('vstup hooku nenese cestu upraveného souboru (tool_input.file_path)');
  }
  return path.resolve(ROOT, filePath);
}

// Hlídá ESLint tenhle soubor? Jen existující JS a HTML uvnitř repa mimo přeskakované složky.
function isLintedFile(filePath) {
  const relativePath = path.relative(ROOT, filePath);
  const isOutsideRepo = relativePath === '..' || relativePath.startsWith('..' + path.sep) ||
    path.isAbsolute(relativePath);
  if (isOutsideRepo) return false;
  if (relativePath.split(path.sep).some(dir => SKIPPED_DIRS.has(dir))) return false;
  return LINTED_EXTENSIONS.has(path.extname(filePath).toLowerCase()) && fs.existsSync(filePath);
}

// Zkontroluje jeden soubor a vrátí výpis chyb; prázdný řetězec, když žádné nejsou.
async function reportLintErrors(filePath) {
  // ESLint se načítá až tady: chybějící node_modules tak skončí srozumitelnou hláškou z main
  // a u souborů, které se nelintují, se nenačítá zbytečně.
  const { ESLint } = require('eslint');
  const eslint = new ESLint({ cwd: ROOT });
  const errorResults = ESLint.getErrorResults(await eslint.lintFiles([filePath]));
  if (!errorResults.length) return '';
  const formatter = await eslint.loadFormatter('stylish');
  return formatter.format(errorResults);
}

async function main() {
  const filePath = parseEditedFilePath(fs.readFileSync(STDIN_FD, 'utf8'));
  if (!isLintedFile(filePath)) return EXIT_OK;
  const report = await reportLintErrors(filePath);
  if (!report) return EXIT_OK;
  console.error(`ESLint našel chyby v právě upraveném souboru:\n${report}`);
  return EXIT_LINT_ERRORS;
}

main().then(code => process.exit(code), err => {
  console.error(`Hook lintu selhal: ${err.message}`);
  process.exit(EXIT_HOOK_FAILED);
});
