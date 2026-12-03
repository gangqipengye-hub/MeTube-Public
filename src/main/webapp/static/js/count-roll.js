/* Rolling digit counters for real statistics.
   Concept adapted from React Bits Counter:
   https://reactbits.dev/components/counter
   Native implementation. The accessible value is set immediately and the
   visible strips settle on the same digit; the DOM is restored to plain text
   when the roll completes so no decorative nodes stay behind. */
(() => {
  'use strict';
  if (window.meTubeCountRoll) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mounts = new Map();
  const supportsAnimate = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

  function plain(el, target) {
    el.textContent = String(target);
    el.removeAttribute('aria-label');
  }

  function finish(el, entry) {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = 0;
    }
    entry.animations.forEach(animation => { try { animation.cancel(); } catch {} });
    entry.animations = [];
    if (el.isConnected) plain(el, entry.target);
    el.classList.remove('is-count-rolling');
    el.removeAttribute('data-count-rolling');
    mounts.delete(el);
  }

  function roll(el, target) {
    if (!supportsAnimate) {
      plain(el, target);
      return;
    }
    const animations = [];
    const wrap = document.createElement('span');
    wrap.className = 'count-roll';
    wrap.setAttribute('aria-hidden', 'true');
    const digits = [...String(target)];
    digits.forEach((char, index) => {
      if (!/\d/.test(char)) {
        const separator = document.createElement('span');
        separator.className = 'count-roll-sep';
        separator.textContent = char;
        wrap.append(separator);
        return;
      }
      const cell = document.createElement('span');
      cell.className = 'count-roll-digit';
      const strip = document.createElement('span');
      strip.className = 'count-roll-strip';
      for (let cycle = 0; cycle < 2; cycle++) {
        for (let n = 0; n < 10; n++) {
          const glyph = document.createElement('span');
          glyph.textContent = String(n);
          strip.append(glyph);
        }
      }
      const landing = document.createElement('span');
      landing.textContent = char;
      strip.append(landing);
      cell.append(strip);
      wrap.append(cell);
      animations.push({ strip, delay: index * 70, duration: 1120 + index * 70 });
    });
    el.textContent = '';
    el.append(wrap);
    el.classList.add('is-count-rolling');
    el.setAttribute('aria-label', String(target));
    el.setAttribute('data-count-rolling', 'true');
    const maxDelay = animations.reduce((max, item) => Math.max(max, item.delay + item.duration), 0);
    const running = animations.map(item => item.strip.animate(
      [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(0,-20em,0)' }],
      { duration: item.duration, delay: item.delay, easing: 'cubic-bezier(.15,.85,.2,1)', fill: 'forwards' }
    ));
    const entry = { target, animations: running, timer: setTimeout(() => finish(el, entry), maxDelay + 80) };
    mounts.set(el, entry);
  }

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-count]').forEach(el => {
      if (mounts.has(el) || el.hasAttribute('data-count-rolling')) return;
      const target = Number(el.dataset.count);
      if (!Number.isFinite(target) || target <= 0) return;
      if (reduced.matches) {
        plain(el, target);
        return;
      }
      roll(el, target);
    });
  }

  function unmount(scope) {
    for (const [el, entry] of [...mounts]) {
      if (scope && el !== scope && !(scope.contains && scope.contains(el))) continue;
      finish(el, entry);
    }
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const host of [...mounts.keys()]) unmount(host);
  });

  window.meTubeCountRoll = { mount, unmount };
})();
