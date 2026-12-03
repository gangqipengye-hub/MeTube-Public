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
      import DepthRail from './src/depth/DepthRail.jsx';
      window.__DepthRailTest = { createElement, createRoot, flushSync, DepthRail };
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

const depthRailCode = bundled.outputFiles.find(f => !f.path.endsWith('.css')).text;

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
  win.ResizeObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(target) { queueMicrotask(() => this.cb([{ target, contentRect: { width: 1024 } }])); }
    disconnect() {}
  };
  win.eval(depthRailCode);
  return {
    win,
    document: win.document,
    errors,
    frames,
    advance(dt) {
      now += dt;
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) cb(now);
    },
    tick(dt) {
      now += dt;
    },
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

test('DepthRail eliminates default external URLs and handles 0, 1, dynamic shrink, keyboard Home/End, drag/cancel, and unmount cleanly', async () => {
  const railSrc = await readFile(new URL('../src/depth/DepthRail.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(railSrc, /picsum\.photos|from ['"]gsap['"]|from ['"]@gsap\/react['"]/, 'DepthRail has zero external sample URLs and zero GSAP imports');

  const f = makeFixture({ reduced: false });
  const host = f.document.createElement('div');
  f.document.body.append(host);
  const { createElement, createRoot, flushSync, DepthRail } = f.win.__DepthRailTest;
  const root = createRoot(host);
  const changes = [];

  try {
    // 0 items: empty safe shell, no cards, no rAF
    flushSync(() => root.render(createElement(DepthRail, { onChange: idx => changes.push(idx) })));
    assert.equal(host.querySelectorAll('.depth-carousel__card').length, 0);
    assert.equal(f.frames.size, 0);

    // 4 items -> interactive keyboard, drag capture/cancel, wheel, and animation timing
    const items = ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg'];
    const mountWith = (list, extra = {}) => flushSync(() => root.render(createElement(DepthRail, {
      items: list,
      cardWidth: 480,
      cardHeight: 270,
      duration: 400,
      onChange: idx => changes.push(idx),
      ...extra
    })));

    mountWith(items, { loop: true, autoplay: false });
    const carousel = host.querySelector('.depth-carousel');
    assert.equal(host.querySelectorAll('.depth-carousel__card').length, 4);
    assert.equal(f.frames.size, 0, 'idle mount schedules zero rAF');

    // Home / End keys
    carousel.dispatchEvent(new f.win.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    assert.equal(changes.at(-1), 3);
    assert.ok(f.frames.size > 0, 'transition schedules rAF');
    for (let i = 0; i < 60 && f.frames.size > 0; i++) f.advance(16);
    assert.equal(f.frames.size, 0, 'idle rAF returns to zero after settle');

    carousel.dispatchEvent(new f.win.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    assert.equal(changes.at(-1), 0);
    // Visibility drop mid-flight snaps immediately and clears pending rAF
    f.advance(50);
    assert.ok(f.frames.size > 0);
    f.setHidden(true);
    assert.equal(f.frames.size, 0, 'tab hide immediately stops active tween rAF');
    f.setHidden(false);

    // Drag + pointercancel cleanup (no runaway fling, no stuck capture)
    let capturedId = null;
    let releasedId = null;
    carousel.setPointerCapture = id => { capturedId = id; };
    carousel.hasPointerCapture = id => capturedId === id;
    carousel.releasePointerCapture = id => { releasedId = id; capturedId = null; };
    carousel.dispatchEvent(new f.win.PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: 400, bubbles: true }));
    carousel.dispatchEvent(new f.win.PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: 250, bubbles: true }));
    assert.equal(capturedId, 9);
    carousel.dispatchEvent(new f.win.PointerEvent('pointercancel', { pointerId: 9, pointerType: 'touch', clientX: 250, bubbles: true }));
    assert.equal(releasedId, 9);
    for (let i = 0; i < 60 && f.frames.size > 0; i++) f.advance(16);

    // Drag flick on pointerup advances cleanly and suppresses immediate synthesized card click
    const beforeDragIdx = changes.at(-1);
    carousel.dispatchEvent(new f.win.PointerEvent('pointerdown', { pointerId: 10, pointerType: 'mouse', button: 0, clientX: 500, bubbles: true }));
    f.tick(80);
    carousel.dispatchEvent(new f.win.PointerEvent('pointermove', { pointerId: 10, pointerType: 'mouse', clientX: 380, bubbles: true }));
    f.tick(20);
    carousel.dispatchEvent(new f.win.PointerEvent('pointerup', { pointerId: 10, pointerType: 'mouse', clientX: 380, bubbles: true }));
    const afterDragIdx = changes.at(-1);
    assert.notEqual(afterDragIdx, beforeDragIdx, 'drag flick moved active index forward cleanly');
    host.querySelectorAll('.depth-carousel__card')[beforeDragIdx].click();
    assert.equal(changes.at(-1), afterDragIdx, 'suppressed click immediately after drag does not snap back');
    for (let i = 0; i < 60 && f.frames.size > 0; i++) f.advance(16);
    f.tick(300);
    host.querySelectorAll('.depth-carousel__card')[0].click();
    assert.equal(changes.at(-1), 0, 'clean click after cooldown selects target slide');
    for (let i = 0; i < 60 && f.frames.size > 0; i++) f.advance(16);

    // Wheel scrub + debounce settle
    carousel.dispatchEvent(new f.win.WheelEvent('wheel', { deltaY: 220, bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 170));
    for (let i = 0; i < 60 && f.frames.size > 0; i++) f.advance(16);
    assert.notEqual(changes.at(-1), afterDragIdx, 'wheel scrub settled on next card');

    // Autoplay advances on timer unless hovered/focused
    mountWith(items, { autoplay: true, autoplayDelay: 600, duration: 0 });
    const beforeAuto = changes.at(-1);
    await new Promise(resolve => setTimeout(resolve, 680));
    assert.notEqual(changes.at(-1), beforeAuto, 'autoplay advances when idle');
    const pausedIdx = changes.at(-1);
    carousel.dispatchEvent(new f.win.MouseEvent('mouseenter', { bubbles: false }));
    await new Promise(resolve => setTimeout(resolve, 680));
    assert.equal(changes.at(-1), pausedIdx, 'autoplay pauses while hovered');
    carousel.dispatchEvent(new f.win.MouseEvent('mouseleave', { bubbles: false }));
    mountWith(items, { autoplay: false, duration: 400 });

    // Dynamic shrink from active index 3 -> 2 items clamps safely
    carousel.dispatchEvent(new f.win.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    f.setReduced(true);
    mountWith(['/a.jpg', '/b.jpg']);
    assert.equal(host.querySelectorAll('.depth-carousel__card').length, 2);
    assert.equal(changes.at(-1), 1);

    root.unmount();
    assert.equal(f.frames.size, 0);
    assert.deepEqual(f.errors, []);
  } finally {
    try { root.unmount(); } catch {}
    await f.win.happyDOM.close();
  }
});
