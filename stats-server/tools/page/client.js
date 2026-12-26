// Ovládání stránky přehledu: výběr období a bublina s hodnotami u sloupců grafu.
// Běží jen v prohlížeči; do stránky ho i s moduly, které používá, vkládá report-page.js.
import { formatDay, formatDayCount, renderRange } from '../range-view.js';
import { changeRangeEdge, getAvailablePresets, getPresetRange, PRESETS, shiftRange } from '../ranges.js';
import { getFirstDay } from '../summarize.js';

const DEFAULT_PRESET = 'last-30';
const CUSTOM_PRESET = 'custom';
const TOOLTIP_OFFSET = 14;

const { today, rows } = JSON.parse(document.getElementById('report-data').textContent);
const limits = { today, firstDay: getFirstDay(rows, today) };

// ---------- Výběr období ----------
const presetSelect = document.getElementById('range-preset');
const edgeInputs = { from: document.getElementById('range-from'), to: document.getElementById('range-to') };
const shiftButtons = [
  { button: document.getElementById('range-back'), direction: -1 },
  { button: document.getElementById('range-forward'), direction: 1 },
];
let shownRange;
let shiftUnit; // o co posouvají šipky; po posunu zůstává, po vlastním datu se pozná z období

function showRange(range, preset, unit) {
  shownRange = range;
  shiftUnit = unit;
  presetSelect.value = preset;
  edgeInputs.from.value = range.from;
  edgeInputs.to.value = range.to;
  for (const { button, direction } of shiftButtons) button.disabled = !shiftRange(range, direction, limits, unit);
  document.getElementById('range-note').textContent = `${formatDayCount(range)} · měří se od ${formatDay(limits.firstDay)}`;
  document.getElementById('range-content').innerHTML = renderRange(rows, range);
  hideTooltip();
}

function showPreset(id) {
  showRange(getPresetRange(id, limits), id, PRESETS.find(preset => preset.id === id).unit);
}

function setUpRangeControls() {
  for (const { id, name } of getAvailablePresets(limits)) presetSelect.add(new Option(name, id));
  presetSelect.add(new Option('Vlastní období', CUSTOM_PRESET));
  presetSelect.addEventListener('change', () => {
    // Vlastní období začíná tím, co je zrovna vidět; mění se daty vedle.
    if (presetSelect.value !== CUSTOM_PRESET) showPreset(presetSelect.value);
  });
  for (const [edge, input] of Object.entries(edgeInputs)) {
    input.min = limits.firstDay;
    input.max = limits.today;
    input.addEventListener('change', () => {
      // Při psaní roku přijde nejdřív třeba rok 2; počká se na celé datum v mezích.
      if (input.validity.valid) showRange(changeRangeEdge(shownRange, edge, input.value), CUSTOM_PRESET);
    });
  }
  for (const { button, direction } of shiftButtons) {
    button.addEventListener('click', () => {
      showRange(shiftRange(shownRange, direction, limits, shiftUnit), CUSTOM_PRESET, shiftUnit);
    });
  }
}

// ---------- Bublina s hodnotami ----------
const tooltip = document.getElementById('tooltip');

function showTooltip(text, x, y) {
  tooltip.textContent = text;
  tooltip.hidden = false;
  const maxLeft = window.innerWidth - tooltip.offsetWidth - TOOLTIP_OFFSET;
  tooltip.style.left = `${Math.min(x + TOOLTIP_OFFSET, maxLeft)}px`;
  tooltip.style.top = `${Math.max(0, y - tooltip.offsetHeight - TOOLTIP_OFFSET)}px`;
}
function hideTooltip() { tooltip.hidden = true; }

// Sloupce se při změně období vykreslují znovu, proto se poslouchá na celé stránce.
function setUpTooltip() {
  document.addEventListener('pointermove', e => {
    const mark = e.target.closest('[data-tip]');
    if (mark) showTooltip(mark.dataset.tip, e.clientX, e.clientY);
    else hideTooltip();
  });
  document.addEventListener('focusin', e => {
    const mark = e.target.closest('[data-tip]');
    if (!mark) return;
    const box = mark.getBoundingClientRect();
    showTooltip(mark.dataset.tip, box.left, box.top + TOOLTIP_OFFSET);
  });
  document.addEventListener('focusout', hideTooltip);
}

setUpRangeControls();
setUpTooltip();
showPreset(DEFAULT_PRESET);
