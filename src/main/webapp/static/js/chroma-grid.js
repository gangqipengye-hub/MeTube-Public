/* Chroma spotlight for the real inspiration gallery grid.
   Concept and mask-following damping adapted from React Bits Chroma Grid:
   https://reactbits.dev/components/chroma-grid
   Native implementation: the existing artwork buttons, images and previews
   stay untouched; only one decorative colour copy and CSS masks are added. */
(() => {
  'use strict';
  if (window.meTubeChroma) return;
  const mounts = new Map();
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-chroma]').forEach(root => {
      if (mounts.has(root)) return;
      const cards = [...root.querySelectorAll('.artwork-card')];
      if (!cards.length) return;
      root.classList.add('is-chroma-ready');

      const state = {
        x: -9999,
        y: -9999,
        targetX: -9999,
        targetY: -9999,
        power: 0,
        target: 0,
        raf: 0,
        last: 0,
        primed: false,
        offsetsDirty: true,
        pointerX: 0,
        pointerY: 0
      };

      const paint = () => {
        root.style.setProperty('--chroma-x', `${state.x.toFixed(2)}px`);
        root.style.setProperty('--chroma-y', `${state.y.toFixed(2)}px`);
        root.style.setProperty('--chroma-power', state.power.toFixed(4));
      };

      const place = () => {
        const rootBox = root.getBoundingClientRect();
        cards.forEach(card => {
          const box = card.getBoundingClientRect();
          card.style.setProperty('--chroma-ox', `${(box.left - rootBox.left).toFixed(2)}px`);
          card.style.setProperty('--chroma-oy', `${(box.top - rootBox.top).toFixed(2)}px`);
        });
        state.offsetsDirty = false;
      };

      const reset = () => {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.last = 0;
        state.power = 0;
        state.target = 0;
        state.primed = false;
        state.x = -9999;
        state.y = -9999;
        root.style.removeProperty('--chroma-x');
        root.style.removeProperty('--chroma-y');
        root.style.setProperty('--chroma-power', '0');
      };

      const frame = now => {
        state.raf = 0;
        if (state.last && now - state.last > 0 && now - state.last < 7.5) {
          state.raf = window.requestAnimationFrame(frame);
          return;
        }
        const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 1 / 120;
        state.last = now;
        const follow = 1 - Math.exp(-dt / 0.14);
        state.x += (state.targetX - state.x) * follow;
        state.y += (state.targetY - state.y) * follow;
        const fade = state.target > state.power ? 0.08 : 0.12;
        state.power += (state.target - state.power) * (1 - Math.exp(-dt / fade));
        paint();
        const settled = Math.abs(state.targetX - state.x) < 0.15
          && Math.abs(state.targetY - state.y) < 0.15
          && Math.abs(state.target - state.power) < 0.003;
        if (settled) {
          state.x = state.targetX;
          state.y = state.targetY;
          state.power = state.target;
          paint();
          state.last = 0;
        } else {
          state.raf = window.requestAnimationFrame(frame);
        }
      };

      const wake = () => {
        if (!state.raf && fine.matches && !reduced.matches && !document.hidden) {
          state.raf = window.requestAnimationFrame(frame);
        }
      };

      const stackView = () => {
        const browser = root.closest?.('.depth-browser');
        return !!browser && browser.classList.contains('is-depth-ready') && !browser.classList.contains('is-depth-grid');
      };

      const aim = () => {
        if (state.offsetsDirty) place();
        const box = root.getBoundingClientRect();
        state.targetX = state.pointerX - box.left;
        state.targetY = state.pointerY - box.top;
        if (!state.primed) {
          state.x = state.targetX;
          state.y = state.targetY;
          state.primed = true;
        }
        state.target = 1;
      };

      // Page scroll and layout shifts move the gallery under a stationary
      // pointer, so the stored root-local position must be refreshed.
      const followPointer = () => {
        if (!state.primed || !fine.matches || reduced.matches || stackView()) return false;
        const box = root.getBoundingClientRect();
        if (state.pointerX < box.left || state.pointerX > box.right
          || state.pointerY < box.top || state.pointerY > box.bottom) {
          state.target = 0;
          state.primed = false;
          return false;
        }
        aim();
        return true;
      };

      const onMove = event => {
        if (!fine.matches || reduced.matches || (event.pointerType && event.pointerType !== 'mouse')) return;
        if (stackView()) return;
        state.pointerX = event.clientX;
        state.pointerY = event.clientY;
        aim();
        wake();
      };

      const onScroll = () => {
        if (!state.primed || !fine.matches || reduced.matches || stackView()) return;
        followPointer();
        wake();
      };

      const onLeave = () => {
        state.target = 0;
        state.primed = false;
        wake();
      };

      const syncMedia = () => {
        if (!fine.matches || reduced.matches) reset();
        else if (state.target > 0) wake();
      };

      const onResize = () => {
        state.offsetsDirty = true;
        place();
        if (state.primed) {
          followPointer();
          wake();
        } else if (state.target > 0) {
          wake();
        }
      };

      const resizeObserver = 'ResizeObserver' in window
        ? new window.ResizeObserver(onResize)
        : null;
      resizeObserver?.observe(root);
      cards.forEach(card => resizeObserver?.observe(card));

      root.addEventListener('pointermove', onMove, { passive: true });
      root.addEventListener('pointerleave', onLeave, { passive: true });
      root.addEventListener('pointercancel', onLeave, { passive: true });
      window.addEventListener('blur', onLeave);
      window.addEventListener('resize', onResize, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true, capture: true });
      document.addEventListener('visibilitychange', onLeave);
      fine.addEventListener('change', syncMedia);
      reduced.addEventListener('change', syncMedia);
      place();

      mounts.set(root, () => {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
        resizeObserver?.disconnect();
        root.removeEventListener('pointermove', onMove);
        root.removeEventListener('pointerleave', onLeave);
        root.removeEventListener('pointercancel', onLeave);
        window.removeEventListener('blur', onLeave);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('scroll', onScroll, true);
        document.removeEventListener('visibilitychange', onLeave);
        fine.removeEventListener('change', syncMedia);
        reduced.removeEventListener('change', syncMedia);
        root.classList.remove('is-chroma-ready');
        root.style.removeProperty('--chroma-x');
        root.style.removeProperty('--chroma-y');
        root.style.removeProperty('--chroma-power');
        cards.forEach(card => {
          card.style.removeProperty('--chroma-ox');
          card.style.removeProperty('--chroma-oy');
        });
      });
    });
  }

  function unmount(scope) {
    for (const [root, cleanup] of mounts) {
      if (root === scope || scope?.contains?.(root) || !root.isConnected) {
        cleanup();
        mounts.delete(root);
      }
    }
  }

  window.meTubeChroma = { mount, unmount };
})();
