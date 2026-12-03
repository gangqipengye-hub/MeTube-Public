/* Squish Switch. Concept adapted from React Bits Squish Switch:
 * https://www.reactbits.dev/micro/squish-switch
 * Used for the account on/off control in the admin user table. The thumb is a
 * preview only: the real state still comes from the row the server rendered, so
 * the switch springs back if the update was cancelled or rejected. */
(() => {
  'use strict';
  if (window.meTubeSquishSwitch) return;

  const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const FLIP_MS = 460, RELAX_MS = 900;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function distance(el) {
    const track = el.querySelector('.squish-switch__track');
    const thumb = el.querySelector('.squish-switch__thumb');
    if (!track || !thumb) return 0;
    return Math.max(0, track.getBoundingClientRect().width - thumb.getBoundingClientRect().width -
      (parseFloat(getComputedStyle(el).getPropertyValue('--ss-inset')) || 3) * 2);
  }

  function animate(el, thumb, from, to) {
    const span = distance(el);
    if (!span || reduced()) return;
    const start = from ? span : 0;
    const end = to ? span : 0;
    const dir = Math.sign(end - start) || 1;
    thumb.style.transformOrigin = dir > 0 ? 'left center' : 'right center';
    // The thumb stretches while it travels and squashes against the wall it hits.
    thumb.animate([
      { transform: `translate3d(${start}px, 0, 0) scale(1, 1)` },
      { transform: `translate3d(${start + (end - start) * .55}px, 0, 0) scaleX(1.16) scaleY(.9)`, offset: .45 },
      { transform: `translate3d(${end}px, 0, 0) scaleX(.82) scaleY(1.14)`, offset: .8 },
      { transform: `translate3d(${end}px, 0, 0) scale(1, 1)` }
    ], { duration: FLIP_MS, easing: EASE, fill: 'forwards' });
  }

  function peek(el, next) {
    const thumb = el.querySelector('.squish-switch__thumb');
    if (!thumb) return;
    const truth = el.hasAttribute('data-on');
    animate(el, thumb, truth, next);
    el.dataset.peek = next ? 'on' : 'off';
    setTimeout(() => {
      if (!el.isConnected || el.hasAttribute('data-on') === next) return;
      thumb.getAnimations().forEach(animation => animation.cancel());
      delete el.dataset.peek;
      animate(el, thumb, next, truth);
    }, RELAX_MS);
  }

  document.addEventListener('click', event => {
    const el = event.target.closest?.('[data-squish-switch][data-action]');
    if (!el || el.getAttribute('aria-disabled') === 'true') return;
    peek(el, !el.hasAttribute('data-on'));
  });

  window.meTubeSquishSwitch = { peek };
})();
