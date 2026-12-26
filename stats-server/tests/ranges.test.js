import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRangeEdge, countDays, getAvailablePresets, getChartPeriods, getPresetRange, PRESETS, shiftRange } from '../tools/ranges.js';

const TODAY = '2027-03-31'; // středa, tři dny po přechodu na letní čas
const LIMITS = { today: TODAY, firstDay: '2026-11-20' };

// ---------- Nabídka ----------
const PRESET_CASES = [
  ['today', '2027-03-31', '2027-03-31'],
  ['yesterday', '2027-03-30', '2027-03-30'],
  ['last-7', '2027-03-25', '2027-03-31'],
  ['last-30', '2027-03-02', '2027-03-31'],
  ['last-90', '2027-01-01', '2027-03-31'],
  ['this-week', '2027-03-29', '2027-03-31'],
  ['last-week', '2027-03-22', '2027-03-28'],
  ['this-month', '2027-03-01', '2027-03-31'],
  ['last-month', '2027-02-01', '2027-02-28'],
  ['this-year', '2027-01-01', '2027-03-31'],
  ['last-year', '2026-11-20', '2026-12-31'],
  ['all', '2026-11-20', '2027-03-31'],
];
for (const [preset, from, to] of PRESET_CASES) {
  test(`${preset} je ${from} až ${to}`, () => {
    assert.deepEqual(getPresetRange(preset, LIMITS), { from, to });
  });
}

test('v neděli patří do tohoto týdne pondělí před ní, ne po ní', () => {
  assert.deepEqual(getPresetRange('this-week', { ...LIMITS, today: '2027-03-28' }), { from: '2027-03-22', to: '2027-03-28' });
});

test('období z nabídky nezačíná dřív než měření', () => {
  assert.deepEqual(getPresetRange('last-30', { today: TODAY, firstDay: '2027-03-20' }), { from: '2027-03-20', to: TODAY });
});

test('nabídka vynechá období, ve kterých se ještě neměřilo', () => {
  const ids = getAvailablePresets({ today: TODAY, firstDay: '2027-03-29' }).map(({ id }) => id);

  assert.deepEqual(ids, ['today', 'yesterday', 'last-7', 'last-30', 'last-90', 'this-week', 'this-month', 'this-year', 'all']);
  assert.equal(getAvailablePresets(LIMITS).length, PRESETS.length);
});

// ---------- Vlastní období ----------
test('změna jednoho data druhé nechá, jen při překřížení ho posune na stejný den', () => {
  const range = { from: '2027-01-05', to: '2027-02-10' };

  assert.deepEqual(changeRangeEdge(range, 'from', '2027-02-01'), { from: '2027-02-01', to: '2027-02-10' });
  assert.deepEqual(changeRangeEdge(range, 'from', '2027-03-01'), { from: '2027-03-01', to: '2027-03-01' });
  assert.deepEqual(changeRangeEdge(range, 'to', '2027-01-01'), { from: '2027-01-01', to: '2027-01-01' });
});

test('počet dní zahrnuje první i poslední den', () => {
  assert.equal(countDays({ from: '2027-03-27', to: '2027-03-29' }), 3);
  assert.equal(countDays({ from: TODAY, to: TODAY }), 1);
});

// ---------- Posun šipkami ----------
const SHIFT_CASES = [
  { what: 'jeden den o den', range: ['2027-03-10', '2027-03-10'], back: ['2027-03-09', '2027-03-09'], forward: ['2027-03-11', '2027-03-11'] },
  { what: 'vlastní období o svou délku', range: ['2027-02-03', '2027-02-12'], back: ['2027-01-24', '2027-02-02'], forward: ['2027-02-13', '2027-02-22'] },
  { what: 'celý týden o týden', range: ['2027-03-15', '2027-03-21'], back: ['2027-03-08', '2027-03-14'], forward: ['2027-03-22', '2027-03-28'] },
  { what: 'celý měsíc o měsíc, i když je jinak dlouhý', range: ['2027-02-01', '2027-02-28'], back: ['2027-01-01', '2027-01-31'], forward: ['2027-03-01', '2027-03-31'] },
  { what: 'celý rok o rok', range: ['2025-01-01', '2025-12-31'], back: ['2024-01-01', '2024-12-31'], forward: ['2026-01-01', '2026-12-31'] },
];
const SHIFT_LIMITS = { today: TODAY, firstDay: '2023-05-10' };
for (const { what, range: [from, to], back, forward } of SHIFT_CASES) {
  test(`šipka posune ${what}`, () => {
    assert.deepEqual(shiftRange({ from, to }, -1, SHIFT_LIMITS), { from: back[0], to: back[1] });
    assert.deepEqual(shiftRange({ from, to }, 1, SHIFT_LIMITS), { from: forward[0], to: forward[1] });
  });
}

test('z rozběhnutého měsíce, týdne a roku vede šipka zpět do celého předchozího', () => {
  const today = '2027-03-17'; // středa
  const limits = { today, firstDay: '2025-06-01' };
  assert.deepEqual(shiftRange({ from: '2027-03-01', to: today }, -1, limits), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(shiftRange({ from: '2027-03-15', to: today }, -1, limits), { from: '2027-03-08', to: '2027-03-14' });
  assert.deepEqual(shiftRange({ from: '2027-01-01', to: today }, -1, limits), { from: '2026-01-01', to: '2026-12-31' });
});

test('jediný den se posouvá po dnech, i když je zároveň celým změřeným týdnem', () => {
  const limits = { today: '2027-03-17', firstDay: '2027-03-07' }; // začalo se měřit v neděli
  assert.deepEqual(shiftRange({ from: '2027-03-07', to: '2027-03-07' }, 1, limits), { from: '2027-03-08', to: '2027-03-08' });
});

// První den týdne, měsíce a začátek roku: z dat samotných jednotka poznat nejde.
const SHORT_PERIOD_CASES = [
  { preset: 'this-year', today: '2027-01-20', back: { from: '2026-01-01', to: '2026-12-31' } },
  { preset: 'this-month', today: '2027-04-01', back: { from: '2027-03-01', to: '2027-03-31' } },
  { preset: 'this-week', today: '2027-03-29', back: { from: '2027-03-22', to: '2027-03-28' } },
];
for (const { preset, today, back } of SHORT_PERIOD_CASES) {
  test(`šipka zpět drží jednotku z nabídky: ${preset} dne ${today}`, () => {
    const limits = { today, firstDay: '2025-06-01' };
    const { unit } = PRESETS.find(({ id }) => id === preset);

    assert.deepEqual(shiftRange(getPresetRange(preset, limits), -1, limits, unit), back);
  });
}

test('šipky nevedou mimo dobu měření: krajní období se zkrátí, další už není', () => {
  const limits = { today: '2027-03-17', firstDay: '2027-01-20' };
  const january = { from: '2027-01-20', to: '2027-01-31' };
  const february = { from: '2027-02-01', to: '2027-02-28' };
  const march = { from: '2027-03-01', to: '2027-03-17' };

  assert.deepEqual(shiftRange(february, 1, limits), march);
  assert.equal(shiftRange(march, 1, limits), null);
  assert.deepEqual(shiftRange(february, -1, limits), january);
  assert.equal(shiftRange(january, -1, limits), null);
  assert.deepEqual(shiftRange(january, 1, limits), february);
});

// ---------- Sloupce grafu ----------
test('do 92 dnů je sloupec den, do roku týden, pak měsíc', () => {
  assert.equal(getChartPeriods({ from: '2027-01-01', to: '2027-04-02' }).unit, 'day');
  assert.equal(getChartPeriods({ from: '2027-01-01', to: '2027-04-03' }).unit, 'week');
  assert.equal(getChartPeriods({ from: '2026-01-01', to: '2027-01-01' }).unit, 'week');
  assert.equal(getChartPeriods({ from: '2026-01-01', to: '2027-01-02' }).unit, 'month');
});

test('dny přes přechod na letní čas jdou po sobě bez mezery a opakování', () => {
  const { periods } = getChartPeriods({ from: '2027-03-27', to: '2027-03-30' });

  assert.deepEqual(periods.map(({ from }) => from), ['2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30']);
});

test('krajní týdny a měsíce se oříznou na vybrané období', () => {
  const weeks = getChartPeriods({ from: '2027-01-06', to: '2027-04-20' }).periods;
  const months = getChartPeriods({ from: '2025-11-20', to: '2027-01-05' }).periods;

  assert.deepEqual([weeks[0], weeks[1], weeks.at(-1)],
    [{ from: '2027-01-06', to: '2027-01-10' }, { from: '2027-01-11', to: '2027-01-17' }, { from: '2027-04-19', to: '2027-04-20' }]);
  assert.deepEqual([months[0], months.at(-1)], [{ from: '2025-11-20', to: '2025-11-30' }, { from: '2027-01-01', to: '2027-01-05' }]);
});
