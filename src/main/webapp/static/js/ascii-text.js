/* ASCII brand text.
   Concept adapted from React Bits ASCIIText:
   https://reactbits.dev/components/ascii-text
   Native 2D-canvas port for the footer brand. A high-resolution raster of the
   word is area-averaged down to an ASCII cell grid: the footer is far smaller
   than the reference hero, and a glyph-per-pixel mask would collapse the
   letterforms into noise. Cells map coverage to dense, mid and edge glyph
   tiers, so the word still reads while a slow wave and shimmer run through
   it. Hovering scrambles the cells near the pointer. The real link text stays
   in the DOM for assistive tech and is only visually clipped once the canvas
   is live. Reduced motion gets one static frame. */
(() => {
  'use strict';
  if (window.meTubeAsciiText) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mounts = new Map();
  const CELL = 3;
  const ROW = 4;
  const FPS = 20;
  const INK = ['#', '%', '@', '&', 'W', 'M'];
  const MID = ['+', '*', '='];
  const EDGE = ['.', ':', '-'];
  const NOISE = '!<>-_\\/[]{}=+*^?#$%&@0123456789abcdefghijklmnopqrstuvwxyz';
  const RAMP = [[255, 139, 157], [255, 213, 168], [143, 240, 216]];

  const hash = (x, y) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));
  const tier = alpha => {
    if (alpha > 0.55) return INK;
    if (alpha > 0.32) return MID;
    if (alpha > 0.12) return EDGE;
    return null;
  };

  function bind(el) {
    const canvas = el.querySelector('.footer-ascii');
    const text = el.querySelector('.footer-brand-text');
    const ctx = canvas?.getContext?.('2d');
    if (!ctx || !text) return null;
    const value = el.dataset.asciiValue || text.textContent.trim() || 'MeTube';
    let cols = 0;
    let rows = 0;
    let mask = null;
    let raf = 0;
    let last = 0;
    let time = 0;
    let tick = 0;
    let born = 0;
    let visible = false;
    let hovered = false;
    let px = -99;
    let py = -99;
    let live = false;
    let alive = true;

    function build() {
      const width = el.clientWidth || 300;
      const height = el.clientHeight || 48;
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      cols = Math.max(40, Math.floor(width / CELL));
      rows = Math.max(7, Math.floor(height / ROW));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      const hi = document.createElement('canvas');
      hi.width = 1000;
      hi.height = 480;
      const h = hi.getContext('2d');
      if (!h) return false;
      const fontPx = Math.max(120, rows * 26);
      h.font = `600 ${fontPx}px "Noto Sans SC","Microsoft YaHei",sans-serif`;
      h.textAlign = 'center';
      h.textBaseline = 'middle';
      h.fillStyle = '#fff';
      h.fillText(value, hi.width / 2, hi.height / 2);

      const pixels = h.getImageData(0, 0, hi.width, hi.height).data;
      let x0 = hi.width;
      let y0 = hi.height;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < hi.height; y++) {
        for (let x = 0; x < hi.width; x++) {
          if (pixels[(y * hi.width + x) * 4 + 3] < 28) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (x1 < x0 || y1 < y0) return false;
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;

      const off = document.createElement('canvas');
      off.width = cols;
      off.height = rows;
      const m = off.getContext('2d');
      if (!m) return false;
      m.imageSmoothingEnabled = true;
      m.imageSmoothingQuality = 'high';
      const inset = 2;
      const scale = Math.min((cols - inset * 2) / bw, (rows * 0.92) / bh);
      const dw = bw * scale;
      const dh = bh * scale;
      m.drawImage(hi, x0, y0, bw, bh, inset, (rows - dh) / 2, dw, dh);
      mask = m.getImageData(0, 0, cols, rows).data;
      return true;
    }

    function colorAt(column) {
      const g = cols > 1 ? column / (cols - 1) : 0.5;
      if (g < 0.5) return mix(RAMP[0], RAMP[1], g * 2);
      return mix(RAMP[1], RAMP[2], (g - 0.5) * 2);
    }

    function draw() {
      if (!mask) return;
      const w = canvas.width;
      const h = canvas.height;
      const cw = w / cols;
      const ch = h / rows;
      const still = reduced.matches;
      const reveal = still ? 1 : Math.min(1, (performance.now() - born) / 1100);
      const reach = Math.max(6, rows * 1.15);
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${ch * 1.06}px "JetBrains Mono","Noto Sans SC",monospace`;
      for (let y = 0; y < rows; y++) {
        const wave = Math.sin(time * 1.15 + y * 0.85);
        for (let x = 0; x < cols; x++) {
          const alpha = mask[(y * cols + x) * 4 + 3] / 255;
          const set = tier(alpha);
          if (!set) continue;
          const grain = hash(x, y);
          if (!still && grain > reveal * 1.03) continue;
          let glyph;
          const near = hovered && !still && (x - px) * (x - px) + (y - py) * (y - py) < reach * reach;
          if (near && hash(x + tick * 0.37, y + tick * 0.11) < 0.85) {
            glyph = NOISE[Math.floor(hash(x + Math.floor(tick), y * 3.1) * NOISE.length)];
          } else {
            glyph = set[Math.floor(grain * set.length)];
          }
          const shimmer = still ? 0.94 : 0.74 + 0.26 * Math.sin(time * 1.7 + x * 0.33 + y * 0.5);
          const [r, g, b] = colorAt(x);
          ctx.fillStyle = `rgba(${r},${g},${b},${((0.34 + 0.66 * alpha) * shimmer).toFixed(3)})`;
          ctx.fillText(glyph, (x + 0.5) * cw, (y + 0.62) * ch + wave * ch * 0.1);
        }
      }
      if (!live) {
        live = true;
        el.classList.add('is-live');
      }
    }

    function frame(now) {
      raf = 0;
      if (!alive || !visible || document.visibilityState === 'hidden') return;
      if (last && now - last < 1000 / FPS) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min(0.2, (now - last) / 1000) : 1 / FPS;
      last = now;
      if (!reduced.matches) {
        time += dt;
        tick += dt * 14;
      }
      draw();
      if (!reduced.matches) raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (!alive || !visible || raf) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    const onMove = event => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      px = ((event.clientX - box.left) / box.width) * cols;
      py = ((event.clientY - box.top) / box.height) * rows;
      hovered = true;
      wake();
    };
    const onLeave = () => {
      hovered = false;
      wake();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') wake();
    };
    const resize = new ResizeObserver(() => {
      if (build() && live) {
        draw();
        wake();
      }
    });
    const intersection = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1]?.isIntersecting ?? false;
      if (!visible) return;
      if (!born) born = performance.now();
      wake();
    }, { rootMargin: '60px' });
    const onReduced = () => {
      if (live) draw();
      if (!reduced.matches) {
        born = performance.now();
        last = 0;
        wake();
      }
    };

    if (!build()) return null;
    reduced.addEventListener('change', onReduced);
    document.addEventListener('visibilitychange', onVisibility);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    resize.observe(el);
    intersection.observe(el);
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (alive && build() && live) draw();
      }).catch(() => null);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      resize.disconnect();
      intersection.disconnect();
      reduced.removeEventListener('change', onReduced);
      document.removeEventListener('visibilitychange', onVisibility);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.classList.remove('is-live');
    };
  }

  function mount(scope = document) {
    const roots = [];
    if (scope.matches?.('[data-ascii-text]')) roots.push(scope);
    roots.push(...scope.querySelectorAll('[data-ascii-text]'));
    for (const root of roots) {
      if (mounts.has(root) || !root.isConnected) continue;
      const cleanup = bind(root);
      if (cleanup) mounts.set(root, cleanup);
    }
  }

  function unmount(scope = document) {
    for (const [root, cleanup] of [...mounts]) {
      if (scope === document || scope === root || scope.contains?.(root) || !root.isConnected) {
        cleanup();
        mounts.delete(root);
      }
    }
  }

  window.meTubeAsciiText = { mount, unmount, version: '1.0.0' };
})();
