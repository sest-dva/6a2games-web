// Ovládání stránky přehledu: přepínač období a bublina s hodnotami u sloupců grafu.
// Vkládá ho report-page.js přímo do stránky.
(function () {
  'use strict';
  const TOOLTIP_OFFSET = 14;
  const tooltip = document.getElementById('tooltip');

  document.querySelectorAll('[data-show-range]').forEach(function (button) {
    button.addEventListener('click', function () {
      document.querySelectorAll('[data-show-range]').forEach(function (other) {
        other.setAttribute('aria-pressed', String(other === button));
      });
      document.querySelectorAll('[data-range]').forEach(function (range) {
        range.hidden = range.dataset.range !== button.dataset.showRange;
      });
    });
  });

  function showTooltip(text, x, y) {
    tooltip.textContent = text;
    tooltip.hidden = false;
    const maxLeft = window.innerWidth - tooltip.offsetWidth - TOOLTIP_OFFSET;
    tooltip.style.left = Math.min(x + TOOLTIP_OFFSET, maxLeft) + 'px';
    tooltip.style.top = Math.max(0, y - tooltip.offsetHeight - TOOLTIP_OFFSET) + 'px';
  }
  function hideTooltip() { tooltip.hidden = true; }

  document.querySelectorAll('[data-tip]').forEach(function (mark) {
    mark.addEventListener('pointermove', function (e) { showTooltip(mark.dataset.tip, e.clientX, e.clientY); });
    mark.addEventListener('pointerleave', hideTooltip);
    mark.addEventListener('focus', function () {
      const box = mark.getBoundingClientRect();
      showTooltip(mark.dataset.tip, box.left, box.top + TOOLTIP_OFFSET);
    });
    mark.addEventListener('blur', hideTooltip);
  });
})();
