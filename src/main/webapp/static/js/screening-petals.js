/* Page-scoped sakura petals for the screening room.
   The canvas only animates while its hero is visible; route changes unmount it. */
(() => {
  'use strict';
  if (window.meTubeScreeningPetals) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let current = null;

  function unmount() {
    if (!current) return;
    current.cleanup();
    current = null;
  }

  function mount(scope) {
    const canvas = scope?.querySelector?.('[data-screening-petals]');
    if (!canvas) return;
    unmount();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const host = canvas.parentElement;
    let width = 0;
    let height = 0;
    let petals = [];
    let raf = 0;
    let running = false;
    let visible = true;
    let last = 0;
    let lastPaint = 0;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const random = (min, max) => min + Math.random() * (max - min);
    const TAU = Math.PI * 2;

    function make(initial) {
      return {
        x: random(0, width),
        y: initial ? random(0, height) : random(-40, -10),
        size: random(4.5, 9.5),
        speed: random(.25, .7),
        drift: random(.2, .8),
        phase: random(0, Math.PI * 2),
        spin: random(-.012, .012),
        angle: random(0, Math.PI * 2),
        warm: Math.random() < .5
      };
    }

    function seed() {
      const count = Math.min(28, Math.max(8, Math.round(width / 52)));
      petals = Array.from({ length: count }, () => make(true));
    }

    function draw(dt) {
      ctx.clearRect(0, 0, width, height);
      const moving = !reduced.matches && dt;
      const step = moving ? Math.min(3, dt / 16.67) : 0;
      for (const petal of petals) {
        if (moving) {
          petal.y += petal.speed * step;
          petal.phase += .012 * step;
          petal.angle += petal.spin * step;
          petal.x += Math.sin(petal.phase) * petal.drift * step;
          if (petal.y > height + 24) Object.assign(petal, make(false));
          if (petal.x < -24) petal.x = width + 24;
          if (petal.x > width + 24) petal.x = -24;
        }
      }
      for (const warm of [true, false]) {
        ctx.fillStyle = warm ? 'rgba(255, 205, 178, .50)' : 'rgba(255, 168, 196, .62)';
        ctx.beginPath();
        for (const petal of petals) {
          if (petal.warm !== warm) continue;
          // moveTo each petal's own start point so the batched fill treats every
          // ellipse as a separate subpath — otherwise the arcs chain into one
          // polygon and fill() paints large connecting wedges across the hero.
          ctx.moveTo(petal.x + petal.size * Math.cos(petal.angle), petal.y + petal.size * Math.sin(petal.angle));
          ctx.ellipse(petal.x, petal.y, petal.size, petal.size * .52, petal.angle, 0, TAU);
        }
        ctx.fill();
      }
    }

    function frame(now) {
      if (!running) return;
      if (now - lastPaint < 15) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = now - (last || now);
      last = now;
      lastPaint = now;
      draw(dt);
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || reduced.matches || document.hidden || !visible) return;
      running = true;
      last = performance.now();
      lastPaint = 0;
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    function resize() {
      const rect = host.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
      draw(0);
    }

    function onVisibility() {
      if (document.hidden) stop();
      else start();
    }

    function onMotion() {
      if (reduced.matches) {
        stop();
        draw(0);
      } else {
        start();
      }
    }

    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) start();
      else stop();
    }) : null;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    io?.observe(host);
    ro?.observe(host);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    reduced.addEventListener('change', onMotion);
    resize();
    start();

    current = {
      cleanup() {
        stop();
        io?.disconnect();
        ro?.disconnect();
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibility);
        reduced.removeEventListener('change', onMotion);
        ctx.clearRect(0, 0, width, height);
      }
    };
  }

  window.meTubeScreeningPetals = { mount, unmount };
})();
