// ============================================================
// Zbraně — 9 archetypů útoků, každý s jiným profilem (VS styl)
//   míření: aimDir (nejbližší) / crowdDir (největší dav) / toughestDir (nejodolnější) / pevný vzor
//   profily: nuke × rychlopalba, pierce × odrazy × AoE, knockback/stun/slow
// Každá zbraň: level (strop weaponMaxLevel, +DMG za level), perky, cooldown.
// Zbraň rozhoduje JEN kdy a kam útok míří a co zasáhne. Geometrii zásahů
// (enemiesIn*), zóny, let projektilů, poškození s globálními násobiči
// (dmgMult, krit…) a efekty na nepřátelích řeší GameScene.
// Čísla útoků a perků jsou v PS.ATTACKS a PS.WEAPON_PERKS (data.js).
// ============================================================
window.PS = window.PS || {};

PS.Weapon = class Weapon {
  constructor(scene, id) {
    this.scene = scene;
    this.id = id;
    this.def = PS.ATTACKS[id];
    this.level = 1;
    this.perkLevels = {};  // perky útoku (PS.WEAPON_PERKS) — druhá osa vylepšení
    this.cooldownAcc = 0;  // čas od posledního útoku (útoky s cooldownem)
    this.tickAcc = 0;      // čas od posledního tiku proudu (blití)
    const init = this['init_' + this.def.archetype];
    if (init) init.call(this);
  }

  // ---------- perky ----------
  // úroveň perku (0 = nevlastněn)
  perk(pid) { return this.perkLevels[pid] || 0; }

  // účinek jedné úrovně perku (`value` v PS.WEAPON_PERKS)
  perkValue(pid) { return PS.WEAPON_PERKS[this.id].find(p => p.id === pid).value; }

  // celkový přídavek perku = úroveň × účinek jedné úrovně (0, když perk chybí)
  perkBonus(pid) { return this.perk(pid) ? this.perk(pid) * this.perkValue(pid) : 0; }

  // Ostatní perky se projeví až při dalším útoku; panáky jsou trvalé sprity,
  // proto se nový přidá hned při získání perku.
  applyPerk(pid) {
    this.perkLevels[pid] = this.perk(pid) + 1;
    if (this.id === 'panaky' && pid === 'panak') {
      for (let i = 0; i < this.perkValue(pid); i++) this.addOrbiter();
    }
  }

  // ---------- poškození a cooldown ----------
  // o kolik základního DMG útok zesílí s každým levelem (útok smí mít vlastní
  // strmější růst přes def.dmgPerLevel)
  dmgPerLevel() {
    return this.def.dmgPerLevel !== undefined ? this.def.dmgPerLevel : PS.BALANCE.weaponDmgPerLevel;
  }

  // DMG včetně levelu zbraně
  dmg(base) {
    return (base !== undefined ? base : this.def.dmg)
      * (1 + (this.level - 1) * this.dmgPerLevel());
  }

  // popis vylepšení o level — karta level-upu i odměna z Rundy panclů
  levelUpLabel() {
    return `Poškození +${Math.round(this.dmgPerLevel() * 100)} %`;
  }

  cd() { return this.def.cd * this.scene.stats.cdMult; }
  area(v) { return v * this.scene.stats.areaMult; }

  // Připočte čas a řekne, jestli útok právě může vystřelit (pak počítá cooldown znovu).
  cooldownReady(dt) {
    this.cooldownAcc += dt;
    if (this.cooldownAcc < this.cd()) return false;
    this.cooldownAcc = 0;
    return true;
  }

  update(dt) { this['tick_' + this.def.archetype](dt); }

  // ============ blití — trvalá rychlopalba do davu s DoT (Rashid) ============
  // Plynulý proud bez cooldownu: každý `tick` chrlí kužel tam, kde zasáhne nejvíc nepřátel.
  // Interval zkracuje perk 'davka' (hustší proud) i zkrácení cooldownů (cdMult).
  tick_cone(dt) {
    const s = this.scene, def = this.def;
    this.tickAcc += dt;
    const interval = def.tick * s.stats.cdMult * Math.pow(this.perkValue('davka'), this.perk('davka'));
    if (this.tickAcc < interval) return;
    this.tickAcc = 0;
    const range = this.area(def.range);
    const half = Phaser.Math.DegToRad((def.angle + this.perkBonus('kuzel')) / 2);
    const dir = s.crowdDir(half, range);
    s.enemiesInCone(dir, half, range).forEach(e =>
      s.dealDamage(e, this.dmg(), { dot: { dps: def.dot.dps, dur: def.dot.dur }, source: this.id }));
    s.fxVomit(dir, half, range);
  }

  // ============ chcaní — paprsek + kaluž (Poskok) ============
  tick_beam(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene;
    const firstTarget = s.nearestEnemy(PS.BALANCE.aimRange); // na něj zamíří první proud (aimDir)

    this.fireBeam(s.aimDir()); // střílí vždy — i naprázdno
    if (this.perk('dvojity') && firstTarget) this.fireSecondBeam(firstTarget);
  }
  // Perk „dvojitý proud": druhý proud na nejbližšího dalšího nepřítele na dosah. Cíl se
  // hledá až po prvním proudu, ať nemíří na někoho, koho první proud právě zabil; první
  // cíl se vynechá, i když přežil.
  fireSecondBeam(firstTarget) {
    const s = this.scene;
    const reach = this.area(this.def.range) + PS.BALANCE.enemyHitPad.reach;
    const target = s.nearestEnemyTo(s.player.x, s.player.y, reach, new Set([firstTarget]));
    if (target) this.fireBeam(Phaser.Math.Angle.Between(s.player.x, s.player.y, target.x, target.y));
  }
  fireBeam(dir) {
    const s = this.scene, def = this.def;
    const range = this.area(def.range);
    const pierce = def.pierce + this.perkBonus('pierce');
    const targets = s.enemiesInBeam(dir, range, def.width).slice(0, pierce);
    targets.forEach(e => s.dealDamage(e, this.dmg(), { source: this.id }));

    // kaluž na konci zásahu (poslední zasažený, jinak konec paprsku)
    const last = targets[targets.length - 1];
    const zx = last ? last.x : s.player.x + Math.cos(dir) * range;
    const zy = last ? last.y : s.player.y + Math.sin(dir) * range;
    s.addZone({
      x: zx, y: zy, r: this.area(def.puddle.r),
      dur: def.puddle.dur, slowPct: def.puddle.slow,
      tint: 0xd8c020, alpha: 0.40,
    });
    s.fxPiss(dir, range, def.width);
  }

  // ============ tagování — stacionární zóny (Don G) ============
  init_zone() { this.tags = []; }
  tick_zone(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene, def = this.def, now = s.gameTime; // zóny žijí v herních hodinách

    this.tags = this.tags.filter(z => z.until > now);
    const maxZones = def.maxZones + this.perkBonus('tag');
    if (this.tags.length >= maxZones) s.removeZone(this.tags.shift());

    const tints = [PS.COLORS.pink, PS.COLORS.cyan, PS.COLORS.purple];
    this.tags.push(s.addZone({
      x: s.player.x, y: s.player.y, r: this.area(def.r),
      dur: def.dur, tickDmg: this.dmg(), tick: def.tick, source: this.id,
      tint: tints[Math.floor(Math.random() * tints.length)], alpha: 0.5,
      label: 'DON', // nápis sprejem (kontrastní barva, sprej font) — viz GameScene.addZone
    }));
  }

  // ============ házení lahváčem — auto-cílený nuke (Kaar) ============
  // Sám zamíří na NÁHODNÉHO z několika nejbližších nepřátel (opilecký hod
  // lahváčem do davu). Perk „hod navíc" cílí každý další lahváč na jiného
  // nepřítele. Bez nepřátel se hodí naprázdno do směru pohledu (VS styl).
  tick_lob(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene, def = this.def;
    const range = this.area(def.targetRange);
    const count = 1 + this.perkBonus('runda');
    const chosen = new Set();
    for (let i = 0; i < count; i++) {
      const pool = s.nearestEnemies(range, def.targetPool, chosen);
      if (pool.length) {
        const target = pool[Math.floor(Math.random() * pool.length)];
        chosen.add(target);
        this.throwBottle(target.x, target.y);
      } else {
        // nikde nikdo → hod naprázdno; další hody střídavě vlevo a vpravo od
        // směru pohledu, ať nedopadnou na jedno místo (vzorec stačí pro strop perku 2)
        const dir = s.facingDir() + (i ? def.missFan * (i % 2 ? 1 : -1) : 0);
        this.throwBottle(s.player.x + Math.cos(dir) * range, s.player.y + Math.sin(dir) * range);
      }
    }
  }
  // lahváč letí obloukem na místo dopadu, tam se roztříští
  throwBottle(tx, ty) {
    const s = this.scene;
    const img = s.add.image(s.player.x, s.player.y, 'proj-lahvac').setDepth(9);
    s.tweens.add({
      targets: img, x: tx, y: ty,
      duration: this.def.flightMs, ease: 'Linear',
      onUpdate: (tw) => {
        img.rotation = tw.progress * Math.PI * 2; // jedna otáčka za let, ať má displej jakoukoli frekvenci
        img.setScale(1 + Math.sin(tw.progress * Math.PI) * 0.9); // oblouk
      },
      onComplete: () => { img.destroy(); this.lobImpact(tx, ty); },
    });
  }
  lobImpact(x, y) {
    const s = this.scene, def = this.def;
    // přímý zásah — plný DMG, odhoz a šance na omráčení (lahváčem do hlavy)
    s.enemiesInCircle(x, y, this.area(def.hitR)).forEach(e =>
      s.dealDamage(e, this.dmg(), { knockback: def.knockback, stun: def.stun, source: this.id }));
    // výbuch střepů
    s.enemiesInCircle(x, y, this.area(def.burst.r)).forEach(e =>
      s.dealDamage(e, this.dmg(def.burst.dmg), { source: this.id }));
    // střepy na zemi
    s.addZone({
      x, y, r: this.area(def.shards.r),
      dur: def.shards.dur, tickDmg: this.dmg(def.shards.dmg), tick: def.shards.tick, source: this.id,
      tint: 0x8a5a2b, alpha: 0.45,
    });
    s.fxCircle(x, y, this.area(def.burst.r), 0xc77b30);
  }

  // ============ plivání vajglů — odrážející se rychlopalba (Fjodor Ket) ============
  tick_bounce(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene, def = this.def;
    // letí na nejbližšího (bez cíle rovně do směru pohledu)
    // a po zásahu se odráží na další nepřátele (viz GameScene.projectileHit)
    const target = s.nearestEnemy(this.area(def.range));
    this.spitButt(target, s.facingDir());
    if (this.perk('dvojite')) {
      // druhý vajgl na jiný cíl (bez cíle s odchylkou do strany)
      const second = target && s.nearestEnemyTo(s.player.x, s.player.y, this.area(def.range), new Set([target]));
      this.spitButt(second, s.facingDir() + def.secondSpread);
    }
  }
  // jeden vajgl — samonaváděný na cíl, nebo bez cíle rovně směrem fallbackDir
  spitButt(target, fallbackDir) {
    const s = this.scene, def = this.def;
    s.fireProjectile({
      texture: 'proj-vajgl', target, dir: fallbackDir, speed: def.speed, life: def.life,
      dmg: this.dmg(), pierce: 0, homing: !!target, homingTurn: def.homingTurn, source: this.id,
      bounces: def.bounces + this.perkBonus('odraz'), bounceRange: this.area(def.bounceRange),
      bounceMinLife: def.bounceMinLife,
      effects: { slow: { pct: def.slow.pct, dur: def.slow.dur } },
    });
  }

  // ============ rozlejvání piva — těžký sweep po nejodolnějším nepříteli (eXtreme) ============
  tick_sweep(dt) {
    if (!this.cooldownReady(dt)) return;
    const dir = this.scene.toughestDir(this.area(this.def.range)); // máchne i naprázdno
    this.swingPint(dir);
    if (this.perk('dozadu')) this.swingPint(dir + Math.PI); // kryje i opačnou stranu
  }
  // jedno máchnutí půllitrem: zásah do oblouku + kaluž ve směru máchnutí
  swingPint(dir) {
    const s = this.scene, def = this.def;
    const range = this.area(def.range);
    const half = Phaser.Math.DegToRad((def.angle + this.perkBonus('sirka')) / 2);
    s.enemiesInCone(dir, half, range).forEach(e =>
      s.dealDamage(e, this.dmg(), { knockback: def.knockback, source: this.id }));

    s.addZone({
      x: s.player.x + Math.cos(dir) * range * def.puddle.offset,
      y: s.player.y + Math.sin(dir) * range * def.puddle.offset,
      r: this.area(def.puddle.r), dur: def.puddle.dur, slowPct: def.puddle.slow,
      tint: 0xffb400, alpha: 0.35,
    });
    s.fxBeerSweep(dir, half, range);
  }

  // ============ vypouštění dýmu — obláček dýmu valící se v boxu kolem hrdiny (fadadevada) ============
  // Periodicky vypustí obláček, který se převaluje v neviditelném čtverci
  // vycentrovaném na hrdinu (box se hýbe s ním), odráží se od jeho stěn a dusí
  // každého, kým prostoupí (re-hit po `rehit` s). Za sebou nechává zpomalující
  // clonu. Bounce + re-hit + stopu řeší GameScene.updateProjectiles.
  tick_ricochet(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene, def = this.def;
    const count = 1 + this.perkBonus('sipka');        // perk „další obláček"
    const life = def.life + this.perkBonus('odrazy'); // perk „hustší dým" — obláček žije déle
    const base = s.aimDir(); // první obláček míří na nejbližšího (jinak směr pohledu)
    for (let i = 0; i < count; i++) {
      const dir = base + (count > 1 ? (Math.PI * 2 / count) * i : 0);
      s.fireProjectile({
        texture: 'smoke', dir, speed: def.speed, life,
        dmg: this.dmg(), pierce: Infinity, source: this.id,
        effects: { slow: { pct: def.slow.pct, dur: def.slow.dur }, noFlash: true },
        boxBounce: { half: this.area(def.box), rehit: def.rehit },
        trail: def.trail, // zpomalující clona za obláčkem
      });
    }
  }

  // ============ kopání panáků — orbitující projektily (Zložík) ============
  init_orbit() {
    this.orbitAngle = 0;
    this.orbiters = [];
    for (let i = 0; i < this.def.count; i++) this.addOrbiter();
  }
  addOrbiter() {
    this.orbiters.push(this.scene.add.image(0, 0, 'panak').setDepth(9));
  }
  tick_orbit(dt) {
    const s = this.scene, def = this.def, now = s.gameTime; // re-hit v herních hodinách
    // rychlejší cooldowny = rychlejší oběh; perk „rychlejší oběh" zkracuje dobu oběhu
    const period = def.period * (1 - this.perkBonus('rotace'));
    this.orbitAngle += dt * Math.PI * 2 / (period * s.stats.cdMult);
    const r = this.area(def.r);
    const step = Math.PI * 2 / this.orbiters.length;

    this.orbiters.forEach((o, i) => {
      const a = this.orbitAngle + i * step;
      const ox = s.player.x + Math.cos(a) * r;
      const oy = s.player.y + Math.sin(a) * r;
      o.setPosition(ox, oy);
      o.rotation = a + Math.PI / 2;

      s.enemiesInCircle(ox, oy, def.hitR).forEach(e => {
        if (now - e.lastOrbHit < def.rehit * 1000) return;
        e.lastOrbHit = now;
        s.dealDamage(e, this.dmg(), { knockback: def.knockback, source: this.id });
      });
    });
  }

  // ============ facka listem — control: obří knockback + stun (Sajmič Uraka) ============
  tick_slap(dt) {
    if (!this.cooldownReady(dt)) return;
    const s = this.scene, def = this.def;
    const range = this.area(def.range);

    const dir = s.aimDir(); // švihne po nejbližším — i naprázdno
    const half = Phaser.Math.DegToRad(def.angle / 2);
    const stun = { chance: def.stun.chance + this.perkBonus('stun'), dur: def.stun.dur };
    s.enemiesInCone(dir, half, range).slice(0, def.targets + this.perkBonus('cile')).forEach(e =>
      s.dealDamage(e, this.dmg(), { knockback: def.knockback, stun, source: this.id }));

    this.swingLeaf(dir, range);
    s.fxCone(dir, half, range, 0x2ecc40); // jemný náznak zásahové plochy
  }

  // Švih marihuanovým listem — velký a dobře viditelný (špička míří na cíl),
  // delší máchnutí + krátký dosvit; list je nad hrdinou (depth 11).
  swingLeaf(dir, range) {
    const s = this.scene;
    const lx = s.player.x + Math.cos(dir) * range * 0.55;
    const ly = s.player.y + Math.sin(dir) * range * 0.55;
    const base = dir + Math.PI / 2; // textura listu míří špičkou nahoru
    const leaf = s.add.image(lx, ly, 'leaf').setDepth(11).setScale(1.5).setRotation(base - 0.85);
    s.tweens.add({
      targets: leaf, rotation: base + 0.85, scale: 1.75, duration: 320, ease: 'Cubic.easeOut',
      onComplete: () => s.tweens.add({
        targets: leaf, alpha: 0, scale: 1.9, duration: 130, onComplete: () => leaf.destroy(),
      }),
    });
  }
};
