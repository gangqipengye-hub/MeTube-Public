/* Radar scope for real empty search results.
   Concept, sweep/afterglow and contact blips adapted from React Bits Radar:
   https://reactbits.dev/backgrounds/radar
   Native Canvas 2D implementation. Decorative only: the empty state heading,
   query count and actions remain real DOM content. */
(() => {
  'use strict';
  if (window.meTubeRadar) return;
  const mounts = new Map();
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const TAU = Math.PI * 2;
  const TEAL = '113,230,238';
  const AMBER = '223,184,115';
  const CONTACTS = [
    { angle: 0.58, radius: 0.56, phase: 0.3 },
    { angle: 1.54, radius: 0.34, phase: 2.1 },
    { angle: 2.85, radius: 0.7, phase: 4.2 },
    { angle: 4.02, radius: 0.45, phase: 1.2 },
    { angle: 5.34, radius: 0.78, phase: 5.4 }
  ];

  const css = (rgb, alpha) => `rgba(${rgb},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-radar]').forEach(root => {
      if (mounts.has(root)) return;
      const canvas = root.querySelector('.radar-canvas');
      const scopeEl = canvas?.parentElement;
      if (!canvas || !scopeEl) return;
      let ctx = null;
      try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
      if (!ctx) return;

      const state = {
        ctx,
        canvas,
        width: 1,
        height: 1,
        raf: 0,
        last: 0,
        start: performance.now(),
        visible: true,
        heat: 0,
        heatX: 0,
        heatY: 0,
        heatTarget: 0,
        heatTargetX: 0,
        heatTargetY: 0
      };

      const paint = seconds => {
        const { ctx: context, width, height } = state;
        const cx = width / 2;
        const cy = height / 2;
        const radius = Math.min(width, height) * 0.445;
        if (radius < 2) return;
        context.clearRect(0, 0, width, height);
        context.save();
        context.lineCap = 'round';
        context.lineJoin = 'round';

        context.beginPath();
        context.arc(cx, cy, radius, 0, TAU);
        context.fillStyle = 'rgba(4,13,16,.24)';
        context.fill();

        for (let i = 1; i <= 4; i++) {
          context.beginPath();
          context.arc(cx, cy, (radius * i) / 4, 0, TAU);
          context.strokeStyle = css(TEAL, i === 4 ? 0.3 : 0.11);
          context.lineWidth = i === 4 ? 1.1 : 0.7;
          context.stroke();
        }

        context.beginPath();
        context.moveTo(cx - radius, cy);
        context.lineTo(cx + radius, cy);
        context.moveTo(cx, cy - radius);
        context.lineTo(cx, cy + radius);
        context.strokeStyle = css(TEAL, 0.09);
        context.lineWidth = 0.7;
        context.stroke();

        context.beginPath();
        for (let i = 0; i < 120; i++) {
          const angle = (i / 120) * TAU - Math.PI / 2;
          const major = i % 10 === 0;
          const length = radius * (major ? 0.06 : 0.028);
          context.moveTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
          context.lineTo(cx + Math.cos(angle) * (radius - length), cy + Math.sin(angle) * (radius - length));
        }
        context.strokeStyle = css(TEAL, 0.2);
        context.lineWidth = 0.7;
        context.stroke();

        // Phosphor afterglow: older wedge segments fade toward the tail.
        const sweep = (seconds * 0.95) % TAU - Math.PI / 2;
        const segments = 28;
        const step = 0.062;
        for (let i = segments; i >= 0; i--) {
          const mix = 1 - i / segments;
          const angle = sweep - i * step;
          context.beginPath();
          context.moveTo(cx, cy);
          context.arc(cx, cy, radius, angle - step * 0.56, angle + step * 0.56);
          context.closePath();
          context.fillStyle = css(TEAL, Math.pow(mix, 2.2) * 0.13);
          context.fill();
        }

        context.save();
        context.shadowColor = css(TEAL, 0.65);
        context.shadowBlur = 9;
        context.beginPath();
        context.moveTo(cx, cy);
        context.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
        context.strokeStyle = css(TEAL, 0.8);
        context.lineWidth = 1.15;
        context.stroke();
        context.restore();

        CONTACTS.forEach((contact, index) => {
          const drift = seconds * (index % 2 ? -0.032 : 0.045);
          const angle = contact.angle + drift + Math.sin(seconds * 0.11 + contact.phase) * 0.045;
          const distance = radius * (contact.radius + Math.sin(seconds * 0.16 + contact.phase) * 0.018);
          const x = cx + Math.cos(angle) * distance;
          const y = cy + Math.sin(angle) * distance;
          const behind = (((sweep - angle) % TAU) + TAU) % TAU;
          const hit = Math.exp(-behind / 0.55);
          const blink = 0.32 + 0.68 * Math.pow(0.5 + 0.5 * Math.sin(seconds * 1.8 + contact.phase), 3);
          const alpha = Math.min(1, 0.22 + blink * 0.45 + hit * 0.8);
          if (hit > 0.04) {
            context.beginPath();
            context.arc(x, y, 3 + (1 - hit) * 11, 0, TAU);
            context.strokeStyle = css(AMBER, hit * 0.3);
            context.lineWidth = 0.7;
            context.stroke();
          }
          context.save();
          context.shadowColor = css(AMBER, hit * 0.7);
          context.shadowBlur = 5 + hit * 6;
          context.beginPath();
          context.arc(x, y, 1.25 + hit * 1.7, 0, TAU);
          context.fillStyle = hit > 0.22 ? css('255,246,219', alpha) : css(AMBER, alpha);
          context.fill();
          context.restore();
        });

        state.heat += (state.heatTarget - state.heat) * 0.16;
        state.heatX += (state.heatTargetX - state.heatX) * 0.24;
        state.heatY += (state.heatTargetY - state.heatY) * 0.24;
        if (state.heat > 0.015) {
          for (let i = 0; i < 3; i++) {
            context.beginPath();
            context.arc(state.heatX, state.heatY, 6 + i * 8, 0, TAU);
            context.strokeStyle = css(TEAL, state.heat * (0.24 - i * 0.06));
            context.lineWidth = 0.7;
            context.stroke();
          }
          context.beginPath();
          context.arc(state.heatX, state.heatY, 1.7, 0, TAU);
          context.fillStyle = css('255,255,255', state.heat * 0.55);
          context.fill();
        }

        context.beginPath();
        context.arc(cx, cy, 2.1, 0, TAU);
        context.fillStyle = css(TEAL, 0.6);
        context.fill();
        context.restore();
      };

      const paintStatic = () => {
        paint(2.35);
        scopeEl.classList.add('is-live');
      };

      const frame = now => {
        state.raf = 0;
        if (!state.visible || document.hidden || reduced.matches) return;
        if (now - state.last < 30) {
          state.raf = window.requestAnimationFrame(frame);
          return;
        }
        state.last = now;
        paint((now - state.start) / 1000);
        scopeEl.classList.add('is-live');
        state.raf = window.requestAnimationFrame(frame);
      };

      const wake = () => {
        if (!state.raf && state.visible && !document.hidden && !reduced.matches) {
          state.raf = window.requestAnimationFrame(frame);
        }
      };

      const resize = () => {
        const box = scopeEl.getBoundingClientRect();
        const width = Math.max(1, Math.round(box.width || scopeEl.clientWidth || 180));
        const height = Math.max(1, Math.round(box.height || scopeEl.clientHeight || 180));
        state.width = width;
        state.height = height;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.max(1, Math.round(width * dpr));
        const pixelHeight = Math.max(1, Math.round(height * dpr));
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        if (ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (reduced.matches || document.hidden) paintStatic();
        else {
          paint((performance.now() - state.start) / 1000);
          scopeEl.classList.add('is-live');
          state.last = performance.now();
          wake();
        }
      };

      const onPointerMove = event => {
        if (reduced.matches || !fine.matches || event.pointerType !== 'mouse') return;
        const box = scopeEl.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        const cx = box.width / 2;
        const cy = box.height / 2;
        const inside = Math.hypot(x - cx, y - cy) <= Math.min(box.width, box.height) * 0.47;
        state.heatTarget = inside ? 1 : 0;
        if (inside) {
          if (state.heat < 0.02) {
            state.heatX = x;
            state.heatY = y;
          }
          state.heatTargetX = x;
          state.heatTargetY = y;
        }
      };

      const onPointerLeave = () => {
        state.heatTarget = 0;
      };

      const onMotionChange = () => {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.last = 0;
        if (reduced.matches) paintStatic();
        else wake();
      };

      const onVisibility = () => {
        if (document.hidden) {
          window.cancelAnimationFrame(state.raf);
          state.raf = 0;
          state.last = 0;
        } else {
          resize();
        }
      };

      const onBlur = () => {
        state.heatTarget = 0;
      };

      const resizeObserver = 'ResizeObserver' in window
        ? new window.ResizeObserver(() => resize())
        : null;
      resizeObserver?.observe(scopeEl);
      const intersection = 'IntersectionObserver' in window
        ? new window.IntersectionObserver(entries => {
          state.visible = entries.some(entry => entry.isIntersecting);
          if (state.visible) resize();
          else {
            window.cancelAnimationFrame(state.raf);
            state.raf = 0;
          }
        })
        : null;
      intersection?.observe(root);

      scopeEl.addEventListener('pointermove', onPointerMove, { passive: true });
      scopeEl.addEventListener('pointerleave', onPointerLeave, { passive: true });
      scopeEl.addEventListener('pointercancel', onPointerLeave, { passive: true });
      window.addEventListener('blur', onBlur);
      window.addEventListener('resize', resize, { passive: true });
      document.addEventListener('visibilitychange', onVisibility);
      reduced.addEventListener('change', onMotionChange);
      fine.addEventListener('change', onPointerLeave);

      resize();

      mounts.set(root, () => {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
        resizeObserver?.disconnect();
        intersection?.disconnect();
        scopeEl.removeEventListener('pointermove', onPointerMove);
        scopeEl.removeEventListener('pointerleave', onPointerLeave);
        scopeEl.removeEventListener('pointercancel', onPointerLeave);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibility);
        reduced.removeEventListener('change', onMotionChange);
        fine.removeEventListener('change', onPointerLeave);
        scopeEl.classList.remove('is-live');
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

  window.meTubeRadar = { mount, unmount };
})();
