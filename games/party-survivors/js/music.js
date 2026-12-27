// ============================================================
// Hudba na pozadí — JEN ve hře (GameScene), SEKVENČNÍ pořadí (abecedně, smyčka),
// CROSSFADE vždy až na konci tracku (ne v půlce). Streamuje přes 2 HTML5 Audio
// přehrávače (nestáhne se vše naráz — track se načítá, až když má hrát).
//
// - běží i přes pauzu / level-up (to jen `scene.pause('Game')`) → žádné
//   trhání při častých level-upech; zastaví se až při ukončení hry
//   (GameScene 'shutdown' = smrt / odchod do menu).
// - respektuje mute (klávesa M → PS.Audio.muted): ztlumení přehrávač opravdu pozastaví,
//   protože iOS hlasitost ignoruje (applyMute).
// - seznam tracků je PS.MUSIC (js/playlist.js, generuje tools/build-music.js).
// ============================================================
window.PS = window.PS || {};

PS.Music = {
  volume: 0.225,      // cílová hlasitost (sedí pod SFX)
  crossfadeSec: 4.5,  // překryv (crossfade) na konci tracku
  fadeInSec: 2.0,     // náběh úplně prvního tracku
  preloadLeadSec: 7,  // tolik s před začátkem crossfadu se začne přednačítat další track

  players: null,      // dva Audio přehrávače, střídají se po každém přechodu
  active: false,
  activePlayerIndex: 0,    // index přehrávače, který právě hraje (0/1)
  currentTrack: -1,   // index právě hraného tracku v PS.MUSIC
  nextTrack: -1,      // přednačtený další (−1 = zatím nevybrán)
  state: 'idle',      // idle | fadein | playing | crossfade
  phaseStart: 0,      // začátek aktuální fáze (performance.now)
  frameRequest: null, // běžící requestAnimationFrame smyčky _tick

  _init() {
    if (this.players) return;
    this.players = [new Audio(), new Audio()];
    this.players.forEach((player) => { player.preload = 'auto'; player.loop = false; player.volume = 0; });
  },
  _muted() { return !!(window.PS.Audio && PS.Audio.muted); },
  _targetVolume() { return this._muted() ? 0 : this.volume; },
  _otherPlayer() { return this.players[1 - this.activePlayerIndex]; },

  // další track v pořadí (po posledním zpět na první)
  _next(i) {
    const n = PS.MUSIC.length;
    return n ? (i + 1) % n : 0;
  },

  // nastav zdroj jen když už není nahraný (ať se zbytečně nestahuje znovu) + přehraj
  _cue(player, idx) {
    const url = PS.MUSIC[idx];
    if (!player.src || player.src.indexOf(url) === -1) player.src = url;
    try { player.currentTime = 0; } catch (e) { /* ještě bez metadat */ }
    this._play(player);
  },

  // Přehraj — za ztlumení si jen poznač, že má hrát po odtlumení (iOS ignoruje volume,
  // spuštěný přehrávač by byl slyšet).
  _play(player) {
    if (this._muted()) { player._resumeOnUnmute = true; return; }
    this._startPlayback(player);
  },

  _startPlayback(player) {
    const p = player.play();
    if (p && p.catch) p.catch(() => { /* autoplay blok — start je ale po kliknutí */ });
  },

  // Zastav nadobro: zapomenout i to, že má hrát po odtlumení — jinak by ho odtlumení pustilo
  // znovu a na iOS by hrály dvě skladby.
  _halt(player) {
    player._resumeOnUnmute = false;
    try { player.pause(); player.currentTime = 0; } catch (e) { /* noop */ }
  },

  // ---------- veřejné API (volá GameScene) ----------
  start() {
    if (!window.PS.MUSIC || !PS.MUSIC.length) return;
    this._init();
    if (this.active) return;
    this.active = true;
    this.activePlayerIndex = 0;
    this.currentTrack = 0; // začínáme prvním trackem (abecedně)
    this.nextTrack = -1;
    this._halt(this.players[1]);
    const player = this.players[this.activePlayerIndex];
    player.volume = 0;
    this._cue(player, this.currentTrack); // za ztlumení se nespustí, jen si poznačí obnovení (_play)
    player.onended = () => this._forceNext();
    this.state = 'fadein';
    this.phaseStart = performance.now();
    if (!this.frameRequest) this.frameRequest = requestAnimationFrame(() => this._tick());
  },

  stop() {
    this.active = false;
    this.state = 'idle';
    if (this.frameRequest) { cancelAnimationFrame(this.frameRequest); this.frameRequest = null; }
    if (this.players) this.players.forEach((player) => {
      player.onended = null;
      this._halt(player);
    });
    this.currentTrack = this.nextTrack = -1;
  },

  // Ztlumení: hudbu REÁLNĚ pozastavit (iOS ignoruje volume), odtlumení = obnovit.
  // Volá se z PS.Audio.setMuted (tj. ze všech tlačítek/kláves pro zvuk).
  applyMute() {
    if (!this.players) return;
    if (this._muted()) {
      this.players.forEach((player) => {
        if (!player.paused) { player._resumeOnUnmute = true; try { player.pause(); } catch (e) { /* noop */ } }
      });
    } else {
      this.players.forEach((player) => {
        if (player._resumeOnUnmute) {
          player._resumeOnUnmute = false;
          this._startPlayback(player);
        }
      });
    }
  },

  // ---------- vnitřní ----------
  // nouzový tvrdý přechod (track skončí dřív, než stihne crossfade — např.
  // neznámá délka). Normálně se nepoužije, crossfade naběhne před koncem.
  _forceNext() {
    if (!this.active) return;
    const idx = this._next(this.currentTrack);
    this.players[this.activePlayerIndex].onended = null;
    this._halt(this.players[this.activePlayerIndex]);
    this.activePlayerIndex = 1 - this.activePlayerIndex;
    this.currentTrack = idx;
    this.nextTrack = -1;
    const player = this.players[this.activePlayerIndex];
    player.volume = this._targetVolume();
    this._cue(player, idx);
    player.onended = () => this._forceNext();
    this.state = 'playing';
    this.phaseStart = performance.now();
  },

  // jeden snímek smyčky: hlasitosti a přechody podle fáze
  _tick() {
    if (!this.active) { this.frameRequest = null; return; }
    const now = performance.now();
    const current = this.players[this.activePlayerIndex]; // hrající (při crossfade odcházející) track
    const target = this._targetVolume();

    if (this.state === 'fadein') this._tickFadeIn(current, target, now);
    else if (this.state === 'playing') this._tickPlaying(current, target, now);
    else if (this.state === 'crossfade') this._tickCrossfade(current, target, now);
    this.frameRequest = requestAnimationFrame(() => this._tick());
  },

  // náběh úplně prvního tracku
  _tickFadeIn(current, target, now) {
    current.volume = target * Math.min(1, (now - this.phaseStart) / (this.fadeInSec * 1000));
    if (now - this.phaseStart >= this.fadeInSec * 1000) this.state = 'playing';
  },

  // track hraje: s rezervou přednačti další a na konci začni crossfade
  _tickPlaying(current, target, now) {
    current.volume = target; // po náběhu plná hlasitost (ztlumení řeší applyMute pozastavením)
    const dur = current.duration;
    if (!dur || !isFinite(dur)) return;
    // přednačti další track s rezervou (ať crossfade nemá díru)
    if (this.nextTrack < 0 && current.currentTime >= dur - this.crossfadeSec - this.preloadLeadSec) {
      this.nextTrack = this._next(this.currentTrack);
      const incoming = this._otherPlayer();
      incoming.src = PS.MUSIC[this.nextTrack];
      try { incoming.load(); } catch (e) { /* noop */ }
    }
    // crossfade VŽDY až na konci tracku
    if (current.currentTime >= dur - this.crossfadeSec) {
      if (this.nextTrack < 0) this.nextTrack = this._next(this.currentTrack);
      const incoming = this._otherPlayer();
      incoming.volume = 0;
      this._cue(incoming, this.nextTrack);
      current.onended = null;               // odcházející: jeho konec už přechod neřeší
      incoming.onended = () => this._forceNext();
      this.state = 'crossfade';
      this.phaseStart = now;
    }
  },

  // prolínání: odcházející track slábne, příchozí sílí; na konci se přehrávače prohodí
  _tickCrossfade(current, target, now) {
    const incoming = this._otherPlayer();
    const progress = Math.min(1, (now - this.phaseStart) / (this.crossfadeSec * 1000));
    current.volume = target * (1 - progress);
    incoming.volume = target * progress;
    if (progress >= 1) {
      this._halt(current);
      this.activePlayerIndex = 1 - this.activePlayerIndex;
      this.currentTrack = this.nextTrack;
      this.nextTrack = -1;
      this.state = 'playing';
    }
  },
};
