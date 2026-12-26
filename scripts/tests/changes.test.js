'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { hasCodeChanges } = require('../lib/changes');

test('čistá složka nemá změnu kódu', () => {
  assert.equal(hasCodeChanges(''), false);
});

test('změna jen v dokumentaci není změna kódu', () => {
  assert.equal(hasCodeChanges(' M docs/kod.md\0?? docs/nový dokument.md\0'), false);
});

test('upravený soubor kódu je změna kódu, i když se mění i dokumentace', () => {
  assert.equal(hasCodeChanges(' M docs/kod.md\0 M index.html\0'), true);
});

test('nový soubor mimo git je změna kódu', () => {
  assert.equal(hasCodeChanges('?? stats.js\0'), true);
});

test('kód přejmenovaný na dokument je změna kódu (git ho hlásí jako smazaný a nový)', () => {
  assert.equal(hasCodeChanges('D  stará hra.js\0A  stará hra.md\0'), true);
});
