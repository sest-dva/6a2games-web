import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyRecord, COUNT_COLUMNS, toCzechDay } from '../src/classify.js';

const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

/** Zařadí běžný příchod člověka z PC, upravený jen o to, co test zkoumá. */
function classify(recordChanges = {}, requestChanges = {}) {
  const record = { type: 'open', page: 'hub', navigation: 'navigate', referrerHost: '', interacted: true, automated: false, ...recordChanges };
  return classifyRecord(record, { userAgent: PC, country: 'CZ', ...requestChanges });
}

// ---------- Otevření × návštěva ----------
const VISIT_CASES = [
  { situation: 'přímý příchod', record: {}, isVisit: true },
  { situation: 'příchod z cizího webu', record: { referrerHost: 'example.com' }, isVisit: true },
  { situation: 'přednačtená stránka, kterou člověk zobrazil', record: { navigation: 'prerender' }, isVisit: true },
  { situation: 'proklik z rozcestníku do hry', record: { page: 'pong', referrerHost: '6a2games.cz' }, isVisit: false },
  { situation: 'proklik z adresy s www', record: { page: 'pong', referrerHost: 'www.6a2games.cz' }, isVisit: false },
  { situation: 'obnovení stránky', record: { navigation: 'reload' }, isVisit: false },
  { situation: 'návrat historií s novým načtením', record: { navigation: 'back_forward', referrerHost: 'example.com' }, isVisit: false },
  { situation: 'neznámý druh navigace', record: { navigation: 'teleport' }, isVisit: false },
];
for (const { situation, record, isVisit } of VISIT_CASES) {
  test(`${situation} ${isVisit ? 'je' : 'není'} návštěva`, () => {
    assert.deepEqual(classify(record).counts, isVisit ? ['opens', 'visits'] : ['opens']);
  });
}

// ---------- Druhy záznamů ----------
const COUNT_CASES = [
  { what: 'začátek hraní', record: { type: 'play' }, column: 'plays' },
  { what: 'dohraná hra', record: { type: 'finish' }, column: 'finishes' },
  { what: 'chyba na stránce', record: { type: 'error' }, column: 'errors' },
  { what: 'nulová délka', record: { type: 'duration', seconds: 0 }, column: 'plays_under_1_min' },
  { what: 'délka těsně pod minutu', record: { type: 'duration', seconds: 59 }, column: 'plays_under_1_min' },
  { what: 'délka minuta', record: { type: 'duration', seconds: 60 }, column: 'plays_1_to_5_min' },
  { what: 'délka 5 minut', record: { type: 'duration', seconds: 300 }, column: 'plays_5_to_15_min' },
  { what: 'délka těsně pod 15 minut', record: { type: 'duration', seconds: 899 }, column: 'plays_5_to_15_min' },
  { what: 'délka 15 minut', record: { type: 'duration', seconds: 900 }, column: 'plays_over_15_min' },
];
for (const { what, record, column } of COUNT_CASES) {
  test(`${what} zvýší jen sloupec ${column}`, () => {
    assert.deepEqual(classify(record).counts, [column]);
    assert.ok(COUNT_COLUMNS.includes(column));
  });
}

test('neznámý druh a nesmyslná délka se nepočítají', () => {
  for (const type of [undefined, 'smazat', 'opens', ['open']]) assert.equal(classify({ type }), null);
  for (const seconds of [undefined, '60', -1, null, Infinity]) assert.equal(classify({ type: 'duration', seconds }), null);
});

// ---------- Skupiny ----------
const GROUP_CASES = [
  { who: 'člověk, který klikl', record: {}, group: 'active' },
  { who: 'odchod bez jediného kliknutí', record: { interacted: false }, group: 'unverified' },
  { who: 'interakce poslaná jako text', record: { interacted: 'true' }, group: 'unverified' },
  { who: 'prohlížeč ovládaný programem, i když kliká', record: { automated: true }, group: 'bot-other' },
  { who: 'vyhledávač', userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', group: 'bot-search' },
  { who: 'český vyhledávač', userAgent: 'Mozilla/5.0 (compatible; SeznamBot/4.0; +https://napoveda.seznam.cz/seznambot-intro/)', group: 'bot-search' },
  { who: 'AI robot', userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', group: 'bot-ai' },
  { who: 'AI robot, jehož jméno začíná jako vyhledávač', userAgent: 'Mozilla/5.0 (compatible; Applebot-Extended/0.1)', group: 'bot-ai' },
  { who: 'neznámý přiznaný robot', userAgent: 'NejakyBot/1.0', group: 'bot-other' },
  { who: 'prohlížeč bez okna', userAgent: PC.replace('Chrome/', 'HeadlessChrome/'), group: 'bot-other' },
  { who: 'telefon značky Cubot', userAgent: ANDROID.replace('Pixel 8', 'CUBOT NOTE 20'), group: 'active' },
];
for (const { who, record, userAgent = PC, group } of GROUP_CASES) {
  test(`${who} patří do skupiny ${group}`, () => {
    assert.equal(classify(record, { userAgent }).visitorGroup, group);
  });
}

// ---------- Zdroj ----------
const INSTAGRAM_APP = IPHONE + ' Instagram 350.0.0.0';
const SOURCE_CASES = [
  { origin: 'bez odkazující stránky', record: {}, source: 'direct' },
  { origin: 'odkaz se značkou pro instagram', record: { tag: 'ig' }, source: 'instagram' },
  { origin: 'story na Instagramu', record: { tag: 'ig-story' }, userAgent: INSTAGRAM_APP, source: 'instagram-story' },
  { origin: 'profil na Instagramu', record: { tag: 'ig-profil' }, source: 'instagram-profile' },
  { origin: 'QR kód na plakátu', record: { tag: 'plakat' }, source: 'poster' },
  { origin: 'QR kód na samolepce', record: { tag: 'samolepka' }, source: 'sticker' },
  { origin: 'značka má přednost před odkazující stránkou', record: { tag: 'ig', referrerHost: 'www.google.com' }, source: 'instagram' },
  { origin: 'neznámá značka se nebere', record: { tag: 'constructor', referrerHost: 'www.google.com' }, source: 'search' },
  { origin: 'prohlížeč uvnitř Instagramu', userAgent: INSTAGRAM_APP, source: 'instagram' },
  { origin: 'prohlížeč uvnitř Facebooku', userAgent: IPHONE + ' [FBAN/FBIOS;FBAV/480.0]', source: 'facebook' },
  { origin: 'přesměrování Instagramu', record: { referrerHost: 'l.instagram.com' }, source: 'instagram' },
  { origin: 'mobilní Facebook', record: { referrerHost: 'm.facebook.com' }, source: 'facebook' },
  { origin: 'český Google', record: { referrerHost: 'www.google.cz' }, source: 'search' },
  { origin: 'Seznam', record: { referrerHost: 'search.seznam.cz' }, source: 'search' },
  { origin: 'aplikace Google v Androidu', record: { referrerHost: 'com.google.android.googlequicksearchbox' }, source: 'search' },
  { origin: 'odkaz v Gmailu', record: { referrerHost: 'mail.google.com' }, source: 'other-site' },
  { origin: 'odkaz v e-mailu na Seznamu', record: { referrerHost: 'email.seznam.cz' }, source: 'other-site' },
  { origin: 'cizí web', record: { referrerHost: 'example.com' }, source: 'other-site' },
  { origin: 'web, který jméno Facebooku jen obsahuje', record: { referrerHost: 'notfacebook.com' }, source: 'other-site' },
  { origin: 'vlastní rozcestník', record: { referrerHost: '6a2games.cz' }, source: 'internal' },
];
for (const { origin, record, userAgent = PC, source } of SOURCE_CASES) {
  test(`zdroj: ${origin} → ${source}`, () => {
    assert.equal(classify(record, { userAgent }).source, source);
  });
}

// ---------- Zařízení, země a pevné výčty ----------
test('telefon je mobil, počítač ne', () => {
  assert.equal(classify({}, { userAgent: IPHONE }).device, 'mobile');
  assert.equal(classify({}, { userAgent: ANDROID }).device, 'mobile');
  assert.equal(classify({}, { userAgent: PC }).device, 'desktop');
});

test('iPad, který se hlásí jako Mac, je mobil; skutečný Mac počítač', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

  assert.equal(classify({ touch: true }, { userAgent: mac }).device, 'mobile');
  assert.equal(classify({ touch: false }, { userAgent: mac }).device, 'desktop');
  assert.equal(classify({ touch: true }, { userAgent: PC }).device, 'desktop'); // notebook s dotykovou obrazovkou
});

test('země mimo dvoupísmenný kód se uloží jako XX', () => {
  assert.equal(classify({}, { country: 'SK' }).country, 'SK');
  for (const country of [undefined, '', 'cz', 'CZE', "C'"]) {
    assert.equal(classify({}, { country }).country, 'XX');
  }
});

test('neznámá stránka se nepočítá', () => {
  for (const page of [undefined, '', 'cizi-stranka', 42, ['hub']]) {
    assert.equal(classify({ page }), null);
  }
});

test('podvržené hodnoty neprojdou do výsledku', () => {
  const result = classify({ referrerHost: { a: 1 }, tag: 'x'.repeat(5000), navigation: null });

  assert.deepEqual(result, {
    page: 'hub', visitorGroup: 'active', source: 'direct', country: 'CZ', device: 'desktop', counts: ['opens'],
  });
});

// ---------- Den v českém čase ----------
test('den se láme o české půlnoci v zimě i v létě', () => {
  assert.equal(toCzechDay(new Date('2027-01-14T22:59:59Z')), '2027-01-14');
  assert.equal(toCzechDay(new Date('2027-01-14T23:00:00Z')), '2027-01-15');
  assert.equal(toCzechDay(new Date('2027-07-14T21:59:59Z')), '2027-07-14');
  assert.equal(toCzechDay(new Date('2027-07-14T22:00:00Z')), '2027-07-15');
});
