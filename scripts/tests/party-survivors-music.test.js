'use strict';
// Hudba Party Survivors (games/party-survivors/js/music.js): ztlumení během prolínání skladeb.
// iPhone hlasitost přehrávače ignoruje — ztlumená skladba se musí opravdu pozastavit
// a po zapnutí zvuku smí hrát jen ta, která hrát má.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SCRIPT_PATH = path.resolve(__dirname, '..', '..', 'games', 'party-survivors', 'js', 'music.js');
const SCRIPT = fs.readFileSync(SCRIPT_PATH, 'utf8');
const TRACK_SECONDS = 100;
const FRAME_MS = 16;

// Přehrávač jako na iPhonu: hraje každý, kdo není pozastavený, hlasitost na tom nic nemění.
class FakeAudio {
  constructor() {
    this.paused = true;
    this.currentTime = 0;
    this.duration = TRACK_SECONDS;
    this.volume = 1;
    this.src = '';
  }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
}

/** Načte music.js s náhradním prohlížečem; čas a snímky posouvá test. */
function loadMusic() {
  let now = 0;
  let nextFrame = null;
  const audio = { muted: false };
  const context = {
    Audio: FakeAudio,
    performance: { now: () => now },
    requestAnimationFrame: callback => { nextFrame = callback; return 1; },
    cancelAnimationFrame: () => { nextFrame = null; },
  };
  context.window = context;
  vm.runInNewContext(SCRIPT, context, { filename: SCRIPT_PATH });
  context.PS.MUSIC = ['a.mp3', 'b.mp3'];
  context.PS.Audio = audio;
  const music = context.PS.Music;

  return {
    music,
    setMuted(muted) { audio.muted = muted; music.applyMute(); },
    /** Posune čas (hrající skladby se posunou s ním) a nechá proběhnout jeden snímek. */
    advance(ms) {
      now += ms;
      music.players.forEach(el => { if (!el.paused) el.currentTime += ms / 1000; });
      const frame = nextFrame;
      nextFrame = null;
      if (frame) frame();
    },
    /** Dojede na začátek prolínání a nechá ho rozběhnout. */
    reachCrossfade() {
      this.advance(music.fadeInSec * 1000);
      music.players[music.activePlayerIndex].currentTime = TRACK_SECONDS - music.crossfadeSec;
      this.advance(FRAME_MS);
    },
    playingCount: () => music.players.filter(el => !el.paused).length,
  };
}

test('ztlumení během prolínání: po zapnutí zvuku hraje jen nová skladba', () => {
  const harness = loadMusic();
  harness.music.start();
  harness.reachCrossfade();
  assert.equal(harness.playingCount(), 2, 'prolínání hraje obě skladby');

  harness.setMuted(true);
  harness.advance(harness.music.crossfadeSec * 1000 + FRAME_MS); // prolínání doběhne za ztlumení
  harness.setMuted(false);

  assert.equal(harness.playingCount(), 1);
  assert.equal(harness.music.players[harness.music.activePlayerIndex].paused, false, 'hraje nová skladba');
});

test('prolínání, které začne za ztlumení, nic nespustí, dokud se zvuk nezapne', () => {
  const harness = loadMusic();
  harness.music.start();
  harness.setMuted(true);

  harness.reachCrossfade();
  assert.equal(harness.playingCount(), 0);
  harness.setMuted(false);

  assert.equal(harness.playingCount(), 2, 'po zapnutí zvuku prolínání pokračuje');
});

test('hra spuštěná ztlumená nehraje, po zapnutí zvuku začne', () => {
  const harness = loadMusic();
  harness.setMuted(true);

  harness.music.start();
  assert.equal(harness.playingCount(), 0);
  harness.setMuted(false);

  assert.equal(harness.playingCount(), 1);
});
