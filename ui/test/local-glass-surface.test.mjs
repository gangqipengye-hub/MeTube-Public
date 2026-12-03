import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

const uiDir = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const bundled = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import LocalGlassSurface from './src/glass/LocalGlassSurface.jsx';
      import { GlassBoundary, HomeGlass } from './src/home-glass.jsx';
      window.__LocalGlassTest = { createElement, createRoot, flushSync, LocalGlassSurface, GlassBoundary, HomeGlass };
    `,
    resolveDir: uiDir,
    loader: 'jsx'
  },
  loader: { '.css': 'empty' },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic'
});

const glassBundleCode = bundled.outputFiles.find(f => !f.path.endsWith('.css')).text;

function createEnv({ reduced = false, svgSupported = false, webglSupported = false } = {}) {
  const errors = [];
  const rafQueue = [];
  let nextRaf = 1;
  let reducedState = reduced;
  const motionListeners = new Set();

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

  if (svgSupported) {
    const origSet = Object.getOwnPropertyDescriptor(win.CSSStyleDeclaration.prototype, 'backdropFilter');
    Object.defineProperty(win.CSSStyleDeclaration.prototype, 'backdropFilter', {
      configurable: true,
      get() { return this.__bfValue || (origSet?.get?.call(this) ?? ''); },
      set(val) {
        this.__bfValue = String(val || '');
        origSet?.set?.call(this, val);
      }
    });
  } else {
    Object.defineProperty(win.navigator, 'userAgent', {
      configurable: true,
      get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0'
    });
  }

  win.HTMLCanvasElement.prototype.getContext = webglSupported ? () => null : () => null;
  win.requestAnimationFrame = cb => {
    const id = nextRaf++;
    rafQueue.push({ id, cb, active: true });
    return id;
  };
  win.cancelAnimationFrame = id => {
    const item = rafQueue.find(entry => entry.id === id);
    if (item) item.active = false;
  };
  win.matchMedia = query => ({
    media: query,
    get matches() { return /prefers-reduced-motion:\s*reduce/.test(query) ? reducedState : false; },
    addEventListener(_type, cb) { motionListeners.add(cb); },
    removeEventListener(_type, cb) { motionListeners.delete(cb); }
  });
  win.meTubeHomeGlass = { mount() {}, unmount() {} };

  win.eval(glassBundleCode);

  const flushRaf = async () => {
    for (let pass = 0; pass < 5; pass += 1) {
      await new Promise(resolve => setTimeout(resolve, 18));
      const pending = rafQueue.splice(0, rafQueue.length);
      for (const item of pending) {
        if (item.active) item.cb(16);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 18));
  };

  return {
    win,
    errors,
    flushRaf,
    setReduced(next) {
      reducedState = Boolean(next);
      for (const cb of motionListeners) cb();
    }
  };
}

function setImgProps(img, { complete, naturalWidth, naturalHeight = 720 }) {
  Object.defineProperty(img, 'complete', { configurable: true, get: () => complete });
  Object.defineProperty(img, 'naturalWidth', { configurable: true, get: () => naturalWidth });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, get: () => naturalHeight });
}

test('HomeGlass tracks Hero slide replacement, gates is-ready on valid decoded image, and cleans up on soft/off/reduced', async t => {
  const { win, errors, flushRaf, setReduced } = createEnv({ svgSupported: true });
  t.after(async () => win.happyDOM.close());

  win.document.documentElement.dataset.glass = 'full';
  win.document.body.innerHTML = `
    <div class="spotlight">
      <div id="feature-content">
        <img class="spotlight-image" src="/static/images/slide1.webp" />
      </div>
      <div class="spotlight-bottom">
        <div class="home-glass-slot"></div>
      </div>
    </div>
  `;
  const slot = win.document.querySelector('.home-glass-slot');
  win.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.classList?.contains('glass-surface') || this.classList?.contains('home-glass-slot')
      ? { left: 40, top: 420, width: 393, height: 52 }
      : { left: 0, top: 0, width: 0, height: 0 };
  };

  const img1 = win.document.querySelector('.spotlight-image');
  setImgProps(img1, { complete: false, naturalWidth: 0 });

  const { createElement, createRoot, flushSync, HomeGlass } = win.__LocalGlassTest;
  const root = createRoot(slot);
  flushSync(() => root.render(createElement(HomeGlass)));
  await flushRaf();

  assert.ok(slot.querySelector('.home-glass-layer'));
  assert.equal(slot.querySelector('.home-glass-layer').classList.contains('is-ready'), false);

  setImgProps(img1, { complete: true, naturalWidth: 1280 });
  img1.dispatchEvent(new win.Event('load'));
  await flushRaf();

  assert.equal(slot.querySelector('.home-glass-layer').classList.contains('is-ready'), true);
  assert.equal(slot.querySelector('.glass-surface').dataset.glassRenderer, 'svg');
  const diag1 = win.meTubeHomeGlass.getDiagnostics();
  assert.equal(diag1.state, 'ready');
  assert.equal(diag1.activeFrameCount, 0);

  // Replace #feature-content node cleanly (G-R01)
  const fc = win.document.querySelector('#feature-content');
  fc.innerHTML = '<img class="spotlight-image" src="/static/images/slide2.webp" />';
  const img2 = fc.querySelector('.spotlight-image');
  setImgProps(img2, { complete: true, naturalWidth: 1280 });
  img2.dispatchEvent(new win.Event('load'));
  await flushRaf();

  const diag2 = win.meTubeHomeGlass.getDiagnostics();
  assert.ok(diag2.backdropSrc.includes('slide2.webp'));
  assert.equal(diag2.state, 'ready');
  assert.equal(diag2.activeFrameCount, 0);

  // Broken slide 3 image drops .is-ready cleanly (G-R02)
  fc.innerHTML = '<img class="spotlight-image" src="/broken.webp" />';
  const img3 = fc.querySelector('.spotlight-image');
  setImgProps(img3, { complete: true, naturalWidth: 0, naturalHeight: 0 });
  img3.dispatchEvent(new win.Event('error'));
  await flushRaf();

  assert.equal(slot.querySelector('.home-glass-layer').classList.contains('is-ready'), false);

  // Restore ready state, switch data-glass to soft, then off, then back to full, then reduced motion
  fc.innerHTML = '<img class="spotlight-image" src="/static/images/slide1.webp" />';
  const imgBack = fc.querySelector('.spotlight-image');
  setImgProps(imgBack, { complete: true, naturalWidth: 1280 });
  imgBack.dispatchEvent(new win.Event('load'));
  await flushRaf();
  assert.equal(slot.querySelector('.home-glass-layer').classList.contains('is-ready'), true);

  win.document.documentElement.dataset.glass = 'soft';
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(slot.querySelector('.home-glass-layer'), null);
  assert.equal(win.meTubeHomeGlass.getDiagnostics().state, 'unmounted');

  win.document.documentElement.dataset.glass = 'full';
  await new Promise(resolve => setTimeout(resolve, 20));
  await flushRaf();
  assert.ok(slot.querySelector('.home-glass-layer.is-ready'));

  setReduced(true);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(slot.querySelector('.home-glass-layer'), null);
  assert.equal(win.meTubeHomeGlass.getDiagnostics().reducedMotion, true);

  setReduced(false);
  await new Promise(resolve => setTimeout(resolve, 20));
  await flushRaf();
  assert.ok(slot.querySelector('.home-glass-layer.is-ready'));

  root.unmount();
  assert.equal(slot.querySelector('.home-glass-layer'), null);
  assert.equal(win.meTubeHomeGlass.getDiagnostics().state, 'unmounted');
  assert.equal(win.meTubeHomeGlass.getDiagnostics().activeFrameCount, 0);
  assert.deepEqual(errors, []);
});

test('LocalGlassSurface falls back to css when SVG/WebGL unavailable and reports failed when forced webgl is unavailable', async t => {
  const { win, errors, flushRaf } = createEnv({ svgSupported: false, webglSupported: false });
  t.after(async () => win.happyDOM.close());

  win.document.body.innerHTML = '<div id="auto"></div><div id="forced"></div>';
  const autoHost = win.document.querySelector('#auto');
  const forcedHost = win.document.querySelector('#forced');
  win.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 52 });

  const { createElement, createRoot, flushSync, LocalGlassSurface } = win.__LocalGlassTest;
  const rAuto = createRoot(autoHost);
  const forcedStatuses = [];
  const rForced = createRoot(forcedHost);

  flushSync(() => {
    rAuto.render(createElement(LocalGlassSurface, { renderer: 'auto', width: 320, height: 52 }, 'Auto'));
    rForced.render(createElement(LocalGlassSurface, {
      renderer: 'webgl',
      width: 320,
      height: 52,
      onStatusChange: s => forcedStatuses.push(s.state)
    }, 'Forced'));
  });
  await flushRaf();

  assert.equal(autoHost.querySelector('.glass-surface').dataset.glassRenderer, 'css');
  assert.equal(autoHost.querySelector('.glass-surface').dataset.glassState, 'ready');
  assert.ok(forcedStatuses.includes('failed'));

  rAuto.unmount();
  rForced.unmount();
  assert.deepEqual(errors, []);
});
