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
      import CinematicLightField from './src/rays/CinematicLightField.jsx';
      window.__LightFieldTest = { createElement, createRoot, flushSync, CinematicLightField };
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

const bundleCode = bundled.outputFiles.find(f => !f.path.endsWith('.css')).text;

function createEnv({ webglSupported = true, reduced = false } = {}) {
  let time = 1000;
  let nextId = 1;
  const rafQueue = [];
  const errors = [];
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

  const listeners = new Map();
  let lost = false;
  let drawCalls = 0;

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLES: 0x0004,
    isContextLost: () => lost,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    detachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    deleteProgram() {},
    createVertexArray: () => ({}),
    deleteVertexArray() {},
    bindVertexArray() {},
    getUniformLocation: (_p, name) => ({ name }),
    viewport() {},
    clearColor() {},
    clear() {},
    useProgram() {},
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    drawArrays() { drawCalls += 1; }
  };

  if (webglSupported) {
    win.HTMLCanvasElement.prototype.getContext = function (type) {
      if (type !== 'webgl2') return null;
      this.triggerGl = (name, ev = {}) => {
        if (name === 'webglcontextlost') lost = true;
        if (name === 'webglcontextrestored') lost = false;
        for (const fn of listeners.get(name) || []) fn(ev);
      };
      const origAdd = this.addEventListener.bind(this);
      this.addEventListener = (n, fn, opts) => {
        if (n.startsWith('webgl')) {
          if (!listeners.has(n)) listeners.set(n, new Set());
          listeners.get(n).add(fn);
        } else {
          origAdd(n, fn, opts);
        }
      };
      return gl;
    };
  } else {
    win.HTMLCanvasElement.prototype.getContext = () => null;
  }

  win.performance = { now: () => time };
  win.requestAnimationFrame = cb => {
    const id = nextId++;
    rafQueue.push({ id, cb, active: true });
    return id;
  };
  win.cancelAnimationFrame = id => {
    const entry = rafQueue.find(e => e.id === id);
    if (entry) entry.active = false;
  };
  win.matchMedia = query => ({
    media: query,
    get matches() { return /prefers-reduced-motion:\s*reduce/.test(query) ? reducedState : false; },
    addEventListener(_t, cb) { motionListeners.add(cb); },
    removeEventListener(_t, cb) { motionListeners.delete(cb); }
  });
  win.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 100, top: 100, right: 675, bottom: 535, width: 575, height: 435 });

  win.eval(bundleCode);

  const tick = (stepMs = 16) => {
    time += stepMs;
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) {
      if (item.active) item.cb(time);
    }
  };

  return {
    win,
    errors,
    tick,
    advance(ms) { time += ms; },
    drawCalls: () => drawCalls,
    pendingRaf: () => rafQueue.filter(e => e.active).length,
    setReduced(v) {
      reducedState = Boolean(v);
      for (const cb of motionListeners) cb();
    }
  };
}

test('CinematicLightField ignores outside pointer noise when dormant, sleeps past window, and revalidates contextrestored (B18/B19/B22)', async t => {
  const { win, errors, tick, advance, drawCalls, pendingRaf, setReduced } = createEnv({ webglSupported: true });
  t.after(async () => win.happyDOM.close());

  win.document.body.innerHTML = '<div id="host" style="width:575px;height:435px"></div>';
  const host = win.document.querySelector('#host');
  const diagRef = { current: null };
  const { createElement, createRoot, flushSync, CinematicLightField } = win.__LightFieldTest;
  const root = createRoot(host);

  const props = {
    raysOrigin: 'top-left',
    raysColor: '#ffd3a0',
    raysSpeed: 0.55,
    followMouse: true,
    mouseInfluence: 0.1,
    diagnosticsRef: diagRef
  };

  flushSync(() => root.render(createElement(CinematicLightField, props)));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(host.querySelector('.light-rays').dataset.raysState, 'ready');
  tick(16);
  assert.equal(drawCalls(), 1);

  // Advance past 3800ms window -> goes idle (activeFrameCount === 0)
  advance(4000);
  tick(16);
  assert.equal(pendingRaf(), 0);
  assert.equal(diagRef.current.activeFrameCount, 0);

  // Unrelated React re-render with identical visual props must NOT wake active window (B18)
  flushSync(() => root.render(createElement(CinematicLightField, { ...props, style: { opacity: 1 } })));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pendingRaf(), 0);

  // Pointer move OUTSIDE host rect (clientX=10 < left=100) must NOT wake dormant beam (B19)
  const drawsAtSleep = drawCalls();
  win.dispatchEvent(new win.PointerEvent('pointermove', { clientX: 10, clientY: 10, pointerType: 'mouse' }));
  assert.equal(pendingRaf(), 0);
  assert.equal(drawCalls(), drawsAtSleep);

  // Pointer move INSIDE host rect DOES wake beam cleanly
  win.dispatchEvent(new win.PointerEvent('pointermove', { clientX: 300, clientY: 250, pointerType: 'mouse' }));
  assert.equal(pendingRaf(), 1);
  tick(16);
  assert.ok(drawCalls() > drawsAtSleep);

  // Context lost + restore under reducedMotion does NOT re-enable continuous loop (B22)
  const canvas = host.querySelector('.light-rays__canvas');
  canvas.triggerGl('webglcontextlost', { preventDefault() {} });
  await new Promise(r => setTimeout(r, 15));
  assert.equal(host.querySelector('.light-rays').dataset.raysState, 'lost');
  assert.equal(pendingRaf(), 0);

  setReduced(true);
  canvas.triggerGl('webglcontextrestored');
  await new Promise(r => setTimeout(r, 15));
  assert.equal(pendingRaf(), 0);

  root.unmount();
  assert.equal(diagRef.current.state, 'disposed');
  assert.deepEqual(errors, []);
});

test('CinematicLightField enters fallback cleanly when WebGL2 is unavailable', async t => {
  const { win, errors } = createEnv({ webglSupported: false });
  t.after(async () => win.happyDOM.close());

  win.document.body.innerHTML = '<div id="host"></div>';
  const host = win.document.querySelector('#host');
  const diagRef = { current: null };
  const { createElement, createRoot, flushSync, CinematicLightField } = win.__LightFieldTest;
  const root = createRoot(host);

  flushSync(() => root.render(createElement(CinematicLightField, { diagnosticsRef: diagRef })));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(host.querySelector('.light-rays').dataset.raysState, 'fallback');
  assert.equal(diagRef.current.state, 'fallback');

  root.unmount();
  assert.deepEqual(errors, []);
});
