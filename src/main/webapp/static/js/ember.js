/* Glyph Ember - a dependency-free ASCII fire bed for the login hero.
 *
 * Clean-room implementation of the "white-hot bed of glyphs" idea; it does not
 * include code from React Bits Pro. A low-resolution heat field is advected
 * upward through a glyph grid, with sparks/smoke particles layered on top.
 *
 * window.meTubeEmber.mount(container, options) -> { destroy, pause, resume }
 * Auto-mounts on .auth-intro so app.js stays untouched.
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    preset: 'Spirit', mode: 'Auto', charset: 'Dense',
    body: '#ff1f3d', core: '#ff8a5c', background: '#050406',
    glyphSize: 11, spacing: 1, height: 0.45,
    fuel: 1, turbulence: 0.6, wind: 0.15, flicker: 0.5,
    sparks: 0.5, smoke: 0.35, pulse: 0, speed: 1, glow: 0.35,
    intensity: 1, snuffRadius: 70, snuffStrength: 0.8, stokeStrength: 1,
    snuff: true, clickStoke: true, interactive: true, paused: false
  };

  const CHARSETS = {
    dense: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%&*+=-<>/\\|^~',
    symbols: '#@%&*+=~^!?/\\|<>',
    blocks: '█▓▒░▀▄▌▐'
  };
  const SPARK_CHARS = '*+·.';
  const SMOKE_CHARS = '·.~';

  const clamp = (value, min, max) => value < min ? min : value > max ? max : value;

  function hexToRgb(hex) {
    const value = String(hex || '').replace('#', '');
    const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
    const number = parseInt(full, 16);
    return Number.isFinite(number) ? [(number >> 16) & 255, (number >> 8) & 255, number & 255] : [255, 31, 61];
  }

  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function buildPalette(bodyHex, coreHex) {
    const body = hexToRgb(bodyHex);
    const core = hexToRgb(coreHex);
    const white = [255, 246, 250];
    const palette = [];
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const rgb = t < 0.55 ? mix(body, core, t / 0.55) : mix(core, white, (t - 0.55) / 0.45);
      palette.push(`rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`);
    }
    return palette;
  }

  function mount(container, options) {
    if (!container || container.querySelector('.ember-canvas')) return null;
    const opts = Object.assign({}, DEFAULTS, options || {});
    const charset = CHARSETS[String(opts.charset || 'dense').toLowerCase()] || CHARSETS.dense;
    const palette = buildPalette(opts.body, opts.core);
    const authPage = container.closest('#auth-page') || document.querySelector('#auth-page');
    const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

    const canvas = document.createElement('canvas');
    canvas.className = 'ember-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('role', 'presentation');
    container.classList.add('has-ember');
    container.style.setProperty('--ember-bg', opts.background);
    container.style.setProperty('--ember-glow', String(opts.glow));
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      canvas.remove();
      container.classList.remove('has-ember');
      return null;
    }

    let width = 0, height = 0, dpr = 1, cell = Math.max(6, opts.glyphSize * opts.spacing);
    let cols = 0, rows = 0, flameRows = 0;
    let heat = new Float32Array(0);
    let next = new Float32Array(0);
    let sparks = [];
    let smoke = [];
    let stokes = [];
    let pointer = null;
    let frameIndex = 0;
    let raf = 0;
    let running = false;
    let last = 0;
    let disposed = false;

    function resize() {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      cell = Math.max(6, opts.glyphSize * opts.spacing);
      dpr = Math.min(global.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (width < 2 || height < 2) {
        cols = rows = flameRows = 0;
        heat = new Float32Array(0);
        next = new Float32Array(0);
        return;
      }
      cols = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      flameRows = Math.max(5, Math.floor(rows * clamp(opts.height, 0.15, 0.9)));
      heat = new Float32Array(cols * rows);
      next = new Float32Array(cols * rows);
      ctx.font = opts.glyphSize + 'px "Noto Sans SC","Microsoft YaHei","PingFang SC",Arial,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    function seed() {
      for (let x = 0; x < cols; x++) {
        heat[x] = 0.88 + Math.random() * 0.12;
        heat[cols + x] = 0.5 + Math.random() * 0.3;
      }
    }

    function spawn() {
      if (Math.random() < opts.sparks * 1.25) {
        sparks.push({
          x: Math.random() * cols,
          y: Math.random() * 2,
          vx: (Math.random() - 0.5) * 0.6 + opts.wind * 0.8,
          vy: 1.1 + Math.random() * 1.7,
          life: 1,
          char: SPARK_CHARS[(Math.random() * SPARK_CHARS.length) | 0]
        });
      }
      if (Math.random() < opts.smoke * 0.4) {
        smoke.push({
          x: Math.random() * cols,
          y: flameRows * 0.7 + Math.random() * 6,
          vx: (Math.random() - 0.5) * 0.2 + opts.wind * 0.3,
          vy: 0.12 + Math.random() * 0.25,
          life: 1,
          char: SMOKE_CHARS[(Math.random() * SMOKE_CHARS.length) | 0]
        });
      }
    }

    function update() {
      if (cols < 2 || rows < 2 || flameRows < 2) return;
      const now = performance.now();
      const t = now / 1000 * opts.speed;
      next.fill(0);

      // White-hot bed: the bottom rows are re-seeded with a flickering fuel.
      const flicker = 1 + Math.sin(t * 8.4) * 0.08 * opts.flicker;
      for (let x = 0; x < cols; x++) {
        const bed = (1.18 + Math.sin(x * 0.7 + t * 5.2) * 0.05) * flicker * opts.fuel;
        next[x] = Math.max(next[x], bed);
        next[cols + x] = Math.max(next[cols + x], bed * 0.55);
        if (Math.random() < 0.06 * opts.fuel) next[cols + x] = Math.min(1.3, next[cols + x] + Math.random() * 0.55);
      }

      // Upward advection: each row samples the row below with wind and turbulence.
      for (let y = 1; y < flameRows; y++) {
        const lean = Math.round(opts.wind * (y / flameRows) * 18);
        for (let x = 0; x < cols; x++) {
          const wobble = Math.sin(x * 0.19 + y * 0.17 - t * 1.6) + Math.sin(x * 0.07 - y * 0.11 + t * 0.9);
          const sx = ((x - lean + Math.round(wobble * 0.5 * opts.turbulence * 3)) % cols + cols) % cols;
          const below = (y - 1) * cols;
          let value = next[below + sx] * 0.55
            + next[below + ((sx - 1 + cols) % cols)] * 0.18
            + next[below + ((sx + 1) % cols)] * 0.18
            + next[below + ((sx + 2) % cols)] * 0.04;
          value *= 0.985 - (y / flameRows) * 0.02;
          value *= 0.78 + Math.sin(x * 0.6 + y * 0.18 - t * 3.2) * 0.22;
          const cap = flameRows * (0.5 + 0.42 * (0.5 + 0.5 * Math.sin(x * 0.23 + t * 0.55) * Math.sin(x * 0.09 - t * 0.35)));
          if (y > cap) value *= 0.5;
          next[y * cols + x] = value;
        }
      }

      // Click stoke: a short-lived heat packet around the pointer.
      for (const stoke of stokes) {
        const radius = Math.max(2, Math.round(26 / cell));
        const cx = Math.round(stoke.x);
        const cy = Math.round(stoke.y);
        for (let y = Math.max(0, cy - radius); y <= Math.min(flameRows - 1, cy + radius); y++) {
          for (let x = Math.max(0, cx - radius); x <= Math.min(cols - 1, cx + radius); x++) {
            const dx = x - cx, dy = y - cy;
            const distance = Math.sqrt(dx * dx + dy * dy);
            if (distance > radius) continue;
            next[y * cols + x] += stoke.life * opts.stokeStrength * (1 - distance / radius) * 0.9;
          }
        }
        stoke.life -= 0.035;
      }
      stokes = stokes.filter((stoke) => stoke.life > 0);

      // Snuff: the pointer carves a cool pocket into the flame.
      if (pointer && opts.snuff && opts.interactive) {
        const radius = opts.snuffRadius / cell;
        const px = pointer.x / cell;
        const py = pointer.y / cell;
        const radiusSquared = radius * radius;
        for (let y = Math.max(0, Math.floor(py - radius)); y <= Math.min(flameRows - 1, Math.ceil(py + radius)); y++) {
          for (let x = Math.max(0, Math.floor(px - radius)); x <= Math.min(cols - 1, Math.ceil(px + radius)); x++) {
            const dx = x - px, dy = y - py;
            const distance = dx * dx + dy * dy;
            if (distance > radiusSquared) continue;
            next[y * cols + x] *= 1 - opts.snuffStrength * 0.32 * (1 - distance / radiusSquared);
          }
        }
      }

      const swap = heat;
      heat = next;
      next = swap;

      for (const spark of sparks) {
        spark.x += spark.vx;
        spark.y += spark.vy;
        spark.vy += 0.015;
        spark.life -= 0.022;
        if (pointer && opts.snuff && Math.hypot(spark.x * cell - pointer.x, spark.y * cell - pointer.y) < opts.snuffRadius) spark.life -= 0.06;
      }
      for (const puff of smoke) {
        puff.x += puff.vx;
        puff.y += puff.vy;
        puff.life -= 0.008;
      }
      sparks = sparks.filter((spark) => spark.life > 0 && spark.y < rows + 2);
      smoke = smoke.filter((puff) => puff.life > 0 && puff.y < rows + 4);
      spawn();
      frameIndex++;
    }

    function draw() {
      if (width < 2 || height < 2) return;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      const glow = opts.glow * opts.intensity;
      if (glow > 0) {
        const gradient = ctx.createRadialGradient(width * 0.5, height, 0, width * 0.5, height, Math.max(width, height) * 0.58);
        gradient.addColorStop(0, 'rgba(255,119,139,' + (0.2 * glow).toFixed(3) + ')');
        gradient.addColorStop(0.48, 'rgba(123,61,255,' + (0.1 * glow).toFixed(3) + ')');
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
      }

      const time = performance.now() / 1000 * opts.speed;
      const flicker = 1 + Math.sin(time * 10.7) * 0.05 * opts.flicker;
      const pulse = opts.pulse ? 1 + Math.sin(time * 2.1) * 0.15 * opts.pulse : 1;
      for (let y = 0; y < flameRows; y++) {
        for (let x = 0; x < cols; x++) {
          const value = heat[y * cols + x] * flicker * pulse;
          if (value < 0.08) continue;
          const bucket = Math.min(11, Math.floor(value * 12));
          ctx.fillStyle = palette[bucket];
          ctx.globalAlpha = Math.min(1, (0.16 + value * 0.88) * opts.intensity);
          ctx.fillText(charset[(x * 3 + y * 7 + ((frameIndex >> 2) + y)) % charset.length], x * cell + cell * 0.5, height - (y + 1) * cell);
        }
      }

      ctx.font = opts.glyphSize + 'px "Noto Sans SC","Microsoft YaHei","PingFang SC",Arial,sans-serif';
      for (const spark of sparks) {
        ctx.globalAlpha = clamp(spark.life, 0, 1) * opts.intensity;
        ctx.fillStyle = spark.life > 0.65 ? 'rgb(255,244,248)' : 'rgb(255,119,139)';
        ctx.fillText(spark.char, spark.x * cell, height - spark.y * cell);
      }
      for (const puff of smoke) {
        ctx.globalAlpha = clamp(puff.life, 0, 1) * 0.1 * opts.smoke * opts.intensity;
        ctx.fillStyle = 'rgb(201,166,255)';
        ctx.fillText(puff.char, puff.x * cell, height - puff.y * cell);
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      update();
      draw();
    }

    function start() {
      if (running || disposed || opts.paused || (reduced && reduced.matches)) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    function visible() {
      return !document.hidden && !(authPage && authPage.hidden);
    }

    function sync() {
      if (opts.paused || (reduced && reduced.matches) || !visible()) stop();
      else start();
    }

    function onMove(event) {
      if (!opts.interactive) return;
      const rect = canvas.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: rect.bottom - event.clientY };
    }

    function onLeave() {
      pointer = null;
    }

    function onDown(event) {
      if (!opts.interactive || !opts.clickStoke) return;
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) / cell;
      const y = (rect.bottom - event.clientY) / cell;
      stokes.push({ x, y, life: 1 });
      for (let i = 0; i < 12; i++) {
        sparks.push({
          x: x + (Math.random() - 0.5) * 2,
          y: y + (Math.random() - 0.5) * 2,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 1 + Math.random() * 2,
          life: 1,
          char: SPARK_CHARS[(Math.random() * SPARK_CHARS.length) | 0]
        });
      }
    }

    function onMotionPreference() {
      if (reduced && reduced.matches) {
        stop();
        if (cols > 1) {
          for (let i = 0; i < 12; i++) update();
          draw();
        }
      } else sync();
    }

    function handleResize() {
      resize();
      if (reduced && reduced.matches && cols > 1) {
        for (let i = 0; i < 12; i++) update();
        draw();
      }
    }

    const observer = 'ResizeObserver' in global ? new global.ResizeObserver(handleResize) : null;
    if (observer) observer.observe(container);
    else global.addEventListener('resize', handleResize);

    const mutation = authPage ? new MutationObserver(sync) : null;
    if (mutation) mutation.observe(authPage, { attributes: true, attributeFilter: ['hidden'] });

    document.addEventListener('visibilitychange', sync);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotionPreference);
    if (opts.interactive) {
      canvas.addEventListener('pointermove', onMove, { passive: true });
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('pointerdown', onDown);
    }

    resize();
    seed();
    if (reduced && reduced.matches) {
      for (let i = 0; i < 14; i++) update();
      draw();
    } else {
      sync();
    }

    return {
      destroy() {
        if (disposed) return;
        disposed = true;
        stop();
        if (observer) observer.disconnect();
        else global.removeEventListener('resize', handleResize);
        if (mutation) mutation.disconnect();
        document.removeEventListener('visibilitychange', sync);
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotionPreference);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerleave', onLeave);
        canvas.removeEventListener('pointerdown', onDown);
        canvas.remove();
        container.classList.remove('has-ember');
        container.style.removeProperty('--ember-bg');
        container.style.removeProperty('--ember-glow');
      },
      pause: stop,
      resume: sync,
      options: opts
    };
  }

  function autoMount() {
    if (document.documentElement.dataset.ambient === 'calm') return;
    const intro = document.querySelector('.auth-intro');
    if (intro && !intro.querySelector('.ember-canvas')) mount(intro);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, { once: true });
  else autoMount();

  global.meTubeEmber = { mount, autoMount, version: '1.1.0' };
})(window);
