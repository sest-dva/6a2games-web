# Party Survivors — pokyny pro agenta

## Pravidla kódu (kousnou i u malé změny)

- **Pořadí `<script>` tagů v `partysurvivors.html` je závazné** (Phaser → data → figures →
  figure-looks → boss-looks → ui → touch → leaderboard → audio → playlist → music → systems →
  scenes → main), žádné ES moduly. Nový soubor = tag na správné místo, jinak nic nejede.
- **Vše visí na `window.PS`** (každý soubor začíná `window.PS = window.PS || {};`); scény se věší
  na `window` a samy registrují do `PS.scenes`, `main.js` z toho staví hru.
- **Čísla jen v `js/data.js`** (`PS.ATTACKS`, `PS.BALANCE`, `PS.HEROES`, `PS.ENEMIES`,
  `PS.WEAPON_PERKS`…), nikdy natvrdo v logice.
- **Globální tempo ×0,7:** rychlosti *i vzdálenosti* jsou škálované 0,7 (časy ne) → rychlost
  a vzdálenost lad vždy **spolu**.
- **Gameplay časy běží proti `GameScene.gameTime`** (akumulovaná delta), ne `this.time.now`
  (ten po pauze skočí dopředu a rozbíjí buffy z klíčů).

## Balancování útoků — jak to chce uživatel

**Rebalanc nezačínej bez zpětné vazby uživatele.** Platí pro větší zásah do balancu a hratelnosti:

1. Zeptej se na jeho poznatky k hratelnosti a zapiš je mimo git (kam, říká `postup.md` v kořeni).
2. Každý poznatek ověř testem, než podle něj něco změníš. Hlavní test je **automatický hráč ve
   skutečné hře v Chromu**: uhýbá, sbírá a vybírá vylepšení s lidsky pomalými reakcemi a v několika
   úrovních šikovnosti, odehraje víc her a změří délku runu, příčiny smrti a sílu útoků. Nesmí
   zapisovat do ostrého žebříčku. Nástroj je `tools/autoplay/` (`README.md`, oddíl Nástroje).
3. Řekni, co test potvrdil a co ne. Když výsledek nesedí se zkušeností uživatele, neber to jako
   jeho omyl — nabídni, ať zahraje sám, a automatického hráče podle toho oprav. Jeho hry zapíše
   zkušební okno (`tools/autoplay/play.js`) stejným záznamem, jaký mají hry automatu.
4. Teprve pak navrhni změny a nech si je schválit; po každé skupině změn stejný test zopakuj
   a porovnej s měřením před ní. Zábavnost test nezměří, tu posoudí uživatel hraním.

**Hra má být bez pastí:** žádné vylepšení, útok ani hrdina, který vypadá dobře, ale nepomůže nebo
hru pokazí; žádné neférové smrti (obklíčení bez úniku, boss bez varování, náhlý skok obtížnosti);
žádné skryté technické chyby, které se projeví až v delší hře.

Uživatel ladí podle **pocitu ze hry**; cíl je **užší rozptyl** mezi útoky, ne plochý. Drž se:

- **Slabé útoky vybuff** na konkurenceschopné, ale **ne nejsilnější**; silné jen jemně srovnej,
  **žádné velké nerfy** toho, co už je dobré.
- **Risk se má vyplatit:** útok, kvůli kterému musí hrdina k nepřátelům blízko, má dávat víc
  poškození než útok na dálku. Zpomalení, omráčení a odhoz se počítají jako přínos navíc — útok,
  který hlavně ovládá dav, smí mít poškození nižší.
- Lad útoky **samostatně** — ignoruj pasivky hrdinů (jakýkoli útok si může vzít kdokoli přes
  level-up).
- **Měří se automatickým hráčem, ne výpočtem:** poškození útoku za sekundu hry, výsledky soubojů
  s bossy a délka her před změnou a po ní. Dřívější simulátor útoků je zrušený — řadil útoky skoro
  obráceně než skutečná hra.
- **Inverzní pasivka:** silný primární útok hrdiny ⇒ slabá startovní pasivka a naopak
  (`PS.HEROES`).
- **Anti-AFK:** nepřátelé vyšších úrovní odolávají odhozu → žádná builda neudrží perimetr
  donekonečna. Neruš to.
- **Cílová délka runu:** většina runů končí ~13.–18. min, 18–23 min velmi dobré, 23+ insane
  (stejný cíl je v komentáři u `PS.BALANCE.spawnRate`; při změně upravit obojí).
- **Postup u změny čísel:** nejdřív ji vyzkoušej bez zásahu do hry (`run.js --patch`), pak ji
  udělej v `js/data.js`, změř stejným plánem her jako před ní a nech uživatele, ať si ji zahraje
  (zkušební okno umí `--patch` taky). Křivku tlaku spawnu ukáže `tools/spawn-curve.js`.

## Dokumentace — když… → čti

| Když | Čti |
|---|---|
| měníš kód: architektura, soubory, konvence, nástroje, gotchas | `README.md` |
| měníš herní texty (kód zastará `wording.xlsx`) nebo hudbu | `README.md`, oddíl Nástroje |
| měníš herní obsah nebo mechaniky (útoky, hrdinové, nepřátelé, spawn, bossové, level-up) | `docs/mechaniky.md` |
| měníš vzhled menu nebo jiné obrazovky | `../../docs/kod.md`, oddíl Vzhled po kolech |
| sáhneš na žebříček nebo hrdiny (backend musí znát jejich seznam) | `leaderboard-server/README.md` |
| měníš prvky společné všem hrám (návrat do menu, otočení, celá obrazovka, náhled odkazu) | `../../docs/nova-hra.md` |
