import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

const bundled = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import ArtworkOrbitRail from './src/orbit/ArtworkOrbitRail.jsx';
      window.__OrbitRailTest = { createElement, createRoot, flushSync, ArtworkOrbitRail };
    `,
    resolveDir: new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
    loader: 'jsx'
  },
  loader: { '.css': 'empty' },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic'
});

const orbitRailCode = bundled.outputFiles.find(f => !f.path.endsWith('.css')).text;

function makeFixture({ reduced = false } = {}) {
  const errors = [];
  const win = new Window({
    url: 'https://fixture.invalid/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    },
    console: { ...console, error: (...args) => errors.push(args.join(' ')) }
  });
  let isReduced = reduced;
  const mediaListeners = new Set();
  win.matchMedia = query => ({
    get matches() { return query.includes('reduced-motion') ? isReduced : false; },
    addEventListener(type, cb) { if (type === 'change') mediaListeners.add(cb); },
    removeEventListener(type, cb) { mediaListeners.delete(cb); }
  });
  let isHidden = false;
  Object.defineProperty(win.document, 'hidden', { configurable: true, get: () => isHidden });
  const frames = new Map();
  let nextFrame = 0;
  let now = 1000;
  win.performance.now = () => now;
  win.requestAnimationFrame = cb => { const id = ++nextFrame; frames.set(id, cb); return id; };
  win.cancelAnimationFrame = id => frames.delete(id);
  const ioListeners = [];
  win.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; ioListeners.push(this); }
    observe(target) { this.target = target; this.cb([{ target, isIntersecting: true }]); }
    disconnect() { this.disconnected = true; }
  };
  win.ResizeObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(target) {
      Object.defineProperty(target, 'clientWidth', { configurable: true, value: 1000 });
      Object.defineProperty(target, 'clientHeight', { configurable: true, value: 360 });
      Object.defineProperty(target, 'offsetWidth', { configurable: true, value: 1000 });
      this.cb([{ target }]);
    }
    disconnect() { this.disconnected = true; }
  };
  win.eval(orbitRailCode);
  return {
    win,
    document: win.document,
    errors,
    frames,
    ioListeners,
    advance(dt) {
      now += dt;
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) cb(now);
    },
    tick(dt) { now += dt; },
    setReduced(value) {
      isReduced = value;
      for (const cb of [...mediaListeners]) cb();
    },
    setHidden(value) {
      isHidden = value;
      win.document.dispatchEvent(new win.Event('visibilitychange'));
    }
  };
}

test('ArtworkOrbitRail mounts 30 cards cleanly, handles broken img, drag/suppress, focus pause, modal pause, and cleanup', async () => {
  const src = await readFile(new URL('../src/orbit/ArtworkOrbitRail.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /picsum\.photos|from ['"]gsap|from ['"]three|@react-bits/, 'independent orbit rail has zero React Bits, GSAP, Three, or external image dependencies');

  const f = makeFixture({ reduced: false });
  const host = f.document.createElement('div');
  f.document.body.append(host);
  const { createElement, createRoot, flushSync, ArtworkOrbitRail } = f.win.__OrbitRailTest;
  const root = createRoot(host);
  const clicks = [];
  const images = Array.from({ length: 30 }, (_, i) => ({ src: `/art/${i}.jpg`, alt: `Art ${i}` }));

  try {
    const renderRail = (props = {}) => flushSync(() => root.render(createElement(ArtworkOrbitRail, {
      images,
      radiusX: 680,
      radiusY: 190,
      itemSize: 92,
      rotation: -4,
      duration: 54,
      depth: 0.6,
      onItemClick: (index, itemSrc) => clicks.push({ index, itemSrc }),
      centerContent: createElement('div', { className: 'artwork-orbit-center' }, 'CLANNAD'),
      ...props
    })));

    renderRail();
    const container = host.querySelector('.orbit-container');
    const items = host.querySelectorAll('[data-orbit-item]');
    assert.equal(items.length, 30);
    assert.ok(items[0].style.transform.includes('translate3d('), 'positions projected into DOM without SVG getTotalLength');
    assert.ok(f.frames.size > 0, 'active orbit schedules rAF');

    // Step animation and test broken image fallback
    f.advance(25);
    f.advance(400);
    const firstImg = items[2].querySelector('img');
    firstImg.dispatchEvent(new f.win.Event('error'));
    assert.equal(items[2].getAttribute('data-orbit-broken'), 'true');
    assert.equal(items.length, 30, 'single failed image does not tear down gallery');

    // Drag across container -> pointerup -> click suppression
    let captured = null;
    let released = null;
    container.setPointerCapture = id => { captured = id; };
    container.hasPointerCapture = id => captured === id;
    container.releasePointerCapture = id => { released = id; captured = null; };
    container.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 360 });
    container.dispatchEvent(new f.win.PointerEvent('pointerdown', { pointerId: 4, pointerType: 'mouse', button: 0, clientX: 400, clientY: 180, bubbles: true }));
    f.tick(30);
    container.dispatchEvent(new f.win.PointerEvent('pointermove', { pointerId: 4, pointerType: 'mouse', clientX: 540, clientY: 182, bubbles: true }));
    assert.equal(container.hasAttribute('data-dragging'), true);
    f.tick(20);
    container.dispatchEvent(new f.win.PointerEvent('pointerup', { pointerId: 4, pointerType: 'mouse', clientX: 540, clientY: 182, bubbles: true }));
    assert.equal(released, 4);
    assert.equal(container.hasAttribute('data-dragging'), false);

    // Click immediately after drag is suppressed
    items[1].click();
    assert.equal(clicks.length, 0, 'post-drag click suppressed');
    f.tick(500);

    // Direct Enter key triggers preview
    items[7].dispatchEvent(new f.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(clicks, [{ index: 7, itemSrc: '/art/7.jpg' }]);

    // Modal pause + reduced-motion stop all active rAF
    renderRail({ paused: true });
    assert.equal(f.frames.size, 0, 'modal paused zeroes active rAF');
    renderRail({ paused: false });
    f.setReduced(true);
    assert.equal(f.frames.size, 0, 'reduced-motion zeroes active rAF');
    assert.equal(container.hasAttribute('data-orbit-static'), true);

    root.unmount();
    assert.equal(f.frames.size, 0);
    assert.deepEqual(f.errors, []);
  } finally {
    try { root.unmount(); } catch {}
    await f.win.happyDOM.close();
  }
});

test('mountOrbit preserves original artwork card indices when a preceding card lacks an image', async () => {
  const bundle = await readFile(new URL('../../src/main/webapp/static/js/depth-carousel.js', import.meta.url), 'utf8');
  const f = makeFixture({ reduced: true });
  const section = f.document.createElement('section');
  section.className = 'artwork-section';
  section.innerHTML = `
    <div data-orbit-gallery><div class="orbit-island"></div></div>
    <button class="artwork-card" data-index="0"><span class="artwork-thumb"><img src="/a0.jpg" alt="Zero"></span><span class="artwork-card-copy"><strong>A0</strong></span></button>
    <button class="artwork-card" data-index="1"><span class="artwork-thumb"></span><span class="artwork-card-copy"><strong>Missing</strong></span></button>
    <button class="artwork-card" data-index="2"><span class="artwork-thumb"><img src="/a2.jpg" alt="Two"></span><span class="artwork-card-copy"><strong>A2</strong></span></button>
    <button class="artwork-card" data-index="3"><span class="artwork-thumb"><img src="/a3.jpg" alt="Three"></span><span class="artwork-card-copy"><strong>A3</strong></span></button>
  `;
  f.document.body.append(section);
  const opened = [];
  f.win.meTubeArtwork = { open: idx => opened.push(idx) };
  f.win.eval(bundle);
  try {
    f.win.meTubeOrbit.mount(section);
    const orbitItems = section.querySelectorAll('[data-orbit-item]');
    assert.equal(orbitItems.length, 3);
    orbitItems[1].click();
    assert.deepEqual(opened, [2], 'second rendered orbit item opens card index 2 despite filtered missing-img card 1');
    f.win.meTubeOrbit.unmount(section);
    assert.deepEqual(f.errors, []);
  } finally {
    try { f.win.meTubeOrbit?.unmount(section); } catch {}
    await f.win.happyDOM.close();
  }
});
