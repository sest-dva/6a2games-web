// ============================================================
// Spawner — kdy a kde se objeví nepřátelé a bossové (nekonečná progrese).
//
// Tier n (každých tierSeconds času runu): nepřátelé síly n — typ se střídá
//   gufrau → kravaťáci → pikaři → rodiče → policisté, po každém kole o úroveň výš.
// Spawn: stálý proud + krátké vlnky + občas telegrafovaná horda (PS.BALANCE).
// Boss: podle časového plánu (bossFirst, pak à bossInterval), v cyklu PS.BOSSES.
// Pohyb, poškození a ring kolem bosse řeší GameScene; spawner jen vytváří.
// Během souboje s bossem GameScene spawner neaktualizuje.
// Navíc pomocné funkce k úrovním nepřátel (tierInfo, enemyStrength, bossSize, restoreTint).
// ============================================================
window.PS = window.PS || {};

// typ a úroveň nepřítele podle síly (síla 1 = gufrau lv1, 6 = gufrau lv2…)
PS.tierInfo = (strength) => {
  const typeCount = PS.ENEMIES.length;
  const idx = (strength - 1) % typeCount;
  const level = Math.floor((strength - 1) / typeCount) + 1;
  return { type: PS.ENEMIES[idx], level };
};

// síla nepřítele daného typu a úrovně (opak PS.tierInfo)
PS.enemyStrength = (type, level) => PS.ENEMIES.indexOf(type) + 1 + PS.ENEMIES.length * (level - 1);

// kolikrát je boss dané úrovně větší než první (platí pro obrázek i tělo)
PS.bossSize = (level) => 1 + (level - 1) * PS.LEVEL_LOOK.bossScalePerLevel;

// Barva úrovně nepřítele (enemy.baseTint, null = bez zabarvení). Volá ji spawn i konec záblesku
// po zásahu, jinak by zasažený silnější nepřítel zbělal a vypadal jako první úroveň.
PS.restoreTint = (enemy) => {
  if (enemy.baseTint) enemy.setTint(enemy.baseTint); else enemy.clearTint();
};

PS.Spawner = class Spawner {
  constructor(scene) {
    this.scene = scene;
    const balance = PS.BALANCE;
    this.lastTier = 0;
    this.trickleBacklog = 0;  // nastřádaný zlomek nepřátel stálého proudu
    this.surgeUntil = 0;
    this.nextSurge = balance.surge.period * Phaser.Math.FloatBetween(balance.surge.firstAt.min, balance.surge.firstAt.max);
    this.nextHorde = balance.horde.period * Phaser.Math.FloatBetween(balance.horde.firstAt.min, balance.horde.firstAt.max);
    this.spawnedEnemies = 0;  // kolik nepřátel už přišlo (podle toho začíná jejich krok)
    this.bossCount = 0;       // kolik bossů už přišlo
    this.nextBoss = balance.bossFirst; // čas příchodu dalšího bosse (s)
  }

  // Čas runu (s) — stojí během souboje s bossem stejně jako skóre, takže
  // tiery, vlnky i bossové se počítají jen z času mimo souboje.
  runTime() { return this.scene.survivalTime; }

  tier() {
    return Math.floor(this.runTime() / PS.BALANCE.tierSeconds) + 1;
  }

  // Nerovnoměrný spawn (VS styl): slabší STÁLÝ proud podle `spawnRate` +
  // krátké VLNKY (`surge`) + občas velká telegrafovaná HORDA (`spawnHorde`).
  update(dt) {
    const balance = PS.BALANCE, now = this.runTime();
    const tier = this.tier();
    if (tier > this.lastTier) { this.lastTier = tier; this.announceTier(tier); }

    // Boss podle plánu. Podmínka na souboj je pojistka — během souboje GameScene
    // spawner vůbec nevolá, ale dva souboje naráz nesmí vzniknout nikdy.
    if (now >= this.nextBoss && !this.scene.bossFight) {
      this.bossCount++;
      this.nextBoss = now + balance.bossInterval;
      this.spawnBoss(this.bossCount);
    }

    // malá vlnka — krátké zvýšení proudu (občasný nápor mezi klidem)
    if (now >= this.nextSurge) {
      this.surgeUntil = now + balance.surge.dur;
      this.nextSurge = now + balance.surge.period * Phaser.Math.FloatBetween(balance.surge.gap.min, balance.surge.gap.max);
    }
    // velká horda — jednorázový soustředěný nápor s telegrafem
    if (now >= this.nextHorde) {
      this.nextHorde = now + balance.horde.period * Phaser.Math.FloatBetween(balance.horde.gap.min, balance.horde.gap.max);
      this.spawnHorde(tier);
    }

    // stálý proud podle rate (nepřátel/s); během vlnky × surge.mult
    const surge = now < this.surgeUntil ? balance.surge.mult : 1;
    this.trickleBacklog += balance.spawnRate(now) * surge * dt;
    let budget = balance.maxEnemies - this.scene.enemies.countActive(true);
    while (this.trickleBacklog >= 1 && budget > 0) {
      this.trickleBacklog -= 1; budget--;
      this.spawnTrickle(tier);
    }
    // po plném stropu nepřátel nebo dlouhém snímku nenaskáčou všichni naráz
    if (this.trickleBacklog > balance.spawnBacklogMax) this.trickleBacklog = balance.spawnBacklogMax;
  }

  announceTier(tier) {
    if (tier === 1) return; // první tier začíná se hrou, není co hlásit
    const info = PS.tierInfo(tier);
    this.scene.events.emit('announce', {
      text: `PŘICHÁZEJÍ: ${info.type.name.toUpperCase()}${info.level > 1 ? ' LV ' + info.level : ''}`,
      color: PS.COLORS.orange,
    });
  }

  // Síla nového nepřítele: většinou aktuální tier, občas o jeden či dva slabší.
  // mix = [podíl tieru, podíl tieru − 1]; zbytek je tier − 2 (nejméně síla 1).
  pickStrength(tier, mix) {
    const roll = Math.random();
    if (roll < mix[0]) return tier;
    if (roll < mix[0] + mix[1]) return Math.max(1, tier - 1);
    return Math.max(1, tier - 2);
  }

  // jeden nepřítel ze stálého proudu — přednostně ve směru pohybu hrdiny
  spawnTrickle(tier) {
    const strength = this.pickStrength(tier, PS.BALANCE.trickleMix);
    const pos = this.ringPosition(PS.BALANCE.trickleRing);
    this.spawnEnemyAt(strength, pos.x, pos.y);
  }

  // velká HORDA — soustředěný nápor z jednoho směru (přednostně kam hrdina míří,
  // aby nešel jen obejít) + telegraf (hláška, otřes kamery, zvuk). Roste s tierem.
  spawnHorde(tier) {
    const balance = PS.BALANCE, horde = balance.horde, scene = this.scene;
    const count = Math.min(horde.size(tier), balance.maxEnemies - scene.enemies.countActive(true));
    if (count <= 0) return;
    const heading = this.playerHeading();
    const base = heading !== null ? heading : Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const angle = base + (Math.random() - 0.5) * horde.arc;
      const dist = Phaser.Math.FloatBetween(horde.dist.min, horde.dist.max);
      const strength = this.pickStrength(tier, horde.mix);
      const pos = scene.clampToMap(scene.player.x + Math.cos(angle) * dist,
        scene.player.y + Math.sin(angle) * dist, balance.mapEdgeMargin.enemy);
      this.spawnEnemyAt(strength, pos.x, pos.y);
    }
    scene.events.emit('announce', { text: 'PŘICHÁZÍ NÁVAL!', color: PS.COLORS.orange });
    scene.cameras.main.shake(220, 0.004);
    PS.Audio.horde();
  }

  spawnEnemyAt(strength, x, y) {
    const scene = this.scene, balance = PS.BALANCE, look = PS.LEVEL_LOOK;
    const info = PS.tierInfo(strength);
    const texture = 'enemy-' + info.type.id;

    const enemy = scene.enemies.get(x, y, texture);
    if (!enemy) return null;
    // Pool: group.get() recyklovanému spritu texturu NEnastaví — jinak by
    // zůstal se skinem předchozího typu nepřítele. Běžící animace předchozího
    // typu by novou texturu hned zase přepsala, proto napřed stop().
    enemy.stop();
    enemy.setTexture(texture);
    // krok začíná u každého dalšího nepřítele o snímek dál, ať dav nekráčí jako jeden
    enemy.stepOffset = this.spawnedEnemies % PS.Figures.WALK.length;
    this.spawnedEnemies++;
    enemy.hasLettering = PS.Figures.hasLettering(info.type.id);
    scene.revive(enemy, x, y);
    enemy.setDepth(5);

    // vizuální odlišení levelů: větší + jinak tónované (tón se po záblesku zásahu vrací)
    enemy.setScale(1 + (info.level - 1) * look.enemyScalePerLevel);
    enemy.baseTint = look.enemyTints[Math.min(info.level - 1, look.enemyTints.length - 1)];
    PS.restoreTint(enemy);
    enemy.body.setSize(balance.bodies.enemy.w, balance.bodies.enemy.h, true);

    enemy.isBoss = false;
    enemy.strength = strength;
    enemy.level = info.level; // úroveň typu (lv2+ odolává odhozu — viz GameScene.knockback)
    enemy.hp = balance.enemyHp(strength);
    enemy.maxHp = enemy.hp;
    enemy.dmg = balance.enemyDmg(strength);
    enemy.speed = balance.enemySpeed(strength) * info.type.speedMult; // typová rychlost
    enemy.xp = strength; // hodnota gemu
    this.resetCombatState(enemy);
    return enemy;
  }

  // Pool: recyklovaný nepřítel nesmí zdědit zpomalení, DoT, odhoz ani omráčení
  // po předchozím, ani místo ve zdi ringu.
  resetCombatState(enemy) {
    enemy.slowUntil = 0; enemy.slowPct = 0;
    enemy.dotUntil = 0; enemy.dotDps = 0;
    enemy.kbUntil = 0; enemy.stunUntil = 0;
    enemy.lastOrbHit = -Infinity; // panáky ho smějí zasáhnout hned
    enemy.ringWall = false;
  }

  // n-tý boss (od 1): typ podle cyklu PS.BOSSES, každý další cyklus o úroveň výš
  spawnBoss(n) {
    const scene = this.scene, balance = PS.BALANCE;
    const def = PS.BOSSES[(n - 1) % PS.BOSSES.length];
    const level = Math.floor((n - 1) / PS.BOSSES.length) + 1;
    const strength = n * balance.bossStrengthStep;

    // aréna: střed = pozice hráče, oříznutá tak, aby se celý ring vešel do mapy
    const edge = balance.arenaRadius + balance.arenaMapMargin;
    const cx = Phaser.Math.Clamp(scene.player.x, edge, balance.mapSize - edge);
    const cy = Phaser.Math.Clamp(scene.player.y, edge, balance.mapSize - edge);

    // Nejdřív se uzavře ring, boss se objeví až potom UVNITŘ. Kdyby vznikl
    // současně s ringem, dav by ho při uzavírání vytlačil ven a přes zeď
    // nepřátel by se zpátky nedostal.
    scene.startBossFight(cx, cy);
    scene.time.delayedCall(balance.bossArriveDelayMs, () => this.placeBoss(def, level, strength));
  }

  // boss se objeví NÁHODNĚ uvnitř už uzavřeného ringu (ne přímo na hrdinovi)
  placeBoss(def, level, strength) {
    const scene = this.scene, balance = PS.BALANCE, look = PS.LEVEL_LOOK;
    if (scene.isGameOver || !scene.bossFight) return; // hra skončila / ring se mezitím rozpadl
    const { cx, cy, r } = scene.bossFight;

    const spot = balance.bossSpawn;
    let bx, by, tries = 0;
    do {
      const angle = Math.random() * Math.PI * 2;
      const dist = Phaser.Math.FloatBetween(spot.minR, spot.maxR) * r;
      bx = cx + Math.cos(angle) * dist;
      by = cy + Math.sin(angle) * dist;
    } while (++tries < spot.tries
      && Phaser.Math.Distance.Between(bx, by, scene.player.x, scene.player.y) < spot.minPlayerDist);

    const texture = 'boss-' + def.id;
    const boss = scene.enemies.get(bx, by, texture);
    if (!boss) return;
    boss.stop(); // pool: viz spawnEnemyAt
    boss.setTexture(texture);
    scene.revive(boss, bx, by);
    boss.setDepth(6);
    boss.stepOffset = 0;
    boss.hasLettering = PS.Figures.hasLettering(def.id);
    const density = PS.Figures.BOSS_DENSITY;
    boss.setScale(PS.bossSize(level) / density);
    boss.baseTint = level > 1 ? look.bossTint : null; // vrací ho i dobíhající záblesk nepřítele, po kterém boss sprite převzal
    PS.restoreTint(boss);
    // tělo se zadává v bodech obrázku, kterých je víc než na obrazovce
    boss.body.setSize(balance.bodies.boss.w * density, balance.bodies.boss.h * density, true);

    boss.isBoss = true;
    boss.level = level;
    boss.bossName = def.name.toUpperCase() + (level > 1 ? ' LV ' + level : '');
    boss.mechanic = def.mechanic;
    boss.attackAcc = 0;
    boss.strength = strength;
    boss.xp = strength; // hodnota každého z gemů, které poražený boss rozsype
    boss.hp = balance.bossHp(strength);
    boss.maxHp = boss.hp;
    boss.dmg = balance.bossDmg(strength);
    boss.speed = balance.bossSpeed(level);
    this.resetCombatState(boss);

    scene.bossFight.boss = boss; // teprve teď je v aréně skutečný boss
    scene.events.emit('announce', { text: `BOSS: ${boss.bossName}!`, color: PS.COLORS.red });
    scene.cameras.main.shake(300, 0.006);
    PS.Audio.boss();
  }

  // Směr pohybu hrdiny (rad), nebo null, když skoro stojí.
  playerHeading() {
    const v = this.scene.player.body && this.scene.player.body.velocity;
    const min = PS.BALANCE.spawnBias.minSpeed;
    return v && (Math.abs(v.x) > min || Math.abs(v.y) > min) ? Math.atan2(v.y, v.x) : null;
  }

  // Náhodná pozice na prstenci `ring` ({ min, max }) kolem hráče, oříznutá na mapu.
  // Když se hráč hýbe, převážně ve směru pohybu (nepřátelé mu jdou naproti jako ve VS).
  ringPosition(ring) {
    const scene = this.scene, bias = PS.BALANCE.spawnBias;
    const heading = this.playerHeading();
    let angle;
    if (heading !== null && Math.random() < bias.chance) {
      angle = heading + (Math.random() - 0.5) * bias.arc;
    } else {
      angle = Math.random() * Math.PI * 2;
    }
    const r = Phaser.Math.FloatBetween(ring.min, ring.max);
    return scene.clampToMap(scene.player.x + Math.cos(angle) * r,
      scene.player.y + Math.sin(angle) * r, PS.BALANCE.mapEdgeMargin.enemy);
  }

  // nepřátelé příliš daleko se přemístí zpět k okraji obrazovky (bossové a ring ne)
  recycleFar() {
    const scene = this.scene, recycle = PS.BALANCE.recycle;
    scene.enemies.children.iterate(e => {
      if (!e || !e.active || e.isBoss || e.ringWall) return;
      const d = Phaser.Math.Distance.Between(e.x, e.y, scene.player.x, scene.player.y);
      if (d > recycle.farDist) {
        const pos = this.ringPosition(recycle.ring);
        e.body.reset(pos.x, pos.y);
      }
    });
  }
};
