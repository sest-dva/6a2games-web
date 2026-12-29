# Nová hra — zásady, povinný kontrakt herní stránky, šablona dokumentace

Kdy číst: při návrhu a přidávání hry a při změně prvků, které mají všechny hry společné (návrat
do menu, mobil, celá obrazovka, náhled odkazu).

## Zásady vývoje

Platí pravidla z kořenového `CLAUDE.md` (bez buildu, česky, mobil na šířku first-class). Navíc:

- **Hratelnost na prvním místě** — hra musí být zábavná a intuitivní, bez frustrace z bugů.
- **Minimální závislosti** — jednoduché hry čistý JS; komplexní smí Phaser 3. Knihovny i písma
  se nenačítají z cizích serverů, leží ve `vendor/` (původ a licence v jeho `README.md`).
- **Retro vibe, moderní kvalita** — CRT/arkádová estetika, ale kód čistý a robustní.
- Písmo hry musí umět českou diakritiku.
- **Binární assety na minimu.** Grafiku a zvuky přednostně generovat (Canvas, WebAudio).
  Bitmapy a zvukové klipy zakázané nejsou, když je hra potřebuje — příklad: Pong (fotky, hlasové
  klipy), Party Survivors má jen komprimovanou hudbu.

## Povinný kontrakt herní stránky

Každá hra musí mít všechno z tohoto seznamu. Vzorová řešení: `games/pong/index.html` (čisté JS)
a v Party Survivors (Phaser) `partysurvivors.html` (hlavička, `#rotate`), `js/scenes/MenuScene.js`
(návrat do menu), `js/main.js` (výzva k otočení), `js/scenes/SettingsScene.js` + `js/ui.js`
(celá obrazovka).

- [ ] **Hlavička:** `<html lang="cs">`, viewport s `viewport-fit=cover`, `<title>`,
      `<meta name="description">`.
- [ ] **Ikona:** `<link rel="icon">` a `apple-touch-icon` na `../../favicon.png`.
- [ ] **Web app na mobilu:** `apple-mobile-web-app-capable`, `mobile-web-app-capable`,
      `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title` (běh z plochy bez lišty).
- [ ] **Náhled při sdílení odkazu:** `og:type`, `og:title`, `og:description`,
      `og:url` = absolutní `https://6a2games.cz/games/<hra>/<soubor>.html`,
      `og:image` = `https://6a2games.cz/favicon.png`, `twitter:card` = `summary`.
- [ ] **Zpět do menu:** viditelný návrat na `../../index.html` (na dotyku smí být v herním menu,
      jako v Pongu). Po kliku: je-li v `sessionStorage`
      značka `from-hub` a `history.length > 1`, značku smazat a `history.back()`; jinak nechat
      proběhnout odkaz. Proč — viz [`rozcestnik.md`](rozcestnik.md#návrat-ze-hry-from-hub).
- [ ] **Dotykové ovládání** celé hry včetně menu a nastavení (detekce dotyku → třída/flag).
- [ ] **Výzva k otočení na šířku** (`#rotate`, vzhled shodný s ostatními hrami, písmo Baloo 2) —
      jen na dotykovém zařízení během hraní (menu smí na výšku); hra se mezitím pozastaví.
- [ ] **Celá obrazovka:** Fullscreen API + zámek orientace landscape; kde API chybí (iPhone Safari),
      návod „Sdílet → Přidat na plochu".
- [ ] **Zvuk až po gestu:** AudioContext vytvořit/probudit (`resume()`) při uživatelské akci.
- [ ] **Měření návštěvnosti:** `<script src="../../stats.js">` před ostatními skripty a volání
      volání `SiteStats.recordPlayStart()` a `recordPlayEnd(…)` podle [`mereni.md`](mereni.md). Složku hry přidat na server
      a do přehledu — viz [`mereni.md`](mereni.md#pravidla).
- [ ] **`localStorage`** (používá-li ho hra) vždy v `try/catch` (soukromý režim), klíče
      s prefixem hry (`ps_…`).

## Postup přidání hry

1. Složka `games/<nazev>/`. Jednoduchá hra v jednom `index.html`; složitější smí mít podsložky
   a jiný název vstupního souboru.
2. Implementovat hru podle zásad a kontraktu výše a normy v [`kod.md`](kod.md).
3. Záznam hry do `GAME_PAGES` ve `scripts/smoke.js` (jak ji spustit a chvíli hrát) a testy
   hlavního chování do `scripts/browser/<hra>.browser.js` (hlášení „hrálo se" do
   `stats.browser.js`); celá hra projde revizí chyb (`high`) i čitelnosti podle [`kod.md`](kod.md).
4. `games/<nazev>/README.md` a `games/<nazev>/CLAUDE.md` podle šablony níže.
5. Rozcestník: položka v seznamu her, klip a popis v `index.html` + doplnit hru do `description`
   a `og:description` (co kam patří: [`rozcestnik.md`](rozcestnik.md), Hry v seznamu).
6. Řádek do seznamu her v kořenovém `README.md`.
7. Proklik lokálně (PC i mobil na šířku: návrat do menu, otočení, celá obrazovka), pak push
   (viz [`provoz.md`](provoz.md)).

## Hra ve vývoji (nevydaná)

Platí od prvního nápadu do vydání hry.

- **Návrhové know-how mimo git.** Koncept, mechaniky a proč, humor, skórování, podklady pro
  spolupracovníky, prompty a HTML náhledy vizuálu, postup práce na hře (`postup.md`) a originály
  zvuků (WAV) žijí v **`_interni/<hra>/`** v kořeni repa (pravidlo `_interni/` v `.gitignore`;
  bez zálohy — jen na tomto počítači). Do gitu jde jen kód, jeho dokumentace (`README.md`,
  `CLAUDE.md` hry) a komprimované zvuky.
- **Složka `games/<hra>/` vzniká až s první herní stránkou** — kouřový test selže pro každou
  podsložku `games/` bez záznamu v `GAME_PAGES`. Jméno hry proto volit před založením složky
  (název složky = adresa na webu).
- **Hra jen lokálně (bez nasazení).** Nemá-li být rozdělaná hra na webu vůbec, vyvíjí se na
  vlastní větvi ve **vlastní pracovní složce** (`git worktree add ../<složka> -b <větev>`), ne
  přepínáním větví v hlavní složce. Po přepnutí zpět by totiž ve složce hry zůstaly soubory mimo
  git (`node_modules`, `.wrangler`), kouřový test by kvůli nim hlásil hru bez záznamu a blokoval
  commity na `main`; s větví by navíc zmizel `.gitignore` serveru hry a jeho lokální klíč by se
  nabízel k přidání do gitu. Nová složka potřebuje vlastní `npm install` a má vlastní `postup.md`,
  `CLAUDE.local.md` a `_interni/` (všechno mimo git). Heslo není potřeba, dokud se větev
  nepushuje. Změny z `main` do větve průběžně přebírat (`git merge main`).
- **Heslo.** Nevydaná stránka se otevře až po zadání hesla, které je přímo v kódu — jen zábrana
  náhodnému návštěvníkovi, kdo čte kód, heslo vidí. Zadané heslo si stránka pamatuje
  v `localStorage` (v `try/catch`, klíč s prefixem hry); kouřový test tuhle značku nastaví před
  načtením stránky. Heslo odebrat při vydání; do menu rozcestníku hra až při vydání.
- **Zvuky.** Autorské originály do `_interni/<hra>/zvuky/`, do hry komprimované (vzor Party
  Survivors, `tools/build-music.js`); zástupné a doplňkové samply jen s licencí **CC0** a se
  zapsaným zdrojem (v `README.md` hry).
- Testování lidmi přes heslo potřebuje hru na webu → push rozdělané hry je nasazení jako každé
  jiné (souhlas uživatele, [`provoz.md`](provoz.md)).

## Šablona dokumentace hry

**`README.md`** (kompletní popis, čte se na vyžádání) — pevné nadpisy, nepotřebné vynechat:

```markdown
# <Název hry>
1–3 věty: o co ve hře jde, vstupní soubor, adresa na webu.
## Ovládání            klávesnice + dotyk
## Herní obsah         pravidla a mechaniky (u velké hry raději docs/mechaniky.md)
## Technologie a soubory   stack, strom souborů s rolí každého
## Konvence kódu       jak se v té hře píše (vzory, kam patří čísla, nové assety)
## Nástroje            pomocné skripty a jejich spuštění
## Gotchas             nečekané chování, na které se snadno narazí
```

Velké téma (mechaniky, backend) smí mít vlastní soubor v `games/<nazev>/docs/` — pak musí být
v rozcestníku `CLAUDE.md` té hry.

**`CLAUDE.md`** (načte se automaticky při práci se soubory hry — držet krátké, do ~30 řádků;
víc jen kvůli preferencím uživatele):

```markdown
# <Název hry> — pokyny pro agenta
## Pravidla kódu        jen to, co kousne při KAŽDÉ změně (pořadí skriptů, kam patří čísla…)
## Preference uživatele jak chce uživatel s hrou pracovat (je-li co)
## Dokumentace          rozcestník: „když… → čti" pro README a soubory v docs/
```
