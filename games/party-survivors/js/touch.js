// ============================================================
// PS.Touch — dotykový joystick (styl Vampire Survivors) + sdílený stav pohybu
// ------------------------------------------------------------
// Dva režimy (volba v NASTAVENÍ):
//   'floating' — joystick se objeví tam, kam hráč ťukne (výchozí).
//   'fixed'    — pevně vpravo dole (ideální pro pravý palec), vždy viditelný;
//                ovládá se pivotem kolem pevného středu (ťuknutí jen v okolí).
// Palec sleduje prst; puštění = stop. Ovládá JEN pohyb (útoky jsou automatické).
// Pohyb je plnou rychlostí ve směru výchylky (za dead-zonou), ne analogově.
// Hostuje HUDScene (attach na začátku hry, detach při shutdown).
// GameScene.movePlayer() čte PS.Touch.vec (jednotkový směr) když PS.Touch.active.
// ============================================================
window.PS = window.PS || {};

// Dotykové volby (velikost/průhlednost/typ joysticku) — localStorage ps_touch
PS.TouchCfg = {
  defaults: { size: 1, opacity: 0.5, mode: 'floating' }, // size = násobek poloměru; mode = 'floating' | 'fixed'
  load() {
    try {
      const raw = localStorage.getItem(PS.STORAGE.touch);
      return Object.assign({}, this.defaults, raw ? JSON.parse(raw) : {});
    } catch (e) { return Object.assign({}, this.defaults); }
  },
  save(cfg) {
    try { localStorage.setItem(PS.STORAGE.touch, JSON.stringify(cfg)); } catch (e) { /* private mode */ }
  },
};

PS.Touch = {
  vec: { x: 0, y: 0 }, // jednotkový směr pohybu (0 = stůj) — čte GameScene.movePlayer()
  active: false,

  BASE_RADIUS: 90,     // poloměr výchylky v herních px při velikosti 1
  DEAD_ZONE: 0.18,     // výchylka pod tímto podílem poloměru = stůj
  FIXED_REACH: 2.2,    // pevný režim: ťuknutí do tolika poloměrů od středu joystick chytí

  _scene: null,
  _pointerId: -1,
  _baseX: 0, _baseY: 0,
  _radius: 0,          // aktuální poloměr výchylky (BASE_RADIUS × velikost z nastavení)
  _opacity: 0,
  _mode: '',           // 'floating' = vznikne kam ťukneš; 'fixed' = pevně vpravo dole
  _gfx: null,
  _fixedX: 0, _fixedY: 0,            // střed pevného joysticku (přepočet z rozměrů + safe area)
  _idleShown: false, _idleKey: '',   // stav vykreslené klidové základny (pevný režim)

  // Připojit k hostující scéně (HUD): grafika + input handlery.
  attach(scene) {
    this.detach();
    this._scene = scene;
    this._loadCfg();
    this.reset();

    this._gfx = scene.add.graphics().setDepth(900).setScrollFactor(0).setVisible(false);

    scene.input.addPointer(2); // multitouch: joystick + případné ťuknutí na tlačítko
    scene.input.on('pointerdown', this._down, this);
    scene.input.on('pointermove', this._move, this);
    scene.input.on('pointerup', this._up, this);
    scene.input.on('pointerupoutside', this._up, this);
    scene.events.once('shutdown', () => this.detach());
  },

  // načíst dotykové volby (velikost / průhlednost / typ) z localStorage
  _loadCfg() {
    const cfg = PS.TouchCfg.load();
    this._radius = this.BASE_RADIUS * (cfg.size || PS.TouchCfg.defaults.size);
    this._opacity = cfg.opacity != null ? cfg.opacity : PS.TouchCfg.defaults.opacity;
    this._mode = cfg.mode === 'fixed' ? 'fixed' : 'floating';
  },

  // znovu načíst volby za běhu (změna v NASTAVENÍ z pauzy) + překreslit
  applyCfg() {
    if (!this._scene) return;
    this._loadCfg();
    this.reset(); // _idleShown=false → update() překreslí pevnou základnu s novou velikostí
  },

  detach() {
    const s = this._scene;
    if (s && s.input) {
      s.input.off('pointerdown', this._down, this);
      s.input.off('pointermove', this._move, this);
      s.input.off('pointerup', this._up, this);
      s.input.off('pointerupoutside', this._up, this);
    }
    if (this._gfx) { this._gfx.destroy(); this._gfx = null; }
    this._scene = null;
    this.reset();
  },

  reset() {
    this.active = false;
    this.vec.x = 0; this.vec.y = 0;
    this._pointerId = -1;
    if (this._gfx) this._gfx.setVisible(false);
    this._idleShown = false; this._idleKey = ''; // pevná základna se překreslí v update()
  },

  _isTouch(p) { return p && (p.pointerType === 'touch' || p.wasTouch); },

  // joystick neaktivní mimo hru / během pauzy / překryvů
  _blocked() {
    const s = this._scene;
    if (!s) return true;
    const g = s.scene.get('Game');
    if (!g || g.isGameOver) return true;
    if (s.paused) return true;
    return s.isOverlayOpen();
  },

  // Pevný střed joysticku — vpravo dole (pravý palec). Odsazení drží základnu
  // nad rohovými tlačítky pauza/zvuk (HUDScene.layout); při jejich posunu upravit.
  _computeFixed() {
    const RIGHT_GAP = 20, ABOVE_BUTTONS = 90;
    const s = this._scene;
    const inset = PS.UI.safeInset(s);
    const safeRight = s.scale.width - inset.right, safeBottom = s.scale.height - inset.bottom;
    this._fixedX = safeRight - this._radius - RIGHT_GAP;
    this._fixedY = safeBottom - this._radius - ABOVE_BUTTONS;
  },

  _down(pointer, currentlyOver) {
    if (this._blocked()) return;
    if (this._pointerId !== -1) return;            // jeden „pohybový" prst
    if (!this._isTouch(pointer)) return;            // myš na PC nech klávesnici
    if (currentlyOver && currentlyOver.length) return; // ťuknutí na HUD tlačítko

    if (this._mode === 'fixed') {
      this._computeFixed();
      // pevný režim: ovládej jen v okolí základny (zbytek obrazovky ignoruj)
      if (Math.hypot(pointer.x - this._fixedX, pointer.y - this._fixedY) > this._radius * this.FIXED_REACH) return;
      this._baseX = this._fixedX; this._baseY = this._fixedY; // pivot kolem pevného středu
    } else {
      this._baseX = pointer.x; this._baseY = pointer.y; // plovoucí: kde ťukneš
    }
    this._pointerId = pointer.id;
    this.active = true;
    this._apply(pointer.x, pointer.y);
  },

  _move(pointer) {
    if (pointer.id !== this._pointerId) return;
    this._apply(pointer.x, pointer.y);
  },

  _up(pointer) {
    if (pointer.id !== this._pointerId) return;
    this.reset(); // pevná základna se znovu vykreslí v update()
  },

  // společný výpočet výchylky/směru + vykreslení (sdílí _down i _move)
  _apply(px, py) {
    let dx = px - this._baseX, dy = py - this._baseY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this._radius);
    if (dist > 0) { dx /= dist; dy /= dist; }
    if (clamped / this._radius < this.DEAD_ZONE) { this.vec.x = 0; this.vec.y = 0; }
    else { this.vec.x = dx; this.vec.y = dy; } // jednotkový směr = plná rychlost
    this._drawStick(this._baseX + dx * clamped, this._baseY + dy * clamped, 1);
  },

  // klidová (neovládaná) základna pevného joysticku — drží se viditelná, dokud
  // se hraje. Volá HUDScene.update() každý frame (levné: kreslí jen při změně).
  update() {
    if (!PS.isTouch || this._mode !== 'fixed' || !this._gfx) return;
    if (this.active) return; // během ovládání kreslí _apply()
    if (this._blocked()) {
      if (this._idleShown) { this._gfx.clear().setVisible(false); this._idleShown = false; this._idleKey = ''; }
      return;
    }
    this._computeFixed();
    const key = Math.round(this._fixedX) + ',' + Math.round(this._fixedY) + ',' + Math.round(this._radius);
    if (this._idleShown && this._idleKey === key) return; // beze změny → nepřekreslovat
    this._idleKey = key; this._idleShown = true;
    this._baseX = this._fixedX; this._baseY = this._fixedY;
    this._drawStick(this._fixedX, this._fixedY, 0.6); // klidová základna je slabší
  },

  // Prstenec základny a palec. alphaScale ztlumí celý joystick (klidová základna).
  _drawStick(thumbX, thumbY, alphaScale) {
    const g = this._gfx;
    if (!g) return;
    const a = this._opacity * alphaScale, r = this._radius;
    const thumbAlphaBoost = alphaScale === 1 ? 1.2 : 1.1;
    g.clear().setVisible(true);
    g.fillStyle(0x00ffff, a * 0.12).fillCircle(this._baseX, this._baseY, r);
    g.lineStyle(4, 0x00ffff, a).strokeCircle(this._baseX, this._baseY, r);
    g.fillStyle(0xff2bd6, Math.min(1, a * thumbAlphaBoost)).fillCircle(thumbX, thumbY, r * 0.42);
    g.lineStyle(3, 0xffffff, a).strokeCircle(thumbX, thumbY, r * 0.42);
  },
};
