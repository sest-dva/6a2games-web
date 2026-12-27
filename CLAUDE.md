# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> Konvence repa: kód, komentáře, UI texty i dokumentace jsou **česky** (s plnou diakritikou).

## Co to je

**6&2 Games** (`6a2games.cz`) — web s retro arkádovými hrami v prohlížeči. `index.html` je
rozcestník, každá hra má vlastní složku `games/<hra>/` (seznam: `ls games/`). Node mají jen
servery na Cloudflare (žebříček Party Survivors, počítadlo návštěvnosti `stats-server/`)
a vývojářské kontroly v kořenovém `package.json` — web sám se nebuildí.

## Platí vždy

- **Žádný build, bundler ani ES moduly** — čisté HTML/CSS/JS přes `<script>` tagy, musí jet
  i z `file://`.
- **`git push` na `main` = okamžité nasazení na ostrý web** (GitHub Pages). Pushovat jen se
  souhlasem uživatele.
- **Repo musí zůstat veřejné**, jinak web spadne (viz `docs/provoz.md`).
- **Repo nenese jméno autora** — commity jen jako `6&2 <noreply@6a2games.cz>`, žádná osobní
  jména, e-maily ani účty v souborech (viz `docs/provoz.md`).
- **Mobil na šířku je first-class** — každý nový UI prvek řeš i pro dotyk.
- **Změna kódu = `npm run check` → revize chyb a čitelnosti → oprava nálezů → ověření
  v prohlížeči**, teprve pak commit (postup v `docs/kod.md`). Hook před commitem nikdy neobcházet.
- **Pracuje se v dlouhých sessions přes automatické shrnutí konverzace** — průběžně zapisovat stav
  do `postup.md`, dojet celý balík a **nenabízet novou session kvůli zaplněnému kontextu** (výslovná
  výjimka z globálních pravidel; `docs/dlouha-prace.md`).
- **Vzhled a rebalanc Party Survivors jen se vstupem uživatele** — vždy si ho nejdřív vyžádat
  (`docs/kod.md`, oddíl Vzhled po kolech; `games/party-survivors/CLAUDE.md`).
- Lokální spuštění: `python -m http.server` v kořeni → `http://localhost:8000/index.html`.

## Rozcestník dokumentace — když… → čti

| Když | Čti |
|---|---|
| píšeš nebo měníš kód (norma, kontroly, postup revize) | `docs/kod.md` |
| pracuješ na hře (i balanc) | `games/<hra>/CLAUDE.md` — načte se sám, jakmile čteš soubor hry; začínáš-li jinak (grep, spuštění skriptu), přečti ho nejdřív |
| upravuješ úvodní stránku, menu nebo její zvuk | `docs/rozcestnik.md` |
| přidáváš hru / měníš prvky společné všem hrám (návrat do menu, mobil, náhled odkazu) | `docs/nova-hra.md` |
| navrhuješ novou hru nebo pracuješ na nevydané (za heslem, nebo jen lokálně ve vlastní pracovní složce) | `_interni/<hra>/vize.md` + `postup.md` (mimo git) a `docs/nova-hra.md`, oddíl „Hra ve vývoji" |
| měníš měření návštěvnosti, stránku o soukromí nebo přidáváš stránku webu | `docs/mereni.md` |
| pushuješ, řešíš doménu, DNS nebo výpadek webu | `docs/provoz.md` |
| navazuješ na rozdělanou práci | `postup.md` (mimo git) |
| začínáš balík o víc krocích, nebo se konverzace právě shrnula | `docs/dlouha-prace.md` |
| potřebuješ účty, DNS hodnoty, Cloudflare | `CLAUDE.local.md` (mimo git) |

## Compact Instructions

Při shrnutí konverzace zachovej: rozdělaný bod a co na něm přesně zbývá; rozhodnutí a souhlasy
uživatele z této session (doslova, s tím, čeho se týkají); změněné soubory a co je necommitnuté;
nevyřešené nálezy a chyby; běžící příkazy a agenty. Vynech obsah souborů a výpisy, které jdou
přečíst znovu z disku.

## Údržba dokumentace

1. **Každá informace žije na jednom místě**; jinde jen odkaz.
2. **Rozcestníky jsou úplné** — každý dokument je v rozcestníku své úrovně (tady, nebo v CLAUDE.md
   hry) s tím, kdy ho číst. Nový dokument = nový řádek rozcestníku.
3. **Do CLAUDE.md (tady i ve hrách) patří jen to, co kousne při každé změně** v té oblasti;
   ostatní do tematického dokumentu.
4. **Čísla do textu neopisovat** — žijí v kódu; dokumentace popisuje mechanismus a jmenuje
   konstantu. Výjimka: designové cíle a preference uživatele.
5. Nový dokument jen pro samostatně potřebné téma; jinak oddíl existujícího.
6. Nová hra = `README.md` + `CLAUDE.md` podle šablony v `docs/nova-hra.md`.
7. Kořenový `README.md` je jen vizitka pro GitHub — pravidla a postupy do něj nepatří.
