/* Scroll reveal for real page sections.
   Concept adapted from React Bits Scroll Reveal:
   https://reactbits.dev/animations/scroll-reveal
   Native IntersectionObserver implementation. Only content that starts below
   the fold is hidden, so first paint is identical when the script is absent. */
(() => {
  'use strict';
  if (window.meTubeScrollReveal) return;
  const mounts = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const SELECTOR = [
    '.discover-heading',
    '.stats',
    '.home-section',
    '.page-heading',
    '.library-toolbar',
    '.pagination',
    '.playlist-grid > .playlist-card',
    '.category-gallery > *',
    '.profile-hero',
    '.profile-settings',
    '.watch-related',
    '.watch-description',
    '.admin-tabs',
    '.admin-panel',
    '.panel'
  ].join(',');

  function mount(scope) {
    if (!scope?.querySelectorAll || reduced.matches) return;
    if (typeof IntersectionObserver === 'undefined') return;
    if (mounts.has(scope)) return;
    const found = [...scope.querySelectorAll(SELECTOR)].filter(el => {
      if (!el.isConnected || el.closest('.spotlight,.depth-browser,.depth-carousel,.artwork-orbit')) return false;
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) return false;
      return rect.top >= (window.innerHeight || 800) * 0.92;
    });
    const targets = found.filter(el => !found.some(other => other !== el && el.contains(other)));
    if (!targets.length) return;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });
    const counts = new Map();
    targets.forEach(el => {
      const parent = el.parentElement || scope;
      const index = counts.get(parent) || 0;
      counts.set(parent, index + 1);
      el.style.setProperty('--reveal-delay', `${Math.min(index, 5) * 60}ms`);
      // Arm the hidden state without animating away from the freshly painted
      // page; only the later reveal transition should run.
      el.style.transition = 'none';
      el.classList.add('reveal-target');
      observer.observe(el);
    });
    void scope.offsetWidth;
    targets.forEach(el => el.style.removeProperty('transition'));
    mounts.set(scope, { observer, targets });
  }

  function unmount(scope) {
    for (const [host, entry] of [...mounts]) {
      if (scope && host !== scope && !(scope.contains && scope.contains(host))) continue;
      entry.observer.disconnect();
      entry.targets.forEach(el => {
        el.classList.remove('reveal-target', 'is-revealed');
        el.style.removeProperty('--reveal-delay');
      });
      mounts.delete(host);
    }
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const host of [...mounts.keys()]) unmount(host);
  });

  window.meTubeScrollReveal = { mount, unmount };
})();
