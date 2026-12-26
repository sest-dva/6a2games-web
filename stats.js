// ============================================================
// stats.js — počítadlo návštěvnosti (vkládá ho každá stránka webu jedním řádkem).
// ------------------------------------------------------------
// Za jedno otevření stránky pošle nejvýš jeden záznam od každého druhu: otevření, začátek
// hraní, dohraná hra, délka hraní a chyba na stránce.
// Co se z nich počítá, rozhoduje server (stats-server/); pojmy a pravidla popisuje
// docs/mereni.md, návštěvníkům soukromi.html.
//
// Měří se jen na ostré doméně. Jinde (z disku, localhost) skript nic neposílá ani
// nenačítá, jen s parametrem ?mereni=test na localhostu posílá místnímu serveru.
// Selhání měření nesmí stránku ani hru zastavit: skript sám žádnou chybu nevyhodí.
//
// Parametry adresy:
//   ?z=ig       značka místa, kde je odkaz (seznam je na serveru, SOURCE_BY_TAG)
//   ?nemerit=1  tenhle prohlížeč neměřit, ?nemerit=0 zase měřit (po uložení z adresy zmizí)
//   ?mereni=test  zkouška na localhostu (viz výš)
// ============================================================
(function () {
  'use strict';

  const LIVE_HOSTS = ['6a2games.cz', 'www.6a2games.cz'];
  const LIVE_ENDPOINT = 'https://6a2games-stats.6a2.workers.dev/record';
  const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
  const LOCAL_ENDPOINT = 'http://localhost:8787/record';

  // Cloudflare Web Analytics: veřejný identifikátor webu; bez něj se nevkládá.
  const WEB_ANALYTICS_TOKEN = 'ba81b6e861894fafa496f1befa232b19';
  const WEB_ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';

  const OPT_OUT_KEY = 'stats_opt_out';
  // Pointerdown, ne click: hry na dotyku click potlačují.
  const INTERACTION_EVENTS = ['pointerdown', 'keydown'];

  const urlParams = new URLSearchParams(location.search);
  const endpoint = findEndpoint(); // kam se posílá; null = tady se neměří
  let isOptOutUnsaved = false;     // prohlížeč nedovolil volbu uložit, platí jen pro tuhle stránku
  let sentOpenRecord = null;       // záznam o otevření, jakmile se poslal (i když ho vypnuté měření zahodilo)
  const sentTypes = new Set();     // druhy záznamů, které už odešly
  let hasPageFailed = false;

  // Stopky hraní; stojí v menu a na skryté záložce
  let isPlaying = false;
  let clockStartedAt = null;       // null = stojí
  let playedMs = 0;

  // ---- Kdy a kam se měří -----------------------------------------------------
  function findEndpoint() {
    if (LIVE_HOSTS.includes(location.hostname)) return LIVE_ENDPOINT;
    const isLocalTest = LOCAL_HOSTS.includes(location.hostname) && urlParams.get('mereni') === 'test';
    return isLocalTest ? LOCAL_ENDPOINT : null;
  }

  // ---- Vypnutí měření pro tenhle prohlížeč -----------------------------------
  // Volbu „neměřit" ukládá jen výslovný pokyn v adrese, nikdy skript sám.
  function applyOptOutChoice() {
    const choice = urlParams.get('nemerit');
    if (choice !== '1' && choice !== '0') return;
    try {
      if (choice === '1') localStorage.setItem(OPT_OUT_KEY, '1');
      else localStorage.removeItem(OPT_OUT_KEY);
      removeChoiceFromUrl();
    } catch (e) {
      isOptOutUnsaved = choice === '1';
    }
  }
  // V historii by zůstala adresa se starou volbou a tlačítko Zpět by ji znovu použilo.
  function removeChoiceFromUrl() {
    const url = new URL(location.href);
    url.searchParams.delete('nemerit');
    try { history.replaceState(history.state, '', url); } catch (e) { /* z disku to nejde */ }
  }
  /** 'measured', 'opted-out', nebo 'opted-out-unsaved' (volbu nešlo uložit, další stránka se změří) */
  function getOptOutState() {
    if (isOptOutUnsaved) return 'opted-out-unsaved';
    try {
      return localStorage.getItem(OPT_OUT_KEY) === '1' ? 'opted-out' : 'measured';
    } catch (e) {
      return 'measured';
    }
  }

  // ---- Obsah záznamu ---------------------------------------------------------
  // Hra = jméno její složky, ostatní stránky = jméno souboru; úvodní stránka = hub.
  function getPageId() {
    const game = location.pathname.match(/^\/games\/([^/]+)\//);
    if (game) return game[1];
    const fileName = location.pathname.slice(1).replace(/\.html$/, '');
    return fileName === '' || fileName === 'index' ? 'hub' : fileName;
  }
  function getNavigationType() {
    const [navigation] = performance.getEntriesByType('navigation');
    return navigation ? navigation.type : '';
  }
  function getReferrerHost() {
    try { return new URL(document.referrer).hostname; } catch (e) { return ''; }
  }
  function createOpenRecord(interacted) {
    return {
      type: 'open',
      page: getPageId(),
      navigation: getNavigationType(),
      referrerHost: getReferrerHost(),
      tag: urlParams.get('z') || '',
      interacted: interacted,
      automated: navigator.webdriver === true,
      touch: navigator.maxTouchPoints > 1, // iPad se jinak hlásí jako počítač Mac
    };
  }

  // ---- Odeslání --------------------------------------------------------------
  // Prostý text, aby prohlížeč neposílal předběžný dotaz; sendBeacon doručí i při odchodu.
  function send(record) {
    // Ptá se pokaždé: měření mohl člověk mezitím vypnout v jiné záložce.
    if (endpoint === LIVE_ENDPOINT && getOptOutState() !== 'measured') return;
    try { navigator.sendBeacon(endpoint, JSON.stringify(record)); } catch (e) { /* měření není důležité */ }
  }
  function sendOpen(interacted) {
    if (sentOpenRecord) return;
    sentOpenRecord = createOpenRecord(interacted);
    send(sentOpenRecord);
    if (hasPageFailed) sendOnce('error');
  }
  // Další záznamy nesou údaje otevření, ať je server zařadí do stejného řádku.
  function sendOnce(type, details) {
    if (sentTypes.has(type)) return;
    sentTypes.add(type);
    send({ ...sentOpenRecord, ...details, type: type });
  }

  // ---- Délka hraní -----------------------------------------------------------
  // Spustí nebo zastaví stopky podle toho, jestli se zrovna hraje a stránka je vidět.
  function syncClock() {
    const shouldRun = isPlaying && !document.hidden;
    if (shouldRun && clockStartedAt === null) clockStartedAt = performance.now();
    if (!shouldRun && clockStartedAt !== null) {
      playedMs += performance.now() - clockStartedAt;
      clockStartedAt = null;
    }
  }
  function sendDuration() {
    if (!sentTypes.has('play')) return;
    // Stopky nezastavuje: tlačítkem Zpět se jde vrátit do rozehrané hry a dohrát ji.
    const runningMs = clockStartedAt === null ? 0 : performance.now() - clockStartedAt;
    sendOnce('duration', { seconds: Math.round((playedMs + runningMs) / 1000) });
  }

  // ---- Sledování stránky -----------------------------------------------------
  function onInteraction(e) {
    if (e.isTrusted) sendOpen(true);
  }
  function onLeave() {
    sendOpen(false);
    sendDuration();
  }
  // Jen chyby z kódu webu; doplňky prohlížeče a vložené cizí skripty se nepočítají.
  function onError(e) {
    if (hasPageFailed || !e.filename || !e.filename.startsWith(location.origin + '/')) return;
    hasPageFailed = true;
    // Před otevřením by chyba nevěděla, jestli patří člověku; odejde hned po něm.
    if (sentOpenRecord) sendOnce('error');
  }
  function watchPage() {
    INTERACTION_EVENTS.forEach(function (ev) { window.addEventListener(ev, onInteraction, true); });
    // Skrytí záložky odchod není: kdo si jen odskočí a pak hraje, by zůstal v neověřených.
    // Cena: mobil někdy skrytou stránku zahodí bez pagehide a taková návštěva se nezapočte.
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', syncClock);
  }
  function addWebAnalytics() {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = WEB_ANALYTICS_SCRIPT;
    script.setAttribute('data-cf-beacon', JSON.stringify({ token: WEB_ANALYTICS_TOKEN }));
    document.head.appendChild(script);
  }
  function start() {
    watchPage();
    const isMeasuredLive = endpoint === LIVE_ENDPOINT && getOptOutState() === 'measured';
    if (isMeasuredLive && WEB_ANALYTICS_TOKEN) addWebAnalytics();
  }

  // ---- Rozhraní pro stránky --------------------------------------------------
  window.SiteStats = {
    getOptOutState: getOptOutState, // pro soukromi.html
    // Hry volají při každém začátku a konci hraní, vždy přes if (window.SiteStats).
    recordPlayStart: function () {
      if (!endpoint) return;
      sendOpen(true); // hra se dá spustit jen klávesou nebo ťuknutím
      sendOnce('play');
      isPlaying = true;
      syncClock();
    },
    /** isFinished: hra došla do konce (výhra, prohra, smrt); false = hráč z ní odešel */
    recordPlayEnd: function (isFinished) {
      if (!endpoint || !isPlaying) return;
      isPlaying = false;
      syncClock();
      if (isFinished) sendOnce('finish');
    },
  };

  applyOptOutChoice();
  if (!endpoint) return;
  window.addEventListener('error', onError);
  // Přednačtená stránka se počítá, až když ji člověk opravdu zobrazí.
  if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
  else start();
})();
