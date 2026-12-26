// Náhrada databáze pro testy: skutečné SQLite v paměti za rozhraním D1 (jen to, co server volá).
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

export function createDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  let readCount = 0;
  return {
    sqlite,
    get readCount() { return readCount; },
    readRows() {
      return sqlite.prepare('SELECT * FROM daily_counts ORDER BY page').all().map(row => ({ ...row }));
    },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first(column) { readCount++; return statement.get(...values)[column]; },
        async run() { return statement.run(...values); },
      };
    },
  };
}
