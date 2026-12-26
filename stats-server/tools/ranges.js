// Období v přehledu: nabídka, vlastní datum od–do, posun šipkami a sloupce grafu.
// Den je text RRRR-MM-DD; počítá se v UTC, aby nevadil přechod na letní čas.
// Běží i v prohlížeči (vkládá ho report-page.js), proto nesmí používat nic z Node.

/** @typedef {{ from: string, to: string }} DayRange včetně obou krajních dnů */
/** @typedef {'day' | 'week' | 'month' | 'year'} CalendarUnit */

const DAY_MS = 24 * 60 * 60 * 1000;
// Do kolika dní má graf sloupec pro každý den a pro každý týden; víc sloupců by bylo tenčích než čára.
const MAX_DAYS_IN_DAILY_CHART = 92;
const MAX_DAYS_IN_WEEKLY_CHART = 366;

/**
 * Volby nabídky v pořadí, v jakém se ukazují; unit = o co je posouvají šipky (bez něj o délku období).
 * @type {{ id: string, name: string, unit?: CalendarUnit }[]}
 */
export const PRESETS = [
  { id: 'today', name: 'Dnes' },
  { id: 'yesterday', name: 'Včera' },
  { id: 'last-7', name: 'Posledních 7 dní' },
  { id: 'last-30', name: 'Posledních 30 dní' },
  { id: 'last-90', name: 'Posledních 90 dní' },
  { id: 'this-week', name: 'Tento týden', unit: 'week' },
  { id: 'last-week', name: 'Minulý týden', unit: 'week' },
  { id: 'this-month', name: 'Tento měsíc', unit: 'month' },
  { id: 'last-month', name: 'Minulý měsíc', unit: 'month' },
  { id: 'this-year', name: 'Letos', unit: 'year' },
  { id: 'last-year', name: 'Loni', unit: 'year' },
  { id: 'all', name: 'Celá doba měření' },
];

// ---------- Počítání se dny ----------
/** @param {string} day */
const toDate = day => new Date(`${day}T00:00:00Z`);
/** @param {Date} date */
const toDay = date => date.toISOString().slice(0, 10);

/** @param {string} day @param {number} count */
function addDays(day, count) {
  return toDay(new Date(toDate(day).getTime() + count * DAY_MS));
}

/** @param {DayRange} range */
export function countDays({ from, to }) {
  return (toDate(to).getTime() - toDate(from).getTime()) / DAY_MS + 1;
}

/** Celý týden (od pondělí), měsíc nebo rok, do kterého den patří. @param {string} day @param {CalendarUnit} unit @returns {DayRange} */
function getCalendarPeriod(day, unit) {
  const date = toDate(day);
  const year = date.getUTCFullYear();
  if (unit === 'day') return { from: day, to: day };
  if (unit === 'week') {
    const monday = addDays(day, -((date.getUTCDay() + 6) % 7));
    return { from: monday, to: addDays(monday, 6) };
  }
  if (unit === 'month') {
    const month = date.getUTCMonth();
    return { from: toDay(new Date(Date.UTC(year, month, 1))), to: toDay(new Date(Date.UTC(year, month + 1, 0))) };
  }
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

// ---------- Výběr období ----------
/** @typedef {{ firstDay: string, today: string }} Limits první den měření a dnešek; mimo ně žádná čísla nejsou */

/** Ořízne období na dobu měření; leží-li celé mimo ni, vyjde od > do. @param {DayRange} range @param {Limits} limits @returns {DayRange} */
function clipRange({ from, to }, { firstDay, today }) {
  return { from: from > firstDay ? from : firstDay, to: to < today ? to : today };
}

/** @param {string} id @param {Limits} limits @returns {DayRange} */
export function getPresetRange(id, limits) {
  const { today } = limits;
  /** @param {CalendarUnit} unit */
  const current = unit => getCalendarPeriod(today, unit);
  /** @param {CalendarUnit} unit */
  const previous = unit => getCalendarPeriod(addDays(current(unit).from, -1), unit);
  /** @param {number} count */
  const last = count => ({ from: addDays(today, 1 - count), to: today });

  /** @type {Record<string, () => DayRange>} */
  const ranges = {
    'today': () => current('day'),
    'yesterday': () => previous('day'),
    'last-7': () => last(7),
    'last-30': () => last(30),
    'last-90': () => last(90),
    'this-week': () => current('week'),
    'last-week': () => previous('week'),
    'this-month': () => current('month'),
    'last-month': () => previous('month'),
    'this-year': () => current('year'),
    'last-year': () => previous('year'),
    'all': () => ({ from: limits.firstDay, to: today }),
  };
  return clipRange(ranges[id](), limits);
}

/** Volby, ve kterých se aspoň jeden den měřilo. @param {Limits} limits */
export function getAvailablePresets(limits) {
  return PRESETS.filter(({ id }) => {
    const { from, to } = getPresetRange(id, limits);
    return from <= to;
  });
}

/** Změní jeden kraj období; kdyby se kraje překřížily, druhý se přizpůsobí. @param {DayRange} range @param {'from' | 'to'} edge @param {string} day @returns {DayRange} */
export function changeRangeEdge(range, edge, day) {
  const changed = { ...range, [edge]: day };
  return changed.from <= changed.to ? changed : { from: day, to: day };
}

/**
 * Týden, měsíc nebo rok, který vlastní období přesně zabírá (i oříznutý dobou měření).
 * @param {DayRange} range @param {Limits} limits @returns {CalendarUnit | undefined}
 */
function findCalendarUnit({ from, to }, limits) {
  if (from === to) return undefined;
  /** @type {CalendarUnit[]} */
  const units = ['week', 'month', 'year'];
  return units.find(unit => {
    const period = clipRange(getCalendarPeriod(from, unit), limits);
    return period.from === from && period.to === to;
  });
}

/**
 * Předchozí (-1) nebo následující (1) období. S jednotkou se posouvá podle kalendáře,
 * bez ní o svou délku. Null = tam se neměřilo.
 * @param {DayRange} range @param {-1 | 1} direction @param {Limits} limits
 * @param {CalendarUnit} [unit] jednotka zvolená v nabídce; u vlastních dat se pozná z období
 * @returns {DayRange | null}
 */
export function shiftRange(range, direction, limits, unit = findCalendarUnit(range, limits)) {
  let shifted;
  if (unit) {
    const period = getCalendarPeriod(range.from, unit);
    shifted = getCalendarPeriod(direction < 0 ? addDays(period.from, -1) : addDays(period.to, 1), unit);
  } else {
    const offset = direction * countDays(range);
    shifted = { from: addDays(range.from, offset), to: addDays(range.to, offset) };
  }
  const clipped = clipRange(shifted, limits);
  return clipped.from <= clipped.to ? clipped : null;
}

// ---------- Sloupce grafu ----------
/** Rozdělí období na dny, týdny, nebo měsíce podle délky. @param {DayRange} range */
export function getChartPeriods(range) {
  const dayCount = countDays(range);
  /** @type {CalendarUnit} */
  const unit = dayCount <= MAX_DAYS_IN_DAILY_CHART ? 'day' : dayCount <= MAX_DAYS_IN_WEEKLY_CHART ? 'week' : 'month';
  /** @type {DayRange[]} */
  const periods = [];
  for (let from = range.from; from <= range.to; from = addDays(periods[periods.length - 1].to, 1)) {
    const { to } = getCalendarPeriod(from, unit);
    periods.push({ from, to: to < range.to ? to : range.to });
  }
  return { unit, periods };
}
