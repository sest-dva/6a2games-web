// ============================================================
// Party Survivors — automatický hráč (část běžící ve stránce hry)
// ------------------------------------------------------------
// Vkládá se do skutečné hry v Chromu a pracuje ve dvou režimech:
//  - hraje (start; pouští ho tools/autoplay/run.js): jako člověk se jednou za reakční dobu
//    rozhodne, kam jít (uhýbá, sbírá, drží nepřátele v dosahu útoků), a směr zadá stejnou cestou
//    jako hráč (joystick, nebo klávesy). Vylepšení vybírá podle zadané strategie. Stránce
//    podstrčí náhodu se semínkem (ve zrychleném běhu i hodiny), aby šla hra zopakovat;
//  - jen zapisuje (recordHumanGames; zkušební okno, tools/autoplay/play.js): hraje člověk,
//    náhoda, hodiny i zvuk zůstávají, jak jsou. K záznamu hry vede i podrobnou stopu pohybu
//    a okolí hráče (trace.js), ze které se dá automatický hráč doladit.
// V obou režimech zapisuje průběh hry stejným záznamem pro měření balancu, takže jdou hry lidí
// a automatu porovnat. Kód hry nemění — metody scén jen obaluje, aby viděl, co se stalo. Čísla
// tady nejsou balanc hry, ale nastavení hráče (jak rychle reaguje, jak moc riskuje).
// ============================================================
/* global window, PS, PSTrace, Phaser */
window.PSBot = (function () {
  'use strict';

  // co hráč vidí a co mu hrozí — stejně pro rozhodování i pro stopu
  const { incomingSwing, isVisible, playerSpeed, speedShare, visibleArea } = PSTrace;

  // ---------- Úrovně šikovnosti ----------
  // reactionMs: jak často se hráč rozhoduje; lookaheadSec: jak daleko dopředu počítá hrozbu;
  // lapse: jak často rozhodnutí „zaspí" a jede dál starým směrem; aimErrorRad: o kolik se plete
  // ve směru na joysticku (klávesy míří přesně); caution: váha nebezpečí; greed: váha zisku
  // (sbírání, nepřátelé v dosahu útoků, kroužení).
  const SKILLS = {
    novice:  { reactionMs: 450, lookaheadSec: 0.4, lapse: 0.25, aimErrorRad: 0.45, caution: 0.7, greed: 1.3 },
    average: { reactionMs: 280, lookaheadSec: 0.6, lapse: 0.10, aimErrorRad: 0.25, caution: 1.0, greed: 1.0 },
    skilled: { reactionMs: 180, lookaheadSec: 0.8, lapse: 0.03, aimErrorRad: 0.10, caution: 1.3, greed: 0.85 },
  };

  // ---------- Váhy rozhodování o směru ----------
  const KEY_DIRECTIONS = 8;         // směrů na klávesách (plus „stát")
  const JOYSTICK_DIRECTIONS = 16;   // z kolika směrů hráč vybírá na joysticku
  const LOOKAHEAD_STEP_SEC = 0.05;  // krok předpovědi
  const SOON_SEC = 0.1;             // hrozba za tuhle dobu váží poloviční, co hrozba hned
  const MAX_THREATS = 60;           // tolik nejbližších nepřátel hráč vnímá
  const WALL_KEEP_OFF = 34;         // blíž ke zdi ringu předpověď hráče nepustí (střed těla); hra pustí o kus dál, rozdíl je rezerva
  const SAFE_MARGIN = 50;           // mezera mezi těly, kterou se hráč snaží držet od davu
  const BOSS_SAFE_MARGIN = 20;      // boss je pomalý — hráč si k němu troufne skoro na dotek
  const PROJECTILE_TOUCH = { x: 22, y: 27 }; // na jakou vzdálenost středů střela hráče zasáhne
  const OPEN_SPACE_RANGE = 260;     // jak daleko hráč hledí, jestli má v cestě volno
  const OPEN_SPACE_COS = 0.5;       // nepřátelé do 60° od směru cesty se počítají jako „v cestě"
  const ORBIT_CROWD_RANGE = 230;    // dav do téhle vzdálenosti hráč obchází dokola
  const ORBIT_CROWD_SIZE = 12;      // z kolika nejbližších nepřátel se bere střed davu
  const ORBIT_CROWD_MIN = 3;        // míň nepřátel ještě není dav, kolem kterého by šlo kroužit
  const RANGE_USED = 0.85;          // hráč se drží na tomhle dílu dosahu svého nejsilnějšího útoku
  const WALL_PRESSURE_RANGE = 100;  // od téhle vzdálenosti začíná zeď ringu hráče odtlačovat
  const PICKUP_PULL_RANGE = 120;    // věc v téhle vzdálenosti táhne hráče polovičně než věc u nohou
  const PICKUP_FULL_GAIN_DISTANCE = 100; // přiblížení o tolik bodů dá věci celou její váhu
  const WEIGHT = {
    hit: 12,        // dotek nebo zásah v předpovědi (násobí poškození)
    near: 2,        // nepřítel v ochranném odstupu
    crowdAhead: 3,  // nepřátelé ve směru cesty
    gem: 8,
    powerup: 60,
    rescue: 4,      // kolikrát víc táhne klíček, když hráči docházejí životy
    runda: 25,
    engage: 22,     // nepřátelé v dosahu vlastních útoků
    bossEngage: 4,  // kolikrát víc hráč stojí o dostřel na bosse (jinak souboj neskončí)
    orbitBoss: 45,  // kroužení kolem bosse
    orbitCrowd: 6,  // kroužení kolem davu (drží ho pohromadě a v dosahu)
    range: 0.6,     // držení odstupu na dostřel od středu kroužení (za každý px odchylky)
    wall: 30,       // tlak od zdi ringu
    inertia: 1.5,   // lpění na dosavadním směru (člověk neškube)
  };
  const GEMS_CONSIDERED = 25;
  const ENGAGE_FULL_COUNT = 3;  // tolik nepřátel v dosahu útoku už hráč bere jako „plný zásah"
  const HP_SAMPLE_MS = 5000;    // jak často se do záznamu ukládají životy
  const RECENT_HITS_KEPT = 12;  // tolik posledních zásahů hráče se drží kvůli příčině smrti
  const STALEMATE_MS = 300000;  // souboj s bossem delší než tohle je pat: hráč bosse nezabije, ale přežívá
  const BOT_SEED_FACTOR = 7919; // vlastní náhoda hráče má jiné semínko než hra, ať nejdou stejnou řadou

  // dosah útoku podle archetypu (bez násobiče plochy)
  const REACH = {
    cone: attack => attack.range, sweep: attack => attack.range, beam: attack => attack.range,
    slap: attack => attack.range, bounce: attack => attack.range, lob: attack => attack.targetRange,
    ricochet: attack => attack.box, orbit: attack => attack.r + attack.hitR, zone: attack => attack.r,
  };

  // ---------- Zrychlený běh ----------
  const FAST_STEP_MS = 1000 / 60;      // pevný krok hry
  const FAST_CLOCK_START_MS = 60000;   // pevný začátek hodin; čas od načtení stránky by byl v každém běhu jiný

  const HUMAN = 'human';               // šikovnost a strategie v záznamu hry, kterou hrál člověk
  const HUMAN_BATCH_MS = 5000;         // jak často se zápis hry člověka průběžně předává (o víc se při pádu nepřijde)

  // ---------- Strategie výběru vylepšení ----------
  // Každá vrací pořadí karty v nabídce. `run` je stav rozehrané hry (pole popisují newRun a start).
  const UPGRADE_POLICIES = {
    // náhodně — hráč, který nepřemýšlí
    random: (choices, run) => Math.floor(run.random() * choices.length),
    // rozvíjí útok, se kterým začal; pak sílu, tempo a plochu útoků; nový útok bere, dokud
    // nemá tři (dřív než vylepšení vedlejších útoků); ostatní nakonec
    focus: (choices, run) => bestBy(choices, choice => {
      const isMain = choice.id === run.game.hero.attackId;
      if (choice.type === 'weaponUp' || choice.type === 'weaponPerk') return isMain ? 10 : 6;
      if (choice.type === 'passive') return ['naslapnuto', 'rozjezd', 'pracky'].includes(choice.id) ? 8 : 4;
      return run.game.weapons.length < 3 ? 7 : 3; // nový útok
    }, run),
    // sbírá co nejvíc různých útoků, teprve pak je vylepšuje
    wide: (choices, run) => bestBy(choices, choice => {
      if (choice.type === 'newWeapon') return 10;
      if (choice.type === 'weaponUp' || choice.type === 'weaponPerk') return 6;
      return 4;
    }, run),
    // bere hlavně výdrž (životy, regenerace, brnění, rychlost, léčení za zabití)
    tank: (choices, run) => bestBy(choices, choice => {
      if (choice.type === 'passive') return ['odpocinek', 'kebab', 'krusta', 'poldove', 'mrchozrout'].includes(choice.id) ? 10 : 5;
      return choice.type === 'newWeapon' ? 3 : 6;
    }, run),
  };

  // karta s nejvyšším hodnocením; shodu rozhodne náhoda (přičítá míň, než je rozdíl dvou
  // stupňů hodnocení, takže pořadí různě hodnocených karet nezmění)
  function bestBy(choices, rate, run) {
    let best = 0, bestScore = -Infinity;
    choices.forEach((choice, i) => {
      const score = rate(choice) + run.random() * 0.5;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    return best;
  }

  // Strategie, která dá přednost jedné kartě, kdykoli je v nabídce (měření hodnoty karty);
  // jinak vybírá podle základní strategie. cardKey: viz choiceKey.
  function preferCard(cardKey, basePolicy) {
    return (choices, run) => {
      const wanted = choices.findIndex(choice => choiceKey(choice) === cardKey);
      return wanted >= 0 ? wanted : UPGRADE_POLICIES[basePolicy](choices, run);
    };
  }

  // jednoznačné jméno karty: „weaponUp:vajgly", „weaponPerk:vajgly:odraz", „passive:kebab", „newWeapon:list"
  function choiceKey(choice) {
    return [choice.type, choice.id, choice.perkId].filter(Boolean).join(':');
  }

  // ---------- Náhoda se semínkem ----------
  // Stejné semínko = stejný průběh hry (při pevném kroku), takže jde porovnat hru před změnou a po ní.
  function seededRandom(seed) {
    let state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Co hráč vidí ----------
  // nejbližší viditelní nepřátelé jako prosté záznamy pro předpověď
  function visibleThreats(game, view) {
    const player = game.player;
    const threats = [];
    game.enemies.children.iterate(enemy => {
      if (!enemy || !enemy.active || !isVisible(enemy, player, view)) return;
      threats.push({
        x: enemy.x, y: enemy.y, isBoss: !!enemy.isBoss, isWall: !!enemy.ringWall,
        // kolik životů vezme dotek (dotek bosse bere jen díl jeho síly)
        dmg: enemy.isBoss ? enemy.dmg * PS.BALANCE.bossContactDmgMult : enemy.dmg,
        // na jakou vzdálenost středů (vodorovně a svisle) se těla dotknou
        touchX: enemy.body.halfWidth + player.body.halfWidth,
        touchY: enemy.body.halfHeight + player.body.halfHeight,
        speed: enemy.speed * speedShare(game, enemy),
        distSq: (enemy.x - player.x) ** 2 + (enemy.y - player.y) ** 2,
      });
    });
    threats.sort((a, b) => a.distSq - b.distSq);
    const nearest = threats.slice(0, MAX_THREATS);
    // Boss nesmí vypadnout, ani když je přes celý ring a blíž je šedesát nepřátel ze zdi:
    // hráč se podle něj v souboji řídí.
    const boss = threats.find(threat => threat.isBoss);
    if (boss && !nearest.includes(boss)) nearest[nearest.length - 1] = boss;
    return nearest;
  }

  function visibleProjectiles(game, view) {
    const shots = [];
    game.enemyProjectiles.children.iterate(shot => {
      if (!shot || !shot.active || !isVisible(shot, game.player, view)) return;
      shots.push({ x: shot.x, y: shot.y, vx: shot.body.velocity.x, vy: shot.body.velocity.y, dmg: shot.dmg });
    });
    return shots;
  }

  // ---------- Rozhodnutí o směru ----------
  // Pro každý směr předpoví pár okamžiků dopředu, co by hráče stálo životy a co by získal,
  // a vybere nejlepší. Vrací jednotkový směr { x, y }, nebo null = stát.
  function chooseDirection(run) {
    const game = run.game, profile = run.profile;
    const view = visibleArea(game);
    // situace = všechno, podle čeho se směry hodnotí; pro všechny směry stejná
    const situation = {
      game, profile,
      threats: visibleThreats(game, view),
      shots: visibleProjectiles(game, view),
      pickups: nearbyPickups(game, view),
      weapons: weaponReaches(game),
      speed: playerSpeed(game),
      fear: 2 - game.hp / game.stats.maxHp, // čím míň životů, tím opatrněji (1–2)
      swing: incomingSwing(game, run.pendingSwing),
    };
    situation.orbit = orbitCenter(situation);
    if (run.options.trace && situation.orbit && game.bossFight) traceFight(run, situation);
    const directionCount = run.usesJoystick ? JOYSTICK_DIRECTIONS : KEY_DIRECTIONS;
    let best = null, bestScore = scoreDirection(situation, null, run.lastDirection);
    for (let i = 0; i < directionCount; i++) {
      const angle = i / directionCount * Math.PI * 2;
      const direction = { x: Math.cos(angle), y: Math.sin(angle) };
      const score = scoreDirection(situation, direction, run.lastDirection);
      if (score < bestScore) { bestScore = score; best = direction; }
    }
    return best && run.usesJoystick ? addAimError(best, profile.aimErrorRad, run.random) : best;
  }

  // Ladicí stopa souboje (jen s options.trace): čas, vzdálenost od bosse, cílový odstup,
  // úhel hráče vůči bossovi ve stupních, životy.
  function traceFight(run, situation) {
    const { game, orbit } = situation;
    const player = game.player;
    run.record.fightTrace = run.record.fightTrace || [];
    run.record.fightTrace.push([
      Math.round(game.gameTime / 100) / 10,
      Math.round(Math.hypot(orbit.x - player.x, orbit.y - player.y)),
      Math.round(orbit.radius),
      Math.round(Phaser.Math.RadToDeg(Math.atan2(player.y - orbit.y, player.x - orbit.x))),
      Math.round(game.hp),
    ]);
  }

  function addAimError(direction, errorRad, random) {
    const angle = Math.atan2(direction.y, direction.x) + (random() + random() - 1) * errorRad;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  }

  // Skóre směru, nižší = lepší: nebezpečí + odchylka od dostřelu − zisk − lpění na dosavadním
  // směru. Povaha hráče váží jen nebezpečí (opatrnost, strach) a zisk (chamtivost); odchylka od
  // dostřelu a lpění na směru jsou pro všechny úrovně šikovnosti stejné.
  function scoreDirection(situation, direction, lastDirection) {
    const { game, profile } = situation;
    const { danger, x, y } = predictDanger(situation, direction);
    const gain = pickupGain(situation.pickups, game.player, x, y) + engageGain(situation, x, y)
      + orbitGain(situation, direction, lastDirection);
    const keepsCourse = direction && lastDirection
      ? (direction.x * lastDirection.x + direction.y * lastDirection.y) * WEIGHT.inertia : 0;
    return danger * profile.caution * situation.fear + rangeError(situation, x, y) - gain * profile.greed - keepsCourse;
  }

  // Předpoví cestu daným směrem krok po kroku a sečte, co na ní hrozí. Vrací nebezpečí
  // a polohu { x, y }, kde hráč na konci předpovědi bude.
  function predictDanger(situation, direction) {
    const { game, profile } = situation;
    const steps = Math.round(profile.lookaheadSec / LOOKAHEAD_STEP_SEC);
    const immortal = game.gameTime < game.immortalUntil;
    const enemies = situation.threats.map(threat => ({ ...threat })); // kopie — předpověď jimi hýbe
    let x = game.player.x, y = game.player.y, danger = 0;

    for (let step = 1; step <= steps; step++) {
      const afterSec = step * LOOKAHEAD_STEP_SEC;
      if (direction) {
        x += direction.x * situation.speed * LOOKAHEAD_STEP_SEC;
        y += direction.y * situation.speed * LOOKAHEAD_STEP_SEC;
        ({ x, y } = keepInsideArena(game, x, y));
      }
      if (immortal) continue;
      moveEnemiesToward(enemies, x, y);
      danger += (crowdDanger(enemies, x, y) + projectileDanger(situation.shots, x, y, afterSec)) * soonnessWeight(afterSec);
    }
    if (!immortal && situation.swing && insideSwing(situation.swing, x, y)) danger += situation.swing.dmg * WEIGHT.hit;
    danger += wallPressure(game, x, y) + crowdAhead(situation, direction);
    return { danger, x, y };
  }

  // Váha hrozby, která přijde za `afterSec`: co hrozí dřív, váží víc (za SOON_SEC polovinu).
  // Násobí se délkou kroku předpovědi, aby součet přes kroky nezávisel na tom, jak jemně se
  // předpovídá.
  function soonnessWeight(afterSec) {
    return SOON_SEC / (SOON_SEC + afterSec) * (2 * LOOKAHEAD_STEP_SEC / SOON_SEC);
  }

  // Nepřátelé udělají krok k poloze hráče (zeď ringu a omráčení nebo zmrazení nepřátelé stojí).
  function moveEnemiesToward(enemies, x, y) {
    for (const enemy of enemies) {
      if (enemy.speed <= 0) continue;
      const dx = x - enemy.x, dy = y - enemy.y;
      const distance = Math.hypot(dx, dy) || 1;
      const move = Math.min(enemy.speed * LOOKAHEAD_STEP_SEC, distance);
      enemy.x += dx / distance * move;
      enemy.y += dy / distance * move;
    }
  }

  // Cena doteků a těsných odstupů od nepřátel pro hráče v dané poloze.
  function crowdDanger(enemies, x, y) {
    let danger = 0;
    for (const enemy of enemies) {
      // mezera mezi těly (obdélníky); záporná = těla se překrývají
      const gap = Math.max(Math.abs(x - enemy.x) - enemy.touchX, Math.abs(y - enemy.y) - enemy.touchY);
      const margin = enemy.isBoss ? BOSS_SAFE_MARGIN : SAFE_MARGIN;
      if (gap < 0) danger += enemy.dmg * WEIGHT.hit;
      else if (gap < margin) danger += enemy.dmg * WEIGHT.near * ((margin - gap) / margin) ** 2;
    }
    return danger;
  }

  // Kolik nepřátel čeká ve směru cesty — hráč míří tam, kde je volno.
  function crowdAhead(situation, direction) {
    if (!direction) return 0;
    const player = situation.game.player;
    let crowd = 0;
    for (const threat of situation.threats) {
      if (threat.isWall) continue;
      const dx = threat.x - player.x, dy = threat.y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance > OPEN_SPACE_RANGE || distance < 1) continue;
      const ahead = (dx * direction.x + dy * direction.y) / distance; // 1 = přímo v cestě
      if (ahead > OPEN_SPACE_COS) crowd += (1 - distance / OPEN_SPACE_RANGE) * ahead;
    }
    return crowd * WEIGHT.crowdAhead;
  }

  function projectileDanger(shots, x, y, afterSec) {
    let danger = 0;
    for (const shot of shots) {
      const dx = Math.abs(shot.x + shot.vx * afterSec - x), dy = Math.abs(shot.y + shot.vy * afterSec - y);
      if (dx < PROJECTILE_TOUCH.x && dy < PROJECTILE_TOUCH.y) danger += shot.dmg * WEIGHT.hit;
    }
    return danger;
  }

  function insideSwing(swing, x, y) {
    const dx = x - swing.boss.x, dy = y - swing.boss.y;
    return Math.hypot(dx, dy) < swing.range
      && Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - swing.dir)) <= swing.half;
  }

  // Kolem čeho hráč krouží: kolem bosse (střely míří tam, kde stál, takže pohybu do strany
  // se vyhnou samy), jinak kolem středu nejbližšího davu (drží ho pohromadě a v dosahu útoků).
  // Vrací { x, y, radius, weight } — střed, odstup, na kterém se hráč drží (dostřel
  // nejsilnějšího útoku), a váhu kroužení; null, když není kolem čeho kroužit.
  function orbitCenter(situation) {
    const boss = situation.game.bossFight && situation.game.bossFight.boss;
    const strongest = situation.weapons.reduce((best, weapon) => (weapon.power > best.power ? weapon : best));
    const radius = strongest.reach * RANGE_USED;
    if (boss && boss.active) {
      const bossThreat = situation.threats.find(threat => threat.isBoss);
      // na dostřel, ale ne blíž, než je bezpečné stát vedle těla bosse
      const keepOff = bossThreat ? Math.max(bossThreat.touchX, bossThreat.touchY) + BOSS_SAFE_MARGIN : 0;
      return { x: boss.x, y: boss.y, weight: WEIGHT.orbitBoss, radius: Math.max(radius, keepOff) };
    }
    const crowd = situation.threats
      .filter(threat => !threat.isWall && threat.distSq < ORBIT_CROWD_RANGE ** 2)
      .slice(0, ORBIT_CROWD_SIZE);
    if (crowd.length < ORBIT_CROWD_MIN) return null;
    return {
      x: crowd.reduce((sum, threat) => sum + threat.x, 0) / crowd.length,
      y: crowd.reduce((sum, threat) => sum + threat.y, 0) / crowd.length,
      weight: WEIGHT.orbitCrowd, radius,
    };
  }

  // Cena za to, že hráč skončí jinde než na dostřel od středu kroužení.
  function rangeError(situation, x, y) {
    const orbit = situation.orbit;
    if (!orbit) return 0;
    return Math.abs(Math.hypot(orbit.x - x, orbit.y - y) - orbit.radius) * WEIGHT.range;
  }

  // Zisk za pohyb do strany kolem středu kroužení; smysl otáčení hráč drží.
  function orbitGain(situation, direction, lastDirection) {
    const orbit = situation.orbit;
    if (!orbit || !direction) return 0;
    const player = situation.game.player;
    const dx = orbit.x - player.x, dy = orbit.y - player.y;
    const distance = Math.hypot(dx, dy) || 1;
    const sideways = (dx * direction.y - dy * direction.x) / distance; // ±1 = přesně do strany
    const lastSideways = lastDirection ? dx * lastDirection.y - dy * lastDirection.x : 0;
    return orbit.weight * (lastSideways ? sideways * Math.sign(lastSideways) : Math.abs(sideways));
  }

  // v souboji s bossem hráč zdí ringu neprojde; předpověď ho drží uvnitř
  function keepInsideArena(game, x, y) {
    const arena = game.bossFight;
    if (!arena) return { x, y };
    const dx = x - arena.cx, dy = y - arena.cy;
    const distance = Math.hypot(dx, dy) || 1;
    const limit = arena.r - WALL_KEEP_OFF;
    if (distance <= limit) return { x, y };
    return { x: arena.cx + dx / distance * limit, y: arena.cy + dy / distance * limit };
  }

  // čím blíž zdi ringu, tím hůř (o zeď se hráč zraní a nemá kam uhnout)
  function wallPressure(game, x, y) {
    const arena = game.bossFight;
    if (!arena) return 0;
    const fromWall = arena.r - Math.hypot(x - arena.cx, y - arena.cy);
    return fromWall < WALL_PRESSURE_RANGE ? WEIGHT.wall * (1 - fromWall / WALL_PRESSURE_RANGE) : 0;
  }

  // ---------- Sbírání ----------
  function nearbyPickups(game, view) {
    const player = game.player;
    const gems = [];
    game.gems.children.iterate(gem => {
      if (!gem || !gem.active || !isVisible(gem, player, view)) return;
      gems.push({ x: gem.x, y: gem.y, value: gem.value, distSq: (gem.x - player.x) ** 2 + (gem.y - player.y) ** 2 });
    });
    gems.sort((a, b) => a.distSq - b.distSq);
    const pickups = gems.slice(0, GEMS_CONSIDERED).map(gem => ({ x: gem.x, y: gem.y, worth: gem.value * WEIGHT.gem }));
    const isHurt = game.hp < game.stats.maxHp / 2;
    game.powerups.children.iterate(powerup => {
      if (powerup && powerup.active && isVisible(powerup, player, view)) {
        pickups.push({ x: powerup.x, y: powerup.y, worth: WEIGHT.powerup * (isHurt ? WEIGHT.rescue : 1) });
      }
    });
    // k Rundě vede šipka, i když je mimo obraz; během souboje s bossem je za ringem
    if (game.runda && !game.bossFight) pickups.push({ x: game.runda.x, y: game.runda.y, worth: WEIGHT.runda, isFar: true });
    return pickups;
  }

  // zisk = o kolik se hráč k věci přiblíží, vážený její cenou; blízké věci táhnou víc
  function pickupGain(pickups, player, x, y) {
    let gain = 0;
    for (const pickup of pickups) {
      const before = Math.hypot(pickup.x - player.x, pickup.y - player.y);
      const after = Math.hypot(pickup.x - x, pickup.y - y);
      const pull = pickup.isFar ? 1 : 1 / (1 + before / PICKUP_PULL_RANGE);
      gain += pickup.worth * pull * (before - after) / PICKUP_FULL_GAIN_DISTANCE;
    }
    return gain;
  }

  // ---------- Držení nepřátel v dosahu útoků ----------
  // Dosah a síla každého útoku — všechno jen odhad, ne přepis výpočtů hry. Žádný útok nezávisí
  // na natočení hráče; stačí mít nepřátele na dosah.
  // Síla (jeden zásah za dobu nabití) nepočítá opakované zásahy zón a oběžnic ani výbuch a střepy
  // lahváče, takže tyhle útoky podhodnocuje; podle síly se vybírá útok, na jehož dostřel se hráč
  // drží. Dosah bere u všech útoků stejnou rezervu na tělo nepřítele a plochu násobí celou.
  function weaponReaches(game) {
    return game.weapons.map(weapon => {
      const attack = weapon.def;
      const period = attack.cd || attack.tick || attack.rehit || 1;
      return {
        reach: REACH[attack.archetype](attack) * game.stats.areaMult + PS.BALANCE.enemyHitPad.radius,
        power: weapon.dmg() / period,
      };
    });
  }

  // podíl síly útoků, která by z dané polohy zasáhla (0–1), krát váha
  function engageGain(situation, x, y) {
    const targets = situation.threats.filter(threat => !threat.isWall);
    if (!targets.length) return 0;
    const wanted = Math.min(ENGAGE_FULL_COUNT, targets.length); // na víc cílů, než kolik jich je, se nečeká
    let reached = 0, total = 0;
    for (const weapon of situation.weapons) {
      let inReach = 0;
      for (const target of targets) {
        if (Math.hypot(target.x - x, target.y - y) > weapon.reach) continue;
        if (++inReach >= wanted) break;
      }
      reached += weapon.power * inReach / wanted;
      total += weapon.power;
    }
    const weight = WEIGHT.engage * (situation.game.bossFight ? WEIGHT.bossEngage : 1);
    return total > 0 ? weight * reached / total : 0;
  }

  // ---------- Zadání směru hře ----------
  // Joystick dává libovolný směr, klávesy osm směrů — stejně jako u člověka.
  const KEY_CODES = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
  const DIAGONAL_THRESHOLD = 0.38; // menší složka směru se na klávesách nepočítá

  function applyDirection(run, direction) {
    const game = run.game;
    if (run.usesJoystick) {
      PS.Touch.active = !!direction;
      PS.Touch.vec.x = direction ? direction.x : 0;
      PS.Touch.vec.y = direction ? direction.y : 0;
      return;
    }
    Object.values(KEY_CODES).forEach(code => game.pressedKeys.delete(code));
    if (!direction) return;
    if (direction.x > DIAGONAL_THRESHOLD) game.pressedKeys.add(KEY_CODES.right);
    if (direction.x < -DIAGONAL_THRESHOLD) game.pressedKeys.add(KEY_CODES.left);
    if (direction.y > DIAGONAL_THRESHOLD) game.pressedKeys.add(KEY_CODES.down);
    if (direction.y < -DIAGONAL_THRESHOLD) game.pressedKeys.add(KEY_CODES.up);
  }

  // ---------- Záznam průběhu hry ----------
  let current = null;              // hra, která se právě hraje nebo se hrála naposledy
  let scenesWatched = false;       // scény už jsou obalené (watchScenes)
  let onHumanBatch = null;         // komu se předává zápis hry člověka (recordHumanGames)

  // Stav jedné zaznamenávané hry. Automatický hráč si k němu přidává vlastní (viz start).
  function newRun(options) {
    return {
      options,
      game: null,          // scéna hry; null, dokud se hra staví
      pendingSwing: null,  // ohlášený švih bosse (kde a kdy dopadne)
      fight: null,         // rozehraný souboj s bossem (položka record.bossFights)
      recentHits: [],      // poslední zásahy hráče, kvůli příčině smrti
      nextHpSampleAt: 0,
      trace: null,         // podrobná stopa hry (trace.js); jen u hry člověka
      nextBatchAt: 0,      // kdy se zápis hry člověka příště předá
      record: { ...options, damageTaken: {}, bossFights: [], picks: [], powerups: [], rundas: [], hp: [], finished: false },
    };
  }

  // Stopa je pomůcka navíc: její chyba nesmí shodit hru ani připravit o záznam. Jen se v něm
  // přizná (traceError) a stopa tím končí.
  function guardTrace(run, action) {
    if (run.record.traceError) return;
    try {
      action();
    } catch (err) {
      run.record.traceError = err instanceof Error ? err.stack : String(err);
    }
  }

  // zapíše do stopy, pokud ji hra má (automatický hráč ji nevede)
  function writeTrace(run, write) {
    if (run.trace) guardTrace(run, () => write(run.trace));
  }

  // hra, do jejíhož záznamu se právě zapisuje; null mezi hrami
  const recordingRun = () => (current && !current.record.finished ? current : null);

  // Obalí metody scén, aby bylo vidět, kdo hráče zranil, jak dopadly souboje s bossy, které
  // karty si hráč vybral a co sebral. Stačí jednou za stránku: scény Phaseru jsou mezi hrami tytéž objekty,
  // takže obal platí i pro další hru; zapisuje se vždy do záznamu hry, která právě běží.
  function watchScenes(game) {
    if (scenesWatched) return;
    scenesWatched = true;
    let hitSource = null; // kdo právě hráče zasahuje (jen po dobu volání)

    const wrap = (scene, name, around) => {
      const original = scene[name].bind(scene);
      scene[name] = (...args) => around(original, ...args);
    };
    wrap(game, 'touchEnemy', (touchEnemy, enemy) => {
      hitSource = enemy.isBoss ? 'bossContact' : enemy.ringWall ? 'ringWall' : 'crowd';
      touchEnemy(enemy);
      hitSource = null;
    });
    wrap(game, 'bossHypnosis', (bossHypnosis, boss) => {
      hitSource = 'bossAttack';
      bossHypnosis(boss);
      hitSource = null;
    });
    wrap(game, 'bossSwing', (bossSwing, boss) => {
      const run = recordingRun(), attack = game.bossAttackDef('meleeswing');
      if (run) {
        run.pendingSwing = {
          boss, range: attack.swingRange, half: Phaser.Math.DegToRad(attack.swingAngle / 2),
          dir: Phaser.Math.Angle.Between(boss.x, boss.y, game.player.x, game.player.y),
          dmg: boss.dmg * attack.dmgMult, landsAt: game.gameTime + attack.windupMs,
        };
      }
      bossSwing(boss);
    });
    wrap(game, 'hitPlayer', (hitPlayer, dmg) => {
      // záznam se bere před zásahem: smrtelný zásah ho uzavře dřív, než se sem hra vrátí
      const run = recordingRun(), hpBefore = game.hp;
      hitPlayer(dmg);
      const lost = hpBefore - game.hp;
      if (!run || lost <= 0) return;
      // zuby a švih volají hitPlayer přímo; mimo dotek jde v souboji o útok bosse
      const source = hitSource || (game.bossFight ? 'bossAttack' : 'other');
      run.record.damageTaken[source] = (run.record.damageTaken[source] || 0) + lost;
      run.recentHits.push({ at: Math.round(game.gameTime), source, lost: Math.round(lost) });
      if (run.recentHits.length > RECENT_HITS_KEPT) run.recentHits.shift();
      if (run.fight) run.fight.hpLost += lost;
      writeTrace(run, trace => trace.add('hit', { source, lost: Math.round(lost * 100) / 100 }));
    });
    wrap(game, 'startBossFight', (startBossFight, cx, cy) => {
      startBossFight(cx, cy);
      const run = recordingRun();
      if (!run) return;
      run.fight = {
        number: run.record.bossFights.length + 1, startedAt: Math.round(game.gameTime),
        survivalTime: Math.round(game.survivalTime), hpAtStart: Math.round(game.hp), level: game.level,
        hpLost: 0, won: false,
      };
      run.record.bossFights.push(run.fight);
    });
    wrap(game, 'endBossFight', (endBossFight) => {
      const run = recordingRun(), arena = game.bossFight;
      if (run && run.fight) {
        Object.assign(run.fight, {
          won: true, durationSec: (game.gameTime - run.fight.startedAt) / 1000,
          ringRadiusAtEnd: Math.round(arena.r),
          boss: arena.boss ? arena.boss.bossName : null,
        });
        run.fight = null;
      }
      endBossFight();
    });
    wrap(game, 'gameOver', (gameOver) => {
      const run = recordingRun();
      if (run) finishRecord(run, !run.record.conceded);
      gameOver();
      // Hra člověka se předává až po doběhnutí kódu hry, který právě běží: smrtelný zásah se do
      // záznamu připíše teprve po návratu z gameOver (viz roundTotals).
      if (run && onHumanBatch) window.queueMicrotask(() => handOver(run, roundTotals(run.record)));
    });
    wrap(game, 'collectPowerup', (collectPowerup, powerup) => {
      const run = recordingRun(), isNew = powerup.active; // už sebraný klíček hra přeskočí
      collectPowerup(powerup);
      if (!run || !isNew) return;
      run.record.powerups.push({ atSec: Math.round(game.gameTime / 1000), id: powerup.def.id });
      writeTrace(run, trace => trace.add('powerup', { id: powerup.def.id }));
    });
    // Runda dává klíčky a vylepšení bez nabídky karet, v picks tedy nejsou.
    wrap(game, 'applyRundaRewards', (applyRundaRewards, rewards) => {
      applyRundaRewards(rewards);
      const run = recordingRun();
      if (!run) return;
      const got = rewards.map(reward => (reward.kind === 'key' ? `key:${reward.def.id}` : choiceKey(reward.choice)));
      run.record.rundas.push({ atSec: Math.round(game.gameTime / 1000), rewards: got });
      writeTrace(run, trace => { trace.add('runda', { rewards: got }); trace.addBuild(); });
    });
    // vzdaná hra končí stejnou cestou jako smrt (HUDScene.concede volá gameOver)
    wrap(game.scene.get('HUD'), 'concede', (concede) => {
      const run = recordingRun();
      if (run) run.record.conceded = true;
      concede();
    });
    const levelUp = game.scene.get('LevelUp');
    wrap(levelUp, 'pick', (pick, index) => {
      const run = recordingRun(), offered = levelUp.choices, level = game.level;
      const levelUpsBefore = game.pendingLevelUps;
      pick(index);
      // volbu mimo nabídku a druhou volbu v jednom snímku hra odmítne — ty se nezapisují
      if (!run || game.pendingLevelUps >= levelUpsBefore) return;
      const choice = { picked: choiceKey(offered[index]), offered: offered.map(choiceKey) };
      run.record.picks.push({ level, atSec: Math.round(game.gameTime / 1000), ...choice });
      writeTrace(run, trace => { trace.add('pick', choice); trace.addBuild(); });
    });
  }

  // Uzavře záznam ve stavu, v jakém hra právě je — jen jednou, další volání nic nezmění.
  // died: hra skončila smrtí hráče (jinak vzdáním, patem, nebo ji běh utnul).
  // Součty zranění nechává být: smrtelný zásah se připíše až potom (viz roundTotals).
  function finishRecord(run, died) {
    if (run.record.finished) return;
    fillEndState(run, run.record, died);
    run.record.finished = true;
  }

  // Záznam hry, která běží dál, v podobě, jako by právě teď skončila — kdyby se hra nedohrála
  // (zavřené okno, pád prohlížeče).
  function unfinishedRecord(run) {
    const record = window.structuredClone(run.record);
    fillEndState(run, record, false);
    return roundTotals(record);
  }

  // Doplní do záznamu stav, ve kterém hra právě je. Záznam je buď ten z `run`, nebo jeho kopie;
  // rozehraný souboj je v něm vždycky poslední.
  function fillEndState(run, record, died) {
    const game = run.game, fight = run.fight ? record.bossFights.at(-1) : null;
    if (fight) {
      Object.assign(fight, {
        durationSec: (game.gameTime - fight.startedAt) / 1000,
        ringRadiusAtEnd: Math.round(game.bossFight.r),
        boss: game.bossFight.boss ? game.bossFight.boss.bossName : null,
        bossHpLeft: game.bossFight.boss ? Math.round(game.bossFight.boss.hp / game.bossFight.boss.maxHp * 100) / 100 : 1,
      });
    }
    Object.assign(record, {
      survivalSec: Math.round(game.survivalTime * 10) / 10,
      gameSec: Math.round(game.gameTime / 100) / 10,
      level: game.level, kills: game.kills,
      diedInBossFight: died && fight ? fight.number : 0,
      lastHits: run.recentHits,
      weapons: game.weapons.map(weapon => ({
        id: weapon.id, level: weapon.level, perks: { ...weapon.perkLevels },
        damage: Math.round((game.weaponStats[weapon.id] || { damage: 0 }).damage),
        kills: (game.weaponStats[weapon.id] || { kills: 0 }).kills,
      })),
      passives: { ...game.passiveLevels },
    });
  }

  // ---------- Jeden krok hráče ----------
  // Volá se před každým krokem hry (i když je hra pozastavená překryvem).
  function tick(run, deltaMs) {
    const scenes = run.game.scene;
    if (scenes.isActive('LevelUp')) { pickUpgrade(run, scenes.get('LevelUp')); return; }
    if (scenes.isActive('Runda')) {
      const runda = scenes.get('Runda');
      if (runda.canClose) runda.close();
      return;
    }
    if (!scenes.isActive('Game') || run.game.isGameOver) return;
    if (run.fight && run.game.gameTime - run.fight.startedAt > STALEMATE_MS) {
      run.record.stalemate = true; // hru nemá smysl hrát dál, záznam se uzavře bez smrti
      finishRecord(run, false);
      return;
    }

    run.sinceDecisionMs += deltaMs;
    if (run.sinceDecisionMs >= run.profile.reactionMs) {
      run.sinceDecisionMs = 0;
      // zaspané rozhodnutí = hráč jede dál starým směrem
      if (run.random() >= run.profile.lapse) run.lastDirection = chooseDirection(run);
    }
    // Směr se zadává každý krok znovu, jako když člověk drží klávesu: hra po návratu z nabídky
    // karet nebo z Rundy vstup smaže a držená klávesa se jí hned ozve znovu.
    applyDirection(run, run.lastDirection);
    sampleHp(run);
  }

  // Vybere kartu z otevřené nabídky. Při víc level-upech naráz ukáže hra po výběru ve stejném
  // překryvu další nabídku — vyřízená nabídka se proto pozná podle svého pole karet, ne podle
  // překryvu (ten se navíc zavírá až v dalším kroku hry).
  function pickUpgrade(run, levelUp) {
    const choices = levelUp.choices;
    if (!choices || !choices.length || choices === run.answeredChoices) return;
    run.answeredChoices = choices;
    levelUp.pick(run.policy(choices, run)); // volbu do záznamu zapíše obal z watchScenes
  }

  function sampleHp(run) {
    const game = run.game;
    if (game.gameTime < run.nextHpSampleAt) return;
    run.nextHpSampleAt = game.gameTime + HP_SAMPLE_MS;
    run.record.hp.push([Math.round(game.gameTime / 1000), Math.round(game.hp), Math.round(game.stats.maxHp), game.enemies.countActive(true)]);
  }

  // ---------- Veřejné rozhraní ----------
  // Překlep v zadání by jinak tiše hrál za prvního hrdinu a bez přednostní karty, nebo spadl
  // až uprostřed hry.
  function checkOptions(options) {
    if (!PS.HEROES.some(hero => hero.id === options.heroId)) throw new Error(`Neznámý hrdina: ${options.heroId}`);
    if (!SKILLS[options.skill]) throw new Error(`Neznámá šikovnost hráče: ${options.skill}`);
    if (!UPGRADE_POLICIES[options.policy]) throw new Error(`Neznámá strategie karet: ${options.policy}`);
    if (options.preferCard && !isKnownCard(options.preferCard)) throw new Error(`Neznámá karta: ${options.preferCard}`);
    if (!Number.isFinite(options.seed)) throw new Error(`Semínko musí být číslo, ne ${options.seed}.`);
  }

  // existuje ve hře karta s tímhle jménem? (zápis jména: viz choiceKey)
  function isKnownCard(cardKey) {
    const [type, id, perkId] = cardKey.split(':');
    if (type === 'passive') return PS.UPGRADES.some(upgrade => upgrade.id === id);
    if (type === 'weaponPerk') return (PS.WEAPON_PERKS[id] || []).some(perk => perk.id === perkId);
    return (type === 'weaponUp' || type === 'newWeapon') && !!PS.ATTACKS[id];
  }

  // Zrychlený běh nesmí nic nechat na skutečném čase, jinak stejné zadání nedá stejnou hru:
  // smyčka Phaseru se zastaví hned (kroky pak dělá jen runFast, pevnou délkou) a Date.now
  // ukazuje hodiny zrychleného běhu — Phaser podle něj posouvá tweeny a na konci tweenu
  // stojí zásah lahváče. Stránka slouží jedné hře, vracet se to nemusí.
  function useFastClock(phaserGame, run) {
    phaserGame.loop.stop();
    Date.now = () => run.fastClockMs;
  }

  /**
   * Spustí hru za daného hrdinu a pustí do ní automatického hráče. Náhodu hry i hráče řídí
   * semínko; bez `realtime` běží hra jen kroky z runFast na vlastních hodinách, takže stejné
   * zadání dá stejnou hru.
   * options: { heroId, skill, policy, preferCard, joystick, seed, trace, realtime }
   */
  function start(options) {
    checkOptions(options);
    const phaserGame = window.__psGame;
    const run = current = {
      ...newRun(options),
      profile: SKILLS[options.skill],
      policy: options.preferCard ? preferCard(options.preferCard, options.policy) : UPGRADE_POLICIES[options.policy],
      usesJoystick: !!options.joystick,
      random: seededRandom((options.seed + 1) * BOT_SEED_FACTOR), // vlastní náhoda hráče, mimo náhodu hry
      fastClockMs: FAST_CLOCK_START_MS, // hodiny zrychleného běhu
      sinceDecisionMs: 0,               // jak dlouho hráč jede bez nového rozhodnutí
      lastDirection: null,              // naposledy zvolený směr { x, y }; null = stát
      answeredChoices: null,            // nabídka karet, ze které už vybral
    };
    Math.random = seededRandom(options.seed); // náhoda hry
    if (!options.realtime) useFastClock(phaserGame, run);
    PS.Audio.setMuted(true);
    PS.Music.start = () => {}; // hudbu není komu pouštět
    phaserGame.scene.getScenes(true).forEach(scene => phaserGame.scene.stop(scene.scene.key));
    phaserGame.scene.start('Game', { heroId: options.heroId });
    phaserGame.events.on(Phaser.Core.Events.PRE_STEP, (_time, delta) => {
      if (current !== run) return;
      if (!run.game) {
        if (!phaserGame.scene.isActive('HUD')) return; // hra se teprve staví
        run.game = phaserGame.scene.getScene('Game');
        watchScenes(run.game);
      }
      tick(run, delta);
    });
  }

  /**
   * Zkušební okno: hraje člověk a tenhle skript jen zapisuje průběh každé hry, kterou člověk
   * rozehraje — stejný záznam jako u automatu, šikovnost a strategie 'human'. Hru nespouští ani
   * neřídí a náhodu, hodiny a zvuk nechává být. Zápis předává `onBatch` po částech: hned na začátku
   * hry, pak každých HUMAN_BATCH_MS herního času a naposledy, jak hra skončí (dohraná i vzdaná).
   * Část je { entries, record, isFinished } — nové záznamy stopy (trace.js) a celý dosavadní
   * záznam hry. Hru, která už běží, nezapisuje a vrátí o tom true: chyběl by jí začátek a mohla
   * začít ještě bez úpravy dat (po novém načtení stránky se zapisování vrací s malým zpožděním).
   */
  function recordHumanGames(onBatch) {
    const phaserGame = window.__psGame;
    const isInGame = () => phaserGame.scene.isActive('HUD');
    onHumanBatch = onBatch;
    let skipsRunningGame = isInGame();
    phaserGame.events.on(Phaser.Core.Events.PRE_STEP, () => {
      if (!isInGame()) { // menu, konec hry
        skipsRunningGame = false;
        return;
      }
      const game = phaserGame.scene.getScene('Game');
      // hra rozehraná před zapnutím zapisování, nebo dohraná hra, které se HUD teprve zavírá
      if (skipsRunningGame || game.isGameOver) return;
      if (!recordingRun()) {
        current = newRun({
          heroId: game.hero.id, skill: HUMAN, policy: HUMAN, joystick: false, mobile: !!PS.isTouch,
          seed: null, realtime: true,
          trace: false, // ladicí stopa soubojů automatu (traceFight); podrobná stopa hry je run.trace
        });
        current.game = game;
        watchScenes(game);
        guardTrace(current, () => { current.trace = PSTrace.create(game); });
      }
      sampleHp(current);
      if (PS.Touch && PS.Touch.active) current.record.joystick = true; // i na dotykovém displeji jde hrát klávesami
      writeTrace(current, trace => trace.recordStep(current.pendingSwing));
      if (game.gameTime >= current.nextBatchAt) {
        current.nextBatchAt = game.gameTime + HUMAN_BATCH_MS;
        handOver(current, unfinishedRecord(current));
      }
    });
    return skipsRunningGame;
  }

  // Předá zápis hry člověka: co přibylo ve stopě a záznam hry (dokončený, nebo dosavadní).
  function handOver(run, record) {
    onHumanBatch({ entries: run.trace ? run.trace.takeEntries() : [], record, isFinished: record.finished });
  }

  /**
   * Zrychlený běh: odehraje nejvýš `maxSteps` pevných kroků hry bez kreslení. Vrací true,
   * když hra skončila.
   */
  function runFast(maxSteps) {
    const phaserGame = window.__psGame;
    for (let i = 0; i < maxSteps && !current.record.finished; i++) {
      current.fastClockMs += FAST_STEP_MS;
      phaserGame.headlessStep(current.fastClockMs, FAST_STEP_MS);
      phaserGame.loop.frame++; // hra podle čísla snímku hlídá jednu volbu karty na snímek
      // Kamera se ve Phaseru posouvá za hrdinou až při kreslení, které zrychlený běh přeskakuje.
      // Bez toho by hra viděla pořád výřez kolem startu — podle něj ničí nepřátele klíč-čistka.
      if (current.game) current.game.cameras.main.preRender();
    }
    return current.record.finished;
  }

  /** Kolik sekund hry uběhlo; 0, dokud se hra teprve staví. */
  function gameSec() {
    return current.game ? current.game.gameTime / 1000 : 0;
  }

  /**
   * Vrátí hotový záznam hry (volá se jednou, na konci). Hru, která ještě běží (běh ji utnul),
   * nejdřív uzavře jako neumřelou.
   */
  function takeRecord() {
    finishRecord(current, false);
    return roundTotals(current.record);
  }

  // Součty zranění se zaokrouhlují až při vydání záznamu: smrtelný zásah se připisuje po jeho
  // uzavření (hitPlayer nejdřív ukončí hru a teprve pak se vrátí k zápisu zásahu).
  function roundTotals(record) {
    Object.keys(record.damageTaken).forEach(source => { record.damageTaken[source] = Math.round(record.damageTaken[source]); });
    record.bossFights.forEach(fight => { fight.hpLost = Math.round(fight.hpLost); });
    return record;
  }

  return {
    start, recordHumanGames, runFast, gameSec, takeRecord,
    isFinished: () => !!current && current.record.finished,
    /** Běží na téhle stránce zapisování her člověka? (Po novém načtení stránky ne.) */
    isRecordingHumanGames: () => !!onHumanBatch,
  };
})();
