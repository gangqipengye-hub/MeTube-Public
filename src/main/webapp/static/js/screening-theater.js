/* Screening Theater — 放映室剧场层。
 *
 * 真实入口只做叠加：hero 内插入光锥、暗角、胶片颗粒和浮尘画布，入场时拉一幕
 * 天鹅绒；不改任何既有节点、布局与事件。动效受 prefers-reduced-motion 与
 * html[data-motion="reduced"] 双重约束，关闭后只剩静态暗角。
 */
(function (global) {
  'use strict';
  if (global.meTubeScreeningTheater) return;

  const BEAM_PARTICLES = 78;
  const FRAME_MS = 8; // 120Hz 上限，兼顾流畅与节能
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const compact = global.matchMedia ? global.matchMedia('(max-width: 760px)') : null;
  const fine = global.matchMedia ? global.matchMedia('(hover: hover) and (pointer: fine)') : null;
  let record = null;

  function motionOn() {
    if (document.documentElement.dataset.motion === 'reduced') return false;
    return !(reduced && reduced.matches);
  }

  function noiseTile() {
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      const value = 96 + Math.random() * 96;
      image.data[i] = value;
      image.data[i + 1] = value;
      image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    try { return canvas.toDataURL('image/png'); } catch { return ''; }
  }

  function build(hero, on) {
    const theater = document.createElement('div');
    theater.className = 'sc-theater';
    theater.dataset.scTheater = '1';
    theater.setAttribute('aria-hidden', 'true');

    const beam = document.createElement('span');
    beam.className = 'sc-beam';
    const vignette = document.createElement('span');
    vignette.className = 'sc-vignette';
    const grain = document.createElement('span');
    grain.className = 'sc-grain';
    const tile = noiseTile();
    if (tile) grain.style.setProperty('--sc-noise', `url("${tile}")`);
    const flare = document.createElement('span');
    flare.className = 'sc-flare';
    theater.append(beam, vignette, grain, flare);

    let dustCanvas = null;
    if (on && !(compact && compact.matches)) {
      dustCanvas = document.createElement('canvas');
      dustCanvas.className = 'sc-dust';
      theater.appendChild(dustCanvas);
    }
    hero.insertBefore(theater, hero.firstChild);
    return { theater, beam, dustCanvas };
  }

  function spawn(count) {
    return Array.from({ length: count }, () => {
      const depth = Math.random();
      return {
        x: 0.12 + Math.random() * 0.76,
        y: Math.random(),
        depth,
        speed: 0.00008 + depth * 0.00016, // 每秒占比
        sway: 3 + depth * 14,
        phase: Math.random() * Math.PI * 2,
        size: 0.7 + depth * 1.9,
        alpha: 0.18 + depth * 0.55
      };
    });
  }

  function startDust(state, hero, canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    let width = 0, height = 0, dpr = 1;
    let particles = spawn(BEAM_PARTICLES);
    let raf = 0, last = 0, visible = true, pageVisible = !document.hidden;

    function resize() {
      const box = hero.getBoundingClientRect();
      dpr = Math.min(2, global.devicePixelRatio || 1);
      width = Math.max(1, Math.round(box.width));
      height = Math.max(1, Math.round(box.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function paint(now) {
      raf = 0;
      if (!visible || !pageVisible) return;
      const step = last ? Math.min(80, now - last) : 16;
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      const drift = step / 1000;
      for (const particle of particles) {
        particle.y += particle.speed * step; // speed 按毫秒
        if (particle.y > 1.06) {
          particle.y = -0.06;
          particle.x = 0.12 + Math.random() * 0.76;
        }
        const t = now / 1000;
        const sway = Math.sin(t * 0.55 + particle.phase) * particle.sway;
        // 光锥贴着封面一侧：上窄下宽，横向只落在右半屏
        const half = 0.05 + particle.y * 0.2;
        const px = (0.72 + (particle.x - 0.5) * 2 * half) * width + sway;
        const py = particle.y * height;
        const size = particle.size * (0.7 + particle.depth * 0.9);
        const alpha = particle.alpha * (0.55 + (1 - particle.y) * 0.45);
        ctx.beginPath();
        ctx.fillStyle = `rgba(255, 240, 210, ${alpha.toFixed(3)})`;
        ctx.arc(px, py, size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    function loop(now) {
      if (!visible || !pageVisible) { raf = 0; return; }
      if (!last || now - last >= FRAME_MS - 0.5) paint(now);
      raf = global.requestAnimationFrame(loop);
    }

    resize();
    const resizeObserver = 'ResizeObserver' in global ? new global.ResizeObserver(resize) : null;
    resizeObserver?.observe(hero);
    const intersection = 'IntersectionObserver' in global ? new global.IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible && !raf) { last = 0; raf = global.requestAnimationFrame(loop); }
    }, { threshold: 0.05 }) : null;
    intersection?.observe(hero);
    const onVisibility = () => {
      pageVisible = !document.hidden;
      if (pageVisible && visible && !raf) { last = 0; raf = global.requestAnimationFrame(loop); }
    };
    document.addEventListener('visibilitychange', onVisibility);
    raf = global.requestAnimationFrame(loop);

    return () => {
      if (raf) global.cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      intersection?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      particles = [];
      ctx.clearRect(0, 0, width, height);
    };
  }

  function mount(scope) {
    if (!scope || !scope.querySelector) return;
    unmount(scope);
    const hero = scope.querySelector('.screening-hero');
    if (!hero) return;
    const on = motionOn();

    const { theater, beam, dustCanvas } = build(hero, on);

    const cleanups = [];
    if (dustCanvas) cleanups.push(startDust(null, hero, dustCanvas));

    // 入场幕布：只在动效开启时拉一次
    if (on) {
      const curtain = document.createElement('div');
      curtain.className = 'sc-curtain';
      curtain.innerHTML = '<i class="sc-curtain__half sc-curtain__half--l"></i><i class="sc-curtain__half sc-curtain__half--r"></i><b class="sc-curtain__seam"></b>';
      hero.appendChild(curtain);
      requestAnimationFrame(() => requestAnimationFrame(() => curtain.classList.add('is-open')));
      const timer = setTimeout(() => curtain.remove(), 1900);
      cleanups.push(() => { clearTimeout(timer); curtain.remove(); });
    }

    // 封面相框扫光
    const frame = hero.querySelector('.screening-hero-frame');
    if (on && frame) {
      const sheen = document.createElement('span');
      sheen.className = 'sc-frame-sheen';
      frame.appendChild(sheen);
      cleanups.push(() => sheen.remove());
    }

    // 指针视差：只改 CSS 变量，不读布局以外的东西
    if (on && !(fine && !fine.matches)) {
      let pending = 0;
      const onMove = event => {
        if (pending) return;
        pending = global.requestAnimationFrame(() => {
          pending = 0;
          const box = hero.getBoundingClientRect();
          if (!box.width || !box.height) return;
          const nx = (event.clientX - box.left) / box.width - 0.5;
          const ny = (event.clientY - box.top) / box.height - 0.5;
          theater.style.setProperty('--sc-px', (nx * -26).toFixed(2) + 'px');
          theater.style.setProperty('--sc-py', (ny * -12).toFixed(2) + 'px');
          theater.style.setProperty('--sc-beam-x', (74 + nx * 6).toFixed(2) + '%');
        });
      };
      const onLeave = () => {
        theater.style.setProperty('--sc-px', '0px');
        theater.style.setProperty('--sc-py', '0px');
        theater.style.setProperty('--sc-beam-x', '74%');
      };
      hero.addEventListener('pointermove', onMove, { passive: true });
      hero.addEventListener('pointerleave', onLeave, { passive: true });
      cleanups.push(() => {
        hero.removeEventListener('pointermove', onMove);
        hero.removeEventListener('pointerleave', onLeave);
        if (pending) global.cancelAnimationFrame(pending);
      });
    }

    record = {
      scope,
      hero,
      theater,
      cleanup() {
        cleanups.splice(0).forEach(fn => { try { fn(); } catch {} });
        theater.remove();
      }
    };
  }

  function unmount(scope) {
    if (!record) return;
    if (scope && record.scope !== scope) return;
    const current = record;
    record = null;
    try { current.cleanup(); } catch {}
  }

  global.meTubeScreeningTheater = { mount, unmount, version: '1.0.0' };
})(window);
