-- Počítadlo návštěvnosti — schéma D1 databáze. Spustí se jednou při nasazení (viz README.md).

-- Součty po dnech, žádné jednotlivé návštěvy. WITHOUT ROWID: řádek leží přímo v primárním
-- klíči, takže jeden záznam = jeden zápis (s běžnou tabulkou by se počítal i zápis do indexu).
CREATE TABLE IF NOT EXISTS daily_counts (
  day           TEXT    NOT NULL,   -- RRRR-MM-DD v českém čase
  page          TEXT    NOT NULL,   -- viz PAGES v src/classify.js
  visitor_group TEXT    NOT NULL,   -- active / unverified / bot-search / bot-ai / bot-other
  source        TEXT    NOT NULL,   -- viz classifySource v src/classify.js
  country       TEXT    NOT NULL,   -- dvoupísmenný kód, XX = neznámá
  device        TEXT    NOT NULL,   -- mobile / desktop
  last_at       INTEGER NOT NULL,   -- hodina posledního záznamu (její začátek), epoch ms
  -- Součty, viz COUNT_COLUMNS v src/classify.js. Jedno otevření zvýší každý nejvýš o jedna.
  opens         INTEGER NOT NULL DEFAULT 0,   -- otevření stránky
  visits        INTEGER NOT NULL DEFAULT 0,   -- otevření, kterým někdo na web přišel
  plays         INTEGER NOT NULL DEFAULT 0,   -- otevření, při kterých se hrálo
  finishes      INTEGER NOT NULL DEFAULT 0,   -- otevření, při kterých se aspoň jedna hra dohrála
  errors        INTEGER NOT NULL DEFAULT 0,   -- otevření, při kterých stránka ohlásila chybu
  -- hraní podle délky; součet bývá menší než plays, protože délka občas nedorazí
  plays_under_1_min  INTEGER NOT NULL DEFAULT 0,
  plays_1_to_5_min   INTEGER NOT NULL DEFAULT 0,
  plays_5_to_15_min  INTEGER NOT NULL DEFAULT 0,
  plays_over_15_min  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page, visitor_group, source, country, device)
) WITHOUT ROWID;
