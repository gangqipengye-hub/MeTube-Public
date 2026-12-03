/* Holo Card for real favorites and gallery media.
   Concept and foil behaviour adapted from React Bits Holo Card:
   https://reactbits.dev/components/holo-card
   Native implementation reuses the existing card markup, links and actions. */
(() => {
  'use strict';
  const mounts = new Map();
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const surfaceSelector = '[data-holo] .video-card:not(.compact-card) > .cover, [data-holo] .artwork-card .artwork-thumb';
  const targetSelector = '[data-holo] .depth-carousel__card[aria-hidden="false"], [data-holo] .video-card:not(.compact-card) > .cover, [data-holo] .artwork-card .artwork-thumb';

  const clamp = value => Math.max(0, Math.min(1, value));

  const chromaOwned = surface => surface.classList.contains('artwork-thumb') && !!surface.closest('[data-chroma]');

  function decorate(scope) {
    scope.querySelectorAll(surfaceSelector).forEach(surface => {
      if (chromaOwned(surface)) return;
      if ([...surface.children].some(child => child.classList.contains('holo-foil'))) return;
      const foil = document.createElement('span');
      foil.className = 'holo-foil';
      foil.setAttribute('aria-hidden', 'true');
      surface.append(foil);
    });
  }

  function mount(scope) {
    if (!scope?.addEventListener || mounts.has(scope)) return;
    decorate(scope);
    let active = null, frame = 0, pointer = null;

    const clear = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      pointer = null;
      if (!active) return;
      active.classList.remove('is-holo-active');
      for (const property of ['--holo-x', '--holo-y', '--holo-angle', '--holo-shine', '--tilt-rx', '--tilt-ry', '--glare-x', '--glare-y', '--pc-rx', '--pc-ry']) active.style.removeProperty(property);
      active = null;
    };

    const paint = () => {
      frame = 0;
      if (!active || !pointer || !active.isConnected) { clear(); return; }
      const box = active.getBoundingClientRect();
      if (!box.width || !box.height) { clear(); return; }
      const px = clamp((pointer.x - box.left) / box.width);
      const py = clamp((pointer.y - box.top) / box.height);
      active.style.setProperty('--holo-x', `${(px * 100).toFixed(1)}%`);
      active.style.setProperty('--holo-y', `${(py * 100).toFixed(1)}%`);
      active.style.setProperty('--holo-angle', `${(px * 280 + py * 120).toFixed(1)}deg`);
      active.style.setProperty('--holo-shine', `${(0.25 + Math.abs(px - 0.5) * 0.5).toFixed(3)}`);
      if (active.classList.contains('cover') || active.classList.contains('artwork-thumb')) {
        active.style.setProperty('--tilt-rx', `${((0.5 - py) * 7).toFixed(2)}deg`);
        active.style.setProperty('--tilt-ry', `${((px - 0.5) * 8).toFixed(2)}deg`);
        active.style.setProperty('--glare-x', `${(px * 100).toFixed(1)}%`);
        active.style.setProperty('--glare-y', `${(py * 100).toFixed(1)}%`);
      }
    };

    const move = event => {
      if (!fine.matches || reduced.matches || event.pointerType !== 'mouse') { clear(); return; }
      const target = event.target.closest?.(targetSelector);
      if (!target || !scope.contains(target) || chromaOwned(target)) { clear(); return; }
      if (target !== active) { clear(); active = target; active.classList.add('is-holo-active'); }
      pointer = { x: event.clientX, y: event.clientY };
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const out = event => {
      if (active && (!event.relatedTarget || !active.contains(event.relatedTarget))) clear();
    };

    const observe = new MutationObserver(() => {
      if (active && !active.isConnected) clear();
      decorate(scope);
    });
    observe.observe(scope, { childList: true, subtree: true });

    const onReduced = () => { if (reduced.matches) clear(); };
    scope.addEventListener('pointermove', move, { passive: true });
    scope.addEventListener('pointerout', out, { passive: true });
    scope.addEventListener('pointercancel', clear, { passive: true });
    scope.addEventListener('pointerleave', clear, { passive: true });
    window.addEventListener('scroll', clear, { capture: true, passive: true });
    window.addEventListener('resize', clear, { passive: true });
    window.addEventListener('blur', clear);
    window.addEventListener('hashchange', clear);
    document.addEventListener('visibilitychange', clear);
    reduced.addEventListener('change', onReduced);
    fine.addEventListener('change', clear);

    mounts.set(scope, () => {
      clear();
      observe.disconnect();
      scope.removeEventListener('pointermove', move);
      scope.removeEventListener('pointerout', out);
      scope.removeEventListener('pointercancel', clear);
      scope.removeEventListener('pointerleave', clear);
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('resize', clear);
      window.removeEventListener('blur', clear);
      window.removeEventListener('hashchange', clear);
      document.removeEventListener('visibilitychange', clear);
      reduced.removeEventListener('change', onReduced);
      fine.removeEventListener('change', clear);
    });
  }

  function unmount(scope) {
    for (const [root, cleanup] of mounts) {
      if (root === scope || scope?.contains?.(root)) { cleanup(); mounts.delete(root); }
    }
  }

  window.meTubeHolo = { mount, unmount };
})();
