/* Moving highlight for real page header titles.
   Concept adapted from React Bits Shiny Text:
   https://reactbits.dev/text-animations/shiny-text
   Native implementation. The sweep is a clipped CSS layer over the existing
   aqua gradient; this module only decides which real headings get it, replays
   the pass on a fine pointer, and parks it while offscreen. Reduced motion
   keeps the static gradient from glass-shell.css. */
(() => {
  'use strict';
  if (window.meTubeShinyTitle) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const TARGETS = '.page-heading h1 .decrypt-text';
  const mounts = new Map();

  function mount(scope) {
    if (!scope?.querySelectorAll || reduced.matches) return;
    scope.querySelectorAll(TARGETS).forEach(host => {
      if (mounts.has(host)) return;
      host.classList.add('is-shiny-title');
      const replay = () => {
        if (reduced.matches || !fine.matches || !host.isConnected) return;
        host.classList.add('is-shiny-restart');
        void host.offsetWidth;
        host.classList.remove('is-shiny-restart');
      };
      host.addEventListener('pointerenter', replay);
      let observer = null;
      if (typeof IntersectionObserver === 'function') {
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            host.classList.toggle('is-shiny-paused', !entry.isIntersecting);
          }
        }, { rootMargin: '64px' });
        observer.observe(host);
      }
      mounts.set(host, {
        cleanup() {
          host.removeEventListener('pointerenter', replay);
          observer?.disconnect();
          host.classList.remove('is-shiny-title', 'is-shiny-restart', 'is-shiny-paused');
        }
      });
    });
  }

  function unmount(scope) {
    for (const [host, entry] of [...mounts]) {
      if (!scope || !host.isConnected || (scope.contains && scope.contains(host))) {
        entry.cleanup();
        mounts.delete(host);
      }
    }
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const host of [...mounts.keys()]) unmount(host);
  });

  window.meTubeShinyTitle = { mount, unmount };
})();
