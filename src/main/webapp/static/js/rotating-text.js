/* Rotating words for the home discovery eyebrow.
   Concept adapted from React Bits Rotating Text:
   https://reactbits.dev/text-animations/rotating-text
   Native implementation. Every word comes from a real browse control; the
   host already carries a complete accessible label, so the moving copy stays
   aria-hidden. Reduced motion keeps the first word without a timer. */
(() => {
  'use strict';
  if (window.meTubeRotatingText) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mounts = new Map();
  const supportsAnimate = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
  const DELAY = 3200;

  function mount(scope) {
    if (!scope?.querySelectorAll || reduced.matches) return;
    scope.querySelectorAll('[data-rotate-words]').forEach(host => {
      if (mounts.has(host)) return;
      const words = (host.dataset.rotateWords || '').split('|').map(word => word.trim()).filter(Boolean);
      if (words.length < 2) return;
      const word = document.createElement('span');
      word.className = 'rotate-word';
      word.setAttribute('aria-hidden', 'true');
      word.textContent = words[0];
      host.textContent = '';
      host.append(word);
      let index = 0;
      let timer = 0;
      let hovered = false;
      let alive = true;
      const schedule = () => {
        clearTimeout(timer);
        timer = 0;
        if (!alive || hovered || document.hidden) return;
        timer = setTimeout(next, DELAY);
      };
      const next = () => {
        if (!alive || !host.isConnected) return;
        index = (index + 1) % words.length;
        const show = () => {
          if (!alive || !host.isConnected) return;
          word.textContent = words[index];
          if (supportsAnimate) {
            try {
              word.animate(
                [{ opacity: 0, transform: 'translateY(0.7em)' }, { opacity: 1, transform: 'translateY(0)' }],
                { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' }
              );
            } catch {}
          }
        };
        if (supportsAnimate) {
          try {
            const out = word.animate(
              [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-0.7em)' }],
              { duration: 210, easing: 'ease-in', fill: 'both' }
            );
            out.finished.then(show).catch(() => {});
          } catch { show(); }
        } else {
          show();
        }
        schedule();
      };
      const enter = () => { hovered = true; clearTimeout(timer); timer = 0; };
      const leave = () => { hovered = false; schedule(); };
      const visibility = () => schedule();
      host.addEventListener('pointerenter', enter);
      host.addEventListener('pointerleave', leave);
      host.addEventListener('focusin', enter);
      host.addEventListener('focusout', leave);
      document.addEventListener('visibilitychange', visibility);
      schedule();
      mounts.set(host, {
        words,
        cleanup() {
          alive = false;
          clearTimeout(timer);
          host.removeEventListener('pointerenter', enter);
          host.removeEventListener('pointerleave', leave);
          host.removeEventListener('focusin', enter);
          host.removeEventListener('focusout', leave);
          document.removeEventListener('visibilitychange', visibility);
          host.textContent = words[0];
        }
      });
    });
  }

  function unmount(scope) {
    for (const [host, entry] of [...mounts]) {
      if (scope && host !== scope && !(scope.contains && scope.contains(host))) continue;
      entry.cleanup();
      mounts.delete(host);
    }
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const host of [...mounts.keys()]) unmount(host);
  });

  window.meTubeRotatingText = { mount, unmount };
})();
