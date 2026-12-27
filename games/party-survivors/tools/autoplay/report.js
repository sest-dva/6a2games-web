// ============================================================
// Party Survivors — automatický hráč: souhrn výsledků měření
// ------------------------------------------------------------
// Přečte výsledky her (řádky JSON z run.js) a vypíše tabulky v Markdownu: hrdinové podle
// šikovnosti, bossové, příčiny zranění, strategie karet, telefon proti počítači a hodnota
// jednotlivých karet. Hry se dělí do částí podle pole `part` z plánu měření:
//   A hrdinové × šikovnost, B strategie karet, C telefon, D obecná vylepšení, E perky a úroveň útoku.
// Části B–E se porovnávají s hrami části A za průměrného hráče se stejnými semínky.
// Jeden soubor = jedna podoba hry: hry s úpravou (--patch) a bez ní patří do zvláštních souborů.
//
// Spuštění z kořene repa:
//   node games/party-survivors/tools/autoplay/report.js <výsledky.jsonl> [<výstup.md>]
// ============================================================
'use strict';
const fs = require('fs');

/**
 * @typedef {import('./run').GameRecord} GameRecord
 * @typedef {import('./run').BossFight} BossFight
 * @typedef {(string | number)[]} Row řádek tabulky
 * @typedef {Map<string, GameRecord>} Baseline základní hry podle klíče z baselineKey
 */

const PARTS = ['A', 'B', 'C', 'D', 'E'];
const COMPARED_PARTS = ['B', 'C', 'D', 'E']; // části, které se porovnávají se základními hrami z části A
const SKILLS = ['novice', 'average', 'skilled'];
/** @type {Record<string, string>} */
const SKILL_LABEL = { novice: 'začátečník', average: 'průměrný', skilled: 'šikovný' };
const BASE_SKILL = 'average';
const BASE_POLICY = 'focus';
const BOSSES_SHOWN = 5;
const DAMAGE_SOURCES = {
  crowd: 'dav', bossAttack: 'útok bosse', bossContact: 'dotek bosse', ringWall: 'zeď ringu', other: 'jiné',
};
const SAME_LENGTH_SEC = 1; // o míň se délky dvou her liší jen zaokrouhlením

// ---------- pomocné výpočty ----------
/** @param {number[]} values */
function median(values) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Čas jako m:ss. @param {number} seconds */
function formatTime(seconds) {
  if (Number.isNaN(seconds)) return '—';
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** @param {number} count @param {number} total */
const percent = (count, total) => (total ? `${Math.round(count / total * 100)} %` : '—');
/** Celé číslo jako text; bez hodnoty pomlčka. @param {number} value */
const formatNumber = value => (Number.isNaN(value) ? '—' : String(Math.round(value)));

/**
 * @template T
 * @param {T[]} items @param {(item: T) => string} keyOf
 * @returns {Map<string, T[]>}
 */
function groupBy(items, keyOf) {
  /** @type {Map<string, T[]>} */
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** @param {string[]} header @param {Row[]} rows */
function table(header, rows) {
  /** @param {Row} cells */
  const line = cells => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

/**
 * Souboje s n-tým bossem ve hrách, kde k němu hráč došel.
 * @param {GameRecord[]} games @param {number} number
 */
const fightsWithBoss = (games, number) => games.flatMap(game => game.bossFights.filter(fight => fight.number === number));

/** @param {BossFight[]} fights */
const reachedAndWon = fights => `${fights.length} → ${fights.filter(fight => fight.won).length}`;

/**
 * Hráč v souboji s bossem umřel. Starší záznamy mají číslo souboje vyplněné i u patu.
 * @param {GameRecord} game
 */
const diedInBossFight = game => game.diedInBossFight > 0 && !game.stalemate;

// ---------- tabulky ----------
/**
 * Hrdinové podle šikovnosti: délka hry a průchod prvními třemi bossy.
 * @param {GameRecord[]} games
 */
function heroesBySkill(games) {
  /** @type {Row[]} */
  const rows = [];
  for (const [heroId, heroGames] of groupBy(games, game => game.heroId)) {
    for (const skill of SKILLS) {
      const group = heroGames.filter(game => game.skill === skill);
      if (!group.length) continue;
      rows.push([
        heroId, SKILL_LABEL[skill], group.length,
        formatTime(median(group.map(game => game.survivalSec))),
        formatTime(Math.max(...group.map(game => game.survivalSec))),
        ...[1, 2, 3].map(number => reachedAndWon(fightsWithBoss(group, number))),
        percent(group.filter(diedInBossFight).length, group.length),
        group.filter(game => game.stalemate).length,
        formatNumber(median(fightsWithBoss(group, 1).map(fight => fight.level))),
      ]);
    }
  }
  return table(['Hrdina', 'Hráč', 'Her', 'Medián', 'Nejdelší', 'Boss 1: došlo → porazilo', 'Boss 2', 'Boss 3',
    'Smrt v souboji', 'Patů', 'Level u bosse 1'], rows);
}

/**
 * Startovní útok hrdiny ve skutečné hře (základní hráč): kolik zabíjí a jak obstojí u prvního bosse.
 * Řadí od nejsilnějšího útoku.
 * @param {GameRecord[]} games
 */
function startingAttacks(games) {
  const baseGames = groupBy(games.filter(game => game.skill === BASE_SKILL), game => game.heroId);
  const heroes = [...baseGames].map(([heroId, group]) => {
    const firstFights = fightsWithBoss(group, 1);
    // startovní útok je v záznamu první — další útoky přibývají za něj
    const attackDps = median(group.map(game => game.weapons[0].damage / game.gameSec));
    return {
      attackDps,
      row: [
        heroId, group[0].weapons[0].id, formatNumber(attackDps),
        formatNumber(median(group.map(game => game.kills / game.gameSec * 60))),
        percent(firstFights.filter(fight => fight.won).length, firstFights.length),
        formatTime(median(group.map(game => game.survivalSec))),
      ],
    };
  });
  heroes.sort((a, b) => b.attackDps - a.attackDps);
  return table(['Hrdina', 'Startovní útok', 'Poškození útoku za sekundu hry', 'Zabití za minutu',
    'Boss 1: výher', 'Medián hry'], heroes.map(hero => hero.row));
}

/**
 * Bossové: jak často souboj dopadne výhrou a co stojí.
 * @param {GameRecord[]} games
 */
function bosses(games) {
  /** @type {Row[]} */
  const rows = [];
  for (let number = 1; number <= BOSSES_SHOWN; number++) {
    for (const skill of SKILLS) {
      const fights = fightsWithBoss(games.filter(game => game.skill === skill), number);
      if (!fights.length) continue;
      const won = fights.filter(fight => fight.won);
      const named = fights.find(fight => fight.boss);
      rows.push([
        number, (named && named.boss) || '—', SKILL_LABEL[skill],
        fights.length, percent(won.length, fights.length),
        formatNumber(median(won.map(fight => fight.durationSec))), formatNumber(median(won.map(fight => fight.hpLost))),
        formatNumber(median(fights.map(fight => fight.hpAtStart))), formatNumber(median(fights.map(fight => fight.ringRadiusAtEnd))),
      ]);
    }
  }
  return table(['Boss č.', 'Jméno', 'Hráč', 'Soubojů', 'Výher', 'Výhra: délka (s)', 'Výhra: ztráta životů',
    'Životy na začátku', 'Poloměr ringu na konci'], rows);
}

/**
 * Čím hráč přichází o životy (podíl ze všeho zranění) podle šikovnosti.
 * @param {GameRecord[]} games
 */
function damageSources(games) {
  const rows = SKILLS.map(skill => {
    /** @type {Record<string, number>} */
    const totals = {};
    games.filter(game => game.skill === skill).forEach(game => Object.entries(game.damageTaken).forEach(([source, lost]) => {
      totals[source] = (totals[source] || 0) + lost;
    }));
    const all = Object.values(totals).reduce((sum, lost) => sum + lost, 0);
    return [SKILL_LABEL[skill], ...Object.keys(DAMAGE_SOURCES).map(source => percent(totals[source] || 0, all))];
  });
  return table(['Hráč', ...Object.values(DAMAGE_SOURCES)], rows);
}

// ---------- porovnání se základními hrami ----------
/** @param {GameRecord} game */
const baselineKey = game => `${game.heroId}|${game.seed}`;

/**
 * Hry základního hráče (průměrný, základní strategie, PC) pro porovnání, podle hrdiny a semínka.
 * @param {GameRecord[]} games
 */
function baselineBy(games) {
  /** @type {Baseline} */
  const baseline = new Map();
  games.filter(game => game.part === 'A' && game.skill === BASE_SKILL && game.policy === BASE_POLICY && !game.mobile)
    .forEach(game => baseline.set(baselineKey(game), game));
  return baseline;
}

/**
 * Hry dané části, které mají základní hru, po skupinách podle klíče. Hry bez základní hry se
 * neporovnávají — jejich počet je v úvodu souhrnu.
 * @param {GameRecord[]} games @param {Baseline} baseline @param {string} part
 * @param {(game: GameRecord) => string} keyOf
 */
function comparedGroups(games, baseline, part, keyOf) {
  return groupBy(games.filter(game => game.part === part && baseline.has(baselineKey(game))), keyOf);
}

const COMPARE_HEADER = ['Her', 'Medián', 'Základ', 'Rozdíl', 'Delší / kratší než základ'];

/**
 * Řádek porovnání skupiny her se základními hrami stejných hrdinů a semínek (sloupce COMPARE_HEADER).
 * @param {string[]} label @param {GameRecord[]} group hry, které základní hru mají @param {Baseline} baseline
 * @returns {Row}
 */
function compareRow(label, group, baseline) {
  const pairs = group.flatMap(game => {
    const base = baseline.get(baselineKey(game));
    return base ? [{ own: game.survivalSec, base: base.survivalSec }] : [];
  });
  const own = median(pairs.map(pair => pair.own));
  const base = median(pairs.map(pair => pair.base));
  const longer = pairs.filter(pair => pair.own > pair.base + SAME_LENGTH_SEC).length;
  const shorter = pairs.filter(pair => pair.own < pair.base - SAME_LENGTH_SEC).length;
  return [...label, pairs.length, formatTime(own), formatTime(base),
    `${own >= base ? '+' : '−'}${formatTime(Math.abs(own - base))}`, `${longer} / ${shorter}`];
}

/** @param {GameRecord[]} games @param {Baseline} baseline */
function byPolicy(games, baseline) {
  /** @type {Row[]} */
  const rows = [];
  for (const [key, group] of comparedGroups(games, baseline, 'B', game => `${game.heroId}|${game.policy}`)) {
    rows.push(compareRow(key.split('|'), group, baseline));
  }
  return table(['Hrdina', 'Strategie', ...COMPARE_HEADER], rows);
}

/** @param {GameRecord[]} games @param {Baseline} baseline */
function mobileVsPc(games, baseline) {
  /** @type {Row[]} */
  const rows = [];
  for (const [heroId, group] of comparedGroups(games, baseline, 'C', game => game.heroId)) {
    rows.push([...compareRow([heroId], group, baseline), reachedAndWon(fightsWithBoss(group, 1))]);
  }
  return table(['Hrdina', ...COMPARE_HEADER, 'Telefon: boss 1 došlo → porazilo'], rows);
}

/**
 * Hodnota karty: hry, kde měla přednost, proti základním; a kolikrát ji hráč opravdu vzal.
 * @param {GameRecord[]} games @param {Baseline} baseline @param {string} part
 */
function cardValue(games, baseline, part) {
  /** @type {Row[]} */
  const rows = [];
  for (const [key, group] of comparedGroups(games, baseline, part, game => `${game.heroId}|${game.preferCard}`)) {
    const [heroId, card] = key.split('|');
    const taken = median(group.map(game => game.picks.filter(pick => pick.picked === card).length));
    rows.push([...compareRow([heroId, card], group, baseline), taken]);
  }
  return table(['Hrdina', 'Karta', ...COMPARE_HEADER, 'Kolikrát vzata (medián)'], rows);
}

// ---------- hlavní část ----------
/**
 * Úvod souhrnu: kolik her, z jaké verze a s jakou úpravou, a co v číslech dál není vidět —
 * hry, které běh utnul, hry s chybou stránky a hry, které nemají s čím porovnat.
 * @param {GameRecord[]} games @param {Baseline} baseline
 */
function overview(games, baseline) {
  const counts = [...groupBy(games, game => game.part || 'bez části')].map(([part, group]) => `${part}: ${group.length}`).join(', ');
  const unpaired = games.filter(game => COMPARED_PARTS.includes(game.part || '') && !baseline.has(baselineKey(game))).length;
  return [
    `Her celkem: ${games.length} (${counts}); verze hry: ${games.length ? games[0].commit : '—'}; `
      + `úprava dat: ${games.length && games[0].patch ? games[0].patch : 'žádná'}.`,
    `Utnutých her: ${games.filter(game => game.cutOff).length}, her s chybou stránky: `
      + `${games.filter(game => game.pageErrors && game.pageErrors.length).length}, her částí B–E bez základní hry `
      + `(v porovnáních chybí): ${unpaired}. Hry bez části jsou jen v počtu výše.`,
  ].join('\n\n');
}

/**
 * @param {GameRecord[]} games
 * @param {number} [damagedLines] kolik řádků výsledků nešlo přečíst
 */
function buildReport(games, damagedLines = 0) {
  const main = games.filter(game => game.part === 'A');
  const baseline = baselineBy(games);
  return [
    '# Party Survivors — souhrn měření automatickým hráčem',
    overview(games, baseline) + (damagedLines ? ` Nečitelných řádků výsledků (přeskočeno): ${damagedLines}.` : ''),
    '## Hrdinové podle šikovnosti hráče (část A)', heroesBySkill(main),
    '## Startovní útoky ve skutečné hře (část A, průměrný hráč)', startingAttacks(main),
    '## Bossové (část A)', bosses(main),
    '## Čím hráč přichází o životy (část A)', damageSources(main),
    '## Strategie výběru karet proti základní (část B)', byPolicy(games, baseline),
    '## Telefon proti počítači (část C)', mobileVsPc(games, baseline),
    '## Hodnota obecných vylepšení (část D)', cardValue(games, baseline, 'D'),
    '## Hodnota perků a úrovně vlastního útoku (část E)', cardValue(games, baseline, 'E'),
  ].join('\n\n') + '\n';
}

/**
 * Záznamy her z textu výstupního souboru. Řádek, který nejde přečíst (zápis přerušený
 * uprostřed), přeskočí a spočítá.
 * @param {string} text
 */
function parseResults(text) {
  /** @type {GameRecord[]} */
  const games = [];
  let damagedLines = 0;
  for (const line of text.split('\n').filter(Boolean)) {
    try {
      games.push(JSON.parse(line));
    } catch {
      damagedLines++;
    }
  }
  return { games, damagedLines };
}

/**
 * Připraví přečtené záznamy k souhrnu: odmítne soubor, který míchá víc podob hry, a doplní
 * starším záznamům část měření.
 * @param {GameRecord[]} games
 */
function prepareGames(games) {
  if (new Set(games.map(game => game.patch || null)).size > 1) {
    throw new Error('Soubor míchá hry s úpravou dat (--patch) a bez ní, nebo s různými úpravami. '
      + 'Souhrn by je sečetl dohromady — každá podoba hry patří do vlastního souboru.');
  }
  const versions = [...new Set(games.map(game => game.commit))];
  if (versions.length > 1) {
    throw new Error(`Soubor míchá hry z různých verzí hry (${versions.join(', ')}). `
      + 'Souhrn by je sečetl dohromady — každá podoba hry patří do vlastního souboru.');
  }
  // Starší výsledky nemají část zapsanou zvlášť, id hry jí začíná. Hra mimo plán měření
  // (spuštěná přes --hero) žádnou část nemá.
  games.forEach(game => {
    const idStart = game.id.split('|')[0];
    if (!game.part && PARTS.includes(idStart)) game.part = idStart;
  });
  return games;
}

function main() {
  const [input, output] = process.argv.slice(2);
  if (!input) throw new Error('Chybí soubor s výsledky.');
  const { games, damagedLines } = parseResults(fs.readFileSync(input, 'utf8'));
  const report = buildReport(prepareGames(games), damagedLines);
  if (output) fs.writeFileSync(output, report, 'utf8');
  else console.log(report);
}

if (require.main === module) main();

module.exports = { buildReport, formatTime, parseResults, prepareGames };
