import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../src/worker.js';

const NOW = Date.UTC(2027, 0, 15, 12);
const HOUR_MS = 60 * 60 * 1000;
const SCHEMA = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

/** Skutečné SQLite v paměti za rozhraním D1 (jen to, co server při úklidu volá). */
function createDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  return {
    sqlite,
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return { bind: (...values) => ({ run: async () => statement.run(...values) }) };
    },
  };
}

test('kód z IP adresy se po dni smaže, výsledek i čerstvé kódy zůstanou', async () => {
  const db = createDatabase();
  const insert = db.sqlite.prepare('INSERT INTO scores (name, time, hero_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)');
  insert.run('STARY', 300, 'dong', 'kod-a', NOW - 25 * HOUR_MS);
  insert.run('NOVY', 200, 'kaar', 'kod-b', NOW - 23 * HOUR_MS);

  await worker.scheduled({ scheduledTime: NOW }, { DB: db });

  const rows = db.sqlite.prepare('SELECT name, time, hero_id, ip_hash, created_at FROM scores ORDER BY id').all();
  assert.deepEqual(rows.map(row => ({ ...row })), [
    { name: 'STARY', time: 300, hero_id: 'dong', ip_hash: null, created_at: NOW - 25 * HOUR_MS },
    { name: 'NOVY', time: 200, hero_id: 'kaar', ip_hash: 'kod-b', created_at: NOW - 23 * HOUR_MS },
  ]);
});

test('výsledek s vymyšleným hrdinou se odmítne, i když se jmenuje jako vestavěná vlastnost', async t => {
  const env = { DB: createDatabase(), LB_SECRET: 'zkusebni' };
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const post = (path, body) => worker.fetch(new Request('https://lb.example.com' + path, { method: 'POST', body: JSON.stringify(body) }), env);
  const { token } = await (await post('/start')).json();
  t.mock.timers.tick(HOUR_MS);

  const response = await post('/score', { name: 'TEST', time: 60, heroId: 'constructor', token });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'bad hero' });
});
