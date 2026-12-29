// ============================================================
// GameScene — samotná hra (jeden run): mapa, pohyb hráče a nepřátel,
// poškození a efekty, zóny, projektily, boss aréna a útoky bossů, XP
// a level-up, klíčky, Runda panclů, konec hry.
// Kdy a kde se nepřátelé objeví, řeší PS.Spawner (systems/spawner.js); kdy
// a kam míří útoky hráče, PS.Weapon (systems/weapons.js) — kreslení jejich
// efektů (fx*) ale drží tahle scéna; překryvy nad hrou jsou samostatné scény
// (HUD, LevelUp, Runda). Herní čísla jsou v data.js; vzhled efektů (barvy,
// délky animací, otřesy kamery) zůstává u kódu, který je kreslí.
// ============================================================
window.GameScene = class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }

  init(data) {
    this.heroId = (data && data.heroId) || this.registry.get('heroId') || PS.HEROES[0].id;
  }

  create() {
    this.hero = PS.HEROES.find(h => h.id === this.heroId) || PS.HEROES[0];

    // začátek runu → vyžádat anti-cheat token pro pozdější odeslání času
    PS.LB.startRun();
    // měření návštěvnosti (docs/mereni.md); smrt hlásí gameOver(), odchod do menu ukončení scény
    if (window.SiteStats) {
      SiteStats.recordPlayStart();
      this.events.once('shutdown', () => SiteStats.recordPlayEnd(false));
    }

    // mobil: samotná hra vyplní celý displej (ENVELOP); menu zůstávají na FIT
    if (PS.isTouch) PS.applyScaleMode(this, Phaser.Scale.ENVELOP);

    this.createWorld();
    this.createClubLights();
    this.createPlayer();
    this.initRunState();
    this.bindKeys();
    this.createGroups();
    this.setupCamera();

    this.weapons = [new PS.Weapon(this, this.hero.attackId)]; // hrdina startuje se svým útokem
    this.spawner = new PS.Spawner(this);
    this.time.addEvent({ delay: PS.BALANCE.recycle.everyMs, loop: true, callback: () => this.spawner.recycleFar() });
    this.scene.launch('HUD');

    this.createEffects();
    this.schedulePowerup();
    this.scheduleRunda();

    // Hudba hraje JEN ve hře: běží i přes pauzu a level-up, zastaví se až
    // s koncem scény (smrt → GameOver, nebo odchod do menu).
    PS.Music.start();
    this.events.once('shutdown', () => PS.Music.stop());
  }

  // ---------- příprava runu ----------
  createWorld() {
    const mapSize = PS.BALANCE.mapSize;
    this.physics.world.setBounds(0, 0, mapSize, mapSize);
    this.floor = this.add.tileSprite(0, 0, this.scale.width, this.scale.height, 'floor')
      .setOrigin(0).setScrollFactor(0).setDepth(0);
    this.add.rectangle(mapSize / 2, mapSize / 2, mapSize, mapSize)
      .setStrokeStyle(12, PS.COLORS.pink, 0.7).setDepth(1); // viditelný okraj mapy
  }

  // Klubová atmosféra: pár velkých měkkých světel přilepených na obrazovku
  // (ADD blend) pomalu bloudí a pulzují; vinětace ztmaví okraje, postavy
  // vystupují ze tmy. Levné: 3 sprity + tweeny. HUD je nad tím (samostatná scéna).
  createClubLights() {
    [[0.20, 0.24, PS.COLORS.pink], [0.82, 0.30, PS.COLORS.cyan], [0.50, 0.86, PS.COLORS.purple]]
      .forEach(([fx, fy, col]) => {
        const light = this.add.image(this.scale.width * fx, this.scale.height * fy, 'glow')
          .setScrollFactor(0).setDepth(1).setBlendMode(Phaser.BlendModes.ADD)
          .setTint(col).setScale(7).setAlpha(0.12);
        this.tweens.add({
          targets: light, x: light.x + Phaser.Math.Between(-110, 110), y: light.y + Phaser.Math.Between(-70, 70),
          alpha: { from: 0.07, to: 0.17 }, duration: Phaser.Math.Between(3000, 5200),
          yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        });
      });
    this.add.image(this.scale.width / 2, this.scale.height / 2, 'vignette')
      .setScrollFactor(0).setDepth(50).setDisplaySize(this.scale.width + 40, this.scale.height + 40);
  }

  createPlayer() {
    const mapSize = PS.BALANCE.mapSize, body = PS.BALANCE.bodies.player;
    this.player = this.physics.add.sprite(mapSize / 2, mapSize / 2, 'hero-' + this.hero.id);
    this.player.setCollideWorldBounds(true).setDepth(10);
    this.player.body.setSize(body.w, body.h);
  }

  // Statistiky hráče (základ + pasivka hrdiny) a stav runu.
  initRunState() {
    const base = PS.BALANCE.player;
    this.stats = {
      maxHp: base.hp,
      speed: base.speed,
      magnet: base.magnet,
      dmgMult: 1,
      cdMult: 1,
      areaMult: 1,
      regen: base.baseRegen, // slabá základní regenerace všem; pasivky se přičítají
      xpMult: 1,
      critChance: 0,
      critMult: base.critMult,
      armorMult: 1,
      bossDmgMult: 1,    // upgrade „beef s headlinerem" — bonus dmg bossům
      killHealChance: 0, // upgrade „dokalování cizích piv" — šance na +1 HP za kill
    };
    this.hp = this.stats.maxHp;
    this.applyPassive(this.hero.passive); // pasivka hrdiny funguje stejně jako upgrade z level-upu
    this.passiveLevels = {};               // úrovně upgradů z level-upů (id → úroveň)

    this.level = 1;
    this.xp = 0;
    this.xpNext = PS.BALANCE.xpForLevel(1);
    this.overflowXp = 0;      // XP z gemů, na které nezbyl pool
    this.pendingLevelUps = 0;
    this.levelUpOpen = false;
    this.kills = 0;
    this.weaponStats = {};    // per-zbraň { damage, kills } → statistiky na obrazovce smrti

    // Skóre = čas přežití (s); během souboje s bossem stojí (HUD ukazuje
    // „PROBÍHÁ BOSS FIGHT"). Podle něj běží i tiery a plán spawnu.
    this.survivalTime = 0;
    // HERNÍ HODINY (ms) — VŠECHNY gameplay časy (buffy, slow/DoT/stun, zóny…)
    // se měří proti gameTime, NE this.time.now. Phaser Clock při pauze scény
    // (level-up, pauza, otočení mobilu) zamrzne a po resume SKOČÍ dopředu
    // o dobu pauzy → buffy sebrané před pauzou by tiše vypršely. gameTime se
    // přičítá z delta jen když hra reálně běží, na rozdíl od survivalTime i během boss fightu.
    this.gameTime = 0;
    this.isGameOver = false;

    this.invulnUntil = 0;     // krátké i-frames po zásahu
    this.regenAcc = 0;
    this.dotAcc = 0;
    this.playerKbUntil = 0;   // hráč odhozen (Rohony)
    this.playerStunUntil = 0; // hráč zmrazen (Schýza)
    this.playerFlash = null;  // časovač konce probarvení hráče (flashPlayer)
    this.freezeUntil = 0;     // klíč-freeze: všichni nepřátelé stojí
    this.buffSpeedUntil = 0;  // klíč-speed: dočasně rychlejší pohyb
    this.buffSpeedBonus = 0;  //   o kolik (z PS.POWERUPS, 0.2 = +20 %)
    this.buffDmgUntil = 0;    // klíč-damage: dočasně silnější útoky
    this.buffDmgBonus = 0;    //   o kolik (z PS.POWERUPS)
    this.immortalUntil = 0;   // klíč-nesmrtelnost
    this.facing = { x: 1, y: 0 }; // poslední směr pohybu — fallback míření útoků
    this.bossFight = null;    // aktivní boss aréna: { boss, cx, cy, r, startedAt }
    this.arenaFx = null;      // vizuální okraj arény
    this.ringFormUntil = 0;   // sprint nepřátel při formování ringu
    this.runda = null;        // Runda panclů na mapě: { x, y, img, glow, tween }
    this.rundaOpen = false;   // otevřený překryv s odměnami (RundaScene)
  }

  // Nastavené klávesy + šipky vždy. Stisknuté klávesy si scéna vede sama.
  bindKeys() {
    this.keyBinds = PS.Keys.load(); // HUD je po změně v nastavení z pauzy přenačte
    this.pressedKeys = new Set();
    this.input.keyboard.on('keydown', (e) => this.pressedKeys.add(e.code));
    this.input.keyboard.on('keyup', (e) => this.pressedKeys.delete(e.code));
    // po pauze nezůstanou „viset" klávesy ani joystick
    const releaseInput = () => {
      this.pressedKeys.clear();
      if (PS.Touch) PS.Touch.reset();
    };
    // Události scény přežívají její restart (další run) — posluchač proto při konci odebrat.
    this.events.on('resume', releaseInput);
    this.events.once('shutdown', () => this.events.off('resume', releaseInput));
  }

  createGroups() {
    const pools = PS.BALANCE.pools;
    this.enemies = this.physics.add.group({ maxSize: pools.enemies });
    this.gems = this.physics.add.group({ maxSize: pools.gems });
    this.projectiles = this.physics.add.group({ maxSize: pools.projectiles });
    this.enemyProjectiles = this.physics.add.group({ maxSize: pools.enemyProjectiles }); // zuby Kata
    this.powerups = this.physics.add.group({ maxSize: pools.powerups });                 // klíčky
    this.zones = []; // kaluže, tagy, střepy — ručně spravované

    this.physics.add.collider(this.enemies, this.enemies); // tlačenice davu
    this.physics.add.overlap(this.player, this.enemies, (_pl, en) => this.touchEnemy(en));
    this.physics.add.overlap(this.projectiles, this.enemies, (pr, en) => this.projectileHit(pr, en));
    this.physics.add.overlap(this.player, this.enemyProjectiles, (_pl, pr) => {
      if (!pr.active) return;
      this.hitPlayer(pr.dmg);
      this.recycle(pr);
    });
    this.physics.add.overlap(this.player, this.powerups, (_pl, p) => this.collectPowerup(p));
  }

  setupCamera() {
    const mapSize = PS.BALANCE.mapSize;
    this.cameras.main.setBounds(0, 0, mapSize, mapSize);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    if (PS.isTouch) this.cameras.main.setZoom(PS.BALANCE.mobileZoom);
  }

  createEffects() {
    this.killEmitter = this.add.particles(0, 0, 'px', {
      speed: { min: 60, max: 170 }, lifespan: 350,
      scale: { start: 1.6, end: 0 }, tint: PS.COLORS.confetti,
      emitting: false,
    }).setDepth(6);
    this.confettiEmitter = this.add.particles(0, 0, 'px', {
      speed: { min: 80, max: 280 }, lifespan: 750, gravityY: 320,
      scale: { start: 2, end: 0.5 }, rotate: { start: 0, end: 360 },
      tint: PS.COLORS.confetti, emitting: false,
    }).setDepth(20);
    this.damageTextPool = []; // pool plovoucích čísel poškození
    // zesvětlení zasaženého bosse: jeho obrázek podruhé přes něj, barvy se sečtou
    this.bossFlash = this.add.image(0, 0, 'boss-' + PS.BOSSES[0].id)
      .setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.6).setDepth(7).setVisible(false);
    this.bossFlashUntil = 0;
  }

  // ---------- smyčka ----------
  update(_time, delta) {
    if (this.isGameOver) return;
    const dt = delta / 1000;
    this.gameTime += delta; // herní hodiny — viz initRunState()
    if (!this.bossFight) this.survivalTime += dt;

    this.movePlayer();
    if (this.bossFight) {
      this.updateArena();   // ring se stahuje…
      this.clampToArena();  // …a nejde prorazit
    }
    this.floor.setTilePosition(this.cameras.main.scrollX, this.cameras.main.scrollY);
    // během souboje s bossem nový spawn nepřátel ani bossů nepřichází
    if (!this.bossFight) this.spawner.update(dt);
    this.moveEnemies();
    this.updateBosses(dt);
    this.updatePickups();
    this.updateRunda();
    this.updateProjectiles(dt);
    this.updateEnemyProjectiles(dt);
    this.weapons.forEach(w => w.update(dt));
    this.updateZones(dt);
    this.updateDots(dt);
    this.updateRegen(dt);
    this.updateImmortalLook();
    this.updateBossFlash();
  }

  // ---------- pohyb hráče a míření ----------
  movePlayer() {
    const now = this.gameTime;
    if (now < this.playerStunUntil) { // hypnóza
      this.player.setVelocity(0, 0);
      this.animateFigure(this.player, false);
      return;
    }
    if (now < this.playerKbUntil) return; // letí od odhození

    const { x: vx, y: vy } = this.readMoveInput();
    const len = Math.hypot(vx, vy) || 1;
    const speed = this.stats.speed * (now < this.buffSpeedUntil ? 1 + this.buffSpeedBonus : 1);
    this.player.setVelocity(vx / len * speed, vy / len * speed);
    if (vx !== 0) this.player.setFlipX(vx < 0);
    this.animateFigure(this.player, vx !== 0 || vy !== 0);
    if (vx !== 0 || vy !== 0) {
      this.facing.x = vx / len;
      this.facing.y = vy / len;
    }
  }

  // Pustí postavě krok, nebo pohupování ve stoje. Postava s nápisem má pro pohled doleva vlastní
  // snímky, jinak by se nápis po otočení četl pozpátku (hrdina nápis nemá, hasLettering mu chybí).
  animateFigure(sprite, isWalking) {
    const side = sprite.hasLettering && sprite.flipX ? 'left-' : '';
    const key = (isWalking ? 'walk-' : 'stand-') + side + sprite.texture.key;
    const startFrame = isWalking ? (sprite.stepOffset || 0) : 0; // hrdina ani boss posun kroku nemají
    sprite.play({ key, startFrame }, true); // true = běžící animaci nevracet na začátek
  }

  // Požadovaný směr pohybu { x, y } (0 = stůj). Dotykový joystick má přednost
  // před klávesnicí a vrací rovnou jednotkový směr.
  readMoveInput() {
    if (PS.Touch && PS.Touch.active) return { x: PS.Touch.vec.x, y: PS.Touch.vec.y };
    const keys = this.keyBinds, pressed = this.pressedKeys;
    const left = pressed.has(keys.left) || pressed.has('ArrowLeft');
    const right = pressed.has(keys.right) || pressed.has('ArrowRight');
    const up = pressed.has(keys.up) || pressed.has('ArrowUp');
    const down = pressed.has(keys.down) || pressed.has('ArrowDown');
    return { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
  }

  // směr, kam je hrdina otočený (poslední směr pohybu) — tam míří útok, když není nikdo ani
  // v dosahu míření (aimRange)
  facingDir() {
    return Math.atan2(this.facing.y, this.facing.x);
  }

  // nejbližší nepřítel, jinak směr pohledu — útoky s aim: 'nearest'
  aimDir() {
    const target = this.nearestEnemy(PS.BALANCE.aimRange);
    if (target) return this.dirTo(target);
    return this.facingDir();
  }

  // Směr, kterým výseč (půlúhel halfAngle, dosah range) zasáhne nejvíc nepřátel — útoky
  // s aim: 'crowd'. Vybírá jen ze směrů přímo na jednotlivé nepřátele (směr mezi dvěma by mohl
  // zasáhnout víc, na míření to stačí). Boss se počítá za víc nepřátel (crowdAimBossWeight);
  // při shodě vyhrává směr na bližšího. Bez nepřátel na dosah míří jako aimDir.
  crowdDir(halfAngle, range) {
    let bestDir = null, bestWeight = 0;
    for (const enemy of this.enemiesInReach(range)) {
      const dir = this.dirTo(enemy);
      const weight = this.enemiesInCone(dir, halfAngle, range)
        .reduce((sum, hit) => sum + (hit.isBoss ? PS.BALANCE.crowdAimBossWeight : 1), 0);
      if (weight > bestWeight) { bestWeight = weight; bestDir = dir; }
    }
    return bestDir === null ? this.aimDir() : bestDir;
  }

  // Směr na nejodolnějšího nepřítele na dosah (nejvíc životů při plném zdraví — boss jich má
  // nejvíc) — útoky s aim: 'toughest'. Při shodě na bližšího; bez nepřátel na dosah jako aimDir.
  toughestDir(range) {
    let toughest = null;
    for (const enemy of this.enemiesInReach(range)) {
      if (!toughest || enemy.maxHp > toughest.maxHp) toughest = enemy;
    }
    return toughest ? this.dirTo(toughest) : this.aimDir();
  }

  // nepřátelé, na které útok s daným dosahem od hrdiny dosáhne, od nejbližšího
  enemiesInReach(range) {
    return this.nearestEnemies(range + PS.BALANCE.enemyHitPad.reach, Infinity);
  }

  dirTo(enemy) {
    return Phaser.Math.Angle.Between(this.player.x, this.player.y, enemy.x, enemy.y);
  }

  // ---------- pohyb nepřátel ----------
  moveEnemies() {
    const px = this.player.x, py = this.player.y;
    const now = this.gameTime;
    const frozen = now < this.freezeUntil; // klíč-freeze
    this.enemies.children.iterate(e => {
      if (!e || !e.active) return;
      if (frozen || now < (e.stunUntil || 0)) {
        e.setVelocity(0, 0);
        this.animateFigure(e, false);
        return;
      }
      if (e.ringWall) { this.moveRingWallEnemy(e, now); return; }
      if (now < (e.kbUntil || 0)) return; // letí od knockbacku
      let speed = e.speed;
      if (now < (e.slowUntil || 0)) speed *= 1 - e.slowPct;
      const dx = px - e.x, dy = py - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.setVelocity(dx / d * speed, dy / d * speed);
      e.setFlipX(dx < 0);
      this.animateFigure(e, true);
    });
  }

  // Článek zdi ringu jde na svůj slot VŽDY zvenku, nikdy přes vnitřek arény:
  //  1) kdo je uvnitř kruhu, nejkratší cestou (radiálně) rychle ustoupí ven,
  //  2) po obvodu (vně kruhu) dojde ke svému slotu.
  // Na slotu stojí a kouká do arény na hrdinu.
  moveRingWallEnemy(e, now) {
    const ARRIVED = 6;          // px od slotu = na místě
    const STARTS_STEPPING = 14; // px — stojící se do slotu jen posune, krok začne až o tolik dál
    const INSIDE_MARGIN = 8;    // px — kdo je hlouběji uvnitř kruhu, jde nejdřív ven
    const ON_SLOT_ANGLE = 0.12; // rad — už je u svého úhlu, zbytek dojde přímo
    const MAX_ORBIT_STEP = 0.5; // rad — jak daleko po obvodu míří další mezicíl
    const ORBIT_OUTSIDE = 10;   // px vně kruhu, po kterých obchází

    const toSlotX = e.ringX - e.x, toSlotY = e.ringY - e.y;
    const toSlot = Math.hypot(toSlotX, toSlotY);
    // Smršťující se aréna a tlačenice stojícího pořád postrkují kousek za ARRIVED; bez druhé meze
    // by cukal mezi stáním a krokem.
    const isStanding = e.anims.getName().startsWith('stand-');
    this.animateFigure(e, toSlot > (isStanding ? STARTS_STEPPING : ARRIVED));
    if (toSlot <= ARRIVED) { e.setVelocity(0, 0); e.setFlipX(this.player.x < e.x); return; }

    const balance = PS.BALANCE;
    const speed = now < this.ringFormUntil
      ? Math.max(balance.arenaFormSpeed.min, e.speed * balance.arenaFormSpeed.mult)
      : Math.max(e.speed, balance.arenaWallSpeedMin);
    let dirX = toSlotX / toSlot, dirY = toSlotY / toSlot; // výchozí: přímo na slot
    const arena = this.bossFight;
    if (arena) {
      const fromCenterX = e.x - arena.cx, fromCenterY = e.y - arena.cy;
      const fromCenter = Math.hypot(fromCenterX, fromCenterY) || 1;
      const angleToSlot = Phaser.Math.Angle.Wrap(e.ringAngle - Math.atan2(fromCenterY, fromCenterX));
      if (fromCenter < arena.r - INSIDE_MARGIN) {
        // uvnitř arény → radiálně ven na okraj
        dirX = fromCenterX / fromCenter; dirY = fromCenterY / fromCenter;
      } else if (Math.abs(angleToSlot) > ON_SLOT_ANGLE) {
        // obíhat vně kruhu směrem ke slotu (mezicíl kus po obvodu)
        const stepAngle = Math.atan2(fromCenterY, fromCenterX)
          + Phaser.Math.Clamp(angleToSlot, -MAX_ORBIT_STEP, MAX_ORBIT_STEP);
        const wx = arena.cx + Math.cos(stepAngle) * (arena.r + ORBIT_OUTSIDE) - e.x;
        const wy = arena.cy + Math.sin(stepAngle) * (arena.r + ORBIT_OUTSIDE) - e.y;
        const wd = Math.hypot(wx, wy) || 1;
        dirX = wx / wd; dirY = wy / wd;
      }
    }
    e.setVelocity(dirX * speed, dirY * speed);
    e.setFlipX(this.player.x < e.x); // kouká do arény na hrdinu
  }

  // ---------- poškození a efekty na nepřátelích ----------
  dealDamage(enemy, base, opts = {}) {
    if (!enemy || !enemy.active) return;
    if (enemy.ringWall) return; // zeď ringu je během souboje s bossem nezranitelná
    let dmg = base * this.stats.dmgMult;
    if (enemy.isBoss) dmg *= this.stats.bossDmgMult; // upgrade „beef s headlinerem"
    if (this.gameTime < this.buffDmgUntil) dmg *= 1 + this.buffDmgBonus; // klíč-damage
    let crit = false;
    if (!opts.noCrit && Math.random() < this.stats.critChance) {
      dmg *= this.stats.critMult;
      crit = true;
    }
    if (!Number.isFinite(dmg)) return; // pojistka: NaN/Infinity by zaneslo HP do NaN (nepřítel by „nešel zabít")
    enemy.hp -= dmg;
    if (!opts.noFlash) {
      this.flashHit(enemy);
      this.showDamage(enemy.x, enemy.y, dmg, crit);
      PS.Audio.hit();
    }
    if (opts.slow) this.applySlow(enemy, opts.slow.pct, opts.slow.dur);
    if (opts.dot) {
      enemy.dotDps = opts.dot.dps;
      enemy.dotUntil = this.gameTime + opts.dot.dur * 1000;
      enemy.dotSource = opts.source; // ať DoT tiky kreditují správnou zbraň
    }
    if (opts.knockback) this.knockback(enemy, opts.knockback);
    if (opts.stun && Math.random() < opts.stun.chance) {
      enemy.stunUntil = this.gameTime + opts.stun.dur * 1000;
    }
    // statistiky zbraní — zapiš odvedený damage (bez overkillu) a případný kill
    const killed = enemy.hp <= 0;
    if (opts.source) {
      const before = enemy.hp + dmg; // hp před tímto zásahem
      this.creditWeapon(opts.source, Math.max(0, Math.min(dmg, before)), killed);
    }
    if (killed) this.killEnemy(enemy);
  }

  // poškození bez násobičů a efektů (klíč-čistka)
  rawDamage(enemy, dmg) {
    if (!enemy || !enemy.active) return;
    if (enemy.ringWall) return; // zeď ringu nezraní ani čistka
    enemy.hp -= dmg;
    this.flashHit(enemy);
    this.showDamage(enemy.x, enemy.y, dmg, false);
    if (enemy.hp <= 0) this.killEnemy(enemy);
  }

  // přičti zbrani odvedený damage a případný kill (pro statistiky na konci hry)
  creditWeapon(id, dmg, killed) {
    const st = this.weaponStats[id] || (this.weaponStats[id] = { damage: 0, kills: 0 });
    st.damage += dmg;
    if (killed) st.kills++;
  }

  // Zpomalení se nekumuluje — platí nejsilnější. Stejně silné jen prodlouží běžící,
  // kratší ho nezkrátí.
  applySlow(enemy, pct, dur) {
    const now = this.gameTime;
    const until = now + dur * 1000;
    const running = (enemy.slowUntil || 0) >= now;
    if (!running || pct > enemy.slowPct) {
      enemy.slowPct = pct;
      enemy.slowUntil = until;
    } else if (pct === enemy.slowPct) {
      enemy.slowUntil = Math.max(enemy.slowUntil, until);
    }
  }

  // Odhoz síly 1 (malý) – 4 (obrovský) směrem od hrdiny. Vyšší úrovně
  // nepřátel a bossové odolávají (anti-AFK) — vzorec v PS.BALANCE.knockback.
  knockback(enemy, strength) {
    const kb = PS.BALANCE.knockback;
    const resist = enemy.isBoss ? kb.bossResist : 1 / (1 + kb.resistPerLevel * (enemy.level - 1));
    const speed = (kb.speed + strength * kb.speedPerStrength) * resist;
    const durMs = (kb.durMs + strength * kb.durMsPerStrength) * resist;
    const a = Phaser.Math.Angle.Between(this.player.x, this.player.y, enemy.x, enemy.y);
    enemy.setVelocity(Math.cos(a) * speed, Math.sin(a) * speed);
    enemy.kbUntil = this.gameTime + durMs;
  }

  updateDots(dt) {
    this.dotAcc += dt;
    if (this.dotAcc < PS.BALANCE.dotTick) return;
    const step = this.dotAcc;
    this.dotAcc = 0;
    const now = this.gameTime;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || (e.dotUntil || 0) < now) return;
      this.dealDamage(e, e.dotDps * step, { noCrit: true, noFlash: true, source: e.dotSource });
    });
  }

  killEnemy(enemy) {
    this.kills++;
    this.killEmitter.explode(6, enemy.x, enemy.y);
    if (enemy.isBoss) {
      this.onBossKilled(enemy);
    } else {
      this.dropGem(enemy.x, enemy.y, enemy.xp);
      // upgrade „dokalování cizích piv" — šance na +1 HP za kill (bossové ne)
      if (this.stats.killHealChance && Math.random() < this.stats.killHealChance) {
        this.hp = Math.min(this.stats.maxHp, this.hp + 1);
      }
      PS.Audio.kill();
    }
    enemy.disableBody(true, true);
  }

  // Poražený boss rozsype gemy, nechá klíč-nesmrtelnost (záchrana před davem
  // po souboji) a ukončí souboj — ring se rozpadne.
  onBossKilled(boss) {
    this.scatterBossGems(boss);
    const immortal = PS.POWERUPS.find(p => p.id === 'immortal');
    if (immortal) this.spawnPowerupAt(immortal, boss.x, boss.y);
    this.events.emit('announce', { text: `${boss.bossName} PORAŽEN!`, color: PS.COLORS.yellow });
    this.cameras.main.shake(250, 0.008);
    this.fxCircle(boss.x, boss.y, 110, PS.COLORS.yellow);
    this.burstConfetti(boss.x, boss.y, 50);
    PS.Audio.bossDead();
    if (this.bossFight && this.bossFight.boss === boss) this.endBossFight();
  }

  // gemy do soustředných kruhů, ať nejsou na hromadě a líp se sbírají
  scatterBossGems(boss) {
    const gems = PS.BALANCE.bossGems;
    gems.radii.forEach(radius => {
      for (let i = 0; i < gems.perRing; i++) {
        const a = i / gems.perRing * Math.PI * 2;
        this.dropGem(boss.x + Math.cos(a) * radius, boss.y + Math.sin(a) * radius, boss.xp);
      }
    });
  }

  // ---------- zóny (kaluže, tagy, střepy) ----------
  addZone(cfg) {
    const zone = {
      x: cfg.x, y: cfg.y, r: cfg.r,
      until: this.gameTime + cfg.dur * 1000,
      tickDmg: cfg.tickDmg || 0,
      tick: cfg.tick || PS.BALANCE.zoneTick,
      slowPct: cfg.slowPct || 0,
      source: cfg.source || null, // zbraň, která zónu položila (statistiky)
      tickAcc: 0,
      img: this.add.image(cfg.x, cfg.y, 'splat')
        .setTint(cfg.tint).setAlpha(cfg.alpha || 0.4)
        .setScale(cfg.r * 2 / 64).setDepth(2),
    };
    // nápis na skvrně (tag Don G: "DON") — sprej font + kontrastní barva, lehce nakřivo
    if (cfg.label) {
      const c = PS.UI.contrastText(cfg.tint);
      zone.label = this.add.text(cfg.x, cfg.y, cfg.label, {
        fontFamily: PS.UI.FONT_TAG, fontSize: Math.round(cfg.r * 0.8) + 'px',
        color: c.color, stroke: c.stroke, strokeThickness: Math.max(2, Math.round(cfg.r * 0.06)),
      }).setOrigin(0.5).setDepth(2).setRotation((Math.random() - 0.5) * 0.5);
    }
    this.zones.push(zone);
    return zone;
  }

  removeZone(zone) { zone.until = 0; }

  updateZones(dt) {
    const now = this.gameTime;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zone = this.zones[i];
      if (now > zone.until) {
        zone.img.destroy();
        if (zone.label) zone.label.destroy();
        this.zones.splice(i, 1);
        continue;
      }
      zone.tickAcc += dt;
      if (zone.tickAcc < zone.tick) continue;
      zone.tickAcc = 0;
      this.enemiesInCircle(zone.x, zone.y, zone.r).forEach(e => {
        if (zone.tickDmg) this.dealDamage(e, zone.tickDmg, { noCrit: true, noFlash: true, source: zone.source });
        if (zone.slowPct) this.applySlow(e, zone.slowPct, PS.BALANCE.zoneSlowDur);
      });
    }
  }

  // ---------- prostorové dotazy ----------
  // Zeď ringu (e.ringWall) všechny dotazy ignorují — útoky míří jen do arény.
  // Dotazy útoků počítají i s tělem nepřítele (PS.BALANCE.enemyHitPad).
  nearestEnemy(range) {
    return this.nearestEnemyTo(this.player.x, this.player.y, range);
  }

  // nejbližší nepřítel k bodu; exclude = Set už zasažených (odrazy vajglů)
  nearestEnemyTo(x, y, range, exclude) {
    let best = null, bestD = range * range;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || e.ringWall || (exclude && exclude.has(e))) return;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    });
    return best;
  }

  // k nejbližších aktivních nepřátel v dosahu (vzestupně dle vzdálenosti);
  // exclude = Set nepřátel k přeskočení (lahváč cílí každý hod na jiného)
  nearestEnemies(range, k, exclude) {
    const px = this.player.x, py = this.player.y, r2 = range * range;
    const found = [];
    this.enemies.children.iterate(e => {
      if (!e || !e.active || e.ringWall || (exclude && exclude.has(e))) return;
      const d = (e.x - px) ** 2 + (e.y - py) ** 2;
      if (d <= r2) found.push({ e, d });
    });
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, k).map(o => o.e);
  }

  enemiesInCircle(x, y, r) {
    const out = [];
    const rr = (r + PS.BALANCE.enemyHitPad.radius) ** 2;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || e.ringWall) return;
      if ((e.x - x) ** 2 + (e.y - y) ** 2 <= rr) out.push(e);
    });
    return out;
  }

  enemiesInCone(dir, halfAngle, range) {
    const out = [];
    const px = this.player.x, py = this.player.y;
    const rr = (range + PS.BALANCE.enemyHitPad.reach) ** 2;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || e.ringWall) return;
      if ((e.x - px) ** 2 + (e.y - py) ** 2 > rr) return;
      const a = Phaser.Math.Angle.Between(px, py, e.x, e.y);
      if (Math.abs(Phaser.Math.Angle.Wrap(a - dir)) <= halfAngle) out.push(e);
    });
    return out;
  }

  // nepřátelé v paprsku od hrdiny, seřazení od nejbližšího
  enemiesInBeam(dir, range, width) {
    const found = [];
    const px = this.player.x, py = this.player.y;
    const ux = Math.cos(dir), uy = Math.sin(dir);
    const pad = PS.BALANCE.enemyHitPad;
    const halfW = width / 2 + pad.radius;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || e.ringWall) return;
      const dx = e.x - px, dy = e.y - py;
      const along = dx * ux + dy * uy;            // průmět na osu paprsku
      if (along < 0 || along > range + pad.reach) return;
      const perp = Math.abs(dx * uy - dy * ux);    // kolmá vzdálenost
      if (perp <= halfW) found.push({ e, along });
    });
    found.sort((a, b) => a.along - b.along);
    return found.map(o => o.e);
  }

  // bod oříznutý tak, aby ležel aspoň `margin` px od okraje mapy
  clampToMap(x, y, margin) {
    const mapSize = PS.BALANCE.mapSize;
    return {
      x: Phaser.Math.Clamp(x, margin, mapSize - margin),
      y: Phaser.Math.Clamp(y, margin, mapSize - margin),
    };
  }

  // ---------- pool objektů ----------
  // Skupiny recyklují mrtvé objekty místo vytváření nových. Pozor: group.get()
  // recyklovanému objektu nenastaví texturu, jen pozici.
  revive(obj, x, y) {
    obj.setActive(true).setVisible(true);
    obj.body.enable = true;
    obj.body.reset(x, y);
  }

  recycle(obj) { obj.disableBody(true, true); }

  // ---------- projektily ----------
  fireProjectile(cfg) {
    const p = this.projectiles.get(this.player.x, this.player.y, cfg.texture);
    if (!p) return;
    // Pool: recyklované střele zůstává textura i tělo té předchozí — vajgl by bez
    // tohohle vypadal a zasahoval jako obláček dýmu a naopak.
    p.setTexture(cfg.texture);
    p.body.setSize(); // bez rozměrů = podle nové textury
    this.revive(p, this.player.x, this.player.y);
    p.setDepth(8);
    p.dmg = cfg.dmg;
    p.pierce = cfg.pierce;
    p.life = cfg.life;
    p.speed = cfg.speed;
    p.homing = !!cfg.homing;
    p.homingTurn = cfg.homingTurn || 0;  // rad/s — jak ostře se stáčí za cílem
    p.target = cfg.target || null;
    p.effects = cfg.effects || {};
    p.source = cfg.source || null;       // zbraň projektilu (statistiky)
    p.bounces = cfg.bounces || 0;        // odrazy mezi nepřáteli (vajgly)
    p.bounceRange = cfg.bounceRange || 0;
    p.bounceMinLife = cfg.bounceMinLife || 0;
    p.boxBounce = cfg.boxBounce || null; // odrazy od stěn boxu kolem hrdiny (dým)
    p.rehit = cfg.boxBounce ? cfg.boxBounce.rehit : 0; // re-hit cooldown pro pierce
    p.trail = cfg.trail || null; // dým: zpomalující clona za obláčkem
    p.trailAcc = 0;
    p.setAlpha(1); // pooling: dým pulzuje alfu → recyklovaný projektil resetovat
    p.hitSet = new Set();
    p.hitTimes = p.rehit ? new Map() : null; // kdy naposled zasáhl koho (re-hit)
    if (cfg.target) {
      this.physics.moveToObject(p, cfg.target, cfg.speed);
    } else {
      // bez cíle letí rovně daným směrem (VS styl)
      p.setVelocity(Math.cos(cfg.dir) * cfg.speed, Math.sin(cfg.dir) * cfg.speed);
    }
    p.setRotation(Math.atan2(p.body.velocity.y, p.body.velocity.x));
  }

  updateProjectiles(dt) {
    this.projectiles.children.iterate(p => {
      if (!p || !p.active) return;
      p.life -= dt;
      if (p.life <= 0) { this.recycle(p); return; }
      if (p.homing && p.target && p.target.active) this.steerToTarget(p, dt);
      if (p.boxBounce) this.rollSmokeCloud(p, dt); // odrazy od boxu má jen obláček dýmu
    });
  }

  // samonaváděná střela se postupně stáčí za svým cílem
  steerToTarget(p, dt) {
    const desired = Math.atan2(p.target.y - p.y, p.target.x - p.x);
    const angle = Phaser.Math.Angle.RotateTo(p.body.velocity.angle(), desired, p.homingTurn * dt);
    const speed = p.body.velocity.length();
    p.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
    p.setRotation(angle);
  }

  // Obláček dýmu: odráží se od stěn neviditelného čtverce vycentrovaného na
  // hrdinu, valí se (rotace + pulzování) a za sebou nechává zpomalující clonu.
  rollSmokeCloud(p, dt) {
    const half = p.boxBounce.half;
    const rx = p.x - this.player.x, ry = p.y - this.player.y;
    let vx = p.body.velocity.x, vy = p.body.velocity.y, hit = false;
    if (rx > half && vx > 0) { vx = -vx; hit = true; }
    else if (rx < -half && vx < 0) { vx = -vx; hit = true; }
    if (ry > half && vy > 0) { vy = -vy; hit = true; }
    else if (ry < -half && vy < 0) { vy = -vy; hit = true; }
    if (hit) p.setVelocity(vx, vy);
    p.rotation += 0.9 * dt;
    p.setAlpha(0.7 + 0.25 * Math.sin(this.gameTime / 170 + p.x));
    if (p.trail) {
      p.trailAcc += dt;
      if (p.trailAcc >= p.trail.every) {
        p.trailAcc = 0;
        this.addZone({
          x: p.x, y: p.y, r: p.trail.r, dur: p.trail.dur,
          slowPct: p.trail.slow, tint: 0x9fb8c8, alpha: 0.22,
        });
      }
    }
  }

  projectileHit(proj, enemy) {
    if (!proj.active || !enemy.active) return;
    if (enemy.ringWall) return; // projektily zdí ringu prolétají (nestojí pierce)

    // dým: probodává donekonečna, stejného nepřítele může zasáhnout opakovaně
    // po `rehit` s (žádné odrazy mezi nepřáteli — jen od stěn boxu)
    if (proj.rehit) {
      const now = this.gameTime;
      const last = proj.hitTimes.get(enemy); // undefined = tohohle nepřítele ještě nezasáhl
      if (last !== undefined && now - last < proj.rehit * 1000) return;
      proj.hitTimes.set(enemy, now);
      this.dealDamage(enemy, proj.dmg, Object.assign({ source: proj.source }, proj.effects));
      return;
    }

    if (proj.hitSet.has(enemy)) return; // stejný cíl jen jednou
    proj.hitSet.add(enemy);
    this.dealDamage(enemy, proj.dmg, Object.assign({ source: proj.source }, proj.effects));

    // odraz na dalšího nepřítele v okolí (vajgly)
    if (proj.bounces > 0) {
      const next = this.nearestEnemyTo(proj.x, proj.y, proj.bounceRange, proj.hitSet);
      if (next) {
        proj.bounces -= 1;
        proj.target = next;
        proj.homing = true;
        proj.life = Math.max(proj.life, proj.bounceMinLife); // ať odraz stihne doletět
        this.physics.moveToObject(proj, next, proj.body.velocity.length() || proj.speed);
        return;
      }
    }
    proj.pierce -= 1;
    if (proj.pierce < 0) this.recycle(proj);
  }

  updateEnemyProjectiles(dt) {
    this.enemyProjectiles.children.iterate(p => {
      if (!p || !p.active) return;
      p.life -= dt;
      if (p.life <= 0) this.recycle(p);
    });
  }

  // ---------- zásahy hráče ----------
  touchEnemy(enemy) {
    if (!enemy.active) return;
    this.hitPlayer(enemy.isBoss ? enemy.dmg * PS.BALANCE.bossContactDmgMult : enemy.dmg);
  }

  hitPlayer(dmg) {
    if (this.isGameOver) return;
    const now = this.gameTime;
    if (now < this.immortalUntil) return; // klíč-nesmrtelnost
    if (now < this.invulnUntil) return;
    PS.Audio.playerHit();
    this.invulnUntil = now + PS.BALANCE.player.hitInvulnMs;

    this.hp -= dmg * this.stats.armorMult;
    this.flashPlayer(0xff4444, 120);
    this.cameras.main.shake(90, 0.004);
    if (this.hp <= 0) this.gameOver();
  }

  // ---------- boss aréna (ring nepřátel) ----------
  // Při příchodu bosse se živí nepřátelé seběhnou na kruh kolem hrdiny a utvoří
  // nezranitelnou zeď. Hrdina bojuje jen s bossem (a případnými vyvolanci
  // Haadese); ring nelze prorazit — clampToArena. Po smrti bosse se zeď
  // rozpustí a nepřátelé pokračují v normálním útoku.
  startBossFight(cx, cy) {
    const balance = PS.BALANCE, r = balance.arenaRadius;
    // boss se přidá až chvíli po uzavření ringu (Spawner.placeBoss);
    // od startedAt se počítá postupné STAHOVÁNÍ arény (updateArena)
    this.bossFight = { boss: null, cx, cy, r, startedAt: this.gameTime };
    this.ringFormUntil = this.gameTime + balance.arenaFormMs; // sprint: ring se uzavře rychle

    this.arenaFx = this.add.graphics().setDepth(2);
    this.drawArena();

    const slotCount = Math.floor(Math.PI * 2 * r / balance.arenaSlotGap);
    const taken = this.assignRingSlots(slotCount);
    this.fillEmptyRingSlots(taken);

    this.events.emit('announce', { text: 'RING SE UZAVÍRÁ!', color: PS.COLORS.pink });
  }

  // Sloty po obvodu: živý nepřítel zabere nejbližší volný slot ke svému úhlu
  // (necestuje křížem); nejbližší ke středu vybírají první, kdo se nevejde,
  // tiše zmizí (bez XP). Vrací, které sloty jsou obsazené.
  assignRingSlots(slots) {
    const { cx, cy } = this.bossFight;
    const alive = [];
    this.enemies.children.iterate(e => {
      if (e && e.active && !e.isBoss) alive.push(e);
    });
    const distSqFromCenter = e => (e.x - cx) ** 2 + (e.y - cy) ** 2;
    alive.sort((a, b) => distSqFromCenter(a) - distSqFromCenter(b));

    const taken = new Array(slots).fill(false);
    alive.forEach((e, i) => {
      if (i >= slots) { e.disableBody(true, true); return; } // přebytek zmizí
      // úhel ve stejném rozsahu 0…2π jako sloty
      const angle = Phaser.Math.Angle.Normalize(Phaser.Math.Angle.Between(cx, cy, e.x, e.y));
      const k = this.nearestFreeSlot(taken, angle / (Math.PI * 2) * slots);
      taken[k] = true;
      this.makeRingWall(e, k / slots * Math.PI * 2);
    });
    return taken;
  }

  // Prázdné sloty doplní čerství nepřátelé (síla jako ve stálém proudu);
  // spawnou se kus za ringem a doběhnou na místo.
  fillEmptyRingSlots(taken) {
    const balance = PS.BALANCE, { cx, cy, r } = this.bossFight;
    const slots = taken.length;
    const tier = this.spawner.tier();
    for (let k = 0; k < slots; k++) {
      if (taken[k]) continue;
      const angle = k / slots * Math.PI * 2;
      const strength = this.spawner.pickStrength(tier, balance.trickleMix);
      const dist = r + Phaser.Math.FloatBetween(balance.arenaFillDist.min, balance.arenaFillDist.max);
      const pos = this.clampToMap(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist,
        balance.mapEdgeMargin.enemy);
      const e = this.spawner.spawnEnemyAt(strength, pos.x, pos.y);
      if (e) this.makeRingWall(e, angle);
    }
  }

  // neonový okraj arény v jejím aktuálním poloměru
  drawArena() {
    const arena = this.bossFight;
    this.arenaFx.clear();
    this.arenaFx.lineStyle(5, PS.COLORS.pink, 0.3);
    this.arenaFx.strokeCircle(arena.cx, arena.cy, arena.r);
  }

  // index volného slotu nejblíž pozici `slotPos` (zlomkový index), hledá střídavě
  // na obě strany; volající zaručí, že aspoň jeden slot volný je
  nearestFreeSlot(taken, slotPos) {
    const count = taken.length;
    const start = Math.round(slotPos);
    for (let step = 0; step < count; step++) {
      for (const k of [start + step, start - step]) {
        const slot = ((k % count) + count) % count;
        if (!taken[slot]) return slot;
      }
    }
    return -1;
  }

  // z nepřítele se stane článek zdi ringu
  makeRingWall(e, angle) {
    const { cx, cy, r } = this.bossFight;
    e.ringWall = true;
    e.ringAngle = angle; // pro obíhání po obvodu (formace zvenku)
    e.ringX = cx + Math.cos(angle) * r;
    e.ringY = cy + Math.sin(angle) * r;
    // zeď je nezranitelná — stavové efekty z předchozího boje pryč
    e.slowUntil = 0; e.dotUntil = 0; e.kbUntil = 0; e.stunUntil = 0;
  }

  // Aréna se během souboje POMALU stahuje (časový tlak, souboj nejde natahovat
  // a léčit se) podle arenaShrinkDelay / arenaShrinkDur v PS.BALANCE. Zeď ringu
  // se stahuje s ní (přepočet slotů z ringAngle), okraj arény se překresluje.
  updateArena() {
    const arena = this.bossFight, balance = PS.BALANCE;
    const t = (this.gameTime - arena.startedAt) / 1000 - balance.arenaShrinkDelay;
    if (t <= 0) return;
    const k = Phaser.Math.Clamp(t / balance.arenaShrinkDur, 0, 1);
    const r = balance.arenaRadius - (balance.arenaRadius - balance.arenaMinRadius) * k;
    if (arena.r - r < 0.5) return; // beze změny (po doběhnutí stahování)
    arena.r = r;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || !e.ringWall) return;
      e.ringX = arena.cx + Math.cos(e.ringAngle) * r;
      e.ringY = arena.cy + Math.sin(e.ringAngle) * r;
    });
    if (this.arenaFx) this.drawArena();
  }

  // Hrdina nemůže ring prorazit: vrátí se kousek DOVNITŘ hranice (ne přesně
  // na ni — jinak ho zaokrouhlení drží „venku" a klamp mu každý snímek nuluje
  // rychlost = trvalé zamrznutí) a z rychlosti se odřízne jen radiální složka
  // ven — klouzání podél zdi zůstává.
  clampToArena() {
    const { cx, cy, r } = this.bossFight;
    const dx = this.player.x - cx, dy = this.player.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const WALL_GAP = 24; // px — hrdina smí až těsně ke zdi, ať na něj kontaktní damage ringu dosáhne
    const maxD = r - WALL_GAP;
    if (d <= maxD) return;
    const nx = dx / d, ny = dy / d;
    const v = this.player.body.velocity;
    const radial = v.x * nx + v.y * ny; // složka rychlosti směrem ven
    const tvx = radial > 0 ? v.x - radial * nx : v.x;
    const tvy = radial > 0 ? v.y - radial * ny : v.y;
    this.player.body.reset(cx + nx * (maxD - 0.5), cy + ny * (maxD - 0.5));
    this.player.setVelocity(tvx, tvy);
  }

  // boss poražen — ring se rozpustí a dav se vrhne na hrdinu
  endBossFight() {
    this.bossFight = null;
    if (this.arenaFx) { this.arenaFx.destroy(); this.arenaFx = null; }
    this.enemies.children.iterate(e => { if (e && e.active) e.ringWall = false; });
    this.events.emit('announce', { text: 'RING SE ROZPADL!', color: PS.COLORS.green });
  }

  // ---------- útoky bossů ----------
  // parametry útoku podle mechaniky bosse (PS.BOSSES[].attack)
  bossAttackDef(mechanic) {
    return PS.BOSSES.find(b => b.mechanic === mechanic).attack;
  }

  updateBosses(dt) {
    if (this.gameTime < this.freezeUntil) return; // zmražení bossové neútočí
    const px = this.player.x, py = this.player.y;
    this.enemies.children.iterate(e => {
      if (!e || !e.active || !e.isBoss) return;
      e.attackAcc += dt;
      const attack = this.bossAttackDef(e.mechanic);
      if (e.attackAcc < attack.every) return;
      if (Phaser.Math.Distance.Between(e.x, e.y, px, py) >= attack.range) return;
      e.attackAcc = 0;
      switch (e.mechanic) {
        case 'projectiles': this.bossSpitTeeth(e); break; // Kato
        case 'pushwave': this.bossPushwave(e); break;     // Rohony
        case 'meleeswing': this.bossSwing(e); break;      // Churaq
        case 'summoner': this.bossSummon(e); break;       // Haades
        case 'hypnosis': this.bossHypnosis(e); break;     // Schýza
      }
    });
  }

  // Kato — vějíř zubů na hrdinu, širší s každou úrovní bosse
  bossSpitTeeth(boss) {
    const attack = this.bossAttackDef('projectiles');
    const base = Phaser.Math.Angle.Between(boss.x, boss.y, this.player.x, this.player.y);
    const count = attack.teeth + (boss.level - 1) * attack.teethPerLevel;
    for (let i = 0; i < count; i++) {
      const tooth = this.enemyProjectiles.get(boss.x, boss.y, 'tooth');
      if (!tooth) return;
      this.revive(tooth, boss.x, boss.y);
      tooth.setDepth(8);
      tooth.dmg = boss.dmg * attack.dmgMult;
      tooth.life = attack.life;
      const a = base + (i - (count - 1) / 2) * attack.spread;
      tooth.setVelocity(Math.cos(a) * attack.speed, Math.sin(a) * attack.speed);
      tooth.setRotation(a);
    }
  }

  // Rohony — zvuková vlna hrdinu odhodí, ale nezraní
  bossPushwave(boss) {
    const attack = this.bossAttackDef('pushwave');
    // expandující prstenec (kreslíme lokálně na 0,0 — scaluje se od originu graphics)
    const ring = this.add.graphics({ x: boss.x, y: boss.y }).setDepth(7);
    ring.lineStyle(6, 0xb44cff, 0.7);
    ring.strokeCircle(0, 0, 40);
    this.tweens.add({
      targets: ring, scaleX: 7, scaleY: 7, alpha: 0,
      duration: 450,
      onComplete: () => ring.destroy(),
    });

    const dist = Phaser.Math.Distance.Between(boss.x, boss.y, this.player.x, this.player.y);
    if (dist < attack.range) {
      const a = Phaser.Math.Angle.Between(boss.x, boss.y, this.player.x, this.player.y);
      this.player.setVelocity(Math.cos(a) * attack.pushSpeed, Math.sin(a) * attack.pushSpeed);
      this.playerKbUntil = this.gameTime + attack.pushMs;
    }
  }

  // Churaq — velký, ale DODGEOVATELNÝ švih pálkou: nejdřív telegraf (náběh +
  // nebezpečná výseč zaměřená na hrdinu), po náběhu teprve švihne. ZÁMĚRNĚ bez
  // knockbacku: melee hrdina bez útoku na dálku musí zůstat nablízku — odhoz
  // a ztráta kontroly by ho každou chvíli vystrkaly z dosahu a boss by byl
  // prakticky neporazitelný. Kdo vyběhne z výseče, uhne úplně; kdo zůstane
  // stát, schytá střední damage, ale neztratí pozici a může dál útočit.
  bossSwing(boss) {
    const attack = this.bossAttackDef('meleeswing');
    const range = attack.swingRange, half = Phaser.Math.DegToRad(attack.swingAngle / 2);
    const dir = Phaser.Math.Angle.Between(boss.x, boss.y, this.player.x, this.player.y);
    // telegraf: zásahová výseč po celý náběh + lehký otřes (varování)
    this.fxSwingWarning(boss, dir, half, range, attack.windupMs);
    this.cameras.main.shake(120, 0.003);
    this.time.delayedCall(attack.windupMs, () => {
      // klíč-freeze sebraný během náběhu švih zruší, stejně jako zmražení bossové nezačnou nový
      if (this.isGameOver || !boss.active || this.gameTime < this.freezeUntil) return;
      this.fxBatSwing(boss.x, boss.y, dir, range, half); // samotný švih
      this.cameras.main.shake(160, 0.006);
      const dx = this.player.x - boss.x, dy = this.player.y - boss.y;
      if (Math.hypot(dx, dy) < range
        && Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - dir)) <= half) {
        this.hitPlayer(boss.dmg * attack.dmgMult);
      }
    });
  }

  // Haades — vyvolá pikaře vyšších úrovní kolem sebe
  bossSummon(boss) {
    const attack = this.bossAttackDef('summoner');
    this.fxCircle(boss.x, boss.y, 90, 0x9933ff);
    const type = PS.ENEMIES.find(t => t.id === attack.summonEnemy);
    const levelBonus = boss.level - 1; // vyšší úroveň bosse vyvolá silnější
    attack.summonLevels.forEach(level => {
      const a = Math.random() * Math.PI * 2;
      const pos = this.clampToMap(boss.x + Math.cos(a) * attack.summonR, boss.y + Math.sin(a) * attack.summonR,
        PS.BALANCE.mapEdgeMargin.enemy);
      this.spawner.spawnEnemyAt(PS.enemyStrength(type, level + levelBonus), pos.x, pos.y);
    });
  }

  // Schýza — hypnóza hrdinu zmrazí a zraní; hrdina zůstane fialový po celé omráčení.
  // Obrazovka blikne vždy (útok proběhl), i když ho nesmrtelný hrdina ustojí.
  bossHypnosis(boss) {
    const attack = this.bossAttackDef('hypnosis');
    this.cameras.main.flash(300, 120, 40, 200);
    if (this.gameTime < this.immortalUntil) return; // klíč-nesmrtelnost chrání i před omráčením
    this.playerStunUntil = this.gameTime + attack.stunMs;
    this.hitPlayer(boss.dmg * attack.dmgMult);
    this.flashPlayer(PS.COLORS.purple, attack.stunMs);
  }

  // ---------- XP a level-up ----------
  dropGem(x, y, value) {
    const gem = this.gems.get(x, y, 'gem');
    if (!gem) {
      this.overflowXp += value; // pool plný — XP se přičte k příštímu gemu
      return;
    }
    this.revive(gem, x, y);
    gem.value = value + this.overflowXp;
    this.overflowXp = 0;
    gem.magnetized = false;
    gem.setDepth(3);
  }

  // Gemy blízko hrdiny se seberou, ostatní sebratelné věci (gemy i klíčky)
  // přitahuje magnet. Klíčky sebere až překryv s hráčem (collectPowerup).
  updatePickups() {
    const px = this.player.x, py = this.player.y;
    const magnetSq = this.stats.magnet * this.stats.magnet;
    const gemR = PS.BALANCE.pickup.gemR;
    this.gems.children.iterate(g => {
      if (!g || !g.active) return;
      const distSq = (g.x - px) ** 2 + (g.y - py) ** 2;
      if (distSq < gemR * gemR) { this.collectGem(g); return; }
      this.pullTowardPlayer(g, distSq, magnetSq);
    });
    this.powerups.children.iterate(p => {
      if (!p || !p.active) return;
      this.pullTowardPlayer(p, (p.x - px) ** 2 + (p.y - py) ** 2, magnetSq);
    });
  }

  // po klíči-magnetu letí věc k hrdinovi odkudkoli a rychleji, jinak jen v dosahu magnetu
  pullTowardPlayer(item, distSq, magnetSq) {
    const pickup = PS.BALANCE.pickup;
    if (item.magnetized) this.physics.moveToObject(item, this.player, pickup.magnetKeyPullSpeed);
    else if (distSq < magnetSq) this.physics.moveToObject(item, this.player, pickup.pullSpeed);
    else item.setVelocity(0, 0);
  }

  collectGem(gem) {
    this.xp += gem.value * this.stats.xpMult;
    gem.disableBody(true, true);
    PS.Audio.gem();
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = PS.BALANCE.xpForLevel(this.level);
      this.pendingLevelUps++;
    }
    if (this.pendingLevelUps > 0 && !this.levelUpOpen) {
      // vše vymaxováno → není z čeho vybírat; NEOTVÍRAT overlay (zasekl by hru
      // navždy — prázdná obrazovka bez karet nejde zavřít)
      if (this.upgradePool({ includeNewWeapons: true }).length === 0) { this.pendingLevelUps = 0; return; }
      this.openLevelUp();
    }
  }

  openLevelUp() {
    this.levelUpOpen = true;
    // záblesk a konfety pouští LevelUpScene až při zavření — za pauzy by zamrzly
    this.scene.pause();
    this.scene.launch('LevelUp');
    PS.Audio.levelup();
  }

  // Všechno, čím jde hrdinu teď vylepšit: { type, id, perkId?, weight }.
  // Vylepšení už vlastněných útoků (level i perky) mají vyšší váhu než nové
  // útoky a pasivky — zejména v prvních levelech, aby šel rozvíjet startovní
  // útok (PS.BALANCE.weaponUpWeight). Respektuje stropy útoků, perků a pasivek.
  // includeNewWeapons: nabízet i útoky, které hrdina ještě nemá (level-up ano, Runda ne).
  upgradePool({ includeNewWeapons }) {
    const balance = PS.BALANCE;
    const weaponWeight = balance.weaponUpWeight(this.level);
    const pool = [];
    if (includeNewWeapons && this.weapons.length < balance.maxWeapons) {
      Object.keys(PS.ATTACKS).forEach(id => {
        if (!this.weaponById(id)) pool.push({ type: 'newWeapon', id, weight: 1 });
      });
    }
    this.weapons.forEach(w => {
      if (w.level < balance.weaponMaxLevel) pool.push({ type: 'weaponUp', id: w.id, weight: weaponWeight });
      // perky mají stejnou váhu jako zvýšení levelu útoku — obě osy vylepšování
      // vlastního útoku chodí v nabídce stejně často
      (PS.WEAPON_PERKS[w.id] || []).forEach(p => {
        if (w.perk(p.id) < p.cap) pool.push({ type: 'weaponPerk', id: w.id, perkId: p.id, weight: weaponWeight });
      });
    });
    PS.UPGRADES.forEach(u => {
      if ((this.passiveLevels[u.id] || 0) < balance.passiveMaxLevel) {
        pool.push({ type: 'passive', id: u.id, weight: 1 });
      }
    });
    return pool;
  }

  // karty level-upu: vážené losování různých voleb z upgradePool (bez opakování)
  buildChoices() {
    const pool = this.upgradePool({ includeNewWeapons: true });
    const picks = [];
    while (pool.length > 0 && picks.length < PS.BALANCE.levelUpChoices) {
      let total = 0;
      for (const c of pool) total += c.weight;
      let r = Math.random() * total;
      let idx = 0;
      while (idx < pool.length - 1 && (r -= pool[idx].weight) > 0) idx++;
      picks.push(pool.splice(idx, 1)[0]);
    }
    return picks;
  }

  weaponById(id) { return this.weapons.find(w => w.id === id); }

  applyChoice(c) {
    if (c.type === 'newWeapon') {
      this.weapons.push(new PS.Weapon(this, c.id));
    } else if (c.type === 'weaponUp') {
      this.weaponById(c.id).level++;
    } else if (c.type === 'weaponPerk') {
      this.weaponById(c.id).applyPerk(c.perkId);
    } else if (c.type === 'passive') {
      this.passiveLevels[c.id] = (this.passiveLevels[c.id] || 0) + 1;
      this.applyPassive(PS.UPGRADES.find(u => u.id === c.id).effect);
    }
  }

  // Účinek pasivky na statistiky — upgrade z level-upu i pasivka hrdiny.
  // Poškození, cooldown, rychlost, plocha, magnet a brnění se násobí (dvě brnění
  // = každé odečte svůj podíl ze zbytku); regenerace, bonus na bossy, krit,
  // XP a léčení za kill se sčítají.
  applyPassive(eff) {
    const s = this.stats;
    switch (eff.type) {
      case 'maxHp': {
        const add = Math.round(s.maxHp * eff.value);
        s.maxHp += add;
        this.hp += add; // navíc HP rovnou doplní
        break;
      }
      case 'damage': s.dmgMult *= 1 + eff.value; break;
      case 'cooldown': s.cdMult *= 1 - eff.value; break;
      case 'moveSpeed': s.speed *= 1 + eff.value; break;
      case 'area': s.areaMult *= 1 + eff.value; break;
      case 'magnet': s.magnet *= 1 + eff.value; break;
      case 'regen': s.regen += eff.value; break;
      case 'armor': s.armorMult *= 1 - eff.value; break;
      case 'bossDmg': s.bossDmgMult += eff.value; break;
      case 'crit':
        s.critChance += eff.value;
        if (eff.mult) s.critMult = eff.mult; // vlastní násobek kritu (pasivka hrdiny)
        break;
      case 'xpGain': s.xpMult += eff.value; break;
      case 'killHeal': s.killHealChance += eff.value; break;
    }
  }

  updateRegen(dt) {
    this.regenAcc += dt;
    if (this.regenAcc >= 1) {
      this.regenAcc -= 1;
      if (this.stats.regen > 0) this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.regen);
    }
  }

  // ---------- klíčky (powerupy) ----------
  schedulePowerup() {
    const balance = PS.BALANCE;
    const delay = Phaser.Math.Between(balance.powerupIntervalMin * 1000, balance.powerupIntervalMax * 1000);
    this.time.delayedCall(delay, () => {
      if (this.isGameOver) return;
      if (!this.bossFight) this.spawnPowerup(); // během souboje s bossem nic nespawnovat
      this.schedulePowerup();
    });
  }

  spawnPowerup() {
    const balance = PS.BALANCE;
    const def = Phaser.Utils.Array.GetRandom(PS.POWERUPS);
    const a = Math.random() * Math.PI * 2;
    const r = Phaser.Math.Between(balance.powerupSpawnMin, balance.powerupSpawnMax);
    const pos = this.clampToMap(this.player.x + Math.cos(a) * r, this.player.y + Math.sin(a) * r,
      balance.mapEdgeMargin.powerup);
    this.spawnPowerupAt(def, pos.x, pos.y);
  }

  // vytvoří konkrétní klíček na dané pozici (sdílí spawnPowerup i drop z bosse)
  spawnPowerupAt(def, x, y) {
    const p = this.powerups.get(x, y, 'key');
    if (!p) return;
    this.revive(p, x, y);
    p.setTint(def.color).setDepth(4);
    p.def = def;
    p.magnetized = false;
    if (p.pulseTween) p.pulseTween.stop();
    p.setScale(1.2);
    p.pulseTween = this.tweens.add({
      targets: p, scale: { from: 1.2, to: 1.7 }, duration: 450, yoyo: true, repeat: -1,
    });
  }

  collectPowerup(p) {
    if (!p.active) return;
    if (p.pulseTween) p.pulseTween.stop();
    const def = p.def;
    p.disableBody(true, true);
    this.applyPowerup(def);
    this.events.emit('announce', { text: def.name.toUpperCase() + '!', color: def.color });
    this.burstConfetti(this.player.x, this.player.y, 20);
    PS.Audio.powerup();
  }

  applyPowerup(def) {
    const now = this.gameTime;
    switch (def.effect.type) {
      case 'heal':
        this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.maxHp * def.effect.value);
        break;
      case 'freeze':
        this.freezeUntil = now + def.effect.dur * 1000;
        this.cameras.main.flash(250, 80, 140, 255);
        break;
      case 'speed':
        this.buffSpeedUntil = now + def.effect.dur * 1000;
        this.buffSpeedBonus = def.effect.value;
        break;
      case 'damage':
        this.buffDmgUntil = now + def.effect.dur * 1000;
        this.buffDmgBonus = def.effect.value;
        break;
      case 'magnet':
        this.gems.children.iterate(g => { if (g && g.active) g.magnetized = true; });
        this.powerups.children.iterate(pp => { if (pp && pp.active) pp.magnetized = true; });
        break;
      case 'immortal':
        this.immortalUntil = now + def.effect.dur * 1000;
        break;
      case 'nuke':
        this.nukeVisibleEnemies(def.effect.dmg);
        break;
    }
  }

  // klíč-čistka — všechny na obrazovce zasáhne bez násobičů (silní bossové přežijí)
  nukeVisibleEnemies(dmg) {
    const view = this.cameras.main.worldView;
    const targets = [];
    this.enemies.children.iterate(e => {
      if (e && e.active && view.contains(e.x, e.y)) targets.push(e);
    });
    targets.forEach(e => this.rawDamage(e, dmg));
    this.cameras.main.flash(300, 255, 145, 0);
    this.cameras.main.shake(200, 0.008);
  }

  // ---------- Runda panclů (vzácný treasure, VS styl) ----------
  scheduleRunda(delayMs) {
    const balance = PS.BALANCE;
    const delay = delayMs !== undefined ? delayMs
      : Phaser.Math.Between(balance.rundaIntervalMin * 1000, balance.rundaIntervalMax * 1000);
    this.time.delayedCall(delay, () => {
      if (this.isGameOver) return;
      // boss fight nebo nesebraná Runda na mapě → zkusit znovu za chvíli
      if (this.bossFight || this.runda) { this.scheduleRunda(balance.rundaRetryMs); return; }
      this.spawnRunda();
      this.scheduleRunda();
    });
  }

  spawnRunda() {
    const balance = PS.BALANCE;
    const a = Math.random() * Math.PI * 2;
    const r = Phaser.Math.Between(balance.rundaSpawnMin, balance.rundaSpawnMax);
    const { x, y } = this.clampToMap(this.player.x + Math.cos(a) * r, this.player.y + Math.sin(a) * r,
      balance.mapEdgeMargin.runda);

    const glow = this.add.image(x, y, 'glow').setTint(0xffd24a).setAlpha(0.5).setDepth(3);
    const img = this.add.image(x, y, 'runda').setDepth(4);
    const tween = this.tweens.add({
      targets: [img, glow], scale: { from: 1.4, to: 1.75 }, duration: 520, yoyo: true, repeat: -1,
    });
    this.runda = { x, y, img, glow, tween };

    this.events.emit('announce', { text: 'NĚKDO OBJEDNAL RUNDU PANCLŮ!', color: PS.COLORS.yellow });
    PS.Audio.runda();
  }

  updateRunda() {
    // Level-up otevřený ve stejném snímku (gemy se sbírají před Rundou): Runda zůstane ležet
    // a sebere se po výběru. Oba překryvy naráz by po zavření jednoho pustily hru pod druhým.
    if (!this.runda || this.levelUpOpen) return;
    const reach = PS.BALANCE.pickup.rundaR;
    const distSq = (this.runda.x - this.player.x) ** 2 + (this.runda.y - this.player.y) ** 2;
    if (distSq < reach * reach) this.collectRunda();
  }

  collectRunda() {
    const runda = this.runda;
    this.runda = null;
    runda.tween.stop();
    runda.img.destroy();
    runda.glow.destroy();
    this.burstConfetti(runda.x, runda.y);

    this.rundaOpen = true;
    this.scene.pause();
    this.scene.launch('Runda', { rewards: this.rollRundaRewards() });
    PS.Audio.levelup();
  }

  // Náhodné klíče (bez duplicit) + stálé upgrady (počty v PS.BALANCE.rundaKeys
  // a rundaUpgrades). VS treasure styl — vylepšuje jen to, co hrdina vlastní
  // (žádné nové útoky), a respektuje stropy.
  rollRundaRewards() {
    const balance = PS.BALANCE;
    const rewards = [];

    Phaser.Utils.Array.Shuffle(PS.POWERUPS.slice())
      .slice(0, Phaser.Math.Between(balance.rundaKeys.min, balance.rundaKeys.max))
      .forEach(def => rewards.push({
        kind: 'key', def, name: def.name, desc: def.desc, color: def.color,
      }));

    Phaser.Utils.Array.Shuffle(this.upgradePool({ includeNewWeapons: false }))
      .slice(0, Phaser.Math.Between(balance.rundaUpgrades.min, balance.rundaUpgrades.max))
      .forEach(choice => rewards.push({ kind: 'upgrade', choice, ...this.describeRundaUpgrade(choice) }));

    return rewards;
  }

  // název, popis a barva stálého upgradu v překryvu Rundy
  describeRundaUpgrade(choice) {
    if (choice.type === 'weaponUp') {
      const w = this.weaponById(choice.id);
      return { name: w.def.name, desc: `${w.levelUpLabel()} (LV ${w.level} > ${w.level + 1})`, color: PS.COLORS.yellow };
    }
    if (choice.type === 'weaponPerk') {
      const w = this.weaponById(choice.id);
      const perk = PS.WEAPON_PERKS[w.id].find(p => p.id === choice.perkId);
      return { name: `${w.def.name} — ${perk.name}`, desc: perk.desc, color: PS.COLORS.green };
    }
    const upgrade = PS.UPGRADES.find(u => u.id === choice.id);
    return { name: upgrade.name, desc: upgrade.desc, color: PS.COLORS.cyan };
  }

  // aplikace odměn po zavření overlaye (volá RundaScene před resume)
  applyRundaRewards(rewards) {
    this.rundaOpen = false;
    rewards.forEach(reward => {
      if (reward.kind === 'key') this.applyPowerup(reward.def);
      else this.applyChoice(reward.choice);
    });
  }

  // ---------- konec hry ----------
  gameOver() {
    if (this.isGameOver) return;
    this.isGameOver = true;
    if (window.SiteStats) SiteStats.recordPlayEnd(true);
    this.hp = 0;
    this.player.setVelocity(0, 0);
    PS.Audio.death();

    let playerName = 'HRÁČ';
    try { playerName = localStorage.getItem(PS.STORAGE.name) || playerName; } catch (e) { /* private mode */ }
    const record = this.updateRecord(playerName);

    // odeslat čas na globální žebříček (online, offline-safe — chyby se ignorují)
    PS.LB.submit({ time: this.survivalTime, name: playerName, heroId: this.hero.id });

    this.scene.stop('HUD');
    if (this.levelUpOpen) this.scene.stop('LevelUp'); // pojistka — overlay nesmí přežít hru
    if (this.rundaOpen) this.scene.stop('Runda');
    this.scene.start('GameOver', {
      time: this.survivalTime,
      kills: this.kills,
      level: this.level,
      heroName: this.hero.name,
      heroId: this.hero.id,
      best: record.time,
      bestName: record.name,
      isRecord: record.isRecord,
      weapons: this.weaponSummary(),
      passives: this.passiveSummary(),
    });
  }

  // Osobní rekord (nejdelší čas přežití + herní jméno, ps_record) — nový uloží.
  // Vrací rekord po tomto runu: { time, name, isRecord }.
  updateRecord(playerName) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(PS.STORAGE.record)); } catch (e) { /* private mode */ }
    const best = (saved && saved.time) || 0;
    if (this.survivalTime <= best) return { time: best, name: (saved && saved.name) || '', isRecord: false };
    try {
      localStorage.setItem(PS.STORAGE.record, JSON.stringify({ time: this.survivalTime, name: playerName }));
    } catch (e) { /* private mode */ }
    return { time: this.survivalTime, name: playerName, isRecord: true };
  }

  // Zbraně pro obrazovku smrti (level, damage, killy) seřazené podle damage;
  // barva = barva hrdiny, jehož je útok startovní.
  weaponSummary() {
    const attackColor = (id) => {
      const hero = PS.HEROES.find(h => h.attackId === id);
      return hero ? hero.color : PS.COLORS.cyan;
    };
    return this.weapons.map(w => {
      const st = this.weaponStats[w.id] || { damage: 0, kills: 0 };
      return {
        id: w.id, name: w.def.name, level: w.level,
        damage: Math.round(st.damage), kills: st.kills, color: attackColor(w.id),
      };
    }).sort((a, b) => b.damage - a.damage);
  }

  // vlastněné upgrady (pasivky z level-upů) i s úrovní
  passiveSummary() {
    return PS.UPGRADES
      .filter(u => (this.passiveLevels[u.id] || 0) > 0)
      .map(u => ({ id: u.id, name: u.name, level: this.passiveLevels[u.id] }));
  }

  // ---------- vizuální efekty ----------
  // nesmrtelnost z klíče — hrdina zlatě pulzuje
  updateImmortalLook() {
    if (this.gameTime < this.immortalUntil) {
      this.player.setAlpha(0.65 + 0.35 * Math.sin(this.gameTime / 60));
      this.player.setTint(0xffe600);
    } else if (this.player.alpha !== 1) {
      this.player.setAlpha(1);
      this.player.clearTint();
    }
  }

  // Krátké probarvení hráče. Nový záblesk zruší konec dobíhajícího — jinak by konec
  // červeného záblesku zásahu smazal delší fialový záblesk hypnózy.
  flashPlayer(color, durationMs) {
    if (this.playerFlash) this.playerFlash.remove();
    this.player.setTintFill(color);
    this.playerFlash = this.time.delayedCall(durationMs, () => {
      this.playerFlash = null;
      if (this.player.active) this.player.clearTint();
    });
  }

  // Záblesk po zásahu: nepřítel zbělá a pak se mu vrátí barva jeho úrovně. Boss jen zesvětlí, bílý
  // by při rychlých útocích nebyl skoro vidět; světlo přes něj řídí updateBossFlash.
  flashHit(enemy) {
    const FLASH_MS = 60;
    if (enemy.isBoss) { this.bossFlashUntil = this.gameTime + FLASH_MS; return; }
    enemy.setTintFill(0xffffff);
    this.time.delayedCall(FLASH_MS, () => { if (enemy.active) PS.restoreTint(enemy); });
  }

  updateBossFlash() {
    const boss = this.bossFight && this.bossFight.boss;
    const isLit = !!boss && boss.active && this.gameTime < this.bossFlashUntil;
    this.bossFlash.setVisible(isLit);
    if (!isLit) return;
    this.bossFlash.setTexture(boss.texture.key, boss.frame.name)
      .setPosition(boss.x, boss.y).setScale(boss.scaleX).setFlipX(boss.flipX);
  }

  // plovoucí čísla poškození (pool, jen přímé zásahy)
  showDamage(x, y, dmg, crit) {
    let t = this.damageTextPool.find(o => !o.visible);
    if (!t) {
      if (this.damageTextPool.length >= PS.BALANCE.pools.damageTexts) return; // pool vyčerpán — číslo zahodíme
      t = this.add.text(0, 0, '', {
        fontFamily: PS.UI.FONT, fontSize: '11px', color: '#ffffff',
      }).setOrigin(0.5).setDepth(25).setVisible(false);
      this.damageTextPool.push(t);
    }
    t.setText(String(Math.round(dmg)));
    t.setFontSize(crit ? 15 : 11);
    t.setColor(crit ? '#ffe600' : '#ffffff');
    t.setPosition(x + Phaser.Math.Between(-10, 10), y - 14);
    t.setAlpha(1).setVisible(true);
    this.tweens.add({
      targets: t, y: t.y - 26, alpha: 0, duration: 550,
      onComplete: () => t.setVisible(false),
    });
  }

  burstConfetti(x, y, count = 40) {
    this.confettiEmitter.explode(count, x, y);
  }

  fxCone(dir, halfAngle, range, color) {
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(color, 0.28);
    g.slice(this.player.x, this.player.y, range, dir - halfAngle, dir + halfAngle, false);
    g.fillPath();
    this.tweens.add({ targets: g, alpha: 0, duration: 220, onComplete: () => g.destroy() });
  }

  fxCircle(x, y, r, color) {
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(color, 0.3);
    g.fillCircle(x, y, r);
    this.tweens.add({ targets: g, alpha: 0, duration: 250, onComplete: () => g.destroy() });
  }

  // Varování před švihem bosse: výseč, kterou švih zasáhne. Sílí po celý náběh a drží se
  // bosse — ten se během náběhu hýbe a švih vyjde z místa, kde bude právě stát.
  fxSwingWarning(boss, dir, halfAngle, range, durationMs) {
    const g = this.add.graphics({ x: boss.x, y: boss.y }).setDepth(7);
    g.fillStyle(0xff9100, 0.45);
    g.slice(0, 0, range, dir - halfAngle, dir + halfAngle, false);
    g.fillPath();
    const warning = this.tweens.add({
      targets: g, alpha: { from: 0.4, to: 1 }, duration: durationMs,
      onUpdate: () => {
        // padne-li boss nebo zmrzne, švih nepřijde (bossSwing) — varování zhasne s ním
        if (!boss.active || this.gameTime < this.freezeUntil) {
          warning.stop();
          g.destroy();
          return;
        }
        g.setPosition(boss.x, boss.y);
      },
      onComplete: () => g.destroy(),
    });
  }

  // ----- signature efekty útoků (každý jiný, 1 graphics/aktivace = levné) -----
  // blití — zelená sprška s chuchvalci (ne čistý kužel)
  fxVomit(dir, half, range) {
    const px = this.player.x, py = this.player.y;
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(0x6abf2a, 0.30);
    g.slice(px, py, range, dir - half, dir + half, false); g.fillPath();
    for (let i = 0; i < 8; i++) {
      const a = dir + (Math.random() * 2 - 1) * half;
      const rr = range * (0.25 + Math.random() * 0.75);
      g.fillStyle(Math.random() < 0.5 ? 0x3f7d18 : 0xc2dd45, 0.65);
      g.fillCircle(px + Math.cos(a) * rr, py + Math.sin(a) * rr, 2 + Math.random() * 3.5);
    }
    this.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
  }

  // chcaní — tenký zužující se žlutý proud + cákanec na konci
  fxPiss(dir, range, width) {
    const px = this.player.x, py = this.player.y;
    const ex = px + Math.cos(dir) * range, ey = py + Math.sin(dir) * range;
    const nx = Math.cos(dir + Math.PI / 2), ny = Math.sin(dir + Math.PI / 2);
    const w0 = width * 0.45, w1 = 1.5;
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(0xffe23a, 0.5);
    g.beginPath();
    g.moveTo(px + nx * w0, py + ny * w0); g.lineTo(ex + nx * w1, ey + ny * w1);
    g.lineTo(ex - nx * w1, ey - ny * w1); g.lineTo(px - nx * w0, py - ny * w0);
    g.closePath(); g.fillPath();
    g.fillStyle(0xfff7b0, 0.6);
    g.beginPath();
    g.moveTo(px + nx * w0 * 0.5, py + ny * w0 * 0.5); g.lineTo(ex, ey);
    g.lineTo(px - nx * w0 * 0.5, py - ny * w0 * 0.5); g.closePath(); g.fillPath();
    g.fillStyle(0xffe23a, 0.55); g.fillCircle(ex, ey, 5);
    for (let i = 0; i < 4; i++) {
      const a = dir + (Math.random() * 2 - 1) * 0.9, d = 4 + Math.random() * 9;
      g.fillCircle(ex + Math.cos(a) * d, ey + Math.sin(a) * d, 1.3 + Math.random());
    }
    this.tweens.add({ targets: g, alpha: 0, duration: 170, onComplete: () => g.destroy() });
  }

  // pivo — široká jantarová vlna s bílou pěnou na náběžné hraně
  fxBeerSweep(dir, half, range) {
    const px = this.player.x, py = this.player.y;
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(0xff9e1f, 0.26);
    g.slice(px, py, range, dir - half, dir + half, false); g.fillPath();
    g.fillStyle(0xffc04a, 0.20);
    g.slice(px, py, range * 0.68, dir - half, dir + half, false); g.fillPath();
    g.lineStyle(4, 0xfff4d6, 0.7);
    g.beginPath(); g.arc(px, py, range * 0.95, dir - half, dir + half, false); g.strokePath();
    g.fillStyle(0xffffff, 0.8);
    for (let i = 0; i < 7; i++) {
      const a = dir + (Math.random() * 2 - 1) * half, rr = range * (0.78 + Math.random() * 0.22);
      g.fillCircle(px + Math.cos(a) * rr, py + Math.sin(a) * rr, 1.4 + Math.random() * 2.2);
    }
    this.tweens.add({ targets: g, alpha: 0, duration: 280, onComplete: () => g.destroy() });
  }

  // Churaq — rychlý oblouk (swoosh) napříč výsečí + dřevěná „pálka" švihající
  // od bosse přes celou výseč
  fxBatSwing(x, y, dir, range, half) {
    const g = this.add.graphics().setDepth(7);
    g.lineStyle(8, 0xffd24a, 0.8);
    g.beginPath(); g.arc(x, y, range * 0.9, dir - half, dir + half, false); g.strokePath();
    g.lineStyle(4, 0xffffff, 0.6);
    g.beginPath(); g.arc(x, y, range * 0.78, dir - half, dir + half, false); g.strokePath();
    this.tweens.add({ targets: g, alpha: 0, duration: 280, onComplete: () => g.destroy() });

    const bat = this.add.graphics().setDepth(8);
    const drawBat = (ang) => {
      bat.clear().lineStyle(7, 0xc77b30, 0.95);
      bat.beginPath(); bat.moveTo(x, y);
      bat.lineTo(x + Math.cos(ang) * range * 0.85, y + Math.sin(ang) * range * 0.85);
      bat.strokePath();
    };
    drawBat(dir - half);
    this.tweens.addCounter({
      from: 0, to: 1, duration: 180, ease: 'Cubic.easeIn',
      onUpdate: (tw) => drawBat(dir - half + 2 * half * tw.getValue()),
      onComplete: () => bat.destroy(),
    });
  }
};
PS.scenes.push(window.GameScene);
