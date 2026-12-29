# Kód — norma, kontroly a revize

Kdy číst: před psaním nebo změnou kódu (JS, HTML, CSS) a před každým commitem, který kód mění.

Cíl: kód má vypadat, jako by ho napsal pečlivý člověk, který projekt zná — a nemá v něm být
chyba. Programátor, který ho vidí poprvé, se v něm musí během pár minut vyznat. Fungující, ale
nesrozumitelný kód není hotový.

## Norma kódu

Platí pravidla z kořenového `CLAUDE.md` (bez buildu a ES modulů, česky, mobil first-class)
a `CLAUDE.md` hry. Navíc:

- `const`, kde se hodnota nemění, jinak `let`; nikdy `var`.
- Globály jen přes jmenný prostor hry (`window.PS`) nebo uvnitř IIFE (Pong, rozcestník).
- Identifikátory anglicky (`camelCase`, konstanty `UPPER_SNAKE`), komentáře a UI texty česky.
- 2 mezery, středníky, jednoduché uvozovky (`.editorconfig`); zarovnané komentáře a sekční
  bannery `// ====` jako v okolním kódu.
- Žádná magická čísla v logice — laditelné hodnoty patří do datových tabulek nebo pojmenovaných
  konstant nahoře v souboru (kam přesně, říká `CLAUDE.md` hry).
- Žádný mrtvý ani zakomentovaný kód, žádné nepoužité proměnné.
- Malé funkce s jednou zodpovědností; nová knihovna jen tehdy, když to nejde rozumně bez ní.
- Chyby a okraje podle kontraktu v [`nova-hra.md`](nova-hra.md): `localStorage` v `try/catch`,
  síť s timeoutem a náhradním stavem, zvuk až po gestu. Prázdný `catch` jen tam, kde je selhání
  opravdu nedůležité.
- **Logika oddělená od stránky.** Výpočet, pravidla a zařazování (jádro hry, server, měření)
  nesahají na stránku ani na síť, aby šly testovat v Node bez prohlížeče.
- **Veřejná funkce sdíleného modulu** (jádro, server, nástroj) má krátký komentář, co dělá a proč
  — ne jak.
- **Chyby serveru:** chyba určená uživateli má vlastní kód a český text v klientu; chyba programu
  se uživateli doslova neukazuje.
- **Knihovny:** přesné verze v `package.json` a zamčený `package-lock.json`; nová jen s důvodem
  zapsaným v dokumentaci hry nebo nástroje.
- **Databáze serverů:** každá změna schématu = číslovaný převodní krok se SQL vypsaným celým
  a test, který převede uloženou předchozí verzi. Platí od prvního nasazení databáze.
- **Konce řádků LF** hlídá `.gitattributes` (shodně s `.editorconfig`); skripty hooků by se s CRLF
  nemusely spustit.

## Čitelnost

Podle tohohle oddílu posuzuje kód revize čitelnosti.

- **Soubor a sekce:** úvodní komentář říká, za co soubor odpovídá (a kde odpovědnost končí);
  dlouhý soubor je rozdělený do pojmenovaných sekcí v logickém pořadí.
- **Názvy:** jeden pojem = jedno jméno v celé hře; název říká, co věc je nebo dělá, aby čtenář
  nemusel číst tělo funkce. Žádné nestandardní zkratky.
- **Funkce:** jeden úkol na jedné úrovni detailu. Dlouhou funkci rozdělit tam, kde pojmenovaný
  krok pomůže čtenáři — ne jen kvůli délce.
- **Prostý kód:** přímočarý tok před vychytralými konstrukcemi; žádné překvapivé vedlejší účinky.
- **Komentáře:** vysvětlují *proč* tam, kde to kód neřekne (obejití chyby prohlížeče, herní
  záměr, pravidlo uživatele). Komentář neopakuje kód a odpovídá mu.
- **Konzistence:** dělat to tak, jak to dělá okolní kód, i když by fungoval jiný způsob.

## Testy

Platí pro logiku, kterou jde spustit bez prohlížeče (výpočet výher, pravidla účtů a serverů,
zařazování návštěv). Co jde ověřit jen na stránce (skóre, pauza, překryv, zvuk), mají testy
chování v prohlížeči (`scripts/browser/`, viz Kontroly); pocit ze hry a vzhled ověření v prohlížeči.
Ke starému hernímu kódu se testy jednotlivých funkcí zpětně nedopisují; oprava chyby test dostane.

- **Případy před kódem.** Testované případy se sepíšou ze zadání kroku dřív, než vznikne kód:
  každé požadované chování má aspoň jeden test, chybové a okrajové případy vlastní.
- **Test musí umět spadnout.** U klíčových chování se kód dočasně rozbije a ověří se, že test
  selže („kontrola rozbitím"). Poruchy se dělají v dočasné kopii souborů, ne v pracovní složce,
  ať žádná v kódu nezůstane; ověří se i to, že neporušená kopie projde a porucha se opravdu
  zanesla (jinak by se tiše nepočítala).
- **Náhrady jen na hranicích:** síť, čas, náhoda, selhání úložiště. Vlastní kód se nenahrazuje.
- **Opakovatelnost:** žádná síť, žádný skutečný čas, žádná závislost na pořadí testů; náhoda se
  do testované funkce předává zvenčí.
- **Oprava chyby = test,** který před opravou selhal.
- **Testy se čtou jako zadání:** název říká chování, příprava, akce a kontrola jsou viditelně
  oddělené, data jsou smyšlená.
- **Pokrytí:** laťka je minimum, ne cíl; netestovaný soubor ji neomlouvá. Revize kódu posuzuje
  i testy.
- Uživateli se výčet testů nepíše — stačí, co je ověřené a co ne.

## Kontroly (`npm run check`)

`scripts/check.js` je jediný zdroj pravdy; spustí:

1. **lint** (ESLint, `eslint.config.cjs`) — chyby, ne formátování; soubory v gitu a nové, které
   git neignoruje. Automatický formátovač (Prettier) záměrně ne: přeformátoval by celý kód
   a zrušil zarovnané komentáře; formátování hlídá `.editorconfig` a revize čitelnosti;
2. **typy** (TypeScript, `tsconfig.json`, server měření `stats-server/tsconfig.json`) — typy
   zapsané v komentářích JSDoc u nové logiky, nástrojů a serverů; nic nesestavuje. Starší kód her
   a nástrojů se netypuje, nový soubor s logikou přidat do `tsconfig.json`;
3. **testy a pokrytí** (`scripts/run-tests.js`) — všechny soubory `*.test.js` vestavěným během testů
   v Node. Laťka pokrytí (`COVERAGE_FLOOR`) platí pro každý soubor zvlášť; které soubory testy mít
   musí, říká `TESTED_LOGIC` — novou složku s logikou tam přidat. Logika nástrojů, která jde
   testovat, patří do `scripts/lib/`, její testy do `scripts/tests/`; server má testy u sebe;
4. **zranitelnosti knihoven** (`scripts/audit.js`) — `npm audit` nad každou složkou
   s `package-lock.json`, potřebuje internet. Nález se řeší novější verzí; když není, výjimkou
   s důvodem v `ACCEPTED_ADVISORIES`;
5. **shodu hrdinů** hry a žebříčku Party Survivors (`tools/check-heroes.js`);
6. **kouřový test** (`scripts/smoke.js`) — v nainstalovaném Chromu otevře rozcestník, stránku
   o soukromí a každou hru na PC i jako mobil na šířku, hry spustí a chvíli hraje. Selže na výjimce,
   `console.error`, na souboru webu, který chybí v gitu (i když na disku je), a na spojení se
   službou, která není na `soukromi.html` (`DISCLOSED_SERVICES` v `browser/site.js`). PC a mobil
   běží naráz ve dvou záložkách;
7. **chování v prohlížeči** (`scripts/browser/*.browser.js`) — hlavní chování rozcestníku a her ve
   skutečném Chromu: co udělá klávesa nebo ťuknutí a co hráč uvidí. Test se píše přes
   `browserTest` (otevře stránku a selže i na chybě v konzoli); Pong si čas a náhodu řídí sám,
   u Party Survivors se čte stav scén. `stats.browser.js` zkouší měření od kliknutí po databázi.

Kontroly v prohlížeči (6 a 7) běží po sobě a vedle nich se nepouští nic náročného na paměť. Celá
sada má trvat zhruba do minuty (přání uživatele) — test, který by ji výrazně prodloužil, zkrátit.

`npm run check:rychle` vynechá kontroly v prohlížeči a tu, která potřebuje internet (4, 6 a 7);
hodí se během práce, před commitem nestačí.

**Knihovny nástrojů** a proč tu jsou: `typescript` a `@types/node` (kontrola typů; `@types/node`
drží hlavní verzi Node na počítači), `@cloudflare/workers-types` (typy prostředí serveru měření).
`overrides` v `package.json` vnucuje `eslint-plugin-html` novější `htmlparser2`, protože s verzí, kterou si žádá sám, má známé zranitelnosti — až plugin
přejde na novější, výjimku smazat.

Po naklonování (jednou): `npm install` a `git config core.hooksPath .githooks` v kořeni repa.

**Nová hra** musí mít záznam v `GAME_PAGES` ve `scripts/smoke.js` (jak ji spustit a chvíli
hrát) — jinak kouřový test selže — a testy hlavního chování v `scripts/browser/<hra>.browser.js`.

### Hooky gitu

Hooky v `.githooks/` spouštějí kontroly samy a při chybě akci zablokují. Změny jen v `*.md`
projdou bez kontrol. **Nikdy je neobcházet (`--no-verify`).**

- `pre-commit` — každý `git commit`, i ten, kterým se dokončuje sloučení s konfliktem;
- `pre-merge-commit` — sloučení bez konfliktu (`git merge`), u kterého git `pre-commit` nevolá;
- `pre-push` — push na `main`, tedy nasazení. Zachytí i sloučení rychlým posunem (fast-forward),
  u kterého žádný jiný hook neběží.

Kontroluje se pracovní složka, proto musí odpovídat commitu: nic nepřipraveného, žádný nový soubor
mimo git; při pushi navíc rozbalený právě pushovaný commit a nic připraveného k dalšímu.
Společný závěr hooků je v `run-checks`.

### Hook po úpravě souboru (Claude Code)

`scripts/hook-lint.js` zkontroluje ESLintem každý soubor JS nebo HTML hned po tom, co ho Claude
zapíše nebo upraví, a chyby mu vrátí — nečeká se na commit. Nic neopravuje ani neformátuje.
Zapíná se v `.claude/settings.local.json` (mimo git, v každé pracovní složce zvlášť): událost
`PostToolUse`, nástroje `Write|Edit|MultiEdit`, příkaz `node "<složka>/scripts/hook-lint.js"`.
Pomocnou funkci nebo proměnnou proto přidávat až s kódem, který ji používá — jinak ji hook
nahlásí jako nepoužitou.

### Hook na konci odpovědi (Claude Code)

`scripts/hook-stop.js` pustí rychlé kontroly, když Claude končí odpověď a v pracovní složce je
necommitnutá změna kódu; chyby mu vrátí k opravě, ale jen jednou za odpověď. Zapíná se tamtéž:
událost `Stop`, příkaz `node "<složka>/scripts/hook-stop.js"`.

## Ověření v prohlížeči

Kontroly nestačí — každou změnu chování ověřit v prohlížeči (rozšíření Claude v Chromu):

- stránka se načte, konzole je bez chyb;
- změna se chová, jak má (projít přesně to, co se měnilo);
- totéž na mobilu na šířku přes dotyk (emulace v DevTools).

**Vzhled obrazovek.** Každou změnu obrazovky nafoť, než ji uvidí uživatel — PC, mobil na šířku
a u hry, která to podporuje, i na výšku; překryvy až po doběhnutí animace. Zkontroluj: nic
nepřetéká ani se nepřekrývá, prvky v řadě jsou stejně vysoké a zarovnané na společné okraje,
tlačítko je u toho, čeho se týká, dotykové cíle jsou dost velké na palec, text se neořezává
a diakritika se kreslí správně. Nesoulad oprav dřív, než ho uvidí uživatel.

### Vzhled po kolech

Změny vzhledu (úvodní stránka, menu a obrazovky her) dělá uživatel s Claudem společně; na vzhledu
mu hodně záleží a chce u nich sedět. Nikdy je nenavrhovat a nestavět bez něj:

1. vyžádat si jeho popis, jak to má vypadat — starší zadání nestačí, mohl si ho rozmyslet;
2. ukázat náhledy (víc variant, PC i mobil na šířku), uložené ve složce projektu mimo git;
3. zapracovat reakci a ukázat nové náhledy; opakovat, dokud vzhled neschválí;
4. teprve schválený náhled postavit do webu a projít běžným postupem níž.

Reakce z každého kola zapsat k náhledům hned, ať je nesmaže shrnutí konverzace.

Kde co leží (mimo git): zadání, rozhodnutí a reakce uživatele `_interni/vzhled/zadani.md`, náhledy
`_interni/vzhled/<etapa>/kolo-N/`, nástroje `_interni/vzhled/nastroje/` — `zaznam-her.js` záběry
a klipy ze skutečných her pro náhledy, `zaznam-ukazek.js` ukázky her pro rozcestník,
`snimky-klipu.js` snímky z klipu ke kontrole, `snimky-nahledu.js` snímky náhledu a `snimky-webu.js`
snímky postaveného rozcestníku ve třech velikostech (PC, mobil na výšku, mobil na šířku),
`overeni-nahledu.js` chování náhledu.

### Náhradní ověření

Když rozšíření nejede, ověřit jednorázovým skriptem s `playwright-core` (screenshoty PC i mobil,
výpis konzole) a **říct to uživateli** — ověření nepřeskakovat potichu. Při změně dotykového
ovládání nabídnout uživateli proklik na skutečném telefonu před pushem.

## Postup u každé změny kódu

1. `npm run check` projde.
2. **Revize chyb:** `/code-review medium` (nová hra nebo velká přestavba: `high`). Nové soubory
   před ní `git add -N`, jinak je v rozdílu nevidí.
3. **Revize čitelnosti** — u změny nad ~30 řádků, u nového souboru a u **prvního doteku
   souboru**, který ještě není v seznamu níž (pak se čte celý soubor). Pomocný agent
   `general-purpose`, Opus · medium, jeden na ucelenou část do ~1 500 řádků, zadání podle
   šablony níž.
4. **Revize bezpečnosti** (`/security-review`) — u změny, která se dotýká serveru, účtů
   a přihlašování, tajných klíčů, cizích skriptů na stránce, vstupu od návštěvníka nebo ukládání
   do zařízení.
5. **Nálezy revizí** ověřit a opravit v kódu (lepší název, rozdělení, komentář), ne
   v konverzaci. Zamítnutý nález = krátký důvod v hlášení uživateli.
6. **Úklid starého kódu** z revize při prvním doteku jde do **samostatného commitu** (ať jde
   vrátit zvlášť), nesmí měnit chování a ověřuje se v prohlížeči jako každá změna. Soubor pak
   zapsat do seznamu níž.
7. Znovu `npm run check` a ověření v prohlížeči, pak commit. Push jen se souhlasem uživatele.

U testovatelné logiky předchází kroku 1 sepsání testovaných případů (oddíl [Testy](#testy)).
Balík práce je hotový, až projdou kontroly i revize a jejich nálezy jsou opravené.

Bez revizí jdou jen změny dokumentace, UI textů a čísel v datových tabulkách (např. balanc
v `data.js`) — kontroly a ověření v prohlížeči platí i pro ně.

### Šablona zadání pro revizi čitelnosti

Do zadání patří jen tohle — **nikdy důvody, proč je kód takový** (čtenář má mít oči nováčka):

```
Čteš tenhle kód poprvé a nic nevíš o tom, jak vznikl. Soubory: <cesty, u změny i rozsah řádků>.

Pevná pravidla projektu (ta nenavrhuj měnit):
<oddíl „Platí vždy" z kořenového CLAUDE.md a oddíl „Pravidla kódu" z CLAUDE.md hry>

Posuzuj podle těchto kritérií:
<oddíl Čitelnost z docs/kod.md>

Úkol: kde ses ztratil nebo musel číst dvakrát, co bys přejmenoval, rozdělil nebo vysvětlil
komentářem, kde komentář nesedí s kódem. Neopravuj nic, jen vrať seznam nálezů: soubor:řádek,
co je špatně, konkrétní návrh. Chyby v logice hlas zvlášť. Když je kód v pořádku, řekni to —
nevymýšlej nálezy.
```

## Pasti nástrojů (Windows)

- Text se zpětnými lomítky nebo zpětnými apostrofy neupravovat přes `sed`, heredoc ani
  `python -c` v Git Bash (poškodí je) — nástrojem Edit, nebo skriptem zapsaným nástrojem Write.
- Hromadné nahrazení jen na souborech z `git ls-files`, jinak zasáhne i `node_modules`
  a podklady mimo git.
- Těžké běhy (`npm run check`, simulace, kontrola rozbitím) v popředí s dostatečným časovým
  limitem a po jednom — na pozadí je systém při nedostatku paměti ukončí uprostřed.
- Dočasná kopie pro kontrolu rozbitím: `git worktree add --detach <dočasná složka> HEAD`, do ní
  propojení (junction) na `node_modules` z repa a zkopírované testy. Před `git worktree remove`
  propojení nejdřív zrušit (`cmd /c rmdir <kopie>\node_modules`) — jinak hrozí, že mazání projde
  do skutečných `node_modules`.

## Soubory prošlé revizí čitelnosti

Při změně souboru, který tu není, se čte celý (viz krok 3).

- `menu-ambient.js`
- `scripts/smoke.js`
- `scripts/check.js`
- `.githooks/` (všechny čtyři soubory)
- `scripts/hook-lint.js`
- `eslint.config.cjs`
- `scripts/run-tests.js`, `scripts/audit.js`, `scripts/hook-stop.js`
- `scripts/lib/`, `scripts/tests/` a `scripts/browser/` (všechny soubory)
- `index.html`, `soukromi.html`, `stats.js` a `stats-server/` (všechny soubory)
- `games/party-survivors/leaderboard-server/src/` a `tests/`
- `games/pong/index.html`
- `games/party-survivors/js/`: `data.js`, `ui.js`, `touch.js`, `music.js`, `systems/` (oba soubory)
  a ze `scenes/` `GameScene.js`, `HUDScene.js`, `LevelUpScene.js`, `RundaScene.js`, `MenuScene.js`,
  `LeaderboardScene.js`, `HeroSelectScene.js`
- `games/party-survivors/js/main.js`
- `games/party-survivors/tools/autoplay/` (všech pět souborů)
- `games/party-survivors/js/figures.js` a `figure-looks.js`
- `games/party-survivors/js/boss-looks.js`
- `games/party-survivors/js/scenes/BootScene.js`
