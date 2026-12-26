// ============================================================
// menu-ambient.js — ambientní zvukové pozadí úvodního menu (jen index.html).
// ------------------------------------------------------------
// Tichý, nerušivý oldschool-arkádový ambient (tlumené „bzučení trafa") — NE hudba.
// Syntetizováno přes WebAudio (žádný externí soubor), uzly běží trvale.
// Při najetí myší nebo výběru klávesnicí na položce menu (.menu-item) se zvuk jemně
// zesílí a „rozžhaví" (otevře se barva) — swell; po odjetí klesne zpět do klidu.
//
// Autoplay policy prohlížeče: zvuk se rozezní až po 1. uživatelském gestu.
// Když je záložka skrytá nebo stránka odchází, kontext se uspí (nehučí na
// pozadí); po návratu se zase probudí.
//
// Laditelné konstanty jsou pohromadě nahoře — měň je „od ucha".
// window.MenuAmbient.rms() je jen diagnostika (líně připojí analyser; v provozu
// se nevolá, takže nic nevytváří).
// ============================================================
(function () {
  'use strict';

  // ---- Laditelné konstanty (hlasitost / barva / síla swellu) -------------
  const MASTER_BASE    = 0.022;   // celková hlasitost v klidu (tiše!)
  const MASTER_HOVER   = 0.05;    // hlasitost při swellu (najetí na položku menu)
  const FADE_IN_TAU    = 0.30;    // náběh po 1. gestu (~0,9 s z ticha do klidu)
  const SWELL_TAU      = 0.07;    // rychlost swellu (~0,2 s)
  const VIS_TAU        = 0.15;    // přechod při skrytí stránky a návratu na ni; při skrytí jen
                                  // pojistka, kdyby se kontext neuspal (uspání zastaví jeho čas)

  const BUZZ_FREQ      = 100;     // Hz – základ „bzučení trafa" (harmonické 100/200/300…)
  const BUZZ_TYPE      = 'sawtooth'; // 'triangle' = měkčí
  const BUZZ_GAIN      = 0.6;
  const BUZZ_CUT_BASE  = 600;     // Hz – lowpass: nízko = tlumené
  const BUZZ_CUT_HOVER = 1100;    // mírné otevření při swellu (jasnější, ne ostré)
  const BUZZ_Q         = 0.7;     // bez rezonančního píku (žádné pískání)

  const SUB_FREQ       = 50;      // Hz – podkres pro dobrá repra (na malých neslyšný)
  const SUB_GAIN       = 0.5;

  const NOISE_GAIN     = 0.28;    // jemný šumový „vzduch"
  const NOISE_CUT      = 400;     // Hz – lowpass šumu

  const LFO_RATE       = 0.15;    // Hz – pomalé „dýchání" barvy
  const LFO_DEPTH      = 120;     // Hz – rozkmit cutoffu buzz filtru

  const CRT_FREQ       = 7500;    // Hz – vysoký CRT třpyt
  const CRT_GAIN       = 0;       // DEFAULTNĚ VYPNUTO (>0 = opatrně zapnout)
  // ------------------------------------------------------------------------

  // ---- Stav ----------------------------------------------------------------
  let ctx = null, master = null, buzzFilter = null, analyser = null;
  let hoveredItem = null;   // položka menu pod myší
  let focusedItem = null;   // položka menu vybraná klávesnicí
  let tabHidden = false;
  let started = false;

  // ---- Řízení hlasitosti a barvy -------------------------------------------
  function isItemActive() {
    return hoveredItem !== null || focusedItem !== null;
  }
  function targetMasterGain() {
    if (tabHidden) return 0;
    return isItemActive() ? MASTER_HOVER : MASTER_BASE;
  }
  function applyMaster(tau) {
    if (master) master.gain.setTargetAtTime(targetMasterGain(), ctx.currentTime, tau);
  }
  function applyCutoff(tau) {
    if (buzzFilter) {
      buzzFilter.frequency.setTargetAtTime(
        isItemActive() ? BUZZ_CUT_HOVER : BUZZ_CUT_BASE, ctx.currentTime, tau);
    }
  }
  // Swell = hlasitost i barva se mění vždy spolu.
  function applySwell(tau) {
    applyMaster(tau);
    applyCutoff(tau);
  }

  // ---- Uspání / probuzení kontextu -----------------------------------------
  // Proč uspávat: BĚŽÍCÍ AudioContext brání prohlížeči uložit stránku do paměti
  // (bfcache). Uspaný kontext je „bfcache-friendly“ → při návratu (pageshow) se
  // stránka obnoví z paměti a zvuk se probudí BEZ nového gesta (oprávnění hrát si
  // kontext po prvním gestu pamatuje). Selhání obojího je neškodné — proto prázdný catch.
  // Promise.resolve: ve starém Safari (webkitAudioContext) nemusí resume/suspend vracet promise.
  function wakeCtx() {
    if (ctx && ctx.state === 'suspended') Promise.resolve(ctx.resume()).catch(() => {});
  }
  function suspendCtx() {
    if (ctx && ctx.state === 'running') Promise.resolve(ctx.suspend()).catch(() => {});
  }

  // ---- Stavba zvukového grafu ----------------------------------------------
  function buildAudioGraph() {
    master = ctx.createGain();
    master.gain.setValueAtTime(0, ctx.currentTime); // fade-in z ticha (bez lupnutí)
    master.connect(ctx.destination);

    // 1) buzz – sawtooth přes lowpass (hlavní slyšitelná vrstva)
    buzzFilter = ctx.createBiquadFilter();
    buzzFilter.type = 'lowpass';
    buzzFilter.frequency.setValueAtTime(BUZZ_CUT_BASE, ctx.currentTime);
    buzzFilter.Q.value = BUZZ_Q;
    const buzz = ctx.createOscillator();
    buzz.type = BUZZ_TYPE;
    buzz.frequency.value = BUZZ_FREQ;
    const buzzGain = ctx.createGain();
    buzzGain.gain.value = BUZZ_GAIN;
    buzz.connect(buzzFilter).connect(buzzGain).connect(master);
    buzz.start();

    // pomalé LFO -> rozkmit cutoffu (timbrové „dýchání", ne tremolo na hlasitosti)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = LFO_RATE;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = LFO_DEPTH;
    lfo.connect(lfoGain).connect(buzzFilter.frequency); // sčítá se s klidovým cutoffem
    lfo.start();

    // 2) sub hum – tělo pro dobrá repra
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = SUB_FREQ;
    const subGain = ctx.createGain();
    subGain.gain.value = SUB_GAIN;
    sub.connect(subGain).connect(master);
    sub.start();

    // 3) šumový „vzduch" – loop filtrovaného white noise (white se zacyklí bez lupnutí)
    const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = NOISE_CUT;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = NOISE_GAIN;
    noise.connect(noiseFilter).connect(noiseGain).connect(master);
    noise.start();

    // 4) volitelný CRT třpyt (default vypnuto)
    if (CRT_GAIN > 0) {
      const crt = ctx.createOscillator();
      crt.type = 'sine';
      crt.frequency.value = CRT_FREQ;
      const crtGain = ctx.createGain();
      crtGain.gain.value = CRT_GAIN;
      crt.connect(crtGain).connect(master);
      crt.start();
    }

    applySwell(FADE_IN_TAU); // náběh z ticha do klidu (resp. swellu, je-li myš už nad položkou)
  }

  // ---- Spuštění (1. gesto) --------------------------------------------------
  function start() {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { return; } // WebAudio nepodporováno -> tiché vzdání se
    started = true;
    buildAudioGraph();
    wakeCtx();
  }

  // Posluchače ZÁMĚRNĚ neodebíráme: po startu každé další gesto probudí uspaný
  // kontext (např. když se po návratu z bfcache nepodaří probudit bez gesta).
  // Click, ne začátek dotyku: touchstart ani pointerdown prstem zvuk na mobilu nepovolí.
  const GESTURES = ['click', 'keydown'];  // stejné v index.html (zavírání překryvu)
  function onGesture() {
    if (!started) start();
    else wakeCtx();
  }
  GESTURES.forEach(function (ev) { window.addEventListener(ev, onGesture, true); });

  // ---- Swell na položkách menu (myš i klávesnice) ---------------------------
  function setHoveredItem(item) {
    hoveredItem = item;
    applySwell(SWELL_TAU);
  }
  function setFocusedItem(item) {
    focusedItem = item;
    applySwell(SWELL_TAU);
  }
  // Focus dostane položka i po kliknutí myší; zvuk má zesílit jen tehdy, když ji
  // zvýrazní i vzhled (:focus-visible = výběr klávesnicí).
  function findKeyboardFocusedItem() {
    try {
      return document.querySelector('.menu-item:focus-visible');
    } catch (e) { return null; } // starší Safari :focus-visible nezná a položku ani nezvýrazní
  }
  document.querySelectorAll('.menu-item').forEach(function (item) {
    // Prst se nepočítá, ten na položce „nestojí". Pointermove navíc k pointerenter: po návratu
    // z bfcache se myš, která na položce zůstala, ohlásí jen pohybem.
    function onMouseOver(e) {
      if (e.pointerType !== 'touch' && hoveredItem !== item) setHoveredItem(item);
    }
    item.addEventListener('pointerenter', onMouseOver);
    item.addEventListener('pointermove', onMouseOver);
    item.addEventListener('pointerleave', function () { setHoveredItem(null); });
    item.addEventListener('focus', function () { setFocusedItem(findKeyboardFocusedItem()); });
    item.addEventListener('blur', function () { setFocusedItem(null); });
  });

  // ---- Události stránky (skrytí záložky, odchod, návrat) -------------------
  // Skrytá záložka → uspat (ticho na pozadí + stránka jde do bfcache);
  // znovu viditelná → probudit.
  document.addEventListener('visibilitychange', function () {
    tabHidden = document.hidden;
    if (tabHidden) {
      applyMaster(VIS_TAU);
      suspendCtx();
    } else {
      wakeCtx();
      applyMaster(VIS_TAU);
    }
  });

  // Odchod ze stránky (do hry i do bfcache) → uspat kontext, ať je stránka
  // znovu-použitelná z paměti prohlížeče.
  window.addEventListener('pagehide', suspendCtx);

  // Návrat na stránku (i obnova z bfcache po tlačítku Zpět / „do menu“) — skript se
  // nemusí spustit znovu a kontext bývá uspaný, tak ho tu probudíme bez dalšího gesta.
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) {
      // Stránka si pamatuje stav z odchodu, ale myš už může být jinde a její odjezd nikdo neohlásil.
      hoveredItem = null;
      focusedItem = findKeyboardFocusedItem();
    }
    if (!started) return;
    tabHidden = document.hidden;
    wakeCtx();
    applySwell(VIS_TAU);
  });

  // ---- Diagnostika (jen pro ověření; v provozu se nevolá -> analyser nevznikne)
  window.MenuAmbient = {
    rms: function () {
      if (!ctx || !master) return 0;
      if (!analyser) {
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        master.connect(analyser); // odbočka za masterem (analyser je koncový uzel)
      }
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      let sumOfSquares = 0;
      for (let i = 0; i < samples.length; i++) sumOfSquares += samples[i] * samples[i];
      return Math.sqrt(sumOfSquares / samples.length);
    }
  };
})();
