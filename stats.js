// ============================================================
// stats.js — počítadlo návštěvnosti (vkládá ho každá stránka webu jedním řádkem).
// ------------------------------------------------------------
// Za jedno otevření stránky pošle nejvýš jeden záznam o otevření a jeden o hraní.
// Co se z nich počítá, rozhoduje server (stats-server/); pojmy a pravidla popisuje
// docs/mereni.md, návštěvníkům soukromi.html.
//
// Měří se jen na ostré doméně. Jinde (z disku, localhost) skript nic neposílá ani
// nenačítá, jen s parametrem ?mereni=test na localhostu posílá místnímu serveru.
// Selhání měření nesmí stránku ani hru zastavit: skript sám žádnou chybu nevyhodí.
//
// Parametry adresy:
//   ?z=ig       značka zdroje do sdíleného odkazu (seznam je na serveru)
//   ?nemerit=1  tenhle prohlížeč neměřit, ?nemerit=0 zase měřit (po uložení z adresy zmizí)
// ============================================================
(function () {
  'use strict';

  const LIVE_HOSTS = ['6a2games.cz', 'www.6a2games.cz'];
  const LIVE_ENDPOINT = 'https://6a2games-stats.6a2.workers.dev/record';
  const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
  const LOCAL_ENDPOINT = 'http://localhost:8787/record';

  // Cloudflare Web Analytics: veřejný identifikátor webu; dokud chybí, nevkládá se.
  const WEB_ANALYTICS_TOKEN = '';
  const WEB_ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';

  const OPT_OUT_KEY = 'stats_opt_out';
  // Pointerdown, ne click: hry na dotyku click potlačují.
  const INTERACTION_EVENTS = ['pointerdown', 'keydown'];

  const urlParams = new URLSearchParams(location.search);
  const endpoint = findEndpoint(); // kam se posílá; null = tady se neměří
  let isOptOutUnsaved = false;     // prohlížeč nedovolil volbu uložit, platí jen pro tuhle stránku
  let sentOpenRecord = null; // záznam o otevření, jakmile odešel
  let isPlayRecorded = false;

  // ---- Kdy a kam se měří -----------------------------------------------------
  function findEndpoint() {
    if (LIVE_HOSTS.includes(location.hostname)) return LIVE_ENDPOINT;
    const isLocalTest = LOCAL_HOSTS.includes(location.hostname) && urlParams.get('mereni') === 'test';
    return isLocalTest ? LOCAL_ENDPOINT : null;
  }

  // ---- Vypnutí měření pro tenhle prohlížeč -----------------------------------
  // Značku „neměřit" ukládá jen výslovný pokyn v adrese, nikdy skript sám.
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
  }

  // ---- Sledování stránky -----------------------------------------------------
  function onInteraction(e) {
    if (e.isTrusted) sendOpen(true);
  }
  function onLeave() {
    sendOpen(false);
  }
  function watchPage() {
    INTERACTION_EVENTS.forEach(function (ev) { window.addEventListener(ev, onInteraction, true); });
    // Skrytí záložky odchod není: kdo si jen odskočí a pak hraje, by zůstal v neověřených.
    // Cena: mobil někdy skrytou stránku zahodí bez pagehide a taková návštěva se nezapočte.
    window.addEventListener('pagehide', onLeave);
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
    // Hry volají na začátku hraní: if (window.SiteStats) SiteStats.recordPlay();
    recordPlay: function () {
      if (!endpoint || isPlayRecorded) return;
      isPlayRecorded = true;
      sendOpen(true); // hra se dá spustit jen klávesou nebo ťuknutím
      send({ ...sentOpenRecord, type: 'play' });
    },
  };

  applyOptOutChoice();
  if (!endpoint) return;
  // Přednačtená stránka se počítá, až když ji člověk opravdu zobrazí.
  if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
  else start();
})();
