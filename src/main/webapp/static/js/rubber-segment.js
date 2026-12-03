/* Rubber Segment. Concept adapted from React Bits Rubber Segment:
 * https://www.reactbits.dev/micro/rubber-segment
 * The admin table renders one of these per user row. The pill rests where the
 * server says the role is; tapping the other option plays the rubber travel as a
 * preview and relaxes back when the row has not been re-rendered. */
(() => {
  'use strict';
  if (window.meTubeRubberSegment) return;

  const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const TRAVEL_MS = 520, SQUASH = 3, RELAX_MS = 900;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const itemsOf = root => [...root.querySelectorAll('.rubber-segment__item')];

  // Measured inside the root's own padding, which is exactly where the stylesheet
  // parks the pill, so the preview ends where the resting state already is.
  function boxOf(root, item) {
    const box = item.getBoundingClientRect();
    const rect = root.getBoundingClientRect();
    return { l: box.left - rect.left, r: box.right - rect.left };
  }

  function apply(pill, box) {
    pill.style.left = `${box.l}px`;
    pill.style.width = `${Math.max(0, box.r - box.l)}px`;
  }

  function light(root, index) {
    itemsOf(root).forEach((item, position) => {
      if (position === index) item.dataset.lit = 'true';
      else delete item.dataset.lit;
    });
  }

  function travel(root, pill, from, to) {
    const a = boxOf(root, itemsOf(root)[from]);
    const b = boxOf(root, itemsOf(root)[to]);
    if (!a || !b) return;
    if (reduced()) { apply(pill, b); return; }
    const dir = Math.sign((b.l + b.r) / 2 - (a.l + a.r) / 2) || 1;
    // The trailing edge lags, so the pill stretches over the gap first, then
    // overshoots by SQUASH at the far edge and settles back.
    const leadL = Math.min(a.l, b.l);
    const leadR = Math.max(a.r, b.r);
    pill.animate([
      { left: `${a.l}px`, width: `${a.r - a.l}px` },
      { left: `${leadL}px`, width: `${leadR - leadL}px`, offset: .4 },
      { left: `${b.l - (dir > 0 ? SQUASH : 0)}px`, width: `${b.r - b.l + SQUASH}px`, offset: .82 },
      { left: `${b.l}px`, width: `${b.r - b.l}px` }
    ], { duration: TRAVEL_MS, easing: EASE, fill: 'forwards' });
    apply(pill, b);
  }

  function relax(root, pill, truth) {
    if (!root.isConnected || root.dataset.active !== String(truth)) return;
    pill.getAnimations().forEach(animation => animation.cancel());
    pill.style.left = '';
    pill.style.width = '';
    delete root.dataset.peek;
    light(root, truth);
  }

  function select(root, index) {
    const pill = root.querySelector('.rubber-segment__pill');
    const truth = Number(root.dataset.active || 0);
    if (!pill || index === truth) return;
    travel(root, pill, truth, index);
    root.dataset.peek = String(index);
    light(root, index);
    setTimeout(() => relax(root, pill, truth), RELAX_MS);
  }

  document.addEventListener('click', event => {
    const item = event.target.closest?.('.rubber-segment__item[data-action]');
    if (!item) return;
    const root = item.closest('.rubber-segment');
    if (!root || root.getAttribute('aria-disabled') === 'true') return;
    select(root, itemsOf(root).indexOf(item));
  });

  document.addEventListener('keydown', event => {
    const root = event.target.closest?.('[data-rubber-segment]');
    if (!root) return;
    const items = itemsOf(root);
    const at = items.indexOf(document.activeElement);
    if (at < 0) return;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(items.length - 1, at + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, at - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next === null || next === at) return;
    event.preventDefault();
    items[next].focus({ preventScroll: true });
    if (next !== Number(root.dataset.active || 0) && items[next].dataset.action) items[next].click();
  });

  window.meTubeRubberSegment = { select };
})();
