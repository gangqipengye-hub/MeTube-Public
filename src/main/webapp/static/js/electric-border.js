/* ElectricBorder: canvas-2d arcs that run along the player frame on hover or
   keyboard focus. A short welcome burst plays once, then the loop sleeps
   until the next interaction. Reduced motion gets no canvas at all. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const RED = 'rgba(255, 92, 116, .92)';
  const TEAL = 'rgba(118, 240, 220, .88)';

  function bind(wrap) {
    if (!wrap || reduced.matches) return () => {};
    const canvas = document.createElement('canvas');
    canvas.className = 'electric-border-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    wrap.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return () => {}; }

    let width = 0, height = 0, points = [], raf = 0, active = false, idleUntil = 0;
    let previous = 0, hovered = false, disposed = false;
    const sparks = Array.from({ length: 9 }, (_, index) => ({
      position: index / 9 + Math.random() * .05,
      speed: .00009 + Math.random() * .00013,
      direction: index % 3 === 0 ? -1 : 1,
      phase: Math.random() * Math.PI * 2,
      warm: index % 2 === 0
    }));

    function buildPerimeter() {
      const limit = Math.min(16, width / 2, height / 2);
      const step = 3;
      const pts = [];
      const line = (x1, y1, x2, y2) => {
        const count = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step));
        for (let i = 0; i < count; i++) {
          const t = i / count;
          pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
        }
      };
      const arc = (cx, cy, from, to) => {
        const count = Math.max(2, Math.ceil((limit * Math.abs(to - from)) / step));
        for (let i = 0; i <= count; i++) {
          const angle = from + ((to - from) * i) / count;
          pts.push([cx + Math.cos(angle) * limit, cy + Math.sin(angle) * limit]);
        }
      };
      line(limit, 0, width - limit, 0);
      arc(width - limit, limit, -Math.PI / 2, 0);
      line(width, limit, width, height - limit);
      arc(width - limit, height - limit, 0, Math.PI / 2);
      line(width - limit, height, limit, height);
      arc(limit, height - limit, Math.PI / 2, Math.PI);
      line(0, height - limit, 0, limit);
      arc(limit, limit, Math.PI, Math.PI * 1.5);
      points = pts.length ? pts : [[0, 0]];
    }

    function resize() {
      const rect = wrap.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildPerimeter();
    }

    function draw(now) {
      raf = 0;
      if (disposed) return;
      if (!active && now > idleUntil) {
        ctx.clearRect(0, 0, width, height);
        wrap.classList.remove('is-electric-active');
        previous = 0;
        return;
      }
      const delta = previous ? Math.min(48, now - previous) : 16;
      previous = now;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      const total = points.length;
      for (const spark of sparks) {
        spark.position = (spark.position + spark.speed * delta * (spark.direction > 0 ? 1 : .85)) % 1;
        if (spark.position < 0) spark.position += 1;
        const head = Math.floor(spark.position * total);
        const trail = Math.min(24, total);
        ctx.beginPath();
        for (let step = 0; step < trail; step++) {
          const index = ((head - step * spark.direction) % total + total) % total;
          const point = points[index];
          const weight = step / trail;
          const jitter = Math.sin(now * .012 + step * 1.4 + spark.phase) * 1.5 * weight;
          const sway = Math.cos(now * .009 + step * 1.1 + spark.phase) * 1.3 * weight;
          const x = point[0] + jitter;
          const y = point[1] + sway;
          if (step) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.strokeStyle = spark.warm ? RED : TEAL;
        ctx.lineWidth = 1.25;
        ctx.shadowBlur = 7;
        ctx.shadowColor = spark.warm ? 'rgba(239,35,60,.65)' : 'rgba(90,230,210,.6)';
        ctx.globalAlpha = .9;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    }

    function ensure() {
      if (raf || disposed || document.hidden) return;
      previous = 0;
      raf = requestAnimationFrame(draw);
    }

    function activate() {
      if (disposed) return;
      active = true;
      idleUntil = 0;
      wrap.classList.add('is-electric-active');
      ensure();
    }

    function deactivate() {
      if (disposed) return;
      active = false;
      idleUntil = performance.now() + 380;
      ensure();
    }

    const enter = () => { hovered = true; activate(); };
    const leave = () => { hovered = false; deactivate(); };
    const focusIn = () => activate();
    const focusOut = () => { if (!hovered) deactivate(); };
    const visibility = () => {
      if (document.hidden) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        ctx.clearRect(0, 0, width, height);
        wrap.classList.remove('is-electric-active');
      } else if (hovered) {
        activate();
      }
    };

    const observer = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
    observer?.observe(wrap);
    wrap.addEventListener('pointerenter', enter);
    wrap.addEventListener('pointerleave', leave);
    wrap.addEventListener('focusin', focusIn);
    wrap.addEventListener('focusout', focusOut);
    document.addEventListener('visibilitychange', visibility);
    resize();
    if (!reduced.matches) {
      const welcome = setTimeout(() => {
        if (!hovered) {
          activate();
          setTimeout(() => { if (!hovered) deactivate(); }, 1300);
        }
      }, 420);
      canvas.dataset.welcome = String(welcome);
    }

    return () => {
      disposed = true;
      active = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(Number(canvas.dataset.welcome) || 0);
      observer?.disconnect();
      wrap.removeEventListener('pointerenter', enter);
      wrap.removeEventListener('pointerleave', leave);
      wrap.removeEventListener('focusin', focusIn);
      wrap.removeEventListener('focusout', focusOut);
      document.removeEventListener('visibilitychange', visibility);
      canvas.remove();
      wrap.classList.remove('is-electric-active');
    };
  }

  window.meTubeElectric = { bind };
})();
