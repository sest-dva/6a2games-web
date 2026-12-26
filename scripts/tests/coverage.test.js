'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { findCoverageGaps } = require('../lib/coverage');

const FLOOR = { lines: 90, branches: 80, functions: 90 };

function fileCoverage(path, { lines, branches, functions }) {
  return { path, coveredLinePercent: lines, coveredBranchPercent: branches, coveredFunctionPercent: functions };
}

test('soubor přesně na laťce projde', () => {
  assert.deepEqual(findCoverageGaps(['a.js'], [fileCoverage('a.js', { lines: 90, branches: 80, functions: 90 })], FLOOR), []);
});

test('soubor pod laťkou se vypíše jen s tím, co chybí', () => {
  const gaps = findCoverageGaps(['a.js'], [fileCoverage('a.js', { lines: 100, branches: 79.9, functions: 50 })], FLOOR);

  assert.deepEqual(gaps, ['a.js: větve 79.9 % (laťka 80 %), funkce 50.0 % (laťka 90 %)']);
});

test('dobře pokrytý soubor nezakryje jiný, který laťku nesplnil', () => {
  const covered = [
    fileCoverage('a.js', { lines: 100, branches: 100, functions: 100 }),
    fileCoverage('b.js', { lines: 10, branches: 100, functions: 100 }),
  ];

  assert.deepEqual(findCoverageGaps(['a.js', 'b.js'], covered, FLOOR), ['b.js: řádky 10.0 % (laťka 90 %)']);
});

test('soubor, který žádný test nenačetl, je mezera', () => {
  assert.deepEqual(findCoverageGaps(['a.js'], [], FLOOR), ['a.js: nenačetl ho žádný test']);
});
