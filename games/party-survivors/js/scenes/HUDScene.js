// ============================================================
// HUDScene — overlay nad hrou: čas, HP, XP, level, killy, buffy, boss bar,
// šipka k Rundě panclů, pauza s nastavením a vzdáním hry
// + dotykové ovládání (plovoucí joystick, tlačítka pauza/zvuk) na mobilu.
// Stav hry čte z GameScene; do ní jen pauzuje, vzdává hru a předává klávesy
// přenačtené po nastavení. Rozmístění respektuje PS.UI.safeInset() — v režimu
// ENVELOP (mobil) se kritické prvky neořežou; na PC (FIT) vrací inset ~0.
// Pozice prvků (a rozměry barů) nastavuje jen layout().
// ============================================================
window.HUDScene = class HUDScene extends Phaser.Scene {
  constructor() { super('HUD'); }

  create() {
    this.gameScene = this.scene.get('Game');
    const W = this.scale.width, H = this.scale.height;

    // ---------- XP bar přes celou šířku nahoře ----------
    this.xpBg = this.add.rectangle(0, 0, 1, 1, 0x111133, 0.85).setStrokeStyle(1, PS.COLORS.purple);
    this.xpBar = this.add.rectangle(0, 0, 1, 1, PS.COLORS.green, 0.9).setOrigin(0, 0.5);
    this.xpBar.scaleX = 0;
    this.levelText = PS.UI.text(this, 0, 0, 'LVL 1', 12, PS.UI.hex(PS.COLORS.green), 1).setOrigin(1, 0);

    // ---------- časomíra (hlavní skóre) ----------
    this.timeText = PS.UI.text(this, 0, 0, '00:00', 26, '#ffffff');
    this.timeText.setShadow(0, 0, '#000000', 6, true, true);
    this.bossFightLabel = PS.UI.text(this, 0, 0, 'PROBÍHÁ BOSS FIGHT', 9, PS.UI.hex(PS.COLORS.red))
      .setVisible(false);

    // ---------- HP bar vlevo nahoře ----------
    this.hpBg = this.add.rectangle(0, 0, 1, 1, 0x111133, 0.85)
      .setOrigin(0, 0).setStrokeStyle(1, PS.COLORS.red);
    this.hpBar = this.add.rectangle(0, 0, 1, 1, PS.COLORS.red, 0.95).setOrigin(0, 0);
    this.hpText = PS.UI.text(this, 0, 0, '', 10, '#ffffff');

    // ---------- aktivní buffy z klíčků ----------
    this.buffText = this.add.text(0, 0, '', {
      fontFamily: PS.UI.FONT, fontSize: '9px', color: PS.UI.hex(PS.COLORS.yellow),
    }).setOrigin(0, 0);

    // ---------- killy ----------
    this.killsText = PS.UI.text(this, 0, 0, 'KILLS: 0', 11, '#ccccdd', 1).setOrigin(1, 0);

    // ---------- seznam zbraní vlevo dole ----------
    this.weaponsText = this.add.text(0, 0, '', {
      fontFamily: PS.UI.FONT, fontSize: '10px', color: '#ccccdd', lineSpacing: 6,
    }).setOrigin(0, 1);

    // ---------- boss HP bar (viditelný jen když boss žije) ----------
    this.bossUi = this.add.container(0, 0).setVisible(false);
    this.bossName = PS.UI.text(this, 0, 0, '', 11, PS.UI.hex(PS.COLORS.red));
    this.bossBg = this.add.rectangle(0, 0, 1, 1, 0x111133, 0.85).setStrokeStyle(1, PS.COLORS.red);
    this.bossBar = this.add.rectangle(0, 0, 1, 1, PS.COLORS.red, 0.95).setOrigin(0, 0.5);
    this.bossUi.add([this.bossName, this.bossBg, this.bossBar]);

    // ---------- šipka k Rundě panclů (jen když je mimo obrazovku) ----------
    this.rundaArrow = this.add.image(0, 0, 'arrow').setTint(0xffd24a).setDepth(60).setVisible(false);

    // ---------- klávesy (PC) ----------
    this.keyBinds = PS.Keys.load(); // znovu se načte po zavření nastavení z pauzy (openSettings)
    this.createPauseMenu(W, H);

    // ---------- dotyková tlačítka pauza / zvuk (roh, jen na dotyk) ----------
    if (PS.isTouch) {
      this.pauseBtn = this.iconButton('II', () => this.togglePause());
      this.muteBtn = this.iconButton(this.muteGlyph(), () => this.toggleMute());
    }

    this.input.keyboard.on('keydown', (e) => {
      if (e.code === this.keyBinds.pause && !e.repeat) this.togglePause();
      else if (e.code === 'KeyM' && !e.repeat) this.toggleMute();
    });

    // ---------- plovoucí joystick (host = tato scéna) ----------
    if (PS.Touch) PS.Touch.attach(this);

    // ---------- rozmístění + reakce na změnu velikosti / celé obrazovky ----------
    this.layout();
    this.scale.on('resize', this.layout, this);

    // ---------- oznámení (nový tier, boss, klíček…) ----------
    this.gameScene.events.on('announce', this.onAnnounce, this);

    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layout, this);
      this.gameScene.events.off('announce', this.onAnnounce, this);
      const rot = document.getElementById('rotate'); // konec hry → skrýt výzvu k otočení
      if (rot) rot.style.display = 'none';
    });

    // Start hry na výšku → hned ukázat výzvu „otoč na šířku". Výzva hru pozastaví přes
    // HUD, proto až ve chvíli, kdy HUD běží (uvnitř create ještě ne).
    this.events.once(Phaser.Scenes.Events.CREATE, () => { if (window.PS_updateRotate) window.PS_updateRotate(); });
  }

  // Pauza: položky POKRAČOVAT / NASTAVENÍ / VZDÁVÁM a místo nich potvrzení vzdání.
  createPauseMenu(W, H) {
    this.paused = false;
    this.pauseUi = this.add.container(0, 0).setVisible(false).setDepth(100);
    this.pauseBg = this.add.rectangle(W / 2, H / 2, W * 3, H * 3, 0x050010, 0.7); // přesah kryje i ořez
    this.pauseTitle = PS.UI.title(this, W / 2, 0, 'PAUZA', 40, PS.COLORS.cyan);
    this.pauseHint = PS.UI.text(this, W / 2, 0, '', 11, '#8888aa');
    this.updatePauseHint();

    // všechna tlačítka STEJNĚ ŠIROKÁ; zvýraznění na hover jako v hlavním menu
    const BW = 460, BH = 60;
    this.resumeBtn = PS.UI.button(this, W / 2, 0, BW, BH, 'POKRAČOVAT');
    this.settingsBtn = PS.UI.button(this, W / 2, 0, BW, BH, 'NASTAVENÍ');
    this.concedeBtn = PS.UI.button(this, W / 2, 0, BW, BH, 'TUHLE RYCHTU VZDÁVÁM', { color: PS.COLORS.red });
    this.resumeBtn.onClick = () => this.togglePause();
    this.settingsBtn.onClick = () => this.openSettings();
    this.concedeBtn.onClick = () => this.showConcedeConfirm();
    this.selectPauseItem = this.makeHoverSelector([this.resumeBtn, this.settingsBtn, this.concedeBtn]);

    this.confirmTitle = PS.UI.title(this, W / 2, 0, 'OPRAVDU VZDÁVÁŠ TUHLE RYCHTU?', 24, PS.COLORS.red);
    this.confirmYesBtn = PS.UI.button(this, W / 2, 0, BW, BH, 'ANO, VZDÁVÁM', { color: PS.COLORS.red });
    this.confirmNoBtn = PS.UI.button(this, W / 2, 0, BW, BH, 'NE, ZPĚT');
    this.confirmYesBtn.onClick = () => this.concede();
    this.confirmNoBtn.onClick = () => this.hideConcedeConfirm();
    this.selectConfirmItem = this.makeHoverSelector([this.confirmYesBtn, this.confirmNoBtn]);

    this.pauseMenuGroup = [this.pauseTitle, this.pauseHint,
      this.resumeBtn.container, this.settingsBtn.container, this.concedeBtn.container];
    this.confirmGroup = [this.confirmTitle, this.confirmYesBtn.container, this.confirmNoBtn.container];
    this.confirmGroup.forEach(o => o.setVisible(false)); // dialog je defaultně skrytý
    this.pauseUi.add([this.pauseBg, ...this.pauseMenuGroup, ...this.confirmGroup]);
  }

  // malé kruhové ikonové tlačítko (pauza/zvuk) v rohu HUD; pozici dá layout()
  iconButton(glyph, onTap) {
    const bg = this.add.circle(0, 0, 26, 0x111133, 0.7)
      .setStrokeStyle(2, PS.COLORS.cyan, 0.8).setDepth(80).setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    const label = this.add.text(0, 0, glyph, {
      fontFamily: PS.UI.FONT, fontStyle: PS.UI.W_BOLD, fontSize: '20px', color: '#ffffff',
    }).setOrigin(0.5).setDepth(81).setScrollFactor(0);
    bg.on('pointerdown', () => onTap());
    return { bg, label, setGlyph: g => label.setText(g) };
  }

  // Rozmístí všechny prvky do bezpečné oblasti (mobil: ořez ENVELOP).
  layout() {
    const W = this.scale.width, H = this.scale.height;
    const inset = PS.UI.safeInset(this);
    const left = inset.left, top = inset.top, right = W - inset.right, bottom = H - inset.bottom;
    const centerX = (left + right) / 2, width = right - left;
    this.safe = { left, top, right, bottom, centerX, width };

    const EDGE = 14; // odsazení textů a HP baru od okraje bezpečné oblasti
    // svislé pozice řádků HUD od horního okraje bezpečné oblasti (jméno bosse nad jeho barem)
    const ROW = { level: 36, time: 44, buffs: 62, bossFight: 64, kills: 64, bossName: 76 };
    // Bary: podklad s rámečkem a uvnitř výplň, která ukazuje hodnotu.
    //  XP — přes celou šířku (bez `margin` po stranách), výplň o `inset` užší, nižší (fillH);
    //  HP — výplň o `inset` menší z každé strany;
    //  boss — `w` × `h` je výplň, podklad je o `inset` větší z každé strany.
    const XP_BAR = { y: 12, margin: 8, h: 16, fillH: 10, inset: 2 };
    const HP_BAR = { y: 36, w: 240, h: 18, inset: 2 };
    const BOSS_BAR = { y: 94, w: 420, h: 10, inset: 2 };

    const xpW = width - 2 * XP_BAR.margin;
    this.xpBg.setSize(xpW, XP_BAR.h).setPosition(centerX, top + XP_BAR.y);
    this.xpBar.setSize(xpW - 2 * XP_BAR.inset, XP_BAR.fillH)
      .setPosition(left + XP_BAR.margin + XP_BAR.inset, top + XP_BAR.y);
    this.levelText.setPosition(right - EDGE, top + ROW.level);
    this.timeText.setPosition(centerX, top + ROW.time);
    this.bossFightLabel.setPosition(centerX, top + ROW.bossFight);

    this.hpBg.setSize(HP_BAR.w, HP_BAR.h).setPosition(left + EDGE, top + HP_BAR.y);
    this.hpBar.setSize(HP_BAR.w - 2 * HP_BAR.inset, HP_BAR.h - 2 * HP_BAR.inset)
      .setPosition(left + EDGE + HP_BAR.inset, top + HP_BAR.y + HP_BAR.inset);
    this.hpText.setPosition(left + EDGE + HP_BAR.w / 2, top + HP_BAR.y + HP_BAR.h / 2);

    this.buffText.setPosition(left + EDGE, top + ROW.buffs);
    this.killsText.setPosition(right - EDGE, top + ROW.kills);
    this.weaponsText.setPosition(left + EDGE, bottom - EDGE);

    this.bossName.setPosition(centerX, top + ROW.bossName);
    this.bossBg.setSize(BOSS_BAR.w + 2 * BOSS_BAR.inset, BOSS_BAR.h + 2 * BOSS_BAR.inset)
      .setPosition(centerX, top + BOSS_BAR.y);
    this.bossBar.setSize(BOSS_BAR.w, BOSS_BAR.h).setPosition(centerX - BOSS_BAR.w / 2, top + BOSS_BAR.y);

    // pauza — vycentrovat do bezpečné oblasti
    const pauseCenterY = (top + bottom) / 2;
    this.pauseBg.setPosition(W / 2, H / 2);
    this.pauseTitle.setPosition(centerX, pauseCenterY - 120);
    this.resumeBtn.container.setPosition(centerX, pauseCenterY - 44);
    this.settingsBtn.container.setPosition(centerX, pauseCenterY + 24);
    this.concedeBtn.container.setPosition(centerX, pauseCenterY + 92);
    this.pauseHint.setPosition(centerX, pauseCenterY + 146);
    // potvrzovací dialog (na stejném místě jako položky pauzy)
    this.confirmTitle.setPosition(centerX, pauseCenterY - 80);
    this.confirmYesBtn.container.setPosition(centerX, pauseCenterY + 4);
    this.confirmNoBtn.container.setPosition(centerX, pauseCenterY + 72);

    // dotyková tlačítka — pravý dolní roh bezpečné oblasti (znak pauzy opticky o 2 px výš)
    if (this.pauseBtn) {
      this.pauseBtn.bg.setPosition(right - 40, bottom - 40); this.pauseBtn.label.setPosition(right - 40, bottom - 42);
      this.muteBtn.bg.setPosition(right - 104, bottom - 40); this.muteBtn.label.setPosition(right - 104, bottom - 40);
    }
  }

  toggleMute() {
    PS.UI.toggleMute(this);
    if (this.muteBtn) this.muteBtn.setGlyph(this.muteGlyph());
  }

  muteGlyph() { return PS.Audio.muted ? '🔇' : '🔊'; }

  // Je otevřený překryv level-upu nebo Rundy? Pak se nepauzuje a joystick nereaguje.
  isOverlayOpen() {
    return this.scene.isActive('LevelUp') || this.scene.isActive('Runda');
  }

  // Tlačítka se vzájemně výlučným zvýrazněním na hover (jako hlavní menu);
  // vrací funkci, která zvýrazní položku podle pořadí.
  makeHoverSelector(items) {
    const select = (i) => items.forEach((it, j) => it.setSelected(j === i));
    items.forEach((it, i) => { it.onHover = () => select(i); });
    return select;
  }

  // NASTAVENÍ z pauzy — otevře SettingsScene jako překryv; po zavření zpět do pauzy.
  // Volby sdílí localStorage s NASTAVENÍ v hlavním menu → propisují se oběma směry.
  openSettings() {
    this.setInputEnabled(false); // pauza pod překryvem nereaguje
    if (PS.isTouch) PS.applyScaleMode(this, Phaser.Scale.FIT); // menu = FIT (nic se neořízne)
    this.scene.launch('Settings', { fromPause: true });
    this.scene.bringToTop('Settings'); // Settings je registrovaný PŘED HUD → vytáhnout navrch
    const settings = this.scene.get('Settings');
    settings.events.once('shutdown', () => {
      this.setInputEnabled(true);
      if (PS.isTouch) PS.applyScaleMode(this, Phaser.Scale.ENVELOP); // zpět na herní výplň
      this.reloadKeys();
      this.layout();
    });
  }

  // Zapne nebo vypne ovládání HUD myší, dotykem i klávesami. Klávesy mají ve Phaseru
  // vlastní vypínač — bez něj by klávesa pauzy rozběhla hru i pod otevřeným nastavením.
  setInputEnabled(isEnabled) {
    this.input.enabled = isEnabled;
    this.input.keyboard.enabled = isEnabled;
  }

  // Přemapované klávesy platí hned po návratu z nastavení, ne až v dalším běhu.
  reloadKeys() {
    this.keyBinds = this.gameScene.keyBinds = PS.Keys.load(); // obě scény klávesy jen čtou
    this.updatePauseHint();
  }

  updatePauseHint() {
    this.pauseHint.setText(`${PS.Keys.label(this.keyBinds.pause)}: POKRAČOVAT   ·   M: ZVUK`);
  }

  showConcedeConfirm() {
    this.pauseMenuGroup.forEach(o => o.setVisible(false));
    this.confirmGroup.forEach(o => o.setVisible(true));
    this.selectConfirmItem(1); // výchozí zvýraznění „NE"
  }

  hideConcedeConfirm() {
    this.confirmGroup.forEach(o => o.setVisible(false));
    this.pauseMenuGroup.forEach(o => o.setVisible(true));
    this.selectPauseItem(0);
  }

  togglePause() {
    if (this.isOverlayOpen()) return;
    this.paused = !this.paused;
    this.pauseUi.setVisible(this.paused);
    if (PS.Touch) PS.Touch.reset();
    if (this.paused) {
      this.hideConcedeConfirm(); // vždy začni na hlavní pauze (POKRAČOVAT zvýrazněno)
      this.scene.pause('Game');
    } else {
      this.scene.resume('Game');
    }
  }

  // „Tuhle rychtu vzdávám" — udělá totéž co smrt ve hře (konec běhu → GameOver,
  // uloží/odešle čas atd. přes GameScene.gameOver()).
  concede() {
    const g = this.gameScene;
    if (!g || g.isGameOver) return;
    if (PS.Touch) PS.Touch.reset();
    this.paused = false;
    this.pauseUi.setVisible(false);
    this.scene.resume('Game'); // vrátit hru do běhu, ať je stav stejný jako při smrti
    if (window.SiteStats) SiteStats.recordPlayEnd(false); // vzdaná hra se neměří jako dohraná
    g.gameOver();              // … a vyvolat konec hry úplně stejně jako smrt
  }

  onAnnounce({ text, color }) {
    const s = this.safe;
    const t = PS.UI.text(this, s.centerX, s.top + 140, text, 24, PS.UI.hex(color));
    t.setStroke('#000000', 5);                              // černý obrys = čitelné i přes dění ve hře
    t.setShadow(0, 0, PS.UI.hex(color), 14, true, true);    // silnější glow
    t.setAlpha(0).setScale(1.4).setDepth(50);
    // nálet s lehkým „přestřelením" (Back.Out) — upoutá oko, i když hráč kouká na hru
    this.tweens.add({
      targets: t, alpha: 1, scale: 1, duration: 240, ease: 'Back.Out',
      onComplete: () => this.tweens.add({
        targets: t, alpha: 0, y: s.top + 115, delay: 2200, duration: 500,
        onComplete: () => t.destroy(),
      }),
    });
  }

  update() {
    const g = this.gameScene;
    if (!g || !g.stats) return;

    if (PS.Touch) PS.Touch.update(); // pevný joystick: drží klidovou základnu vykreslenou

    this.updateStats(g);
    this.updateBuffs(g);
    this.updateBossBar(g);
    this.updateRundaArrow(g);
  }

  // XP, level, čas (během boss fightu stojí), HP, killy, zbraně
  updateStats(g) {
    this.xpBar.scaleX = Phaser.Math.Clamp(g.xp / g.xpNext, 0, 1);
    this.levelText.setText('LVL ' + g.level);
    this.timeText.setText(PS.UI.fmtTime(g.survivalTime));
    if (g.bossFight) {
      this.bossFightLabel.setVisible(true).setAlpha(0.55 + 0.45 * Math.sin(this.time.now / 200));
      this.timeText.setColor('#ff8888');
    } else {
      this.bossFightLabel.setVisible(false);
      this.timeText.setColor('#ffffff');
    }
    this.hpBar.scaleX = Phaser.Math.Clamp(g.hp / g.stats.maxHp, 0, 1);
    this.hpText.setText(Math.max(0, Math.ceil(g.hp)) + ' / ' + g.stats.maxHp);
    this.killsText.setText('KILLS: ' + g.kills);
    this.weaponsText.setText(g.weapons.map(w => `${w.def.name.toUpperCase()} ${w.level}`).join('\n'));
  }

  // aktivní buffy z klíčků — odpočty proti herním hodinám (g.gameTime),
  // takže během pauzy/level-upu správně stojí
  updateBuffs(g) {
    const now = g.gameTime;
    const buffs = [];
    const percent = bonus => Math.round(bonus * 100) + '%';
    const secondsLeft = until => Math.ceil((until - now) / 1000) + 's';
    if (now < g.buffDmgUntil) buffs.push(`DMG+${percent(g.buffDmgBonus)} ${secondsLeft(g.buffDmgUntil)}`);
    if (now < g.buffSpeedUntil) buffs.push(`SPEED+${percent(g.buffSpeedBonus)} ${secondsLeft(g.buffSpeedUntil)}`);
    if (now < g.immortalUntil) buffs.push(`NESMRTELNÝ ${secondsLeft(g.immortalUntil)}`);
    if (now < g.freezeUntil) buffs.push(`FREEZE ${secondsLeft(g.freezeUntil)}`);
    this.buffText.setText(buffs.join('   '));
  }

  // boss bar — boss žije jen během souboje v aréně
  updateBossBar(g) {
    const boss = g.bossFight && g.bossFight.boss;
    if (boss && boss.active) {
      this.bossUi.setVisible(true);
      this.bossName.setText(boss.bossName);
      this.bossBar.scaleX = Phaser.Math.Clamp(boss.hp / boss.maxHp, 0, 1);
    } else {
      this.bossUi.setVisible(false);
    }
  }

  // Šipka k Rundě panclů: ukáže se, když Runda leží mimo bezpečnou oblast nebo těsně
  // u jejího okraje, a drží se kousek od okraje ve směru k Rundě.
  updateRundaArrow(g) {
    if (!g.runda) { this.rundaArrow.setVisible(false); return; }
    const s = this.safe;
    const cam = g.cameras.main;
    // Poloha Rundy na obrazovce vůči středu bezpečné oblasti: kamera hry bývá přiblížená
    // (mobil) a obraz nemusí být oříznutý z obou stran stejně.
    const centerY = (s.top + s.bottom) / 2;
    const dx = (g.runda.x - cam.midPoint.x) * cam.zoom + this.scale.width / 2 - s.centerX;
    const dy = (g.runda.y - cam.midPoint.y) * cam.zoom + this.scale.height / 2 - centerY;
    const EDGE_GAP = 56; // jak daleko od okraje bezpečné oblasti šipka sedí
    const halfW = s.width / 2 - EDGE_GAP, halfH = (s.bottom - s.top) / 2 - EDGE_GAP;
    if (Math.abs(dx) < halfW && Math.abs(dy) < halfH) {
      this.rundaArrow.setVisible(false);
      return;
    }
    // zkrátí směr k Rundě tak, aby končil na obdélníku, po kterém šipka jezdí
    const toEdge = Math.min(halfW / Math.abs(dx || 1e-6), halfH / Math.abs(dy || 1e-6));
    const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 150);
    const BASE_SCALE = 2.8;
    this.rundaArrow.setVisible(true)
      .setPosition(s.centerX + dx * toEdge, centerY + dy * toEdge)
      .setRotation(Math.atan2(dy, dx))
      .setScale(BASE_SCALE + 0.5 * pulse)   // tep velikosti — táhne oko na okraj
      .setAlpha(0.85 + 0.15 * pulse);       // vysoká spodní hranice = pořád dobře vidět
  }
};
PS.scenes.push(window.HUDScene);
