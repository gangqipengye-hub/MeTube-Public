/* Spotlight Card — a pointer-following pool of light on the real profile
 * statistic links.
 *
 * Concept adapted from React Bits Spotlight Card:
 * https://reactbits.dev/components/spotlight-card
 * Clean-room implementation; no React Bits source is copied. The anchor is
 * decorated in place, so its href, count and focus behaviour stay untouched.
 */
(function (global) {
  'use strict';

  const instances = new WeakMap();
  const bound = new WeakSet();
  const GLOW = 'spotlight-card__glow';

  function ensureGlow(card) {
    const direct = Array.from(card.children).some(child => child.classList.contains(GLOW));
    if (direct) return;
    const glow = card.ownerDocument.createElement('span');
    glow.className = GLOW;
    glow.setAttribute('aria-hidden', 'true');
    card.insertBefore(glow, card.firstChild);
  }

  function setPoint(card, x, y) {
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--sp-x', `${rect.width ? (((x - rect.left) / rect.width) * 100).toFixed(2) : 50}%`);
    card.style.setProperty('--sp-y', `${rect.height ? (((y - rect.top) / rect.height) * 100).toFixed(2) : 50}%`);
  }

  function bind(card) {
    if (bound.has(card)) return null;
    bound.add(card);
    card.classList.add('spotlight-card');
    ensureGlow(card);

    const onMove = event => {
      card.classList.add('is-spotlight');
      setPoint(card, event.clientX, event.clientY);
    };
    const onEnter = event => {
      card.classList.add('is-spotlight');
      setPoint(card, event.clientX, event.clientY);
    };
    const onLeave = () => card.classList.remove('is-spotlight');
    const onFocus = () => {
      card.classList.add('is-spotlight');
      card.style.setProperty('--sp-x', '50%');
      card.style.setProperty('--sp-y', '50%');
    };
    const onBlur = () => card.classList.remove('is-spotlight');

    card.addEventListener('pointermove', onMove, { passive: true });
    card.addEventListener('pointerenter', onEnter, { passive: true });
    card.addEventListener('pointerleave', onLeave);
    card.addEventListener('focus', onFocus);
    card.addEventListener('blur', onBlur);

    return () => {
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerenter', onEnter);
      card.removeEventListener('pointerleave', onLeave);
      card.removeEventListener('focus', onFocus);
      card.removeEventListener('blur', onBlur);
      card.classList.remove('spotlight-card', 'is-spotlight');
      card.style.removeProperty('--sp-x');
      card.style.removeProperty('--sp-y');
      card.querySelector(':scope > .' + GLOW)?.remove();
      bound.delete(card);
    };
  }

  function cardsIn(root) {
    const containers = [];
    if (root.matches && root.matches('[data-spotlight]')) containers.push(root);
    if (root.querySelectorAll) root.querySelectorAll('[data-spotlight]').forEach(container => containers.push(container));
    const cards = [];
    for (const container of containers) {
      container.querySelectorAll(':scope > a[href], :scope > button').forEach(card => cards.push(card));
    }
    return cards;
  }

  function mount(root) {
    if (!root) return 0;
    const cards = cardsIn(root);
    const existing = instances.get(root);
    if (existing && existing.cards.length === cards.length && existing.cards.every((card, index) => card === cards[index])) return cards.length;
    if (existing) {
      existing.cleanups.forEach(cleanup => cleanup());
      instances.delete(root);
    }
    const cleanups = [];
    for (const card of cards) {
      const cleanup = bind(card);
      if (cleanup) cleanups.push(cleanup);
    }
    instances.set(root, { cards, cleanups });
    return cards.length;
  }

  function unmount(root) {
    const record = instances.get(root);
    if (!record) return;
    record.cleanups.forEach(cleanup => cleanup());
    instances.delete(root);
  }

  global.meTubeSpotlight = { mount, unmount, version: '1.0.0' };
})(window);
