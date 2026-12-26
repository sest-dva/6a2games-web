// ============================================================
// Seznam souborů repa pro kontroly — co se kontroluje, určuje git.
// ============================================================
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/**
 * Soubory v gitu i nové, které v něm ještě nejsou; ignorované složky (node_modules/,
 * _interni/…) ne. Cesty jsou relativní ke kořeni repa a s lomítky dopředu.
 * @param {...string} patterns gitové vzory (hvězdička v nich zabere i lomítko)
 * @returns {string[]}
 */
function listRepoFiles(...patterns) {
  // -z: bez něj git názvy s diakritikou vypíše v uvozovkách a zakódované
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...patterns];
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    // soubor smazaný z disku drží git v seznamu, dokud se smazání nepřipraví ke commitu
    .filter(file => file && fs.existsSync(path.join(ROOT, file)));
}

module.exports = { ROOT, listRepoFiles };
