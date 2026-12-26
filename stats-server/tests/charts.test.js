import assert from 'node:assert/strict';
import test from 'node:test';
import { getAxisMax, renderBars, renderColumnChart } from '../tools/charts.js';

const SERIES = [{ name: 'lidé', className: 'series-1' }, { name: 'roboti', className: 'series-2' }];

/**
 * Horní a dolní okraj dílu sloupce z jeho tvaru. Zaoblený díl začíná cestu dole
 * (M x,dolní v nahoru q roh…), rovný nahoře (M x,horní h šířka v dolů…).
 */
function getSegmentRange(svg, className) {
  const path = svg.match(new RegExp(`class="${className}" d="([^"]+)"`))[1];
  const [, startY] = path.match(/^M[\d.]+,([\d.]+)/).map(Number);
  const isRounded = path.includes('q');
  const verticals = [...path.matchAll(/v(-?[\d.]+)/g)].map(([, length]) => Number(length));
  const corner = isRounded ? Number(path.match(/q0,(-[\d.]+)/)[1]) : 0;
  return isRounded ? { top: startY + verticals[0] + corner, bottom: startY } : { top: startY, bottom: startY + verticals[0] };
}

test('osa se vejde nad nejvyšší hodnotu a dělí se na celé dílky', () => {
  assert.deepEqual([0, 1, 4, 5, 41, 200, 201].map(getAxisMax), [4, 4, 4, 8, 80, 200, 400]);
});

test('díly sloupce stojí na sobě a jejich výška odpovídá hodnotám', () => {
  const svg = renderColumnChart([{ label: '1. 1. 2027', axisLabel: '1. 1.', values: [30, 10] }], SERIES, 'graf');

  const people = getSegmentRange(svg, 'series-1');
  const bots = getSegmentRange(svg, 'series-2');
  const baseline = Number(svg.match(/class="baseline"[^>]* y1="([\d.]+)"/)[1]);
  const gap = people.top - bots.bottom;
  assert.equal(people.bottom, baseline);
  assert.equal(gap, 2);
  assert.ok(Math.abs((people.bottom - bots.bottom) / (bots.bottom - bots.top) - 3) < 0.001);
});

test('sloupec nese popis se všemi hodnotami pro bublinu', () => {
  const svg = renderColumnChart([{ label: '1. 1. 2027', axisLabel: '1. 1.', values: [30, 0] }], SERIES, 'graf');

  assert.ok(svg.includes('data-tip="1. 1. 2027\n30 lidé\n0 roboti"'));
  assert.equal(svg.includes('class="series-2"'), false);
});

test('nejdelší pruh je přes celou šířku, ostatní v poměru k němu', () => {
  const html = renderBars([{ name: 'a', count: 8 }, { name: 'b', count: 2 }]);

  assert.deepEqual([...html.matchAll(/width:([\d.]+)%/g)].map(([, width]) => Number(width)), [100, 25]);
});
