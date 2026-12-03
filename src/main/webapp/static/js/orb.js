/* Orb — an iridescent gyroscope behind the login form.
 *
 * Concept adapted from React Bits Orb: https://reactbits.dev/backgrounds/orb
 * This is a clean-room Canvas 2D implementation; no React Bits source is
 * copied. The existing Glyph Ember canvas on .auth-intro is left untouched:
 * Orb lives on the form side of the split login page so both effects can
 * coexist without dimming the headline or fighting for the same canvas.
 *
 * window.meTubeOrb.mount(container) -> { destroy, pause, resume, sync }
 * window.meTubeOrb.autoMount() mounts .auth-form-wrap.
 */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (value, min, max) => value < min ? min : value > max ? max : value;
  const instances = new WeakMap();
  let active = null;

  function mount(container, options) {
    if (!container || instances.has(container)) return container ? instances.get(container) || null : null;
    const doc = container.ownerDocument || document;
    const win = doc.defaultView || global;
    const authPage = container.closest('#auth-page') || doc.querySelector('#auth-page');
    const reduced = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;

    const canvas = doc.createElement('canvas');
    canvas.className = 'orb-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('role', 'presentation');
    container.classList.add('has-orb');
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      canvas.remove();
      container.classList.remove('has-orb');
      return null;
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let cx = 0;
    let cy = 0;
    let base = 0;
    let running = false;
    let raf = 0;
    let last = 0;
    let disposed = false;
    let targetX = 0;
    let targetY = 0;
    let shiftX = 0;
    let shiftY = 0;

    function resize() {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(win.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = width * 0.5;
      cy = height * 0.46;
      base = width < 4 || height < 4 ? 0 : Math.max(72, Math.min(width * 0.48, height * 0.36));
      if (base === 0) stop();
    }

    function draw(now) {
      if (width < 4 || height < 4 || base <= 0) return;
      const t = (Number.isFinite(now) ? now : 0) / 1000;
      shiftX += (targetX * width * 0.032 - shiftX) * 0.07;
      shiftY += (targetY * height * 0.024 - shiftY) * 0.07;
      const x = cx + shiftX;
      const y = cy + shiftY;
      const breathe = 1 + Math.sin(t * 0.62) * 0.022;
      const radius = base * breathe;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      const halo = ctx.createRadialGradient(x, y, radius * 0.1, x, y, radius * 1.9);
      halo.addColorStop(0, 'rgba(255,58,96,.22)');
      halo.addColorStop(0.34, 'rgba(255,43,61,.12)');
      halo.addColorStop(0.66, 'rgba(111,231,255,.055)');
      halo.addColorStop(1, 'rgba(5,4,6,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);

      const sphereRadius = radius * 0.72;
      const sphere = ctx.createRadialGradient(
        x - sphereRadius * 0.34, y - sphereRadius * 0.4, sphereRadius * 0.08,
        x, y, sphereRadius * 1.05
      );
      sphere.addColorStop(0, 'rgba(255,244,247,.52)');
      sphere.addColorStop(0.18, 'rgba(255,162,182,.34)');
      sphere.addColorStop(0.46, 'rgba(255,59,96,.18)');
      sphere.addColorStop(0.74, 'rgba(102,20,48,.18)');
      sphere.addColorStop(1, 'rgba(5,4,6,0)');
      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(x, y, sphereRadius, 0, TAU);
      ctx.fill();

      const rings = [];
      for (let i = 0; i < 9; i++) {
        const phase = t * (0.16 + i * 0.012) + i * 0.74;
        const rx = radius * (0.74 + i * 0.045);
        const ry = rx * (0.22 + 0.035 * Math.sin(t * 0.4 + i * 1.3));
        const rotation = phase * (i % 2 ? -1 : 1) + Math.sin(t * 0.27 + i) * 0.18;
        rings.push({ rx, ry, rotation, phase });
        const ring = ctx.createLinearGradient(x - rx, y - ry, x + rx, y + ry);
        ring.addColorStop(0, 'rgba(255,43,61,0)');
        ring.addColorStop(0.24, i % 2 ? 'rgba(111,231,255,.34)' : 'rgba(255,77,141,.42)');
        ring.addColorStop(0.52, 'rgba(255,238,242,.58)');
        ring.addColorStop(0.78, i % 2 ? 'rgba(228,188,126,.3)' : 'rgba(111,231,255,.28)');
        ring.addColorStop(1, 'rgba(255,43,61,0)');

        ctx.strokeStyle = ring;
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rotation, 0, TAU);
        ctx.stroke();

        ctx.globalAlpha = 0.62;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rotation, 0, TAU);
        ctx.stroke();

        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rotation, Math.PI * 0.15 + phase * 0.1, Math.PI * 0.7 + phase * 0.1);
        ctx.stroke();
      }

      for (let i = 0; i < 6; i++) {
        const ring = rings[i % 3 === 0 ? 4 : i % 3 === 1 ? 6 : 8];
        const local = t * (0.3 + i * 0.026) + i * 1.9;
        const px = x + Math.cos(local) * ring.rx * Math.cos(ring.rotation)
          - Math.sin(local) * ring.ry * Math.sin(ring.rotation);
        const py = y + Math.cos(local) * ring.rx * Math.sin(ring.rotation)
          + Math.sin(local) * ring.ry * Math.cos(ring.rotation);
        const dot = ctx.createRadialGradient(px, py, 0, px, py, 10);
        dot.addColorStop(0, 'rgba(255,248,250,.9)');
        dot.addColorStop(0.35, i % 2 ? 'rgba(111,231,255,.6)' : 'rgba(255,95,125,.6)');
        dot.addColorStop(1, 'rgba(255,43,61,0)');
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = dot;
        ctx.beginPath();
        ctx.arc(px, py, 10, 0, TAU);
        ctx.fill();
      }

      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, sphereRadius * 0.8, Math.PI * 1.08, Math.PI * 1.38);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function frame(now) {
      if (!running) return;
      raf = win.requestAnimationFrame(frame);
      if (last && now - last > 0 && now - last < 7.5) return;
      last = now;
      draw(now);
    }

    function start() {
      if (running || disposed || (reduced && reduced.matches)) return;
      running = true;
      last = win.performance.now();
      raf = win.requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
    }

    function pageVisible() {
      return !doc.hidden && !(authPage && authPage.hidden);
    }

    function sync() {
      if (disposed) return;
      if (!pageVisible()) {
        stop();
        return;
      }
      if (width < 4 || height < 4 || base <= 0) resize();
      if (reduced && reduced.matches) {
        stop();
        draw(win.performance.now());
      } else {
        start();
      }
    }

    function onPointerMove(event) {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      targetY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    }

    function onPointerLeave() {
      targetX = 0;
      targetY = 0;
    }

    function handleResize() {
      resize();
      sync();
    }

    function onMotionPreference() {
      sync();
    }

    const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(handleResize) : null;
    if (observer) observer.observe(container);
    else win.addEventListener('resize', handleResize);

    const mutation = authPage ? new win.MutationObserver(sync) : null;
    if (mutation) mutation.observe(authPage, { attributes: true, attributeFilter: ['hidden'] });

    doc.addEventListener('visibilitychange', sync);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotionPreference);
    container.addEventListener('pointermove', onPointerMove, { passive: true });
    container.addEventListener('pointerleave', onPointerLeave);

    resize();
    sync();

    const api = {
      destroy() {
        if (disposed) return;
        disposed = true;
        stop();
        if (observer) observer.disconnect();
        else win.removeEventListener('resize', handleResize);
        if (mutation) mutation.disconnect();
        doc.removeEventListener('visibilitychange', sync);
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotionPreference);
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerleave', onPointerLeave);
        canvas.remove();
        container.classList.remove('has-orb');
        instances.delete(container);
        if (active === api) active = null;
      },
      pause: stop,
      resume: sync,
      sync
    };
    instances.set(container, api);
    active = api;
    return api;
  }

  function autoMount() {
    if (document.documentElement.dataset.ambient === 'calm') return;
    const wrap = document.querySelector('.auth-form-wrap');
    if (wrap && !wrap.querySelector('.orb-canvas')) mount(wrap);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, { once: true });
  else autoMount();

  global.meTubeOrb = { mount, autoMount, version: '1.0.0', get active() { return active; } };
})(window);
