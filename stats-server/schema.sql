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
  opens         INTEGER NOT NULL DEFAULT 0,
  visits        INTEGER NOT NULL DEFAULT 0,
  plays         INTEGER NOT NULL DEFAULT 0,
  last_at       INTEGER NOT NULL,   -- hodina posledního záznamu (její začátek), epoch ms
  PRIMARY KEY (day, page, visitor_group, source, country, device)
) WITHOUT ROWID;
