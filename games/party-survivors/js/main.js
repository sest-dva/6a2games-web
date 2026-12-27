// ============================================================
// Party Survivors — vstupní bod: konfigurace Phaseru a start hry, příprava
// pro mobil, výzva k otočení na šířku a obejití chyby Phaseru v klávesách.
// ============================================================
(function () {
  const config = {
    type: Phaser.AUTO,
    width: 1280,
    height: 720,
    parent: 'game',
    backgroundColor: '#030008', // temná klubová čerň (postavy vystupují ze tmy)
    physics: {
      default: 'arcade',
      arcade: { debug: false },
    },
    scale: {
      // FIT = zachová poměr stran, NIC se neořízne (vše viditelné) — základ pro
      // PC i mobilní menu. Samotná hra (GameScene) na mobilu přepne na ENVELOP
      // (vyplní displej), aby se hrálo na celou obrazovku; menu zůstávají FIT.
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: PS.scenes, // scény se registrují samy v pořadí <script> tagů
  };

  function start() {
    if (window.__psGame) return;
    // před vznikem hry a v zachytávací fázi, ať běží dřív než posluchače Phaseru
    window.addEventListener('keydown', dropHandledKeyEvents, true);
    window.addEventListener('keyup', dropHandledKeyEvents, true);
    window.__psGame = new Phaser.Game(config);
    setupMobile();
    watchOrientation();
  }

  // Obejití chování Phaseru: při každé události kláves projde celou frontu z tohoto snímku
  // znovu a pozná jen opakování té poslední. Když se do snímku sejdou tři a víc událostí
  // (zásek počítače), ty starší by proběhly podruhé — písmeno ve jménu by se zdvojilo, pauza
  // by se hned zase vypnula. Fronta se proto před každou novou událostí vyprázdní; Phaser
  // události vyřizuje hned, jak přijdou, takže v ní nic nevyřízeného není.
  function dropHandledKeyEvents() {
    const game = window.__psGame;
    if (game) game.input.keyboard.queue.length = 0;
  }

  // Příprava pro mobil; na PC neškodná.
  function setupMobile() {
    if (PS.isTouch) {
      document.documentElement.classList.add('touch'); // CSS podle ní ukáže dotykové prvky
      window.addEventListener('contextmenu', e => e.preventDefault()); // dlouhý stisk prstu neotevře nabídku prohlížeče
    }
    // zvuk smí prohlížeč pustit až po prvním dotyku
    window.addEventListener('pointerdown', () => { if (PS.Audio) PS.Audio.ensure(); }, { once: true });
    // celá obrazovka se zapíná asynchronně; zámek na šířku jde až v ní
    window.__psGame.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, PS.lockLandscape);
  }

  // Ukáže nebo skryje výzvu „otoč na šířku" (#rotate; vzhled řeší CSS) a při ukázání hru
  // pozastaví. Výzva patří JEN ke hře (běží HUD) na výšku; menu jdou na výšku i na šířku.
  // HUD ji volá i sám, když hra na výšku začne.
  PS.updateRotatePrompt = function () {
    const rotatePrompt = document.getElementById('rotate');
    if (!rotatePrompt) return;
    const game = window.__psGame;
    const inGame = !!(game && PS.isTouch && game.scene.isActive('HUD'));
    const portrait = window.matchMedia('(orientation: portrait)').matches;
    const show = inGame && portrait;
    rotatePrompt.style.display = show ? 'flex' : 'none';
    if (show) {
      const hud = game.scene.getScene('HUD');
      if (hud && !hud.paused) hud.togglePause();
    }
  };

  function watchOrientation() {
    // hned po otočení prohlížeč ještě chvíli hlásí starou orientaci, proto se zpožděním
    window.addEventListener('orientationchange', () => setTimeout(PS.updateRotatePrompt, 250));
    window.addEventListener('resize', PS.updateRotatePrompt);
  }

  // Počkat na font Baloo 2 (max 2,5 s), aby texty nenaskočily špatně.
  // Důležité: vzorek s českou diakritikou vynutí načtení latin-ext subsetu —
  // canvas text sám o sobě stažení subsetu nespustí. Načítáme oba tučné řezy.
  const CZ_SAMPLE = 'PŘEŽIJ ĚŠČŘŽÝÁÍÉÚŮĎŤŇ ěščřžýáíéúůďťň';
  const fontReady = (document.fonts && document.fonts.load)
    ? Promise.all([
        document.fonts.load('700 16px "Baloo 2"', CZ_SAMPLE),
        document.fonts.load('800 16px "Baloo 2"', CZ_SAMPLE),
        document.fonts.load('40px "Permanent Marker"', 'DON'), // tag Don G — ať první "DON" nenaskočí fallbackem
      ]).then(() => document.fonts.ready)
    : Promise.resolve();
  const timeout = new Promise(resolve => setTimeout(resolve, 2500));

  Promise.race([fontReady, timeout]).then(start, start);
})();
