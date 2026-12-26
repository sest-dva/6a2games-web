// Řádek databáze pro testy přehledu: test vyplní jen to, na čem mu záleží.
import { COUNT_COLUMNS } from '../src/classify.js';

const ZERO_COUNTS = Object.fromEntries(COUNT_COLUMNS.map(column => [column, 0]));

export function createCountRow(values) {
  return {
    day: '2027-03-30', page: 'pong', visitor_group: 'active', source: 'direct', country: 'CZ', device: 'desktop',
    last_at: 1000, ...ZERO_COUNTS, ...values,
  };
}
