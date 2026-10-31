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

## Kontroly (`npm run check`)

`scripts/check.js` je jediný zdroj pravdy; spustí:

1. **lint** (ESLint, `eslint.config.cjs`) — chyby, ne formátování; jen soubory v gitu.
   Automatický formátovač (Prettier) záměrně ne: přeformátoval by celý kód a zrušil zarovnané
   komentáře; formátování hlídá `.editorconfig` a revize čitelnosti;
2. **paritu hrdinů** Party Survivors (`tools/check-heroes.js`);
3. **kouřový test** (`scripts/smoke.js`) — v nainstalovaném Chromu otevře rozcestník a každou
   hru na PC i jako mobil na šířku, hry spustí a chvíli hraje. Selže na výjimce nebo
   `console.error`. Phaser bere ze skutečného CDN (ověří i SRI), proto potřebuje internet.

Hook `.githooks/pre-commit` je spustí před každým commitem, který mění něco jiného než `*.md`,
a při chybě commit zablokuje. Pracovní složka musí odpovídat commitu (nic nepřipraveného, žádný
nový soubor mimo git). **Hook nikdy neobcházet (`--no-verify`).**

Po naklonování (jednou): `npm install` a `git config core.hooksPath .githooks` v kořeni repa.

**Nová hra** musí mít záznam v `GAME_PAGES` ve `scripts/smoke.js` (jak ji spustit a chvíli
hrát) — jinak kouřový test selže.

## Ověření v prohlížeči

Kontroly nestačí — každou změnu chování ověřit v prohlížeči (rozšíření Claude v Chromu):

- stránka se načte, konzole je bez chyb;
- změna se chová, jak má (projít přesně to, co se měnilo);
- totéž na mobilu na šířku přes dotyk (emulace v DevTools).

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
4. **Nálezy obou revizí** ověřit a opravit v kódu (lepší název, rozdělení, komentář), ne
   v konverzaci. Zamítnutý nález = krátký důvod v hlášení uživateli.
5. **Úklid starého kódu** z revize při prvním doteku jde do **samostatného commitu** (ať jde
   vrátit zvlášť), nesmí měnit chování a ověřuje se v prohlížeči jako každá změna. Soubor pak
   zapsat do seznamu níž.
6. Znovu `npm run check` a ověření v prohlížeči, pak commit. Push jen se souhlasem uživatele.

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

## Soubory prošlé revizí čitelnosti

Při změně souboru, který tu není, se čte celý (viz krok 3).

- `menu-ambient.js`
