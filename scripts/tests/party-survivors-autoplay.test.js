// Automatický hráč Party Survivors: parametry spouštěče (run.js) a souhrn výsledků (report.js).
// Hraní samo zkouší scripts/browser/autoplay.browser.js.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildReport, parseResults, prepareGames } = require('../../games/party-survivors/tools/autoplay/report');
const { checkPlan, describeEnd, parseArgs, readFinishedIds, readGames } = require('../../games/party-survivors/tools/autoplay/run');

// ---------- smyšlené záznamy ----------
function gameRecord(overrides) {
  return {
    id: 'A|fjodor|average|focus|pc|1', part: 'A', heroId: 'fjodor', skill: 'average', policy: 'focus', seed: 1,
    survivalSec: 200, gameSec: 200, level: 5, kills: 100, diedInBossFight: 0, bossFights: [],
    damageTaken: { crowd: 100 }, picks: [], hp: [], lastHits: [], passives: {},
    weapons: [{ id: 'vajgly', level: 1, perks: {}, damage: 2000, kills: 100 }],
    patch: null, mobile: false, cutOff: false, pageErrors: [], commit: 'abc1234',
    ...overrides,
  };
}

function lostFight(overrides) {
  return {
    number: 1, startedAt: 150000, survivalTime: 150, hpAtStart: 100, level: 5, hpLost: 50, won: false,
    durationSec: 30, ringRadiusAtEnd: 400, boss: 'KATO', ...overrides,
  };
}

/** Buňky řádku tabulky, který začíná danými buňkami. */
function tableRow(report, ...firstCells) {
  const start = `| ${firstCells.join(' | ')} | `;
  const line = report.split('\n').find(candidate => candidate.startsWith(start));
  assert.ok(line, `v souhrnu chybí řádek „${start}…“`);
  return line.slice(2, -2).split(' | ');
}

// ---------- souhrn ----------
test('pat se nepočítá jako smrt v souboji, ani ve starším záznamu s vyplněným číslem souboje', () => {
  const games = [
    gameRecord({ seed: 1, diedInBossFight: 1, bossFights: [lostFight()] }),
    gameRecord({ seed: 2, diedInBossFight: 1, stalemate: true, bossFights: [lostFight({ durationSec: 300 })] }),
    gameRecord({ seed: 3, diedInBossFight: 0 }),
  ];

  const row = tableRow(buildReport(games), 'fjodor', 'průměrný');

  // sloupce: hrdina, hráč, her, medián, nejdelší, boss 1 až 3, smrt v souboji, patů, level
  assert.deepEqual({ played: row[2], firstBoss: row[5], diedInFight: row[8], stalemates: row[9] },
    { played: '3', firstBoss: '2 → 0', diedInFight: '33 %', stalemates: '1' });
});

test('čas se zaokrouhluje vcelku: 59,6 s je 1:00, ne 0:60', () => {
  const row = tableRow(buildReport([gameRecord({ survivalSec: 59.6 })]), 'fjodor', 'průměrný');

  assert.equal(row[3], '1:00');
});

test('hra se porovnává se základní hrou stejného hrdiny a semínka', () => {
  const games = [
    gameRecord({ seed: 1, survivalSec: 200 }),
    gameRecord({ id: 'B|fjodor|average|tank|pc|1', part: 'B', policy: 'tank', seed: 1, survivalSec: 260 }),
  ];

  const row = tableRow(buildReport(games), 'fjodor', 'tank');

  assert.deepEqual(row.slice(2), ['1', '4:20', '3:20', '+1:00', '1 / 0']);
});

test('hra bez základní hry v porovnání není a úvod souhrnu to ohlásí', () => {
  const games = [
    gameRecord({ seed: 1 }),
    gameRecord({ id: 'B|fjodor|average|tank|pc|2', part: 'B', policy: 'tank', seed: 2 }),
  ];

  const report = buildReport(games);

  assert.ok(!report.includes('| fjodor | tank |'));
  assert.match(report, /bez základní hry \(v porovnáních chybí\): 1\./);
});

test('úvod souhrnu ohlásí utnuté hry, hry s chybou stránky a úpravu dat', () => {
  const games = [
    gameRecord({ seed: 1, patch: 'navrh.js', cutOff: true }),
    gameRecord({ seed: 2, patch: 'navrh.js', pageErrors: ['TypeError: x is undefined'] }),
    gameRecord({ seed: 3, patch: 'navrh.js' }),
  ];

  const report = buildReport(games);

  assert.match(report, /úprava dat: navrh\.js\./);
  assert.match(report, /Utnutých her: 1, her s chybou stránky: 1,/);
});

test('soubor, který míchá hry s úpravou dat a bez ní, se odmítne', () => {
  const games = [gameRecord({ seed: 1 }), gameRecord({ seed: 2, patch: 'navrh.js' })];

  assert.throws(() => prepareGames(games), /míchá hry s úpravou dat/);
});

test('soubor, který míchá hry z různých verzí hry, se odmítne', () => {
  const games = [gameRecord({ seed: 1 }), gameRecord({ seed: 2, commit: 'abc1234+9f3e21' })];

  assert.throws(() => prepareGames(games), /míchá hry z různých verzí hry \(abc1234, abc1234\+9f3e21\)/);
});

test('starší záznam dostane část měření z id, hra mimo plán měření žádnou nemá', () => {
  const fromPlan = gameRecord({ id: 'B|fjodor|average|tank|pc|1', part: undefined, patch: undefined });
  const single = gameRecord({ id: 'fjodor|average|focus|pc|fast|1', part: undefined, patch: undefined });

  prepareGames([fromPlan, single]);

  assert.deepEqual([fromPlan.part, single.part], ['B', undefined]);
});

// ---------- navázání na rozdělané měření ----------
/** Dočasný soubor výsledků s danými záznamy; test ho po sobě smaže. */
function resultsFile(t, records) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'autoplay-test-')), 'vysledky.jsonl');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  fs.writeFileSync(file, records.map(record => JSON.stringify(record) + '\n').join(''));
  return file;
}

const SAME_GAME = { commit: 'abc1234', patch: null }; // podoba hry shodná se smyšlenými záznamy

test('navázání přeskočí hry, které ve výstupu už jsou', t => {
  const file = resultsFile(t, [gameRecord({ id: 'A|fjodor|average|focus|pc|1' }), gameRecord({ id: 'A|kaar|average|focus|pc|1' })]);

  const finished = readFinishedIds(file, SAME_GAME);

  assert.deepEqual([...finished], ['A|fjodor|average|focus|pc|1', 'A|kaar|average|focus|pc|1']);
});

test('výstup, který ještě není, znamená žádnou odehranou hru', () => {
  assert.equal(readFinishedIds(path.join(os.tmpdir(), 'autoplay-test-neexistuje.jsonl'), SAME_GAME).size, 0);
});

test('na výstup z jiné verze hry navázat nejde', t => {
  const file = resultsFile(t, [gameRecord({})]);

  assert.throws(() => readFinishedIds(file, { commit: 'abc1234+9f3e21', patch: null }),
    /z jiné podoby hry \(verze abc1234, úprava dat žádná\); teď se měří verze abc1234\+9f3e21/);
});

test('na výstup s jinou úpravou dat navázat nejde, ani když se soubor úpravy jmenuje stejně', t => {
  const file = resultsFile(t, [gameRecord({ patch: 'navrh.js@111111' })]);

  assert.throws(() => readFinishedIds(file, { commit: 'abc1234', patch: 'navrh.js@222222' }),
    /úprava dat navrh\.js@111111\); teď se měří verze abc1234, úprava dat navrh\.js@222222/);
});

test('nedopsaný poslední řádek se přeskočí a další záznam se k němu nepřilepí', t => {
  const file = resultsFile(t, [gameRecord({ id: 'A|fjodor|average|focus|pc|1' })]);
  fs.appendFileSync(file, '{"id":"A|kaar|average|focus|pc|1","heroId":"ka'); // zápis přerušený uprostřed

  const finished = readFinishedIds(file, SAME_GAME);
  fs.appendFileSync(file, JSON.stringify(gameRecord({ id: 'A|kaar|average|focus|pc|1' })) + '\n');

  assert.deepEqual([...finished], ['A|fjodor|average|focus|pc|1']);
  const { games, damagedLines } = parseResults(fs.readFileSync(file, 'utf8'));
  assert.deepEqual({ ids: games.map(game => game.id), damagedLines },
    { ids: ['A|fjodor|average|focus|pc|1', 'A|kaar|average|focus|pc|1'], damagedLines: 1 });
});

// ---------- plán měření ----------
const PLANNED = { id: 'A|fjodor|average|focus|pc|1', part: 'A', heroId: 'fjodor', skill: 'average', policy: 'focus', seed: 1 };

test('plán s úplnými hrami projde beze změny', () => {
  const plan = [PLANNED, { ...PLANNED, id: 'D|fjodor|kebab|1', part: 'D', preferCard: 'passive:kebab', mobile: true }];

  assert.equal(checkPlan(plan), plan);
});

test('překlep v názvu pole plánu je chyba, hra se tiše neodehraje jinak', () => {
  assert.throws(() => checkPlan([{ ...PLANNED, prefercard: 'passive:kebab' }]), /Hra č\. 1 v plánu .* má neznámé pole: prefercard/);
});

test('dvě hry plánu se stejným id jsou chyba', () => {
  assert.throws(() => checkPlan([PLANNED, { ...PLANNED, seed: 2 }]), /Hra č\. 2 v plánu má stejné id jako jiná/);
});

test('hra plánu bez id nebo bez číselného semínka je chyba', () => {
  assert.throws(() => checkPlan([{ ...PLANNED, id: undefined }]), /Hra č\. 1 v plánu nemá id/);
  assert.throws(() => checkPlan([{ ...PLANNED, seed: '1' }]), /nemá číselné semínko/);
});

test('plán, který není pole her, je chyba', () => {
  assert.throws(() => checkPlan({ games: [PLANNED] }), /Plán musí být pole her/);
});

// ---------- parametry spouštěče ----------
test('hra z parametrů má v id všechno, čím se liší od jiných, i semínko 0', () => {
  const args = parseArgs(['--hero', 'fjodor', '--seed', '0', '--mobile', '--trace', '--prefer-card', 'passive:kebab']);

  const [game] = readGames(args);

  assert.equal(game.id, 'fjodor|average|focus|passive:kebab|mobil|fast|trace|0');
  assert.deepEqual({ seed: game.seed, mobile: game.mobile, realtime: game.realtime, trace: game.trace },
    { seed: 0, mobile: true, realtime: false, trace: true });
});

test('překlep v parametru je chyba, tiše se neignoruje', () => {
  assert.throws(() => parseArgs(['--hero', 'fjodor', '--polcy', 'focus']), /Neznámý parametr: --polcy/);
});

test('parametr, kterému chybí hodnota, je chyba', () => {
  assert.throws(() => parseArgs(['--plan', '--out', 'vysledky.jsonl']), /Parametr --plan potřebuje hodnotu/);
});

test('semínko, které není číslo, je chyba', () => {
  assert.throws(() => readGames(parseArgs(['--hero', 'fjodor', '--seed', 'abc'])), /--seed musí být číslo/);
});

test('s plánem nejde zadat parametr jedné hry', () => {
  const args = parseArgs(['--plan', 'plan.json', '--out', 'vysledky.jsonl', '--hero', 'fjodor', '--mobile']);

  assert.throws(() => readGames(args), /S --plan nejde kombinovat: --hero, --mobile/);
});

test('výpis konce hry rozliší utnutí, pat, smrt u bosse a smrt mimo souboj', () => {
  const ends = [
    gameRecord({ cutOff: true, stalemate: true, bossFights: [lostFight()] }),
    gameRecord({ stalemate: true, bossFights: [lostFight({ won: true }), lostFight({ number: 2 })] }),
    gameRecord({ diedInBossFight: 2 }),
    gameRecord({}),
  ].map(describeEnd);

  assert.deepEqual(ends, ['UTNUTO', 'pat u bosse č. 2', 'smrt u bosse č. 2', 'smrt mimo souboj']);
});
