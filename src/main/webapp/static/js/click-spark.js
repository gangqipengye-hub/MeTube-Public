/* Click Spark — a short starburst on real interface actions.
 *
 * Concept adapted from React Bits Click Spark:
 * https://reactbits.dev/animations/click-spark
 * Clean-room Canvas 2D implementation; no React Bits source is copied.
 * One fixed canvas is reused for the whole app. Clicks inside a native
 * <dialog> are skipped because the modal paints in the browser top layer,
 * above any page-level canvas.
 */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;
  const COLORS = ['#ff5d73', '#ffd9c7', '#6fe7ff', '#fff6f8'];
  const MAX_SPARKS = 160;
  const PER_CLICK = 10;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let instance = null;

  function mount() {
    if (instance) return instance;
    const doc = global.document;
    const canvas = doc.createElement('canvas');
    canvas.className = 'click-spark-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('role', 'presentation');
    doc.body.appendChild(canvas);
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      canvas.remove();
      return null;
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let running = false;
    let last = 0;
    let lastPaint = 0;
    let disposed = false;
    const sparks = [];

    function resize() {
      width = Math.max(1, global.innerWidth || doc.documentElement.clientWidth || 1);
      height = Math.max(1, global.innerHeight || doc.documentElement.clientHeight || 1);
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function render(now) {
      raf = 0;
      if (lastPaint && now - lastPaint > 0 && now - lastPaint < 7.5) {
        if (sparks.length && !doc.hidden && !(reduced && reduced.matches)) {
          raf = global.requestAnimationFrame(render);
        }
        return;
      }
      lastPaint = now;
      const dt = Math.min(34, Math.max(0, now - last)) / 16.667;
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = sparks.length - 1; i >= 0; i--) {
        const spark = sparks[i];
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        const drag = Math.pow(0.94, dt);
        spark.vx *= drag;
        spark.vy = spark.vy * drag + 0.035 * dt;
        spark.life -= spark.decay * dt;
        if (spark.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, spark.life));
        ctx.strokeStyle = spark.color;
        ctx.lineWidth = spark.width * spark.life;
        ctx.beginPath();
        ctx.moveTo(spark.x, spark.y);
        ctx.lineTo(spark.x - spark.vx * 2.8, spark.y - spark.vy * 2.8);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (sparks.length && !doc.hidden && !(reduced && reduced.matches)) {
        raf = global.requestAnimationFrame(render);
        running = true;
      } else {
        running = false;
        if (!sparks.length) ctx.clearRect(0, 0, width, height);
      }
    }

    function burst(x, y) {
      if (disposed || doc.hidden || (reduced && reduced.matches)) return;
      if (!sparks.length) resize();
      if (sparks.length > MAX_SPARKS - PER_CLICK) sparks.splice(0, sparks.length - (MAX_SPARKS - PER_CLICK));
      for (let i = 0; i < PER_CLICK; i++) {
        const angle = (TAU * i) / PER_CLICK + Math.random() * 0.32;
        const speed = 1.5 + Math.random() * 2.6;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          decay: 0.018 + Math.random() * 0.014,
          width: 1 + Math.random() * 1.2,
          color: COLORS[(Math.random() * COLORS.length) | 0]
        });
      }
      if (!running) {
        running = true;
        last = global.performance.now();
        lastPaint = 0;
        raf = global.requestAnimationFrame(render);
      }
    }

    function onClick(event) {
      if (disposed || event.button > 0 || event.defaultPrevented) return;
      const target = event.target;
      const trigger = target && target.closest
        ? target.closest('button, a[href], [role="button"], [data-click-spark]')
        : null;
      if (!trigger || trigger.disabled || trigger.getAttribute('aria-disabled') === 'true') return;
      if (trigger.closest('dialog')) return;
      if (reduced && reduced.matches) return;
      let x = event.clientX;
      let y = event.clientY;
      if (event.detail === 0 || (!x && !y)) {
        const rect = trigger.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
      burst(x, y);
    }

    function clear() {
      sparks.length = 0;
      if (raf) global.cancelAnimationFrame(raf);
      raf = 0;
      running = false;
      lastPaint = 0;
      if (width) ctx.clearRect(0, 0, width, height);
    }

    function onVisibility() {
      if (doc.hidden) clear();
    }

    function onMotion() {
      if (reduced && reduced.matches) clear();
    }

    function onResize() {
      resize();
      ctx.clearRect(0, 0, width, height);
    }

    global.addEventListener('resize', onResize);
    global.document.addEventListener('visibilitychange', onVisibility);
    global.addEventListener('pagehide', clear);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotion);
    global.document.addEventListener('click', onClick);

    resize();
    instance = {
      canvas,
      burst,
      clear,
      destroy() {
        if (disposed) return;
        disposed = true;
        clear();
        global.removeEventListener('resize', onResize);
        global.document.removeEventListener('visibilitychange', onVisibility);
        global.removeEventListener('pagehide', clear);
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotion);
        global.document.removeEventListener('click', onClick);
        canvas.remove();
        instance = null;
      }
    };
    return instance;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();

  global.meTubeClickSpark = {
    mount,
    unmount() { if (instance) instance.destroy(); },
    burst(x, y) { if (instance) instance.burst(x, y); },
    get active() { return instance; }
  };
})(window);
