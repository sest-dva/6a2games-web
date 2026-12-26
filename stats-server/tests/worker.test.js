import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { COUNT_COLUMNS } from '../src/classify.js';
import worker from '../src/worker.js';
import { createDatabase } from './memory-database.js';

const WEB = 'https://6a2games.cz';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36';
const DAILY_WRITE_CAP = 20000;
const MINUTE_MS = 60 * 1000;

// Server si drží součet dne v paměti; každý test proto běží v jiném dni.
let testDay = Date.UTC(2027, 0, 1, 12);
function setTime(now) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now });
}
function startNewDay() {
  testDay += 24 * 60 * MINUTE_MS;
  setTime(testDay);
}

const toDay = time => new Date(time).toISOString().slice(0, 10);

/** Pošle serveru záznam jako prohlížeč a vrátí odpověď. */
async function request(db, body, { origin = WEB, method = 'POST', path = '/record' } = {}) {
  const httpRequest = new Request('https://stats.example.com' + path, {
    method,
    headers: { Origin: origin, 'User-Agent': PC },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  Object.defineProperty(httpRequest, 'cf', { value: { country: 'CZ' } });
  return worker.fetch(httpRequest, { DB: db, ALLOWED_ORIGINS: `${WEB},https://www.6a2games.cz` });
}
const send = async (...args) => (await request(...args)).status;

const OPEN = { type: 'open', page: 'pong', navigation: 'navigate', referrerHost: '', interacted: true };

// ---------- Počítání ----------
test('všechny druhy záznamů se přičítají do jednoho řádku dne', async () => {
  startNewDay();
  const db = createDatabase();

  const statuses = [
    await send(db, OPEN),
    await send(db, { ...OPEN, navigation: 'reload' }),
    await send(db, { ...OPEN, type: 'play' }),
    await send(db, { ...OPEN, type: 'finish' }),
    await send(db, { ...OPEN, type: 'error' }),
    await send(db, { ...OPEN, type: 'duration', seconds: 90 }),
    await send(db, { ...OPEN, type: 'duration', seconds: 100 }),
  ];

  assert.deepEqual(statuses, Array(7).fill(204));
  assert.deepEqual(db.readRows(), [{
    day: toDay(testDay), page: 'pong', visitor_group: 'active', source: 'direct', country: 'CZ', device: 'desktop',
    last_at: testDay, opens: 2, visits: 1, plays: 1, finishes: 1, errors: 1,
    plays_under_1_min: 0, plays_1_to_5_min: 2, plays_5_to_15_min: 0, plays_over_15_min: 0,
  }]);
});

test('řádek si pamatuje jen hodinu posledního záznamu, ne přesný čas', async () => {
  startNewDay();
  const db = createDatabase();

  await send(db, OPEN);
  mock.timers.tick(65 * MINUTE_MS);
  await send(db, OPEN);

  assert.equal(db.readRows()[0].last_at, testDay + 60 * MINUTE_MS);
});

test('jiná stránka má vlastní řádek', async () => {
  startNewDay();
  const db = createDatabase();

  await send(db, OPEN);
  await send(db, { ...OPEN, page: 'hub' });

  assert.deepEqual(db.readRows().map(row => row.page), ['hub', 'pong']);
});

// ---------- Odmítnuté záznamy ----------
const REJECTED_CASES = [
  { what: 'záznam z cizího webu', body: OPEN, options: { origin: 'https://example.com' }, status: 403 },
  { what: 'nečitelný text', body: '{nic', status: 400 },
  { what: 'hodnota, která není záznam', body: 'null', status: 400 },
  { what: 'příliš dlouhý záznam', body: { ...OPEN, referrerHost: 'a'.repeat(3000) }, status: 400 },
  { what: 'neznámý druh záznamu', body: { ...OPEN, type: 'smazat' }, status: 400 },
  { what: 'nekonečná délka hraní', body: '{"type":"duration","page":"pong","seconds":1e999}', status: 400 },
  { what: 'neznámá stránka', body: { ...OPEN, page: 'cizi' }, status: 400 },
  { what: 'jiná adresa serveru', body: OPEN, options: { path: '/' }, status: 404 },
  { what: 'čtení místo zápisu', body: null, options: { method: 'GET' }, status: 404 },
];
for (const { what, body, options, status } of REJECTED_CASES) {
  test(`${what} se nezapočte (${status})`, async () => {
    startNewDay();
    const db = createDatabase();

    assert.equal(await send(db, body, options), status);
    assert.deepEqual(db.readRows(), []);
  });
}

// ---------- Denní strop zápisů ----------
function fillDay(db, day, count, column = 'opens') {
  db.sqlite.prepare(`INSERT INTO daily_counts (day, page, visitor_group, source, country, device, last_at, ${column})
    VALUES (?, 'hub', 'active', 'direct', 'CZ', 'desktop', 0, ?)`).run(day, count);
}

test('po dosažení denního stropu se další záznam nezapíše', async () => {
  startNewDay();
  const db = createDatabase();
  fillDay(db, toDay(testDay), DAILY_WRITE_CAP - 1);

  assert.equal(await send(db, OPEN), 204);
  const rowsAtCap = db.readRows();
  assert.equal(await send(db, OPEN), 429);

  assert.deepEqual(db.readRows(), rowsAtCap);
});

test('do denního stropu se počítají všechny druhy zápisů, návštěva ne (zapisuje se s otevřením)', async () => {
  for (const column of COUNT_COLUMNS) {
    startNewDay();
    const db = createDatabase();
    fillDay(db, toDay(testDay), DAILY_WRITE_CAP, column);

    assert.equal(await send(db, OPEN), column === 'visits' ? 204 : 429, column);
  }
});

test('strop se po české půlnoci hned uvolní', async () => {
  startNewDay();
  const db = createDatabase();
  setTime(Date.UTC(2027, 11, 24, 22, 59, 50)); // 23:59:50 v Česku
  fillDay(db, '2027-12-24', DAILY_WRITE_CAP);
  assert.equal(await send(db, OPEN), 429);

  mock.timers.tick(20 * 1000);

  assert.equal(await send(db, OPEN), 204);
});

test('součet dne se čte nejvýš jednou za minutu', async () => {
  startNewDay();
  const db = createDatabase();

  await send(db, OPEN);
  await send(db, OPEN);
  assert.equal(db.readCount, 1);
  mock.timers.tick(MINUTE_MS + 1);
  await send(db, OPEN);

  assert.equal(db.readCount, 2);
});

// ---------- Selhání databáze ----------
test('chyba databáze skončí stavem 500 a do logu, ne podrobnostmi v odpovědi', async t => {
  startNewDay();
  const log = t.mock.method(console, 'error', () => {});
  const brokenDb = { prepare() { throw new Error('databáze neodpovídá'); } };

  const response = await request(brokenDb, OPEN);

  assert.equal(response.status, 500);
  assert.equal(await response.text(), '');
  assert.equal(log.mock.callCount(), 1);
});
