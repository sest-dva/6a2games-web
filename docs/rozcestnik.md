# Rozcestník webu (`index.html` + `menu-ambient.js`)

Kdy číst: při úpravě úvodní stránky, jejího menu nebo zvuku.

Změna vzhledu začíná popisem od uživatele a jde po kolech náhledů —
[`kod.md`, Vzhled po kolech](kod.md#vzhled-po-kolech). Podoba z prosince 2026 vznikla ve čtyřech
kolech; zadání, rozhodnutí a náhledy jsou mimo git v `_interni/vzhled/` (etapa `rozcestnik`).

## Stránka

- Vlevo značka (zátka `media/zatka.svg` točící se jako plastická mince, nápis, tlačítko zvuku),
  seznam her a patička; vpravo velká obrazovka s klipem vybrané hry, názvem, větou, štítky
  a tlačítkem HRÁT. Pozadí: rastr teček v barvách přechodu (růžová → zelená z loga) s pomalou vlnou.
- Prostorovou minci tvoří vrstvy téhož loga posunuté do hloubky (`--layer`) a odlesk; velikost,
  tloušťku a rychlost otáčky řídí proměnné na `.coin` (`--cap-size`, `--cap-half-thickness`,
  `--spin-duration`). Neověřeno: starší Safari na iPhonu může 3D vrstvy pod stínem `.coin` zploštit
  — kdyby se mince točila jako placka, přesunout stín mimo 3D.
  Na mobilu na výšku pod sebou značka → obrazovka → seznam → patička; mobil na šířku má vlastní
  zhuštěné rozměry. Rozcestník nesmí vypadat jako žádná z her (každá hra má vlastní styl).
- Písma **Barlow Condensed** (nápisy, seznam, štítky) a **Barlow** (text) z `vendor/fonts/` — umí
  českou diakritiku, texty jsou normálně česky.
- Patička: ikony Spotify, YouTube a Instagramu (otevírají se v nové záložce) a malý odkaz
  `.privacy-link` na `soukromi.html` (co se měří, viz [`mereni.md`](mereni.md)).
- Popis webu v `<meta name="description">` a `og:description` vyjmenovává hry — při přidání hry
  upravit i ten.

## Hry v seznamu

- Každá hra má tři kusy se stejným jménem hry: položku `.menu-item[data-game]` v `<nav>` (odkaz
  na hru), klip `.clip[data-for]` na obrazovce a popis `.details > [data-for]` (název, věta,
  štítky). **První položka je hlavní hra** — je vybraná po načtení. Při vydání Bedny se stane
  hlavní ona (položka nahoru); o nevydané hře na webu ani zmínka.
- Klip = krátké video ze skutečné hry v `media/` (do 3,5 MB — rozhodnutí uživatele kvůli ostrosti,
  „klidně větší soubor"; vyzkouší načítání na mobilních datech, kdyby bylo pomalé, zmenšit
  obrazovku) s úvodním snímkem
  (`poster`) = první obrázek klipu, ať na něj klip plynule navazuje. Stahuje se až po načtení
  stránky a jen u vybrané hry; při nastavení „omezit pohyb" se nestahuje vůbec a zůstane snímek.
- Klipy nahrává `_interni/vzhled/nastroje/zaznam-ukazek.js` (mimo git): Party Survivors přiblížený
  výřez kolem hrdiny bez herní lišty, Pong hra ve dvou, kde obě pálky řídí automat (výměna bez
  ztraceného bodu). Party Survivors se krokuje snímek po snímku a ukládá bez ztráty — nahrávání
  prohlížečem (MediaRecorder) dává rozmazaný obraz, ať se zadá jakákoli kvalita. Klip pak kóduje
  ffmpeg zvětšený na dvojnásobek (prohlížeč by ho roztahoval rozmazaně). Kontrola klipu očima:
  `nastroje/snimky-klipu.js`. Pong se na obrazovce ukazuje celý (`object-fit: contain`), ostatní
  klipy ji vyplní.

## Ovládání

- Hru vybere najetí myší, Tab, šipky nahoru/dolů nebo ťuknutí. Spustí ji kliknutí na už vybranou
  hru, HRÁT nebo Enter. První ťuknutí na jinou hru ji jen vybere — na dotyku není najetí, a ťuknutí
  by jinak rovnou odvedlo do hry, kterou člověk ještě neviděl.
- Dokud návštěvník nic neudělá, hry se samy střídají (`ROTATION_MS`, proužek na vybrané položce
  ukazuje, kdy přijde další). Jakékoli kliknutí, ťuknutí nebo klávesa střídání zastaví, aby se
  hra neměnila pod prstem. Stisk těsně po samovolném přepnutí (`ROTATION_GRACE_MS`) mířil na
  předchozí hru, proto nic nespustí — hru jen vybere (HRÁT neudělá nic).
- Spuštění se zvukem počká na dozvění znělky (`START_DELAY_MS`); bez zvuku odkaz proběhne hned.

## Zvuk (`menu-ambient.js`)

- Web **nemá hudbu na pozadí**; jediná hudba na webu je Party Survivors ve hře. Rozcestník
  syntetizuje přes WebAudio tichý podklad (hluboký bzučivý akord, občas vzdálené pípnutí) a krátké
  tóny při výběru a spuštění hry. Žádný zvukový soubor; laditelné konstanty jsou nahoře v souboru
  („od ucha"). Kdy který tón zahrát, rozhoduje `index.html` přes `window.MenuSound`.
- Stránka se načte potichu. Prohlížeč povolí zvuk až po kliknutí, ťuknutí nebo klávese kdekoli na
  stránce (pohyb myši za gesto neuzná; Esc ani samotný Shift taky ne). Úvodní překryv
  „KLIKNI PRO START", který dřív první gesto zachytával, uživatel v prosinci 2026 zrušil — nevracet.
- Tlačítko zvuku vpravo nahoře ztiší a znovu pustí. Ztišení platí do zavření panelu
  (`sessionStorage`, klíč `hub-muted`), takže vydrží i čerstvé načtení po návratu ze hry; natrvalo
  se do zařízení nic neukládá.
- Skrytá záložka a odchod ze stránky zvuk uspí — běžící zvuk by bránil prohlížeči uložit stránku
  do paměti pro návrat. Po návratu se probudí sám, i když uspání doběhlo až po návratu nebo ho
  přerušil hovor na iPhonu.

## Návrat ze hry (`from-hub`)

Při spuštění hry uloží rozcestník do `sessionStorage` značku `from-hub`. Hra se díky ní
umí vrátit **historií** (`history.back()`) → prohlížeč obnoví rozcestník z paměti (bfcache)
a zvuk zase naběhne sám (čerstvé načtení by kvůli pravidlům prohlížeče hrálo až po gestu).
Rozcestník značku při načtení i obnovení z paměti smaže, aby nepřežila návrat tlačítkem
prohlížeče. Cena: po Zpět a Vpřed v prohlížeči značka chybí a hra se do menu vrátí čerstvým
načtením (potichu do prvního gesta) — vzácné a neškodné, schválně neřešené. Strana hry je
povinnou součástí kontraktu herní stránky — viz [`nova-hra.md`](nova-hra.md).
