# Měření návštěvnosti

Kdy číst: při změně `stats.js`, `stats-server/`, `soukromi.html` nebo přehledu, při přidání stránky
webu a když čísla nedávají smysl.

## Jak to funguje

1. Každá stránka vkládá `stats.js`. Ten za jedno otevření pošle nejvýš jeden záznam od každého druhu:
   otevření (při prvním kliknutí nebo klávese, jinak při odchodu ze stránky), začátek hraní, dohraná
   hra, délka hraní (při odchodu) a chyba na stránce.
2. Server `stats-server/` převede záznam na pevné výčty a přičte ho k součtu dne. Jednotlivé
   návštěvy, adresy ani nic doslova z prohlížeče se neukládá; z času jen hodina posledního záznamu.
3. Přehled (`stats-server/tools/report.js`) součty stáhne a ukáže jako místní stránku s grafy.
4. Vedle toho `stats.js` vkládá Cloudflare Web Analytics (hotové grafy u Cloudflare). Dokud je
   `WEB_ANALYTICS_TOKEN` prázdný, nevkládá se.

Nasazení a místní zkouška: [`stats-server/README.md`](../stats-server/README.md).

## Pojmy

- **Otevření** = jedno načtení stránky. Obnovení z paměti prohlížeče (návrat ze hry) se nepočítá.
- **Návštěva** = otevření, kterým někdo na web přišel: běžná navigace odjinud nebo přímo. Obnovení
  stránky, návrat historií a proklik uvnitř webu návštěvy nejsou.
- **Hrálo se** = otevření hry, ve kterém začal zápas nebo běh; nejvýš jednou za otevření.
- **Dohráno** = otevření, při kterém aspoň jeden zápas nebo běh došel do konce (výhra, prohra, smrt).
  Vzdaná hra a odchod do menu se nepočítají.
- **Délka hraní** = součet všech hraní při jednom otevření i s pauzou, bez menu a skryté záložky.
  Ukládá se jen jako jedno ze čtyř rozmezí. Mobil někdy stránku zahodí bez ohlášení, pak délka chybí
  („nezjištěno").
- **Chyba** = otevření, při kterém stránku shodila nezachycená výjimka z kódu webu. Popis chyby se
  neposílá. Zachycené chyby, odmítnuté promisy a soubory, které se nenačetly, se nepočítají.
- **Skupiny:** `active` (klikl nebo stiskl klávesu, tedy pravděpodobně člověk), `unverified` (nic
  z toho), `bot-search` / `bot-ai` / `bot-other` (robot se přiznal). Nikde nepsat „ověření lidé".

## Pravidla

- **Měří se jen na ostré doméně**; z disku a z `localhost` nic neodchází. Místní zkouška jen
  s `?mereni=test`.
- **Selhání měření nesmí stránku ani hru zastavit** — skript sám žádnou chybu nevyhodí, hry volají
  jeho funkce vždy přes `if (window.SiteStats)`.
- **Hra hlásí** každý začátek hraní (`recordPlayStart()`) a každý konec: `recordPlayEnd(true)`, když se
  dohrála, `recordPlayEnd(false)`, když z ní hráč odešel do menu. Opakování vyřeší `stats.js`.
- **Nová stránka webu** = řádek `stats.js` před ostatními skripty, jméno do `PAGES` v `classify.js`
  (jinak server záznam odmítne) a do `PAGE_NAMES` v `tools/range-view.js` (shodu hlídá test),
  stránku do `scripts/smoke.js`, nasadit server. Jméno hry = její složka; stránka, která hrou není,
  patří i do `PAGES_WITHOUT_PLAY` v `tools/summarize.js`.
- **Co se počítá, musí sedět se `soukromi.html`** — při každé změně měření, žebříčku, cizích služeb
  nebo ukládání do zařízení upravit i ji.
- **Bezplatný limit** Cloudflare je společný pro celý účet (sdílí ho žebříček Party Survivors), proto
  má měření vlastní denní strop zápisů (`DAILY_WRITE_CAP`).
- Skript Web Analytics se nepřipíná otiskem (`integrity`) — Cloudflare ho průběžně mění. Token
  `WEB_ANALYTICS_TOKEN` není tajný.

## Parametry adresy

| Parametr | Co dělá |
|---|---|
| `?z=…` | značka místa, kde odkaz visí (profil, story, plakát…); seznam je v `SOURCE_BY_TAG`. Nová značka = řádek tam, české jméno do `SOURCE_NAMES` v `tools/range-view.js`, nasadit server. Neznámá značka se ignoruje |
| `?nemerit=1` / `?nemerit=0` | tenhle prohlížeč neměřit / zase měřit; platí hned ve všech záložkách, po uložení z adresy zmizí. Tlačítka jsou na `soukromi.html` |
| `?mereni=test` | na `localhost` posílá místnímu serveru |

## Co měření neumí

- Roboty, kteří nespouštějí skripty, nevidí. Robota, který kliká a nepřizná se, počítá jako člověka.
- Kdo přijde a odejde bez kliknutí, je v neověřených, i když je to člověk. Na mobilu nemusí být
  nikde: skrytou stránku telefon někdy zahodí bez ohlášení.
- Čísla jde podvrhnout (kontrola původu platí jen pro prohlížeče); výčty a strop škodu omezují.
- S Cloudflare Web Analytics čísla přesně sedět nebudou — počítá jinak a blokátory reklam ho blokují.
