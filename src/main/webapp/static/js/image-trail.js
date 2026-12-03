/* Cursor image trail for the real home hero.
   Concept adapted from React Bits Image Trail:
   https://reactbits.dev/animations/image-trail
   Native implementation. The trail is decorative, only follows a fine pointer
   and reuses the real featured artwork images supplied by app.js. */
(() => {
  'use strict';
  if (window.meTubeImageTrail) return;
  const mounts = new Map();
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const THRESHOLD = 64;
  const GAP = 70;
  const LIFE = 760;
  const MAX = 14;

  function mount(scope, images = []) {
    if (!scope?.querySelectorAll) return;
    const pool = [...new Set(images.filter(src => typeof src === 'string' && src))].slice(0, 6);
    if (!pool.length) return;
    scope.querySelectorAll('[data-image-trail]').forEach(root => {
      if (mounts.has(root)) return;
      const layer = document.createElement('div');
      layer.className = 'image-trail-layer';
      layer.setAttribute('aria-hidden', 'true');
      root.append(layer);
      root.classList.add('is-image-trail-ready');

      const particles = [];
      let raf = 0;
      let lastX = 0;
      let lastY = 0;
      let lastTime = 0;
      let primed = false;
      let index = 0;

      const clear = () => {
        while (particles.length) particles.pop().el.remove();
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
        primed = false;
      };

      const frame = now => {
        raf = 0;
        for (let i = particles.length - 1; i >= 0; i--) {
          const particle = particles[i];
          const age = now - particle.start;
          if (age >= LIFE) {
            particle.el.remove();
            particles.splice(i, 1);
            continue;
          }
          const enter = Math.min(1, age / 150);
          const scale = 0.58 + 0.42 * (1 - Math.pow(1 - enter, 3));
          const fade = age > LIFE * 0.58 ? 1 - (age - LIFE * 0.58) / (LIFE * 0.42) : 1;
          particle.el.style.opacity = (Math.min(1, age / 90) * fade * 0.92).toFixed(3);
          particle.el.style.transform = `translate(-50%,-50%) rotate(${particle.rotation}deg) scale(${scale.toFixed(3)})`;
        }
        if (particles.length) raf = requestAnimationFrame(frame);
      };

      const spawn = (x, y, now) => {
        while (particles.length >= MAX) particles.shift().el.remove();
        const el = document.createElement('img');
        el.className = 'image-trail-item';
        el.src = pool[index++ % pool.length];
        el.alt = '';
        el.setAttribute('aria-hidden', 'true');
        el.draggable = false;
        el.decoding = 'async';
        const rotation = (Math.random() * 2 - 1) * 13;
        el.style.left = `${(x + (Math.random() * 2 - 1) * 18).toFixed(1)}px`;
        el.style.top = `${(y + (Math.random() * 2 - 1) * 14).toFixed(1)}px`;
        el.style.transform = `translate(-50%,-50%) rotate(${rotation.toFixed(1)}deg) scale(.58)`;
        el.style.opacity = '0';
        layer.append(el);
        particles.push({ el, start: now, rotation });
        if (!raf) raf = requestAnimationFrame(frame);
      };

      const onMove = event => {
        if (!fine.matches || reduced.matches) return;
        if (event.pointerType && event.pointerType !== 'mouse') return;
        const now = performance.now();
        if (!primed) {
          primed = true;
          lastX = event.clientX;
          lastY = event.clientY;
          lastTime = now;
          return;
        }
        if (now - lastTime < GAP) return;
        if (Math.hypot(event.clientX - lastX, event.clientY - lastY) < THRESHOLD) return;
        lastX = event.clientX;
        lastY = event.clientY;
        lastTime = now;
        const rect = root.getBoundingClientRect();
        spawn(event.clientX - rect.left, event.clientY - rect.top, now);
      };

      const onEnter = event => {
        primed = false;
        if (!fine.matches || reduced.matches) return;
        lastX = event.clientX;
        lastY = event.clientY;
        lastTime = performance.now();
        primed = true;
      };

      const onLeave = () => {
        primed = false;
      };

      const onMotion = () => {
        if (reduced.matches || !fine.matches) clear();
      };

      root.addEventListener('pointermove', onMove, { passive: true });
      root.addEventListener('pointerenter', onEnter, { passive: true });
      root.addEventListener('pointerleave', onLeave, { passive: true });
      reduced.addEventListener('change', onMotion);
      fine.addEventListener('change', onMotion);
      mounts.set(root, {
        cleanup() {
          root.removeEventListener('pointermove', onMove);
          root.removeEventListener('pointerenter', onEnter);
          root.removeEventListener('pointerleave', onLeave);
          reduced.removeEventListener('change', onMotion);
          fine.removeEventListener('change', onMotion);
          clear();
          layer.remove();
          root.classList.remove('is-image-trail-ready');
          mounts.delete(root);
        }
      });
    });
  }

  function unmount(scope) {
    for (const [root, entry] of [...mounts]) {
      if (!scope || !root.isConnected || (scope.contains && scope.contains(root))) entry.cleanup();
    }
  }

  window.meTubeImageTrail = { mount, unmount };
})();
