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
      music.els.forEach(el => { if (!el.paused) el.currentTime += ms / 1000; });
      const frame = nextFrame;
      nextFrame = null;
      if (frame) frame();
    },
    /** Dojede těsně před konec skladby, kde začíná prolínání. */
    reachCrossfade() {
      this.advance(music.fadeIn * 1000);
      music.els[music.cur].currentTime = TRACK_SECONDS - music.crossfade;
      this.advance(FRAME_MS);
    },
    playingCount: () => music.els.filter(el => !el.paused).length,
  };
}

test('ztlumení během prolínání: po zapnutí zvuku hraje jen nová skladba', () => {
  const player = loadMusic();
  player.music.start();
  player.reachCrossfade();
  assert.equal(player.playingCount(), 2, 'prolínání hraje obě skladby');

  player.setMuted(true);
  player.advance(player.music.crossfade * 1000 + FRAME_MS); // prolínání doběhne za ztlumení
  player.setMuted(false);

  assert.equal(player.playingCount(), 1);
  assert.equal(player.music.els[player.music.cur].paused, false, 'hraje nová skladba');
});

test('prolínání, které začne za ztlumení, nic nespustí, dokud se zvuk nezapne', () => {
  const player = loadMusic();
  player.music.start();
  player.setMuted(true);

  player.reachCrossfade();
  assert.equal(player.playingCount(), 0);
  player.setMuted(false);

  assert.equal(player.playingCount(), 2, 'po zapnutí zvuku prolínání pokračuje');
});

test('hra spuštěná ztlumená nehraje, po zapnutí zvuku začne', () => {
  const player = loadMusic();
  player.setMuted(true);

  player.music.start();
  assert.equal(player.playingCount(), 0);
  player.setMuted(false);

  assert.equal(player.playingCount(), 1);
});
