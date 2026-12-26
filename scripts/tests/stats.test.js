'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');

const SCRIPT_PATH = path.resolve(__dirname, '..', '..', 'stats.js');
const SCRIPT = fs.readFileSync(SCRIPT_PATH, 'utf8');
const LIVE_ENDPOINT = 'https://6a2games-stats.6a2.workers.dev/record';

// ---------- Náhrada prohlížeče: jen to, na co skript sahá ----------
function createStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: key => { items.delete(key); },
  };
}

/** Otevře stránku se skriptem a vrátí ovládání: události a odeslané záznamy. */
function openPage(url, {
  referrer = '', navigation = 'navigate', webdriver = false, storage = createStorage(), prerendering = false,
  script = SCRIPT, sendBeacon = null,
} = {}) {
  const sent = [];
  let now = 0;
  const addedScripts = [];
  const listeners = [];
  const addEventListener = (type, listener) => { listeners.push({ type, listener }); };
  const document = {
    referrer, prerendering, hidden: false, addEventListener,
    createElement: () => ({ setAttribute(name, value) { this[name] = value; } }),
    head: { appendChild: element => { addedScripts.push(element); } },
  };
  const context = {
    URL,
    URLSearchParams,
    location: new URL(url),
    history: { state: null, replaceState: (state, title, newUrl) => { context.location = new URL(newUrl); } },
    localStorage: storage,
    performance: { getEntriesByType: () => [{ type: navigation }], now: () => now },
    navigator: {
      webdriver, maxTouchPoints: 0,
      sendBeacon: sendBeacon || ((endpoint, body) => { sent.push({ endpoint, ...JSON.parse(body) }); return true; }),
    },
    document,
    addEventListener,
  };
  context.window = context;
  // Pokrytí se měří jen na nezměněném skriptu; upravený má jinak posunutý text.
  const filename = script === SCRIPT ? pathToFileURL(SCRIPT_PATH).href : undefined;
  vm.runInNewContext(script, context, { filename });

  const fire = (type, event = {}) => {
    listeners.filter(entry => entry.type === type).forEach(entry => entry.listener({ isTrusted: true, ...event }));
  };
  return {
    sent, addedScripts, fire, document, stats: context.SiteStats,
    getUrl: () => context.location.href,
    passSeconds: seconds => { now += seconds * 1000; },
    setHidden(hidden) { document.hidden = hidden; fire('visibilitychange'); },
  };
}

const PONG = 'https://6a2games.cz/games/pong/index.html';
const summary = sent => sent.map(({ type, interacted }) => ({ type, interacted }));

// ---------- Kdy se záznam odešle ----------
test('otevření se odešle při prvním kliknutí a podruhé už ne', () => {
  const page = openPage('https://6a2games.cz/');
  assert.deepEqual(page.sent, []);

  page.fire('pointerdown');
  page.fire('keydown');
  page.fire('pagehide');

  assert.deepEqual(page.sent, [{
    endpoint: LIVE_ENDPOINT, type: 'open', page: 'hub', navigation: 'navigate', referrerHost: '', tag: '',
    interacted: true, automated: false, touch: false,
  }]);
});

test('stisk klávesy je interakce stejně jako kliknutí', () => {
  const page = openPage('https://6a2games.cz/');

  page.fire('keydown');

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: true }]);
});

test('odchod bez kliknutí se odešle jako otevření bez interakce', () => {
  const page = openPage('https://6a2games.cz/');

  page.fire('pagehide');

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: false }]);
});

test('kdo si před prvním kliknutím odskočí do jiné záložky a pak hraje, není neověřený', () => {
  const page = openPage(PONG);
  page.setHidden(true);
  assert.deepEqual(page.sent, []);

  page.setHidden(false);
  page.fire('pointerdown');
  page.stats.recordPlayStart();

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: true }, { type: 'play', interacted: true }]);
});

test('kliknutí vyrobené programem není interakce', () => {
  const page = openPage('https://6a2games.cz/');

  page.fire('pointerdown', { isTrusted: false });

  assert.deepEqual(page.sent, []);
});

test('přednačtená stránka se začne počítat až po zobrazení', () => {
  const page = openPage('https://6a2games.cz/', { prerendering: true });
  page.fire('pagehide');
  assert.deepEqual(page.sent, []);

  page.fire('prerenderingchange');
  page.fire('pointerdown');

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: true }]);
});

// ---------- Hraní ----------
test('hraní se odešle jednou, vždy až po otevření', () => {
  const page = openPage(PONG);

  page.stats.recordPlayStart();
  page.stats.recordPlayStart();

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: true }, { type: 'play', interacted: true }]);
});

test('hraní nese stejné údaje jako už odeslané otevření', () => {
  const page = openPage(PONG, { referrer: 'https://6a2games.cz/' });
  page.fire('pagehide'); // odchod, po kterém prohlížeč stránku obnovil z paměti

  page.stats.recordPlayStart();

  const [open, play] = page.sent;
  assert.deepEqual(play, { ...open, type: 'play' });
});

test('dohraná hra se odešle jednou, odchod do menu dohrání není', () => {
  const page = openPage(PONG);
  const countFinishes = () => page.sent.filter(({ type }) => type === 'finish').length;

  page.stats.recordPlayStart();
  page.stats.recordPlayEnd(false);
  assert.equal(countFinishes(), 0);
  for (let match = 0; match < 2; match++) {
    page.stats.recordPlayStart();
    page.stats.recordPlayEnd(true);
  }

  assert.equal(countFinishes(), 1);
});

test('konec bez začátku se neposílá', () => {
  const page = openPage(PONG);

  page.stats.recordPlayEnd(true);

  assert.deepEqual(page.sent, []);
});

const readDuration = page => page.sent.filter(({ type }) => type === 'duration').map(({ seconds }) => seconds);

test('délka sečte všechny zápasy, bez menu a skryté záložky, a odejde až při odchodu', () => {
  const page = openPage(PONG);

  page.stats.recordPlayStart();
  page.passSeconds(40);
  page.setHidden(true);
  page.passSeconds(1000);
  page.setHidden(false);
  page.passSeconds(20);
  page.stats.recordPlayEnd(true);
  page.passSeconds(300); // menu
  page.stats.recordPlayStart();
  page.passSeconds(5);
  assert.deepEqual(readDuration(page), []);
  page.fire('pagehide');
  page.fire('pagehide');

  assert.deepEqual(readDuration(page), [65]);
});

test('návrat na záložku s menu hodiny hraní nespustí', () => {
  const page = openPage(PONG);
  page.stats.recordPlayStart();
  page.passSeconds(10);
  page.stats.recordPlayEnd(false);

  page.setHidden(true);
  page.setHidden(false);
  page.passSeconds(100);
  page.fire('pagehide');

  assert.deepEqual(readDuration(page), [10]);
});

test('hra dohraná až po návratu tlačítkem Zpět se započte jako dohraná', () => {
  const page = openPage(PONG);
  page.stats.recordPlayStart();
  page.passSeconds(10);
  page.fire('pagehide');

  page.stats.recordPlayEnd(true); // prohlížeč stránku obnovil z paměti

  assert.deepEqual(page.sent.map(({ type }) => type), ['open', 'play', 'duration', 'finish']);
});

test('kdo nehrál, délku neposílá', () => {
  const page = openPage(PONG);

  page.fire('pointerdown');
  page.fire('pagehide');

  assert.deepEqual(readDuration(page), []);
});

// ---------- Chyby na stránce ----------
const OWN_ERROR = { filename: 'https://6a2games.cz/games/pong/index.html' };

test('chyba před prvním kliknutím počká na otevření, další se už neposílají', () => {
  const page = openPage(PONG);

  page.fire('error', OWN_ERROR);
  assert.deepEqual(page.sent, []);
  page.fire('pointerdown');
  page.fire('error', OWN_ERROR);

  assert.deepEqual(summary(page.sent), [{ type: 'open', interacted: true }, { type: 'error', interacted: true }]);
});

test('chyba po kliknutí odejde hned a neposílá svůj popis', () => {
  const page = openPage(PONG);
  page.fire('pointerdown');

  page.fire('error', { ...OWN_ERROR, message: 'x is not defined' });

  const [open, error] = page.sent;
  assert.deepEqual(error, { ...open, type: 'error' });
});

test('chyba z doplňku prohlížeče nebo cizího skriptu se nepočítá', () => {
  const page = openPage(PONG);
  page.fire('pointerdown');

  for (const filename of ['', undefined, 'chrome-extension://abc/x.js', 'https://6a2games.cz.example.com/x.js']) page.fire('error', { filename });

  assert.equal(page.sent.length, 1);
});

// ---------- Obsah záznamu ----------
const PAGE_CASES = [
  ['https://6a2games.cz/', 'hub'],
  ['https://www.6a2games.cz/index.html', 'hub'],
  ['https://6a2games.cz/soukromi.html', 'soukromi'],
  ['https://6a2games.cz/games/pong/', 'pong'],
  ['https://6a2games.cz/games/party-survivors/partysurvivors.html', 'party-survivors'],
];
for (const [url, pageId] of PAGE_CASES) {
  test(`${url} je stránka ${pageId}`, () => {
    const page = openPage(url);
    page.fire('pointerdown');
    assert.equal(page.sent[0].page, pageId);
  });
}

test('záznam nese značku zdroje, jen doménu odkazující stránky a druh navigace', () => {
  const page = openPage('https://6a2games.cz/?z=ig', {
    referrer: 'https://example.com/tajna/cesta?jmeno=x', navigation: 'back_forward', webdriver: true,
  });

  page.fire('pointerdown');

  const { tag, referrerHost, navigation, automated } = page.sent[0];
  assert.deepEqual({ tag, referrerHost, navigation, automated },
    { tag: 'ig', referrerHost: 'example.com', navigation: 'back_forward', automated: true });
});

// ---------- Kde se neměří ----------
const SILENT_PLACES = [
  'file:///C:/web/index.html',
  'http://localhost:8000/index.html',
  'http://192.168.0.10:8000/index.html',
  'https://example.com/?mereni=test',
];
for (const url of SILENT_PLACES) {
  test(`na adrese ${url} se nic neposílá`, () => {
    const page = openPage(url);

    page.fire('error', { filename: page.getUrl() });
    page.fire('pointerdown');
    page.stats.recordPlayStart();
    page.stats.recordPlayEnd(true);
    page.fire('pagehide');

    assert.deepEqual(page.sent, []);
  });
}

test('zkušební přepínač posílá z localhostu místnímu serveru', () => {
  const page = openPage('http://localhost:8000/index.html?mereni=test');

  page.fire('pointerdown');

  assert.equal(page.sent[0].endpoint, 'http://localhost:8787/record');
});

// ---------- Cloudflare Web Analytics ----------
const SCRIPT_WITH_TOKEN = SCRIPT.replace(/WEB_ANALYTICS_TOKEN = '[^']*'/, "WEB_ANALYTICS_TOKEN = 'zkusebni'");

test('Web Analytics se vloží na ostré doméně, při lokální zkoušce a po vypnutí měření ne', () => {
  const addedOn = url => openPage(url, { script: SCRIPT_WITH_TOKEN }).addedScripts;

  const [script, ...others] = addedOn('https://6a2games.cz/');
  assert.deepEqual(others, []);
  assert.equal(script.type, 'module');
  assert.equal(script.src, 'https://static.cloudflareinsights.com/beacon.min.js');
  assert.deepEqual(JSON.parse(script['data-cf-beacon']), { token: 'zkusebni' });
  assert.deepEqual(addedOn('http://localhost:8000/?mereni=test'), []);
  assert.deepEqual(addedOn('https://6a2games.cz/?nemerit=1'), []);
});

// ---------- Vypnutí ----------
test('vypnutí měření platí i pro další stránky, dokud se zase nezapne', () => {
  const storage = createStorage();
  const openAndClick = url => {
    const page = openPage(url, { storage });
    page.fire('pointerdown');
    return page.sent.length;
  };

  assert.equal(openAndClick('https://6a2games.cz/?nemerit=1'), 0);
  assert.equal(openAndClick('https://6a2games.cz/'), 0);
  assert.equal(openAndClick('https://6a2games.cz/?nemerit=0'), 1);
  assert.equal(openAndClick('https://6a2games.cz/'), 1);
});

test('vypnutí v jiné záložce platí hned i pro už otevřenou stránku', () => {
  const storage = createStorage();
  const game = openPage('https://6a2games.cz/games/pong/index.html', { storage });

  openPage('https://6a2games.cz/soukromi.html?nemerit=1', { storage });
  game.fire('pointerdown');
  game.stats.recordPlayStart();
  game.stats.recordPlayEnd(true);
  game.fire('pagehide');

  assert.deepEqual(game.sent, []);
});

test('uložená volba z adresy zmizí, aby ji tlačítko Zpět nepoužilo znovu', () => {
  assert.equal(openPage('https://6a2games.cz/soukromi.html?nemerit=1&z=ig').getUrl(), 'https://6a2games.cz/soukromi.html?z=ig');
  assert.equal(openPage('https://6a2games.cz/soukromi.html?nemerit=0').getUrl(), 'https://6a2games.cz/soukromi.html');
});

test('stav vypnutí pro stránku o soukromí', () => {
  const storage = createStorage();

  assert.equal(openPage('https://6a2games.cz/', { storage }).stats.getOptOutState(), 'measured');
  assert.equal(openPage('https://6a2games.cz/?nemerit=1', { storage }).stats.getOptOutState(), 'opted-out');
  assert.equal(openPage('https://6a2games.cz/', { storage }).stats.getOptOutState(), 'opted-out');
});

// ---------- Selhání prohlížeče ----------
const denied = () => { throw new Error('zakázáno'); };
const DENIED_STORAGE = { getItem: denied, setItem: denied, removeItem: denied };

test('vypnutí bez povoleného ukládání platí aspoň pro otevřenou stránku', () => {
  const page = openPage('https://6a2games.cz/?nemerit=1', { storage: DENIED_STORAGE });

  page.fire('pointerdown');

  assert.deepEqual(page.sent, []);
  assert.equal(page.stats.getOptOutState(), 'opted-out-unsaved');
});

test('bez povoleného ukládání se jinak měří normálně', () => {
  const page = openPage('https://6a2games.cz/', { storage: DENIED_STORAGE });

  page.fire('pointerdown');

  assert.equal(page.sent.length, 1);
});

test('selhání odesílání stránku ani hru nezastaví', () => {
  const page = openPage('https://6a2games.cz/games/pong/index.html', { sendBeacon: denied });

  assert.doesNotThrow(() => page.fire('pointerdown'));
  assert.doesNotThrow(() => page.stats.recordPlayStart());
  assert.doesNotThrow(() => page.stats.recordPlayEnd(true));
});
