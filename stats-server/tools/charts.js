// Grafy přehledu jako hotové HTML a SVG. Barvy a vzhled jsou v page/style.css, bublinu
// s hodnotami ukazuje page/client.js podle atributu data-tip.
// Běží i v prohlížeči (vkládá ho report-page.js), proto nesmí používat nic z Node.

const COLUMN_CHART = { width: 960, height: 260, left: 44, right: 8, top: 12, bottom: 28 };
const MAX_COLUMN_WIDTH = 24;
const SEGMENT_GAP = 2;
const CORNER_RADIUS = 4;
const MAX_AXIS_LABELS = 10;

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] || char);
}

/** @param {number} value */
export const formatCount = value => value.toLocaleString('cs-CZ');

/** Nejbližší vyšší hodnota, která se dá rozdělit na čtyři celé dílky osy. @param {number} max */
export function getAxisMax(max) {
  const step = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(step, 1)));
  const niceStep = [1, 2, 5, 10].map(factor => factor * magnitude).find(candidate => candidate >= step);
  return (niceStep || magnitude) * 4;
}

// Sloupec se zaobleným horním koncem; u základny a mezi díly zůstává rovný.
/** @param {number} x @param {number} top @param {number} width @param {number} height */
function roundedTopPath(x, top, width, height) {
  const r = Math.min(CORNER_RADIUS, width / 2, height);
  return `M${x},${top + height}v${r - height}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${height - r}z`;
}

/** Vodorovné čáry s hodnotami osy. @param {number} axisMax */
function renderGrid(axisMax) {
  const { width, height, left, right, top, bottom } = COLUMN_CHART;
  const plotHeight = height - top - bottom;
  return [0, 1, 2, 3, 4].map(part => {
    const y = top + plotHeight - part / 4 * plotHeight;
    return `<line class="${part ? 'grid' : 'baseline'}" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}"/>` +
      `<text class="tick" x="${left - 8}" y="${y + 4}" text-anchor="end">${formatCount(axisMax * part / 4)}</text>`;
  }).join('');
}

/**
 * Díly jednoho sloupce odspodu nahoru, oddělené mezerou; zaoblený je jen nejvyšší.
 * @param {number[]} values @param {{ className: string }[]} series
 * @param {{ x: number, width: number, baseline: number, unitHeight: number }} bar
 */
function renderSegments(values, series, { x, width, baseline, unitHeight }) {
  const topSeriesIndex = values.findLastIndex(value => value > 0);
  return values.map((value, seriesIndex) => {
    if (!value) return '';
    const isTop = seriesIndex === topSeriesIndex;
    const valuesBelow = values.slice(0, seriesIndex).reduce((sum, below) => sum + below, 0);
    const bottom = baseline - valuesBelow * unitHeight;
    const height = Math.max(1, value * unitHeight - (isTop ? 0 : SEGMENT_GAP));
    const path = isTop
      ? roundedTopPath(x, bottom - height, width, height)
      : `M${x},${bottom - height}h${width}v${height}h${-width}z`;
    return `<path class="${series[seriesIndex].className}" d="${path}"/>`;
  }).join('');
}

/**
 * Skládané sloupce v čase.
 * @param {{ label: string, axisLabel: string, values: number[] }[]} columns
 * @param {{ name: string, className: string }[]} series odspodu nahoru
 * @param {string} title popis grafu pro čtečku
 */
export function renderColumnChart(columns, series, title) {
  const { width, height, left, right, top, bottom } = COLUMN_CHART;
  const plotHeight = height - top - bottom;
  const axisMax = getAxisMax(Math.max(...columns.map(({ values }) => values.reduce((sum, value) => sum + value, 0))));
  const slotWidth = (width - left - right) / columns.length;
  const barWidth = Math.min(MAX_COLUMN_WIDTH, slotWidth * 0.7);
  const labelEvery = Math.ceil(columns.length / MAX_AXIS_LABELS);

  const bars = columns.map(({ label, axisLabel, values }, i) => {
    const center = left + slotWidth * (i + 0.5);
    const segments = renderSegments(values, series, {
      x: center - barWidth / 2, width: barWidth, baseline: top + plotHeight, unitHeight: plotHeight / axisMax,
    });
    const tip = [label, ...series.map(({ name }, seriesIndex) => `${formatCount(values[seriesIndex])} ${name}`)].join('\n');
    const tick = i % labelEvery === 0
      ? `<text class="tick" x="${center}" y="${height - 8}" text-anchor="middle">${escapeHtml(axisLabel)}</text>` : '';
    return `<g class="column" tabindex="0" data-tip="${escapeHtml(tip)}">` +
      `<rect class="hit" x="${center - slotWidth / 2}" y="${top}" width="${slotWidth}" height="${plotHeight}"/>${segments}</g>${tick}`;
  }).join('');

  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)}">${renderGrid(axisMax)}${bars}</svg>`;
}

/** @param {{ name: string, className: string }[]} series */
export function renderLegend(series) {
  return `<ul class="legend">${series.map(({ name, className }) =>
    `<li><span class="swatch ${className}"></span>${escapeHtml(name)}</li>`).join('')}</ul>`;
}

/** Vodorovné pruhy s hodnotou na konci. @param {{ name: string, count: number }[]} bars */
export function renderBars(bars) {
  const max = Math.max(1, ...bars.map(({ count }) => count));
  return `<ul class="bars">${bars.map(({ name, count }) =>
    `<li><span class="name">${escapeHtml(name)}</span>` +
    `<span class="track"><span class="bar" style="width:${(count / max * 100).toFixed(1)}%"></span>` +
    `<span class="value">${formatCount(count)}</span></span></li>`).join('')}</ul>`;
}

/** @param {string[]} header @param {(string | number)[][]} rows */
export function renderTable(header, rows) {
  /** @param {string | number} cell */
  const toCell = cell => typeof cell === 'number'
    ? `<td class="number">${formatCount(cell)}</td>` : `<td>${escapeHtml(cell)}</td>`;
  return `<table><thead><tr>${header.map(name => `<th>${escapeHtml(name)}</th>`).join('')}</tr></thead>` +
    `<tbody>${rows.map(row => `<tr>${row.map(toCell).join('')}</tr>`).join('')}</tbody></table>`;
}
