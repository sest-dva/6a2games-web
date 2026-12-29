// ============================================================
// Party Survivors — stopa hry (část běžící ve stránce hry)
// ------------------------------------------------------------
// Podrobný zápis hry, kterou hraje člověk: kam v kterou chvíli šel a co přitom kolem sebe viděl.
// Smyslem je umět každou situaci znovu sestavit a porovnat volbu automatického hráče (bot.js,
// chooseDirection) s volbou člověka. Co ve stopě není (čísla útoků, násobky), je v js/data.js té
// verze hry, kterou nese záznam hry (gameCommit), a v případné úpravě dat (patch).
//
// Stopa je řada záznamů; `type` říká, co záznam nese, `t` je herní čas v ms:
//   start       jednou na začátku: hrdina, dotykový displej, přiblížení kamery, viditelná oblast
//               (view = půlka šířky a výšky v bodech mapy) a velikost těla hráče (halfSize)
//   build       sestava hráče (útoky, perky, pasivky, statistiky) — na začátku a po každé změně
//   move        změnil se směr: to = [x, y], jak ho čte hra (0, 0 = stojí)
//   inputReset  hra po kartě, Rundě nebo pauze sama pustila klávesy. Zastavení hned potom není
//               rozhodnutí člověka: drženou klávesu hra znovu uvidí až s jejím opakováním.
//   situation   co je kolem hráče, každých SITUATION_EVERY_MS (popis polí u describeSituation)
//   enemyKind   vlastnosti nepřátel dané síly, jakmile se takový poprvé objeví na obrazovce
// a události, které hlásí bot.js:
//   pick        vybraná karta: picked, offered
//   powerup     klíček sebraný z mapy: id
//   runda       odměny z Rundy panclů: rewards
//   hit         zásah hráče: lost = ztracené životy, source = crowd (dav), ringWall (zeď ringu),
//               bossContact (dotek bosse), bossAttack (útok bosse), other
// Skript hru jen čte. Vkládá se před bot.js, který z něj bere i funkce pro vlastní rozhodování.
// ============================================================
/* global window, PS, Phaser */
window.PSTrace = (function () {
  'use strict';

  const SITUATION_EVERY_MS = 200; // člověk reaguje zhruba za 250 ms, hustší zápis by nic nepřidal
  const GEMS_KEPT = 40;           // tolik nejbližších gemů; pozdě ve hře jich leží stovky
  // co nepřítel právě dělá (poslední hodnota v seznamu enemies)
  const WALKS = 0, IS_RING_WALL = 1, IS_KNOCKED_BACK = 2;

  // ---------- Co hráč vidí a co mu hrozí (společné s automatickým hráčem) ----------
  // Výřez mapy kolem hrdiny, který je na obrazovce (na mobilu je kamera přiblížená).
  function visibleArea(game) {
    const camera = game.cameras.main;
    const hud = game.scene.get('HUD');
    const safe = hud && hud.safe;
    const width = (safe ? safe.width : game.scale.width) / camera.zoom;
    const height = (safe ? safe.bottom - safe.top : game.scale.height) / camera.zoom;
    return { halfWidth: width / 2, halfHeight: height / 2 };
  }

  function isVisible(item, player, view) {
    return Math.abs(item.x - player.x) <= view.halfWidth && Math.abs(item.y - player.y) <= view.halfHeight;
  }

  // Jakým dílem své rychlosti jde nepřítel za hráčem: 0 = nejde (zmrazený, omráčený, zeď ringu),
  // 1 = plnou rychlostí.
  function speedShare(game, enemy) {
    const now = game.gameTime;
    if (now < game.freezeUntil || enemy.ringWall || now < (enemy.stunUntil || 0)) return 0;
    return now < (enemy.slowUntil || 0) ? 1 - enemy.slowPct : 1;
  }

  function playerSpeed(game) {
    return game.stats.speed * (game.gameTime < game.buffSpeedUntil ? 1 + game.buffSpeedBonus : 1);
  }

  // Ohlášený švih bosse (viz pendingSwing v bot.js), který ještě dopadne, jinak null. Hra ho
  // zruší, když boss mezitím padne nebo je v okamžiku dopadu zmrazený.
  function incomingSwing(game, swing) {
    const willLand = swing && swing.boss.active && game.gameTime < swing.landsAt && swing.landsAt >= game.freezeUntil;
    return willLand ? swing : null;
  }

  // ---------- Popis situace ----------
  const round2 = number => Math.round(number * 100) / 100;

  // Poloha věci vůči hráči. Celé body stačí: rozhodnutí automatu se zaokrouhlením skoro nemění.
  const offset = (item, player) => [Math.round(item.x - player.x), Math.round(item.y - player.y)];

  // Prázdný seznam se do stopy nepíše: položku objektu s hodnotou undefined JSON.stringify vynechá.
  const unlessEmpty = list => (list.length ? list : undefined);

  // kolik ms ještě potrvá účinek, který končí v `until`; undefined = už netrvá
  const remainingMs = (game, until) => (until > game.gameTime ? Math.round(until - game.gameTime) : undefined);

  const activeItems = group => group.children.getArray().filter(item => item.active);

  // Půlka šířky a výšky těla. Počítá se z dat a zvětšení, ne z fyzikálního těla: to se po
  // zrození nepřítele přepočítá až v dalším kroku hry.
  const halfSize = (body, scale) => [round2(body.w * scale / 2), round2(body.h * scale / 2)];

  // [x, y, síla, životy, díl rychlosti, co dělá (WALKS…)] — viditelní nepřátelé bez bosse;
  // poškození, rychlost a velikost podle síly nese záznam enemyKind
  function describeEnemies(game, isSeen) {
    return activeItems(game.enemies)
      .filter(enemy => !enemy.isBoss && isSeen(enemy))
      .map(enemy => {
        const isKnockedBack = game.gameTime < (enemy.kbUntil || 0);
        const activity = enemy.ringWall ? IS_RING_WALL : isKnockedBack ? IS_KNOCKED_BACK : WALKS;
        return [...offset(enemy, game.player), enemy.strength, Math.round(enemy.hp), round2(speedShare(game, enemy)), activity];
      });
  }

  function describeBoss(game, boss) {
    return {
      at: offset(boss, game.player), name: boss.bossName, mechanic: boss.mechanic,
      hp: Math.round(boss.hp), maxHp: boss.maxHp, dmg: boss.dmg,
      speed: boss.speed, speedShare: round2(speedShare(game, boss)),
      halfSize: halfSize(PS.BALANCE.bodies.boss, PS.bossSize(boss.level)),
      sinceAttackMs: Math.round(boss.attackAcc * 1000), // jak dlouho boss nabíjí další útok
    };
  }

  // dir a halfAngle (půlka výseče) v radiánech
  function describeSwing(game, swing) {
    return {
      range: swing.range, halfAngle: round2(swing.half), dir: round2(swing.dir), dmg: round2(swing.dmg),
      landsInMs: Math.round(swing.landsAt - game.gameTime),
    };
  }

  // [x, y, rychlost x, rychlost y, poškození] — střely bosse
  function describeShots(game, isSeen) {
    return activeItems(game.enemyProjectiles).filter(isSeen).map(shot => {
      const { x, y } = shot.body.velocity;
      return [...offset(shot, game.player), Math.round(x), Math.round(y), round2(shot.dmg)];
    });
  }

  // [x, y, hodnota]
  function describeNearestGems(game, isSeen) {
    const player = game.player;
    const distSq = gem => (gem.x - player.x) ** 2 + (gem.y - player.y) ** 2;
    return activeItems(game.gems).filter(isSeen)
      .sort((a, b) => distSq(a) - distSq(b))
      .slice(0, GEMS_KEPT)
      .map(gem => [...offset(gem, player), gem.value]);
  }

  // [x, y, poloměr, zbývá ms, útok] — vlastní zóny a kaluže hráče
  function describeZones(game, isSeen) {
    return game.zones.filter(isSeen)
      .map(zone => [...offset(zone, game.player), Math.round(zone.r), Math.round(zone.until - game.gameTime), zone.source]);
  }

  /**
   * Situace hráče v tomhle okamžiku. Všechno kromě `player` (poloha na mapě) je vůči hráči.
   *   uncontrolled   hráče nese odhoz nebo stojí v hypnóze, směr si nevybírá
   *   …Ms            kolik ještě zbývá: nesmrtelnost z klíčku, nezranitelnost po zásahu, zmrazení
   *                  nepřátel, silnější útoky z klíčku
   *   arena          [x, y, poloměr] ringu
   *   powerups       [x, y, id klíčku]
   *   runda          poloha Rundy, i když je mimo obraz (vede k ní šipka)
   * Seznamy popisují funkce, které je sestavují.
   */
  function describeSituation(game, view, pendingSwing) {
    const player = game.player, now = game.gameTime, arena = game.bossFight;
    const boss = arena && arena.boss && arena.boss.active ? arena.boss : null;
    const swing = incomingSwing(game, pendingSwing);
    const isSeen = item => isVisible(item, player, view);
    return {
      player: [Math.round(player.x), Math.round(player.y)],
      hp: round2(game.hp), maxHp: game.stats.maxHp,
      level: game.level, kills: game.kills, survivalSec: round2(game.survivalTime),
      speed: round2(playerSpeed(game)),
      uncontrolled: now < game.playerStunUntil || now < game.playerKbUntil || undefined,
      immortalMs: remainingMs(game, game.immortalUntil),
      invulnerableMs: remainingMs(game, game.invulnUntil),
      freezeMs: remainingMs(game, game.freezeUntil),
      dmgBuffMs: remainingMs(game, game.buffDmgUntil),
      enemies: unlessEmpty(describeEnemies(game, isSeen)),
      boss: boss ? describeBoss(game, boss) : undefined,
      arena: arena ? [...offset({ x: arena.cx, y: arena.cy }, player), Math.round(arena.r)] : undefined,
      swing: swing ? describeSwing(game, swing) : undefined,
      shots: unlessEmpty(describeShots(game, isSeen)),
      gems: unlessEmpty(describeNearestGems(game, isSeen)),
      powerups: unlessEmpty(activeItems(game.powerups).filter(isSeen).map(powerup => [...offset(powerup, player), powerup.def.id])),
      runda: game.runda ? offset(game.runda, player) : undefined,
      zones: unlessEmpty(describeZones(game, isSeen)),
    };
  }

  // ---------- Stopa jedné hry ----------
  /** Začne stopu právě rozehrané hry. */
  function create(game) {
    let entries = [];
    let nextSituationAt = 0;
    let lastMove = null;              // naposledy zapsaný směr
    const knownStrengths = new Set(); // síly nepřátel, které už ve stopě mají záznam enemyKind

    const add = (type, data) => entries.push({ type, t: Math.round(game.gameTime), ...data });

    function addBuild() {
      add('build', {
        weapons: game.weapons.map(weapon => ({ id: weapon.id, level: weapon.level, perks: { ...weapon.perkLevels } })),
        passives: { ...game.passiveLevels },
        stats: { ...game.stats },
      });
    }

    function addMove() {
      const input = game.readMoveInput();
      const x = round2(input.x), y = round2(input.y);
      if (lastMove && lastMove.x === x && lastMove.y === y) return;
      lastMove = { x, y };
      add('move', { to: [x, y] });
    }

    function addNewEnemyKinds(view) {
      activeItems(game.enemies).forEach(enemy => {
        if (enemy.isBoss || knownStrengths.has(enemy.strength) || !isVisible(enemy, game.player, view)) return;
        knownStrengths.add(enemy.strength);
        add('enemyKind', {
          strength: enemy.strength, dmg: enemy.dmg, speed: round2(enemy.speed), maxHp: enemy.maxHp,
          halfSize: halfSize(PS.BALANCE.bodies.enemy, enemy.scaleX),
        });
      });
    }

    // Události scény přežívají její restart (další hra) — posluchač se proto na konci hry odebere.
    const addInputReset = () => add('inputReset');
    game.events.on(Phaser.Scenes.Events.RESUME, addInputReset);
    game.events.once(Phaser.Scenes.Events.SHUTDOWN, () => game.events.off(Phaser.Scenes.Events.RESUME, addInputReset));

    const startView = visibleArea(game);
    add('start', {
      heroId: game.hero.id, touch: !!PS.isTouch, zoom: game.cameras.main.zoom,
      view: [Math.round(startView.halfWidth), Math.round(startView.halfHeight)],
      halfSize: halfSize(PS.BALANCE.bodies.player, 1), situationEveryMs: SITUATION_EVERY_MS,
    });
    addBuild();

    return {
      add, addBuild,
      /** Volá se před každým krokem hry: zapíše změnu směru a v pravidelném rytmu situaci. */
      recordStep(pendingSwing) {
        addMove();
        if (game.gameTime < nextSituationAt) return;
        nextSituationAt = game.gameTime + SITUATION_EVERY_MS;
        const view = visibleArea(game);
        addNewEnemyKinds(view);
        add('situation', describeSituation(game, view, pendingSwing));
      },
      /** Vydá záznamy, které přibyly od posledního vydání. */
      takeEntries() {
        const taken = entries;
        entries = [];
        return taken;
      },
    };
  }

  return { create, incomingSwing, isVisible, playerSpeed, speedShare, visibleArea };
})();
