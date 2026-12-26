# Počítadlo návštěvnosti — server a přehled (Cloudflare Worker + D1)

Přijímá záznamy ze skriptu [`stats.js`](../stats.js) a ukládá denní součty. Co se počítá a proč,
popisuje [`docs/mereni.md`](../docs/mereni.md).

| Soubor | Role |
|---|---|
| `src/worker.js` | příjem záznamu, denní strop, zápis součtu |
| `src/classify.js` | zařazení záznamu do pevných výčtů (roboti, zdroje, stránky) |
| `schema.sql` | tabulka denních součtů |
| `tools/report.js` | přehled: stáhne součty a otevře místní stránku s grafy (přepínače v hlavičce souboru) |
| `tools/summarize.js` | součty za zvolené období |
| `tools/report-page.js`, `tools/charts.js`, `tools/page/` | stránka přehledu, grafy, vzhled a ovládání |
| `tools/sample-rows.js` | smyšlená čísla pro ukázku (`--ukazka`) |
| `tests/` | testy; běží v `npm run check` z kořene repa |

## Knihovny

`npm install` v této složce nainstaluje `wrangler` = nástroj Cloudflare (místní běh, nasazení, čtení
databáze). Testy a kontroly kódu ho nepotřebují.

## Místní zkouška

```bash
npx wrangler d1 execute 6a2games-stats --local --file schema.sql   # jednou: místní databáze
npm run dev                                                        # server na localhost:8787
```

V kořeni repa pustit `python -m http.server` a otevřít `http://localhost:8000/index.html?mereni=test`.
Parametr platí jen pro otevřenou stránku, do hry se prokliknutím nepřenese. Přehled z místní
databáze: `node tools/report.js --mistni`.

## Nasazení (jednorázově)

```bash
npx wrangler login                                                  # přihlášení, dělá uživatel
npx wrangler d1 create 6a2games-stats                               # "database_id" do wrangler.toml
npx wrangler d1 execute 6a2games-stats --remote --file schema.sql   # tabulka
npm run deploy                                                      # vypíše adresu *.workers.dev
```

Adresa patří do `LIVE_ENDPOINT` ve `stats.js`. Web Analytics se zakládá v Cloudflare zvlášť; token
z nabízeného řádku patří do `WEB_ANALYTICS_TOKEN` tamtéž, ještě před zveřejněním `soukromi.html`,
která o něm mluví. Další `npm run deploy` **nasadí rovnou ostrý server**
(jen se souhlasem uživatele); `npm run tail` ukazuje živé logy.
