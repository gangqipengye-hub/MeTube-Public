/* Magic Bento — pointer spotlight, border sheen and edge sparks for the real
 * administrator statistic cards.
 *
 * Concept adapted from React Bits Magic Bento:
 * https://reactbits.dev/components/magic-bento
 * Clean-room implementation; no React Bits source is copied. The existing
 * .stat layout, counters and ::after underglow are left in place; the effect
 * adds one decorative child layer instead of restyling those elements.
 */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;
  const AURA = 'magic-bento__aura';
  const SPARK = 'magic-bento__spark';
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const instances = new WeakMap();
  const bound = new WeakSet();

  function ensureAura(card) {
    const direct = Array.from(card.children).some(child => child.classList.contains(AURA));
    if (direct) return card.querySelector(':scope > .' + AURA);
    const aura = card.ownerDocument.createElement('span');
    aura.className = AURA;
    aura.setAttribute('aria-hidden', 'true');
    card.insertBefore(aura, card.firstChild);
    return aura;
  }

  function clearSparks(aura) {
    aura?.querySelectorAll('.' + SPARK).forEach(spark => spark.remove());
  }

  function spawnSpark(card, aura) {
    if (!aura || document.hidden || (reduced && reduced.matches)) return;
    const sparks = aura.querySelectorAll('.' + SPARK);
    if (sparks.length >= 6) sparks[0].remove();
    const side = (Math.random() * 4) | 0;
    let sx = 6 + Math.random() * 88;
    let sy = 6 + Math.random() * 88;
    if (side === 0) sy = 2 + Math.random() * 4;
    else if (side === 1) sy = 94 + Math.random() * 4;
    else if (side === 2) sx = 2 + Math.random() * 4;
    else sx = 94 + Math.random() * 4;
    const angle = Math.random() * TAU;
    const distance = 9 + Math.random() * 24;
    const spark = card.ownerDocument.createElement('i');
    spark.className = SPARK;
    spark.setAttribute('aria-hidden', 'true');
    spark.style.setProperty('--mb-sx', sx.toFixed(2) + '%');
    spark.style.setProperty('--mb-sy', sy.toFixed(2) + '%');
    spark.style.setProperty('--mb-dx', (Math.cos(angle) * distance).toFixed(1) + 'px');
    spark.style.setProperty('--mb-dy', (Math.sin(angle) * distance - 6).toFixed(1) + 'px');
    spark.style.setProperty('--mb-dur', (720 + Math.random() * 520).toFixed(0) + 'ms');
    spark.addEventListener('animationend', () => spark.remove(), { once: true });
    aura.appendChild(spark);
  }

  function bind(card) {
    if (bound.has(card)) return null;
    bound.add(card);
    card.classList.add('magic-bento');
    const aura = ensureAura(card);
    let lastSpark = 0;

    const point = event => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mb-x', `${rect.width ? (((event.clientX - rect.left) / rect.width) * 100).toFixed(2) : 50}%`);
      card.style.setProperty('--mb-y', `${rect.height ? (((event.clientY - rect.top) / rect.height) * 100).toFixed(2) : 50}%`);
    };

    const onEnter = event => {
      card.classList.add('is-bento-hot');
      point(event);
      spawnSpark(card, aura);
      spawnSpark(card, aura);
      spawnSpark(card, aura);
      lastSpark = global.performance.now();
    };
    const onMove = event => {
      card.classList.add('is-bento-hot');
      point(event);
      const now = global.performance.now();
      if (now - lastSpark > 150) {
        lastSpark = now;
        spawnSpark(card, aura);
      }
    };
    const onLeave = () => card.classList.remove('is-bento-hot');
    const onMotion = () => {
      if (!reduced || !reduced.matches) return;
      clearSparks(aura);
      card.classList.remove('is-bento-hot');
    };

    card.addEventListener('pointerenter', onEnter, { passive: true });
    card.addEventListener('pointermove', onMove, { passive: true });
    card.addEventListener('pointerleave', onLeave);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotion);

    return () => {
      card.removeEventListener('pointerenter', onEnter);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
      if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotion);
      clearSparks(aura);
      card.classList.remove('magic-bento', 'is-bento-hot');
      card.style.removeProperty('--mb-x');
      card.style.removeProperty('--mb-y');
      aura?.remove();
      bound.delete(card);
    };
  }

  function cardsIn(root) {
    const containers = [];
    if (root.matches && root.matches('[data-magic-bento]')) containers.push(root);
    if (root.querySelectorAll) root.querySelectorAll('[data-magic-bento]').forEach(container => containers.push(container));
    const cards = [];
    for (const container of containers) {
      container.querySelectorAll(':scope > .stat').forEach(card => cards.push(card));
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

  global.meTubeMagicBento = { mount, unmount, version: '1.0.0' };
})(window);
