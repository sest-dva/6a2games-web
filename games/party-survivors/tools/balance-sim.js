// ============================================================
// Party Survivors — balanc simulátor útoků (běží v Node, bez prohlížeče)
// ------------------------------------------------------------
// Cíl: měřit "efektivní DPS na roj" každého útoku z PS.ATTACKS v
// reprezentativních scénářích, aby šly útoky vyrovnat vůči sobě.
//
// Jak to funguje:
//  - Načte PS.ATTACKS / PS.BALANCE PŘÍMO z ../js/data.js (vm sandbox),
//    takže simulace je vždy v synchronu s herními konstantami.
//  - Malý deterministický engine (dt = 1/60 s) přebírá výpočty zásahů
//    z weapons.js + GameScene.js: kužely/paprsky/zóny/odrazy vajglů/orbity,
//    DoT, knockback/slow/stun, přídavky na tělo nepřítele (enemyHitPad),
//    akumulátory cooldownů a tiků.
//  - Hrdina krouží konstantní rychlostí; nepřátelé ho honí a zastaví se
//    na kontaktní vzdálenosti → vzniká realistický roj s radiálním
//    gradientem (čerství daleko, namačkaní blízko).
//  - Měří se: effDPS (skutečně zasazený damage bez overkillu / s) a
//    "kontaktní tlak" (průměr nepřátel < 35 px = ukazatel užitku kontroly).
//
// Předpoklady (vědomá zjednodušení, stejná pro všechny útoky → fér
// srovnání): úroveň zbraně 1, bez perků, bez pasivek hrdinů, bez kritů,
// hrdina nebere damage (měříme ofenzivu). Vajgl zasáhne celý řetěz odrazů
// hned a lahváč dopadne bez doby letu; bossové ani mix sil v roji se
// nesimulují. 'facing' útoky se hodnotí v průměru dvou režimů míření —
// pesimistický (směr pohybu, jak to dělá hra) a optimistický (otočení
// do davu) — aby se zbraně mířené "kam jdu" nepenalizovaly jen volbou scénáře.
//
// Spuštění:  node tools/balance-sim.js   (souhrnná tabulka)
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ---------- načtení herních dat (data.js) ----------
const dataPath = path.join(__dirname, '..', 'js', 'data.js');
const sandbox = {};
sandbox.window = sandbox; // window === globální objekt (jako v prohlížeči)
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(dataPath, 'utf8'), sandbox, { filename: 'data.js' });
const PS = sandbox.PS;
const BAL = PS.BALANCE;

// ---------- deterministické PRNG (mulberry32) ----------
function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // do (-π, π]
const degToRad = (d) => d * Math.PI / 180;

// ---------- parametry simulovaného scénáře (nástroje, ne hry) ----------
const KITE_RADIUS = 70;      // px — poloměr kruhu, po kterém hrdina chodí
const KITE_SPEED_RATIO = 0.75; // rychlost kroužení vůči nepřátelům: roj stíhá honit
const SPAWN_RADIUS = 300;    // px — nepřátelé vznikají na kruhu kolem hrdiny
const CONTACT_RADIUS = 26;   // px — tady se nepřítel u hrdiny zastaví
const CONTACT_COUNT_R = 35;  // px — nepřítel blíž než tohle se počítá do kontaktního tlaku
const CLEANUP_AT = 120;      // počet záznamů, nad kterým se z pole vyhází mrtví

// ============================================================
// Engine jedné simulace pro jeden útok
// ============================================================
class Sim {
  constructor(weaponId, cfg) {
    this.id = weaponId;
    this.def = PS.ATTACKS[weaponId];
    this.cfg = cfg;                 // { strength, maxEnemies, spawnInterval, faceCrowd, seed }
    this.worldRng = createRng(cfg.seed);  // svět/spawny — stejné napříč zbraněmi
    this.combatRng = createRng(0x9E37 ^ cfg.seed); // hody (stun) — neovlivní svět

    this.dt = 1 / 60;
    this.nowMs = 0;

    // hrdina krouží kolem počátku
    this.px = 0; this.py = 0;
    this.kiteAngle = 0;
    this.kiteSpeed = KITE_SPEED_RATIO * BAL.enemySpeed(cfg.strength);
    this.moveDir = 0;   // směr pohybu (pro 'facing' útoky)

    // nepřátelé
    this.enemies = [];
    this.maxEnemies = cfg.maxEnemies || 40;
    this.spawnAcc = 0;
    this.spawnInterval = cfg.spawnInterval || 0.16; // s — menší = hustší roj
    this.enemyHp = BAL.enemyHp(cfg.strength);
    this.speedMults = PS.ENEMIES.map((e) => e.speedMult);

    // stav zbraně (jeden objekt pro všechny archetypy)
    this.weaponState = { cooldownAcc: 0, tickAcc: 0, tags: [], orbitAngle: 0, cloud: null };
    this.dotAcc = 0;

    // zóny (kaluže/tagy/střepy)
    this.zones = [];

    // metriky
    this.effDamage = 0;  // skutečně zasazený damage (bez overkillu)
    this.contactSum = 0; // součet "nepřátel < CONTACT_COUNT_R" přes měřené tiky
    this.sampleTicks = 0;

    // globální násobiče hrdiny (bez pasivek = 1)
    this.cdMult = 1;
    this.areaMult = 1;

    // odolnost vůči odhozu dle ÚROVNĚ nepřítele (jako GameScene.knockback)
    const level = Math.floor((cfg.strength - 1) / PS.ENEMIES.length) + 1;
    this.kbResist = 1 / (1 + BAL.knockback.resistPerLevel * (level - 1));
  }

  // ---------- prostorové dotazy (jako GameScene) ----------
  area(v) { return v * this.areaMult; }

  enemiesInCircle(x, y, r) {
    const rr = (r + BAL.enemyHitPad.radius) ** 2, out = [];
    for (const e of this.enemies) if (e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= rr) out.push(e);
    return out;
  }
  enemiesInCone(dir, half, range) {
    const rr = (range + BAL.enemyHitPad.reach) ** 2, out = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if ((e.x - this.px) ** 2 + (e.y - this.py) ** 2 > rr) continue;
      const a = Math.atan2(e.y - this.py, e.x - this.px);
      if (Math.abs(wrapAngle(a - dir)) <= half) out.push(e);
    }
    return out;
  }
  enemiesInBeam(dir, range, width) {
    const ux = Math.cos(dir), uy = Math.sin(dir), halfW = width / 2 + BAL.enemyHitPad.radius, out = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - this.px, dy = e.y - this.py;
      const t = dx * ux + dy * uy;
      if (t < 0 || t > range + BAL.enemyHitPad.reach) continue;
      const perp = Math.abs(dx * uy - dy * ux);
      if (perp <= halfW) { e._beamT = t; out.push(e); }
    }
    return out.sort((a, b) => a._beamT - b._beamT);
  }
  nearestEnemyTo(x, y, range, exclude) {
    let best = null, bestD = range * range;
    for (const e of this.enemies) {
      if (!e.alive || (exclude && exclude.has(e))) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }
  nearestEnemy(range) { return this.nearestEnemyTo(this.px, this.py, range); }
  nearestEnemies(range, k, exclude) {
    const r2 = range * range, arr = [];
    for (const e of this.enemies) {
      if (!e.alive || (exclude && exclude.has(e))) continue;
      const d = (e.x - this.px) ** 2 + (e.y - this.py) ** 2;
      if (d <= r2) arr.push({ e, d });
    }
    arr.sort((a, b) => a.d - b.d);
    return arr.slice(0, k).map((o) => o.e);
  }

  facingDir() {
    if (this.cfg.faceCrowd) {
      const t = this.nearestEnemy(BAL.aimRange);
      if (t) return Math.atan2(t.y - this.py, t.x - this.px);
    }
    return this.moveDir;
  }
  aimDir() {
    const t = this.nearestEnemy(BAL.aimRange);
    if (t) return Math.atan2(t.y - this.py, t.x - this.px);
    return this.facingDir();
  }

  // ---------- centrální damage + efekty (kritické zásahy sim nemá) ----------
  dealDamage(e, dmg, opts = {}) {
    if (!e.alive) return;
    const dealt = Math.min(dmg, e.hp > 0 ? e.hp : 0);
    if (dealt > 0) this.effDamage += dealt;
    e.hp -= dmg;
    if (opts.slow) this.applySlow(e, opts.slow.pct, opts.slow.dur);
    if (opts.dot) { e.dotDps = opts.dot.dps; e.dotUntil = this.nowMs + opts.dot.dur * 1000; }
    if (opts.knockback) this.knockback(e, opts.knockback);
    if (opts.stun && this.combatRng() < opts.stun.chance) e.stunUntil = this.nowMs + opts.stun.dur * 1000;
    if (e.hp <= 0) e.alive = false;
  }
  applySlow(e, pct, dur) {
    if ((e.slowUntil || 0) < this.nowMs || pct >= (e.slowPct || 0)) {
      e.slowPct = pct; e.slowUntil = this.nowMs + dur * 1000;
    }
  }
  knockback(e, strength) {
    const kb = BAL.knockback;
    const vel = (kb.speed + strength * kb.speedPerStrength) * this.kbResist;
    const dur = (kb.durMs + strength * kb.durMsPerStrength) * this.kbResist;
    const a = Math.atan2(e.y - this.py, e.x - this.px);
    e.kbvx = Math.cos(a) * vel; e.kbvy = Math.sin(a) * vel;
    e.kbUntil = this.nowMs + dur;
  }

  // ---------- zóny ----------
  addZone(cfg) {
    this.zones.push({
      x: cfg.x, y: cfg.y, r: cfg.r, until: this.nowMs + cfg.dur * 1000,
      tickDmg: cfg.tickDmg || 0, tick: cfg.tick || BAL.zoneTick, slowPct: cfg.slowPct || 0, tickAcc: 0,
    });
    return this.zones[this.zones.length - 1];
  }
  removeZone(z) { z.until = 0; }
  updateZones(dt) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (this.nowMs > z.until) { this.zones.splice(i, 1); continue; }
      z.tickAcc += dt;
      if (z.tickAcc < z.tick) continue;
      z.tickAcc = 0;
      for (const e of this.enemiesInCircle(z.x, z.y, z.r)) {
        if (z.tickDmg) this.dealDamage(e, z.tickDmg);
        if (z.slowPct) this.applySlow(e, z.slowPct, BAL.zoneSlowDur);
      }
    }
  }
  updateDots(dt) {
    this.dotAcc += dt;
    if (this.dotAcc < BAL.dotTick) return;
    const step = this.dotAcc; this.dotAcc = 0;
    for (const e of this.enemies) {
      if (e.alive && (e.dotUntil || 0) >= this.nowMs) this.dealDamage(e, e.dotDps * step);
    }
  }

  // ============================================================
  //  Útoky — tick_* odpovídají metodám v weapons.js (level 1, bez perků)
  // ============================================================
  weaponUpdate(dt) {
    const tick = this['tick_' + this.def.archetype];
    if (!tick) throw new Error(`neznámý archetyp útoku ${this.id}: ${this.def.archetype}`);
    tick.call(this, dt);
  }

  // připočte čas a řekne, jestli útok právě může vystřelit (jako Weapon.cooldownReady)
  cooldownReady(dt) {
    const w = this.weaponState;
    w.cooldownAcc += dt;
    if (w.cooldownAcc < this.def.cd * this.cdMult) return false;
    w.cooldownAcc = 0;
    return true;
  }

  // blití — trvalý proud bez cooldownu: tiká každých def.tick (×cdMult)
  tick_cone(dt) {
    const def = this.def, w = this.weaponState;
    w.tickAcc += dt;
    if (w.tickAcc < def.tick * this.cdMult) return;
    w.tickAcc = 0;
    const dir = this.facingDir(), half = degToRad(def.angle / 2), range = this.area(def.range);
    for (const e of this.enemiesInCone(dir, half, range)) {
      this.dealDamage(e, def.dmg, { dot: { dps: def.dot.dps, dur: def.dot.dur } });
    }
  }

  // chcaní — paprsek + kaluž na konci zásahu
  tick_beam(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def;
    const dir = this.aimDir(), range = this.area(def.range);
    const targets = this.enemiesInBeam(dir, range, def.width).slice(0, def.pierce);
    for (const e of targets) this.dealDamage(e, def.dmg);
    const last = targets[targets.length - 1];
    const zx = last ? last.x : this.px + Math.cos(dir) * range;
    const zy = last ? last.y : this.py + Math.sin(dir) * range;
    this.addZone({ x: zx, y: zy, r: this.area(def.puddle.r), dur: def.puddle.dur, slowPct: def.puddle.slow });
  }

  // tagování — stacionární zóny
  tick_zone(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def, w = this.weaponState;
    w.tags = w.tags.filter((z) => z.until > this.nowMs);
    if (w.tags.length >= def.maxZones) this.removeZone(w.tags.shift());
    w.tags.push(this.addZone({
      x: this.px, y: this.py, r: this.area(def.r), dur: def.dur, tickDmg: def.dmg, tick: def.tick,
    }));
  }

  // lahváč — auto-cíl na náhodného z několika nejbližších (bez perků = 1 hod)
  tick_lob(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def;
    const range = this.area(def.targetRange);
    const pool = this.nearestEnemies(range, def.targetPool);
    let tx, ty;
    if (pool.length) { const t = pool[(this.combatRng() * pool.length) | 0]; tx = t.x; ty = t.y; }
    else { const dir = this.facingDir(); tx = this.px + Math.cos(dir) * range; ty = this.py + Math.sin(dir) * range; }
    for (const e of this.enemiesInCircle(tx, ty, this.area(def.hitR))) {
      this.dealDamage(e, def.dmg, { knockback: def.knockback, stun: def.stun });
    }
    for (const e of this.enemiesInCircle(tx, ty, this.area(def.burst.r))) this.dealDamage(e, def.burst.dmg);
    this.addZone({ x: tx, y: ty, r: this.area(def.shards.r), dur: def.shards.dur, tickDmg: def.shards.dmg, tick: def.shards.tick });
  }

  // vajgly — řetěz odrazů mezi nepřáteli (bez doby letu)
  tick_bounce(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def;
    const first = this.nearestEnemy(this.area(def.range));
    if (!first) return; // bez cíle letí naprázdno (v davu se nestává)
    const hitSet = new Set();
    const hit = (en) => { this.dealDamage(en, def.dmg, { slow: { pct: def.slow.pct, dur: def.slow.dur } }); hitSet.add(en); };
    let node = first, left = def.bounces;
    hit(node);
    while (left > 0) {
      const next = this.nearestEnemyTo(node.x, node.y, this.area(def.bounceRange), hitSet);
      if (!next) break;
      left--; hit(next); node = next;
    }
  }

  // pivo — máchnutí do oblouku + kaluž ve směru máchnutí
  tick_sweep(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def;
    const dir = this.facingDir(), half = degToRad(def.angle / 2), range = this.area(def.range);
    for (const e of this.enemiesInCone(dir, half, range)) this.dealDamage(e, def.dmg, { knockback: def.knockback });
    this.addZone({
      x: this.px + Math.cos(dir) * range * def.puddle.offset, y: this.py + Math.sin(dir) * range * def.puddle.offset,
      r: this.area(def.puddle.r), dur: def.puddle.dur, slowPct: def.puddle.slow,
    });
  }

  // Dým: periodicky vypustí obláček, který se převaluje v boxu kolem hrdiny,
  // odráží se od stěn, dusí každého (re-hit po def.rehit s) a nechává
  // zpomalující clonu. Jako weapons.tick_ricochet + GameScene.rollSmokeCloud.
  tick_ricochet(dt) {
    const def = this.def, w = this.weaponState;
    if (this.cooldownReady(dt)) {
      const t = this.nearestEnemy(this.area(def.box));
      const dir = t ? Math.atan2(t.y - this.py, t.x - this.px) : this.moveDir;
      w.cloud = {
        x: this.px, y: this.py, vx: Math.cos(dir) * def.speed, vy: Math.sin(dir) * def.speed,
        life: def.life, lastHit: new Map(), trailAcc: 0,
      };
    }
    if (w.cloud && w.cloud.life > 0) this.rollSmokeCloud(w.cloud, dt);
  }
  rollSmokeCloud(cloud, dt) {
    const def = this.def;
    cloud.life -= dt;
    cloud.x += cloud.vx * dt; cloud.y += cloud.vy * dt;
    const half = this.area(def.box);
    const rx = cloud.x - this.px, ry = cloud.y - this.py;
    if (rx > half && cloud.vx > 0) cloud.vx = -cloud.vx;
    else if (rx < -half && cloud.vx < 0) cloud.vx = -cloud.vx;
    if (ry > half && cloud.vy > 0) cloud.vy = -cloud.vy;
    else if (ry < -half && cloud.vy < 0) cloud.vy = -cloud.vy;
    if (def.trail) {
      cloud.trailAcc += dt;
      if (cloud.trailAcc >= def.trail.every) {
        cloud.trailAcc = 0;
        this.addZone({ x: cloud.x, y: cloud.y, r: def.trail.r, dur: def.trail.dur, slowPct: def.trail.slow });
      }
    }
    for (const e of this.enemiesInCircle(cloud.x, cloud.y, def.hitR)) {
      const last = cloud.lastHit.get(e) || 0;
      if (this.nowMs - last < def.rehit * 1000) continue;
      cloud.lastHit.set(e, this.nowMs);
      this.dealDamage(e, def.dmg, { slow: { pct: def.slow.pct, dur: def.slow.dur } });
    }
  }

  // panáky — orbitující projektily kolem hrdiny
  tick_orbit(dt) {
    const def = this.def, w = this.weaponState;
    w.orbitAngle += dt * TAU / (def.period * this.cdMult);
    const r = this.area(def.r), step = TAU / def.count;
    for (let i = 0; i < def.count; i++) {
      const a = w.orbitAngle + i * step;
      const ox = this.px + Math.cos(a) * r, oy = this.py + Math.sin(a) * r;
      for (const e of this.enemiesInCircle(ox, oy, def.hitR)) {
        if (this.nowMs - (e.lastOrbHit || 0) < def.rehit * 1000) continue;
        e.lastOrbHit = this.nowMs;
        this.dealDamage(e, def.dmg, { knockback: def.knockback });
      }
    }
  }

  // facka listem — oblouk s limitem cílů, odhoz a šance na omráčení
  tick_slap(dt) {
    if (!this.cooldownReady(dt)) return;
    const def = this.def;
    const dir = this.aimDir(), half = degToRad(def.angle / 2), range = this.area(def.range);
    const cone = this.enemiesInCone(dir, half, range).slice(0, def.targets);
    for (const e of cone) this.dealDamage(e, def.dmg, { knockback: def.knockback, stun: def.stun });
  }

  // ---------- svět ----------
  spawnEnemy() {
    const a = this.worldRng() * TAU;
    const speedMult = this.speedMults[(this.worldRng() * this.speedMults.length) | 0];
    this.enemies.push({
      x: this.px + Math.cos(a) * SPAWN_RADIUS, y: this.py + Math.sin(a) * SPAWN_RADIUS,
      hp: this.enemyHp, alive: true,
      baseSpeed: BAL.enemySpeed(this.cfg.strength) * speedMult,
      slowUntil: 0, slowPct: 0, dotUntil: 0, dotDps: 0, stunUntil: 0,
      kbUntil: 0, kbvx: 0, kbvy: 0, lastOrbHit: 0,
    });
  }
  moveEnemies(dt) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (this.nowMs < e.stunUntil) continue;
      if (this.nowMs < e.kbUntil) { e.x += e.kbvx * dt; e.y += e.kbvy * dt; continue; }
      const dx = this.px - e.x, dy = this.py - e.y, d = Math.hypot(dx, dy) || 1;
      if (d <= CONTACT_RADIUS) continue; // zastaví se v kontaktu
      let speed = e.baseSpeed;
      if (this.nowMs < (e.slowUntil || 0)) speed *= 1 - e.slowPct;
      const move = Math.min(speed * dt, d - CONTACT_RADIUS);
      e.x += dx / d * move; e.y += dy / d * move;
    }
  }

  // Separace těl (jako collider(enemies, enemies) v GameScene): nepřátelé se
  // nepřekrývají → roj má realistickou hustotu (slupka kolem hrdiny), ne stoh.
  // Bez toho by se plošné útoky kolem hrdiny (dým/panáky/tag) utopily v nereálné
  // hromadě. Minimální rozestup středů = šířka těla nepřítele.
  separateEnemies() {
    const minSep = BAL.bodies.enemy.w, minSep2 = minSep * minSep;
    const a = this.enemies;
    for (let i = 0; i < a.length; i++) {
      const e = a[i]; if (!e.alive) continue;
      for (let j = i + 1; j < a.length; j++) {
        const f = a[j]; if (!f.alive) continue;
        let dx = f.x - e.x, dy = f.y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minSep2) continue;
        if (d2 === 0) { dx = (this.worldRng() - 0.5) * 0.01; dy = (this.worldRng() - 0.5) * 0.01; } // rozstrčit
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const push = (minSep - d) / 2;
        const ux = dx / d * push, uy = dy / d * push;
        e.x -= ux; e.y -= uy; f.x += ux; f.y += uy;
      }
    }
  }

  step(measuring) {
    const dt = this.dt;
    // pohyb hrdiny po kruhu
    this.kiteAngle += this.kiteSpeed * dt / KITE_RADIUS;
    const nx = Math.cos(this.kiteAngle) * KITE_RADIUS, ny = Math.sin(this.kiteAngle) * KITE_RADIUS;
    this.moveDir = Math.atan2(ny - this.py, nx - this.px);
    this.px = nx; this.py = ny;

    this.weaponUpdate(dt);
    this.updateZones(dt);
    this.updateDots(dt);
    this.moveEnemies(dt);
    this.separateEnemies();

    // spawn — drží roj nasycený až do maxEnemies
    this.spawnAcc += dt;
    while (this.spawnAcc >= this.spawnInterval) {
      this.spawnAcc -= this.spawnInterval;
      if (this.aliveCount() < this.maxEnemies) this.spawnEnemy();
    }
    // mrtví zůstávají v poli kvůli rychlosti; jednou za čas se vyfiltrují
    if (this.enemies.length > CLEANUP_AT) this.enemies = this.enemies.filter((e) => e.alive);

    if (measuring) {
      let contact = 0;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if ((e.x - this.px) ** 2 + (e.y - this.py) ** 2 < CONTACT_COUNT_R * CONTACT_COUNT_R) contact++;
      }
      this.contactSum += contact; this.sampleTicks++;
    }
    this.nowMs += dt * 1000;
  }
  aliveCount() { let n = 0; for (const e of this.enemies) if (e.alive) n++; return n; }

  // rozjezd (roj se zaplní) a pak měření
  run(warmupSec = 4, measureSec = 20) {
    const warmSteps = Math.round(warmupSec / this.dt);
    const measureSteps = Math.round(measureSec / this.dt);
    for (let i = 0; i < warmSteps; i++) this.step(false);
    this.effDamage = 0;
    for (let i = 0; i < measureSteps; i++) this.step(true);
    return {
      effDps: this.effDamage / measureSec,
      contact: this.contactSum / this.sampleTicks,
    };
  }
}

// ============================================================
//  Scénáře a vyhodnocení útoků
// ============================================================
const SEEDS = [1, 2, 3]; // průměr přes pár seedů

// Tři scénáře pokrývají různé osy: hustý roj (strop průchodnosti), hustý slabý
// roj (kolik se zahodí na overkill) a řídký proud (odměňuje DOSAH — tam vyjde
// najevo malý dosah dýmu a fixní dolet lahváče). Váhy: roj je primární metrika
// uživatele, proud dává dosahu férovou váhu. countsContact = scénář se počítá
// do kontaktního tlaku.
const SCENARIOS = [
  { key: 'roj',   short: 'roj',   strength: 12, maxEnemies: 40, spawnInterval: 0.16, weight: 0.45, countsContact: true },
  { key: 'proud', short: 'proud', strength: 12, maxEnemies: 12, spawnInterval: 0.55, weight: 0.30, countsContact: true },
  { key: 'slabi', short: 'slabí', strength: 3,  maxEnemies: 40, spawnInterval: 0.16, weight: 0.25, countsContact: false },
];

function avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; }

function evalWeapon(id) {
  const out = { sc: {} };
  // 'facing' útoky průměrujeme přes oba režimy míření (pesimistický „kam jdu" +
  // optimistický „otočím se do davu"); ostatní jsou na míření nezávislé.
  const modes = PS.ATTACKS[id].aim === 'facing' ? [false, true] : [false];
  let score = 0;
  for (const sc of SCENARIOS) {
    const dps = [], contacts = [];
    for (const faceCrowd of modes) {
      for (const seed of SEEDS) {
        const r = new Sim(id, {
          strength: sc.strength, maxEnemies: sc.maxEnemies, spawnInterval: sc.spawnInterval, faceCrowd, seed,
        }).run();
        dps.push(r.effDps); contacts.push(r.contact);
      }
    }
    out.sc[sc.key] = { dps: avg(dps), contact: avg(contacts) };
    score += sc.weight * avg(dps);
  }
  out.score = score;
  // průměrný kontaktní tlak (ukazatel užitku kontroly: nižší = lepší kontrola)
  out.contact = avg(SCENARIOS.filter(sc => sc.countsContact).map(sc => out.sc[sc.key].contact));
  return out;
}

// ============================================================
//  Tisk výsledků
// ============================================================
const padRight = (s, n) => String(s).padEnd(n);
const padLeft = (s, n) => String(s).padStart(n);
const formatInt = (v, n = 6) => String(Math.round(v)).padStart(n);
const formatWeight = (w) => w.toFixed(2).replace('.', ',');

function main() {
  const results = Object.keys(PS.ATTACKS).map((id) => ({ id, name: PS.ATTACKS[id].name, ...evalWeapon(id) }));
  results.sort((a, b) => b.score - a.score);

  console.log('\n=== Party Survivors — balanc útoků (level 1, bez perků/pasivek) ===');
  console.log(`effDPS = skutečně zasazený damage bez overkillu / s   |   kontakt = prům. nepřátel < ${CONTACT_COUNT_R} px (utility: nižší = lepší kontrola)`);
  console.log(`SKÓRE = vážený kompozit (${SCENARIOS.map(sc => `${sc.short} ${formatWeight(sc.weight)}`).join(' · ')})\n`);
  console.log(padRight('útok', 20) + padLeft('SKÓRE', 7) + '  | ' +
    SCENARIOS.map(sc => padLeft(sc.short, 7)).join('') + '  | ' + padLeft('kontakt', 8));
  console.log('-'.repeat(72));
  for (const r of results) {
    console.log(
      padRight(r.name, 20) + formatInt(r.score, 7) + '  | ' +
      SCENARIOS.map(sc => formatInt(r.sc[sc.key].dps, 7)).join('') + '  | ' +
      formatInt(r.contact, 8));
  }

  // rozptyl
  const scores = results.map((r) => r.score);
  const hi = Math.max(...scores), lo = Math.min(...scores);
  const med = scores.slice().sort((a, b) => a - b)[Math.floor(scores.length / 2)];
  console.log('-'.repeat(72));
  console.log(`rozptyl SKÓRE: ${Math.round(lo)}–${Math.round(hi)}  · medián ${Math.round(med)}  · poměr max/min = ${(hi / lo).toFixed(2)}×`);
  console.log('');
}

main();
