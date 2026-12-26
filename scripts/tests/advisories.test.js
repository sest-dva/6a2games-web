'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { findUnacceptedAdvisories } = require('../lib/advisories');

const PARSER_ADVISORY = { url: 'https://example.com/parser', title: 'Pomalý parser', severity: 'high', name: 'parser' };
const SHELL_ADVISORY = { url: 'https://example.com/shell', title: 'Cizí příkaz', severity: 'critical', name: 'shell' };

test('přehled bez zranitelností nemá žádný nález', () => {
  assert.deepEqual(findUnacceptedAdvisories({ vulnerabilities: {} }, {}), []);
});

test('nález jedné knihovny se vypíše jednou, i když ho zdědily další', () => {
  const report = {
    vulnerabilities: {
      parser: { via: [PARSER_ADVISORY] },
      'parser-core': { via: [PARSER_ADVISORY] },
      plugin: { via: ['parser'] },
    },
  };

  assert.deepEqual(findUnacceptedAdvisories(report, {}), [PARSER_ADVISORY]);
});

test('tentýž nález u dvou různých knihoven se vypíše u obou', () => {
  const coreAdvisory = { ...PARSER_ADVISORY, name: 'parser-core' };
  const report = { vulnerabilities: { parser: { via: [PARSER_ADVISORY] }, 'parser-core': { via: [coreAdvisory] } } };

  assert.deepEqual(findUnacceptedAdvisories(report, {}), [PARSER_ADVISORY, coreAdvisory]);
});

test('výjimka skryje jen svůj nález', () => {
  const report = { vulnerabilities: { parser: { via: [PARSER_ADVISORY] }, shell: { via: [SHELL_ADVISORY] } } };
  const accepted = { [PARSER_ADVISORY.url]: 'parser čte jen vlastní soubory' };

  assert.deepEqual(findUnacceptedAdvisories(report, accepted), [SHELL_ADVISORY]);
});

test('odpověď bez přehledu (třeba bez připojení) je chyba, ne čistý výsledek', () => {
  assert.throws(() => findUnacceptedAdvisories({}, {}), /nevrátil přehled/);
});
