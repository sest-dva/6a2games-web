// ============================================================
// menu-ambient.js — zvuk rozcestníku (jen index.html).
// ------------------------------------------------------------
// Tichý syntetický podklad (hluboký bzučivý akord přes pomalu dýchající filtr a občas vzdálené
// pípnutí jako z vedlejšího automatu) a krátké tóny při výběru a spuštění hry. Všechno
// syntetizuje WebAudio, žádný zvukový soubor. Hudba to není.
//
// Prohlížeč pustí zvuk až po prvním kliknutí, ťuknutí nebo klávese (pohyb myši za gesto
// neuzná), do té doby je stránka potichu. Skrytá záložka a odchod ze stránky zvuk uspí;
// po návratu (i ze hry historií) se probudí sám.
//
// Stránka zvuk ovládá přes window.MenuSound. Kdy se který tón zahraje, rozhoduje stránka;
// tenhle soubor jen zvuky vyrábí a hlídá, kdy smějí znít.
// Laditelné konstanty jsou pohromadě nahoře — ladí se od ucha.
// ============================================================
(function () {
  'use strict';

  // ---- Laditelné konstanty -------------------------------------------------
  const AMBIENT_GAIN       = 0.05;              // hlasitost podkladu
  const AMBIENT_FREQS      = [55, 55.5, 82.6];  // Hz – lehce rozladěné tóny; rozladění dělá chvění
  const AMBIENT_WAVE       = 'sawtooth';
  const AMBIENT_CUTOFF     = 300;               // Hz – lowpass: nízko = tlumené
  const AMBIENT_Q          = 5;
  const BREATH_RATE        = 0.07;              // Hz – jak rychle filtr „dýchá"
  const BREATH_DEPTH       = 170;               // Hz – rozkmit filtru

  const DISTANT_NOTES      = [523, 659, 784, 988];  // Hz – vzdálená pípnutí, vybírá se náhodně
  const DISTANT_WAVE       = 'sine';
  const DISTANT_GAIN       = 0.018;
  const DISTANT_SECONDS    = 0.6;
  const DISTANT_GAP_MIN_MS = 2500;              // pauza mezi pípnutími: nejméně…
  const DISTANT_GAP_SPREAD_MS = 5000;           // …plus náhodně až tolik

  const SELECT_NOTES       = [660, 784, 880, 988];  // Hz – každá hra v pořadí seznamu má svůj tón
  const SELECT_WAVE        = 'square';
  const SELECT_GAIN        = 0.05;
  const SELECT_SECONDS     = 0.07;

  const START_NOTES        = [988, 1319];       // Hz – dvoutónová znělka spuštění hry
  const START_SECONDS      = [0.08, 0.35];
  const START_STEP         = 0.08;              // s – rozestup tónů znělky
  const START_WAVE         = 'square';
  const START_GAIN         = 0.08;

  const FADE_IN_TAU        = 0.3;               // s – náběh z ticha po prvním gestu
  const MUTE_TAU           = 0.05;              // s – ztišení a zesílení tlačítkem
  const SILENT             = 0.0001;            // exponenciální doznění nesmí končit na nule
  const TONE_STOP_MARGIN   = 0.02;              // s – oscilátor se zastaví až po doznění, ať neluskne
  const ANALYSER_SIZE      = 2048;              // vzorků na jedno měření hlasitosti (jen diagnostika)
  // ------------------------------------------------------------------------

  // ---- Stav ----------------------------------------------------------------
  /** @type {AudioContext | null} */
  let ctx = null;
  /** @type {GainNode | null} */
  let master = null;
  /** @type {AnalyserNode | null} */
  let analyser = null;
  // Ztišení platí do zavření panelu (sessionStorage), i když se rozcestník po návratu ze hry
  // načte znovu. Do zařízení se natrvalo nic neukládá.
  const MUTED_KEY = 'hub-muted';
  let muted = readSavedMuted();
  let wantRunning = false;   // stránka je vidět a zvuk už jednou smí znít

  function readSavedMuted() {
    try { return sessionStorage.getItem(MUTED_KEY) === '1'; } catch (e) { return false; } // soukromý režim
  }

  function saveMuted() {
    try {
      if (muted) sessionStorage.setItem(MUTED_KEY, '1');
      else sessionStorage.removeItem(MUTED_KEY);
    } catch (e) { /* soukromý režim: ztišení platí jen do odchodu ze stránky */ }
  }

  function isAudible() {
    return ctx !== null && ctx.state === 'running' && !muted;
  }

  // ---- Tóny ----------------------------------------------------------------
  // Krátký tón s ostrým nástupem a exponenciálním dozněním; offset posune začátek (sekundy).
  function tone(freq, seconds, wave, gain, offset = 0) {
    if (!isAudible()) return; // uspaný kontext by tóny nastřádal a pustil naráz po probuzení
    const at = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    envelope.gain.setValueAtTime(gain, at);
    envelope.gain.exponentialRampToValueAtTime(SILENT, at + seconds);
    osc.connect(envelope).connect(master);
    osc.start(at);
    osc.stop(at + seconds + TONE_STOP_MARGIN);
  }

  function scheduleDistantNote() {
    setTimeout(function () {
      const freq = DISTANT_NOTES[Math.floor(Math.random() * DISTANT_NOTES.length)];
      tone(freq, DISTANT_SECONDS, DISTANT_WAVE, DISTANT_GAIN);
      scheduleDistantNote();
    }, DISTANT_GAP_MIN_MS + Math.random() * DISTANT_GAP_SPREAD_MS);
  }

  // ---- Podklad ---------------------------------------------------------------
  function fadeMaster(tau) {
    master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, tau);
  }

  // Hlavní hlasitost: všechno jde přes ni, ztišení ji stáhne na nulu.
  function createMaster() {
    master = ctx.createGain();
    master.gain.setValueAtTime(0, ctx.currentTime); // náběh z ticha, bez lupnutí
    master.connect(ctx.destination);
  }

  function buildAmbient() {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = AMBIENT_CUTOFF;
    filter.Q.value = AMBIENT_Q;
    AMBIENT_FREQS.forEach(function (freq) {
      const osc = ctx.createOscillator();
      osc.type = AMBIENT_WAVE;
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start();
    });

    // pomalé LFO rozkmitává filtr (barva dýchá, hlasitost zůstává)
    const breath = ctx.createOscillator();
    breath.frequency.value = BREATH_RATE;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = BREATH_DEPTH;
    breath.connect(breathDepth).connect(filter.frequency);
    breath.start();

    const level = ctx.createGain();
    level.gain.value = AMBIENT_GAIN;
    filter.connect(level).connect(master);
  }

  // ---- Uspání a probuzení ------------------------------------------------------
  // Proč uspávat: běžící AudioContext brání prohlížeči uložit stránku do paměti (bfcache).
  // Uspaný se uložit nechá a po návratu se probudí bez nového gesta (oprávnění hrát si
  // kontext pamatuje).
  // Volá se i při každé změně stavu kontextu. To pokryje uspání, které doběhne až po
  // návratu na záložku, i iPhone, kde hovor kontext přeruší (stav „interrupted").
  // Odmítnuté probuzení stav nezmění, takže se volání nezacyklí. Selhání je neškodné,
  // proto prázdný catch; Promise.resolve kvůli starému Safari, které promise nevrací.
  function syncContextState() {
    if (!ctx || ctx.state === 'closed') return;
    if (wantRunning) {
      if (ctx.state !== 'running') Promise.resolve(ctx.resume()).catch(function () {});
    } else if (ctx.state === 'running') {
      Promise.resolve(ctx.suspend()).catch(function () {});
    }
  }

  function setWantRunning(on) {
    wantRunning = on;
    syncContextState();
  }

  // ---- Spuštění prvním gestem --------------------------------------------------
  // Esc nebo samotný Shift prohlížeč za gesto neuzná; kontext vytvořený po nich by zůstal
  // uspaný a hlásil varování. Starší Safari userActivation nezná, tam projde každá klávesa.
  function isRealGesture() {
    return !navigator.userActivation || navigator.userActivation.hasBeenActive;
  }

  function startAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return; // bez WebAudio zůstane stránka potichu
    ctx = new AudioContextClass();
    ctx.addEventListener('statechange', syncContextState);
    createMaster();
    buildAmbient();
    fadeMaster(FADE_IN_TAU);
    scheduleDistantNote();
    setWantRunning(!document.hidden);
  }

  // Posluchače záměrně zůstávají: každé další gesto probudí kontext, který se po návratu
  // z paměti probudit nepodařilo. Click, ne začátek dotyku: pointerdown prstem zvuk na mobilu
  // nepovolí.
  function onGesture() {
    if (!isRealGesture()) return;
    if (ctx) syncContextState();
    else startAudio();
  }
  ['click', 'keydown'].forEach(function (type) { window.addEventListener(type, onGesture, true); });

  // ---- Události stránky ----------------------------------------------------------
  document.addEventListener('visibilitychange', function () {
    if (ctx) setWantRunning(!document.hidden);
  });
  window.addEventListener('pagehide', function () {
    if (ctx) setWantRunning(false);
  });
  // Návrat na stránku, i obnova z paměti po návratu ze hry, kdy se skript znovu nespustí.
  window.addEventListener('pageshow', function () {
    if (ctx) setWantRunning(!document.hidden);
  });

  // ---- Rozhraní pro stránku ------------------------------------------------------
  window.MenuSound = {
    /** Tón výběru hry; index = pořadí hry v seznamu. */
    playSelect: function (index) {
      tone(SELECT_NOTES[index % SELECT_NOTES.length], SELECT_SECONDS, SELECT_WAVE, SELECT_GAIN);
    },
    /** Znělka spuštění hry. */
    playStart: function () {
      START_NOTES.forEach(function (freq, i) {
        tone(freq, START_SECONDS[i], START_WAVE, START_GAIN, i * START_STEP);
      });
    },
    /** Přepne ztišení. */
    toggleMuted: function () {
      muted = !muted;
      saveMuted();
      if (master) fadeMaster(MUTE_TAU);
    },
    /** Zvuk je ztišený tlačítkem (i z dřívějška v tomhle panelu). */
    isMuted: function () {
      return muted;
    },
    /** Zvuk právě zní (je povolený, probuzený a neztišený). */
    isAudible: isAudible,
    /** Diagnostika pro testy: zvuk už jednou vznikl (po skutečném gestu). */
    hasStarted: function () {
      return ctx !== null;
    },
    /** Diagnostika pro testy: okamžitá hlasitost (RMS); analyzátor se připojí až při prvním volání. */
    measureLoudness: function () {
      if (!ctx || !master) return 0;
      if (!analyser) {
        analyser = ctx.createAnalyser();
        analyser.fftSize = ANALYSER_SIZE;
        master.connect(analyser);
      }
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      let sumOfSquares = 0;
      for (let i = 0; i < samples.length; i++) sumOfSquares += samples[i] * samples[i];
      return Math.sqrt(sumOfSquares / samples.length);
    },
  };
})();
