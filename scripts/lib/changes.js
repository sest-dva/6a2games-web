// ============================================================
// Změnil se v pracovní složce kód? — rozhodování pro hook na konci odpovědi.
// ============================================================
'use strict';

// Záznam v porcelain výpisu začíná dvěma znaky stavu a mezerou, pak následuje cesta.
const STATUS_PREFIX_LENGTH = 3;

/**
 * Pozná z výpisu gitu, jestli se změnilo něco jiného než dokumentace (*.md).
 * Stejné pravidlo mají hooky v .githooks/.
 * @param {string} gitStatus výstup `git status --porcelain -z --no-renames`
 * @returns {boolean}
 */
function hasCodeChanges(gitStatus) {
  return gitStatus
    .split('\0')
    .filter(Boolean)
    .map(entry => entry.slice(STATUS_PREFIX_LENGTH))
    .some(file => !file.endsWith('.md'));
}

module.exports = { hasCodeChanges };
