import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

const uiDir = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const bundled = await build({
  stdin: {
    contents: `
      import { createElement, createRef } from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import ProfileBadgeRig, { INTRO_TILT } from './src/badge/ProfileBadgeRig.jsx';
      window.__RigTest = { createElement, createRef, createRoot, flushSync, ProfileBadgeRig, INTRO_TILT };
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

function createRigEnv({ webglSupported = true, reduced = false } = {}) {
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

  const gl = {
    isContextLost: () => lost,
    getParameter: param => (param === 0x1f02 ? 'WebGL 2.0' : 4096),
    getExtension: () => ({ loseContext() {} }),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    createTexture: () => ({}),
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D() {},
    pixelStorei() {},
    generateMipmap() {},
    createFramebuffer: () => ({}),
    bindFramebuffer() {},
    framebufferTexture2D() {},
    checkFramebufferStatus: () => 36053,
    deleteTexture() {},
    deleteFramebuffer() {},
    createRenderbuffer: () => ({}),
    bindRenderbuffer() {},
    renderbufferStorage() {},
    framebufferRenderbuffer() {},
    deleteRenderbuffer() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    deleteBuffer() {},
    createProgram: () => ({}),
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    attachShader() {},
    linkProgram() {},
    useProgram() {},
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    deleteShader() {},
    deleteProgram() {},
    getUniformLocation: () => ({}),
    getAttribLocation: () => 0,
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    enable() {},
    disable() {},
    blendFunc() {},
    depthMask() {},
    depthFunc() {},
    frontFace() {},
    cullFace() {},
    viewport() {},
    scissor() {},
    clearColor() {},
    clearDepth() {},
    clear() {},
    drawElements() {},
    drawArrays() {},
    getContextAttributes: () => ({ alpha: true })
  };

  win.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type === '2d') {
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        fillRect() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        arcTo() {},
        closePath() {},
        stroke() {},
        fill() {},
        strokeRect() {},
        fillText() {},
        measureText: t => ({ width: String(t).length * 10 }),
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
        drawImage() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} })
      };
    }
    if (!webglSupported) return null;
    if (type === 'webgl2' || type === 'webgl') {
      this.triggerGl = (name, ev = {}) => {
        if (name === 'webglcontextlost') lost = true;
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
    }
    return null;
  };

  win.performance = { now: () => time };
  win.requestAnimationFrame = cb => {
    const id = nextId++;
    rafQueue.push({ id, cb, active: true });
    return id;
  };
  win.cancelAnimationFrame = id => {
    const e = rafQueue.find(x => x.id === id);
    if (e) e.active = false;
  };
  win.matchMedia = query => ({
    media: query,
    get matches() { return /prefers-reduced-motion:\s*reduce/.test(query) ? reducedState : false; },
    addEventListener(_t, cb) { motionListeners.add(cb); },
    removeEventListener(_t, cb) { motionListeners.delete(cb); }
  });
  win.ResizeObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  };
  win.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  };

  win.eval(bundleCode);

  return {
    win,
    errors,
    pendingRaf: () => rafQueue.filter(e => e.active).length,
    setReduced(v) {
      reducedState = Boolean(v);
      for (const cb of motionListeners) cb();
    }
  };
}

test('ProfileBadgeRig exposes pi/9 INTRO_TILT, accessible flip button, and triggers fallback cleanly on WebGL init failure', async t => {
  const { win, errors } = createRigEnv({ webglSupported: false });
  t.after(async () => win.happyDOM.close());

  win.document.body.innerHTML = '<div id="host"></div>';
  const host = win.document.querySelector('#host');
  const { createElement, createRoot, flushSync, ProfileBadgeRig, INTRO_TILT } = win.__RigTest;
  assert.ok(Math.abs(INTRO_TILT - Math.PI / 9) < 1e-12);

  let fallbackCalled = 0;
  const root = createRoot(host);
  flushSync(() => root.render(createElement(ProfileBadgeRig, {
    accountSummary: '账号 FixtureAdmin',
    onFallback: () => { fallbackCalled += 1; }
  })));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(fallbackCalled, 1);
  assert.ok(host.querySelector('.lanyard-a11y'));
  assert.ok(host.querySelector('.lanyard-a11y-flip'));

  root.unmount();
  assert.deepEqual(errors, []);
});

test('ProfileBadgeRig stops continuous animation cleanly when reduced motion toggles dynamically', async t => {
  const { win, pendingRaf, setReduced } = createRigEnv({ webglSupported: true, reduced: false });
  t.after(async () => win.happyDOM.close());

  win.document.body.innerHTML = '<div id="host" style="width:430px;height:542px"></div>';
  const host = win.document.querySelector('#host');
  const { createElement, createRef, createRoot, flushSync, ProfileBadgeRig } = win.__RigTest;
  const ctrlRef = createRef();
  const root = createRoot(host);

  flushSync(() => root.render(createElement(ProfileBadgeRig, {
    accountSummary: '账号 FixtureAdmin',
    controllerRef: ctrlRef
  })));
  await new Promise(r => setTimeout(r, 20));

  // Verify accessible controls and graceful runtime reduced-motion transition
  const btn = host.querySelector('.lanyard-a11y-flip');
  assert.ok(btn);
  setReduced(true);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pendingRaf(), 0);

  root.unmount();
});
