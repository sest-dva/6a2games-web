# Party Survivors

Survival ve stylu **Vampire Survivors** v temné klubové atmosféře pro web 6&2 Games: přežij co
nejdéle houstnoucí hordy, útoky se spouštějí samy, ty jen kitíš a skládáš build. Vstupní soubor
`partysurvivors.html`, na webu `https://6a2games.cz/games/party-survivors/partysurvivors.html`.
Herní obsah a mechaniky popisuje [`docs/mechaniky.md`](docs/mechaniky.md).

## Ovládání

- **PC:** pohyb **WASD** (přemapovatelné v Nastavení) + **šipky** vždy jako záloha; pauza **P**,
  zvuk **M**; menu a výběry klávesnicí i myší.
- **Mobil na šířku:** joystick jen pro pohyb — plovoucí (objeví se, kam ťukneš) nebo pevný vpravo
  dole; v HUD dotyková tlačítka pauza a zvuk; jméno přes HTML `<input>`; v Nastavení volby
  joysticku (režim, velikost, průhlednost) a celá obrazovka (na iPhonu návod „Přidat na plochu").

## Technologie a soubory

| Co | Čím |
|---|---|
| Engine | **Phaser 3.87** (arcade physics) z `vendor/phaser/` |
| Jazyk | čistý JavaScript (ES6+), žádný framework, bundler ani ES moduly |
| Grafika | **100 % procedurální** — `BootScene` kreslí vše do Canvas textur jednou při bootu; postavy jsou neonová kresba z `PS.Figures` (arch snímků: stání a krok na čtyři snímky; bossové ve dvojnásobné hustotě bodů, `BOSS_DENSITY`); v repu žádné obrázky |
| Vizuál | temná klubová atmosféra (barevné reflektory + vinětace v `GameScene`), neonové postavy s unikátními rysy, signature efekty útoků |
| Zvuk | syntetické SFX přes WebAudio (`PS.Audio`) |
| Hudba | jen ve hře (`GameScene`), tracky sekvenčně podle abecedy ve smyčce s crossfade, stream přes 2 HTML5 Audio (`PS.Music`), respektuje mute |
| Písmo | **Baloo 2** (z `vendor/fonts/`) — párty styl hry, plná česká diakritika; Permanent Marker jen pro tag „DON" |
| Persistence | `localStorage` (klíče v `PS.STORAGE`): `ps_keys`, `ps_record`, `ps_name`, `ps_muted`, `ps_touch`; `ps_best` je legacy a maže se |
| Platforma | PC + mobil na šířku. `Scale.FIT` na PC a v menu, `ENVELOP` ve hře na mobilu (kritický HUD chrání `PS.UI.safeInset()`); detekce `PS.isTouch` |
| Žebříček | globální TOP 10 přes Cloudflare Worker + D1 ([`leaderboard-server/`](leaderboard-server/README.md)) — jediná část s `package.json` |

```
party-survivors/
  partysurvivors.html      kostra stránky, #rotate, « ZPĚT, <script> tagy (pořadí závazné — CLAUDE.md)
  js/
    data.js                ⭐ jediný zdroj čísel: PS.HEROES, PS.ATTACKS, PS.WEAPON_PERKS, PS.UPGRADES,
                              PS.POWERUPS, PS.ENEMIES, PS.BOSSES, PS.BALANCE, PS.STORAGE, PS.COLORS
    figures.js             PS.Figures — kostra, krok a neonové pero společné všem postavám
    figure-looks.js        PS.Figures.LOOKS — vzhled jednotlivých hrdinů a nepřátel
    boss-looks.js          doplní do PS.Figures.LOOKS vzhled bossů
    ui.js                  PS.Keys + PS.UI (text/neon helpery, safeInset, PS.isTouch, goFullscreen)
    touch.js               PS.Touch — plovoucí joystick + sdílený stav pohybu
    leaderboard.js         PS.LB — klient globálního žebříčku (offline-safe)
    audio.js               PS.Audio — WebAudio syntéza SFX
    playlist.js            ⚙ AUTOGEN seznam hudby PS.MUSIC (tools/build-music.js) — needitovat
    music.js               PS.Music — hudba na pozadí
    main.js                Phaser config, čekání na font, výzva k otočení, start hry
    systems/
      weapons.js           PS.Weapon — archetypy útoků
      spawner.js           PS.Spawner — tiery, nerovnoměrný spawn, hordy, bossové
    scenes/
      BootScene.js         generování všech textur → Menu
      MenuScene.js         START / VYSVĚTLIVKY / NASTAVENÍ / LEADERBOARD, návrat na web
      LeaderboardScene.js  globální TOP 10
      HelpScene.js         pravidla
      SettingsScene.js     přemapování kláves, dotykové volby, celá obrazovka
      NameScene.js         zadání herního jména
      HeroSelectScene.js   mřížka hrdinů
      GameScene.js         ⭐ herní jádro: pohyb, kolize, damage pipeline, XP, level-up pool, boss ring
      HUDScene.js          overlay: čas, HP/XP bar, ikony zbraní, šipka k Rundě, pauza
      LevelUpScene.js      pauza + 3 karty
      RundaScene.js        odhalení odměn z Rundy panclů
      GameOverScene.js     čas, level, killy, rekord, damage-metr zbraní (zápis do žebříčku odesílá GameScene)
  tools/                   pomocné Node skripty (viz Nástroje)
  music/                   mastery hudby (mimo git) + compressed/*.mp3 (v gitu)
  wording.xlsx             export všech herních textů pro ruční úpravy
  leaderboard-server/      backend žebříčku
  docs/mechaniky.md        herní obsah a mechaniky
  _interni/                pracovní materiály uživatele (mimo git)
```

## Konvence kódu

Pravidla, která platí u každé změny (pořadí skriptů, `window.PS`, čísla jen v `data.js`, tempo
×0,7, `gameTime`), jsou v [`CLAUDE.md`](CLAUDE.md). Dále:

1. **Komentáře a UI texty česky.** Hlavička každého souboru = blokový komentář `// ===` s rolí
   souboru.
2. **Žádné externí assety.** Nový hrdina nebo nepřítel = záznam v `figure-looks.js` (snímky
   i animace z něj udělá `BootScene`; bez něj hra nenaběhne). Jiná nová grafika = další `make*()`
   metoda v `BootScene`, kreslí se do Canvas textury (`canvasTex(key, w, h, (ctx) => …)`) se
   sdílenými helpery `litEdge`, `vGrad`, `groundShadow`, `rr`. Nový zvuk = další metoda
   v `PS.Audio` (oscilátory).
3. **Výkon je first-class** (cíl 60 FPS při plném davu): object pooling přes Phaser groupy
   s `maxSize`, strop živých nepřátel, slučování XP gemů, pool plovoucích čísel poškození,
   throttle hit-zvuků. Při recyklaci pooled objektů **resetovat stavové efekty**
   (slow/DoT/stun/`ringWall` — viz `spawner.js`).
4. **Defenzivní `localStorage`** — vždy v `try/catch` (soukromý režim).
5. **Damage pipeline centrálně:** zbraně počítají jen vlastní base DMG; globální multiplikátory
   (dmgMult, krit, buffy) aplikuje `GameScene.dealDamage()`. Nový útok = nový archetyp
   v `PS.Weapon` (`init_*`/`tick_*` podle `archetype` v datech).

## Nástroje

Node skripty v `tools/` (spouštět ze složky hry, ne z kořene repa); herní data čtou přímo z `js/data.js`
(vm sandbox), takže jsou vždy v synchronu.

| Příkaz | K čemu |
|---|---|
| `node tools/spawn-curve.js` | křivka tlaku spawnu v čase |
| `node tools/build-wording.js` | export **všech** herních textů do `wording.xlsx` |
| `node tools/read-wording.js [--json]` | vypíše řádky `wording.xlsx` s vyplněným sloupcem „Nový text" (úpravy k zapracování) |
| `node tools/build-music.js` | komprese hudby (potřebuje `ffmpeg` v PATH; nebo dvojklik `tools/compress-music.bat`) |
| `node tools/check-heroes.js` | parita `HERO_NAMES` (backend) ↔ `PS.HEROES`; exit 1 = nesoulad |
| `node games/party-survivors/tools/autoplay/run.js …` (z kořene repa) | **automatický hráč**: odehraje zadané hry ve skutečné hře v Chromu a zapíše průběh každé (řádky JSON) |
| `node games/party-survivors/tools/autoplay/report.js <výsledky> [<výstup.md>]` (z kořene repa) | souhrn výsledků automatického hráče v tabulkách |
| `node games/party-survivors/tools/autoplay/play.js --out <výsledky> [--patch <úprava.js>]` (z kořene repa) | **zkušební okno**: místní hra ve viditelném Chromu, hraje člověk a každá jeho hra se zapíše stejným záznamem jako hry automatu |

- **Úprava textů:** `build-wording.js` → uživatel vyplní sloupec „Nový text" v `wording.xlsx` →
  `read-wording.js` vypíše změny → zapracovat do zdrojových souborů (sloupec „Zdroj") → znovu
  `build-wording.js`.
- **Automatický hráč** (`tools/autoplay/`): `bot.js` se vloží do stránky hry a hraje jako člověk —
  jednou za reakční dobu vybere směr (uhýbá, sbírá, drží nepřátele v dosahu, krouží kolem bosse)
  a zadá ho stejnou cestou jako hráč; vylepšení bere podle zvolené strategie. `run.js` pouští hry
  po jedné, zrychleně pevným krokem a bez kreslení (nebo s `--realtime` ve skutečném čase), se
  semínkem náhody; spojení ven je zablokované, do ostrého žebříčku se nic nezapíše. Hry se zadávají
  plánem (`--plan`, pole her) nebo jednotlivě (`--hero`); přepínače jsou popsané v hlavičce
  `run.js`, úrovně šikovnosti a strategie karet v `bot.js`. Výsledky a plány měření patří mimo git
  (`_interni/party-survivors/mereni/`). Postup měření balancu je v `CLAUDE.md` hry.
  - **Zrychlený běh jede na vlastních hodinách:** smyčka Phaseru stojí a `Date.now` ve stránce
    ukazuje herní čas (Phaser podle něj posouvá tweeny); kamera se posouvá po každém kroku, i když
    se nekreslí. Stejné zadání proto dá stejnou hru — hlídá to `scripts/browser/autoplay.browser.js`.
  - **Herní logika nesmí viset na skutečném čase ani na kreslení** (`setTimeout`,
    `performance.now`, události vykreslení): zrychlený běh by ji neměřil. Patří na `gameTime`,
    `time.delayedCall` nebo konec tweenu.
  - Jeden soubor výsledků = jedna podoba hry; hry s `--patch` a bez něj `report.js` v jednom
    souboru odmítne.
  - **Zkušební okno** (`play.js`): stejný web bez spojení ven, ale ve viditelném okně a se zvukem;
    `bot.js` v něm hru neřídí, jen zapisuje (šikovnost a strategie `human`, vzdaná hra má
    `conceded`). Každá hra se uloží hned po svém konci, víc her po sobě i po obnovení stránky;
    nedohraná (zavřené okno, pád prohlížeče) se uloží s `cutOff`. Končí se zavřením okna.
    K řádku hry patří **podrobná stopa** (`traceFile`, složka `<výstup>-stopy`): kam člověk šel a co
    kolem sebe viděl, několikrát za sekundu — formát popisuje hlavička `trace.js`. Nese všechno,
    podle čeho automat volí směr, takže jde jeho volbu porovnat s volbou člověka. Stopa má
    stovky kB za minutu hry: zpracovávat skriptem, nečíst ji celou. Shodu verze hry člověka
    a automatu ukazuje `gameCommit` (`commit` se mění i laděním automatu). S `--patch` si člověk zahraje navrženou změnu dat dřív, než
    se udělá ve hře. Slouží k porovnání automatu s lidmi — soubor smí míchat podoby hry, každý
    řádek nese svou; `report.js` je jen pro hry automatu a takový soubor nečte.
- **Hudba:** mastery v `music/` (v `.gitignore`) → `build-music.js` je zkomprimuje na 128k MP3 do
  `music/compressed/` a **vygeneruje `js/playlist.js`**. Přidání tracku: master s dalším volným
  číselným prefixem (např. `06_nazev.wav`) do `music/` + spustit skript.

## Gotchas

- **Tempo ×0,7 — co se neškáluje:** velikosti sprajtů a hitboxů, `arenaSlotGap`, kontaktní
  paddingy (+14/+16) v prostorových dotazech.
- `main.js` čeká na font se **vzorkem české diakritiky** — canvas text sám nevynutí stažení
  latin-ext subsetu. Při změnách načítání fontů zachovat.
- Hra startuje přes guard `window.__psGame` (ochrana proti dvojí inicializaci).
- `heroId` se předává do `GameScene` přes `init(data)` s fallbackem na Phaser `registry`.
- **`build-music.js` maže z `music/compressed/` každou MP3 bez masteru.** Mastery jsou mimo git →
  spouštět jen na počítači, kde jsou všechny (po čistém klonu by smazal hudbu ve hře).
- `data.js` vznikl přepisem tabulky `logika.xlsx`, která v repu už není; komentáře v `data.js`
  („list Hrdinové", „sloupce…") na ni odkazují historicky.
- Výzva k otočení (`#rotate`) se ukazuje jen během hry (běží `HUDScene`) a hru pauzne; menu jde
  na výšku i na šířku.
