// Offline contract and behaviour tests for the Specular Button rim light
// (React Bits SpecularButton adaptation). No browser, network or real timers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [source, css, indexHtml, appSource] = await Promise.all([
  read('js/specular-button.js'),
  read('css/specular-button.css'),
  read('index.html'),
  read('js/app.js')
]);

const MARKUP = `<div id="auth-page">
  <button id="login" type="submit" data-specular data-specular-line="#ffe7ef" data-specular-base="#4a1220" data-specular-size="12">登录 MeTube →</button>
  <button id="plain" type="button">取消</button>
</div>`;
const RECT = { left: 100, top: 200, width: 220, height: 52 };

function makeGl() {
  const calls = { draws: 0, lose: 0, spot: [], intensity: [] };
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, TRIANGLES: 8, COLOR_BUFFER_BIT: 9,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    createProgram: () => ({}),
    attachShader() {},
    bindAttribLocation() {},
    linkProgram() {},
    deleteShader() {},
    deleteProgram() {},
    getProgramParameter: () => true,
    getUniformLocation: (_program, name) => ({ name }),
    createBuffer: () => ({}),
    createVertexArray: () => ({}),
    bindVertexArray() {},
    bindBuffer() {},
    bufferData() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    viewport() {},
    clearColor() {},
    clear() {},
    useProgram() {},
    uniform2f() {},
    uniform3fv() {},
    uniform1f(location, value) {
      if (location && location.name === 'uSpot') calls.spot.push(value);
      if (location && location.name === 'uIntensity') calls.intensity.push(value);
    },
    drawArrays() { calls.draws += 1; },
    deleteBuffer() {},
    deleteVertexArray() {},
    getExtension: name => name === 'WEBGL_lose_context'
      ? { loseContext: () => { calls.lose += 1; } }
      : null
  };
  return { gl, calls };
}

function makeWindow({ reduced = false, fine = true, webgl = true } = {}) {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
  window.matchMedia = query => ({
    query,
    matches: query.includes('reduced-motion') ? reduced : fine,
    addEventListener() {},
    removeEventListener() {}
  });
  window.getComputedStyle = () => ({ borderTopLeftRadius: '14px', getPropertyValue: () => '' });
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.id === 'login') {
      return {
        x: RECT.left, y: RECT.top, left: RECT.left, top: RECT.top,
        width: RECT.width, height: RECT.height,
        right: RECT.left + RECT.width, bottom: RECT.top + RECT.height
      };
    }
    return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  };
  window.devicePixelRatio = 2;
  const { gl, calls } = makeGl();
  window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    return webgl && type === 'webgl2' ? gl : null;
  };
  const observers = [];
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  };
  window.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  };
  const clock = { value: 1000 };
  const frames = new Map();
  let frameId = 0;
  window.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const run = (count = 1, gap = 16) => {
    for (let i = 0; i < count; i += 1) {
      clock.value += gap;
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(clock.value);
    }
  };
  window.document.body.innerHTML = MARKUP;
  window.eval(source);
  return {
    window,
    document: window.document,
    api: window.meTubeSpecular,
    calls,
    frames,
    run,
    observers,
    button: id => window.document.getElementById(id),
    move: (x, y) => window.dispatchEvent(new window.MouseEvent('pointermove', {
      bubbles: true, clientX: x, clientY: y
    })),
    down: (x, y) => window.document.getElementById('login')
      .dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y })),
    leave: () => window.document.documentElement.dispatchEvent(new window.Event('pointerleave'))
  };
}

test('the module and its sheet are hooked in once before the app boots', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/specular-button\.css\?v=spec1">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/specular-button\.js\?v=spec2" defer><\/script>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('specular-button.css?v=spec1') < indexHtml.indexOf('specular-button.js?v=spec2'),
    'the sheet is declared before the module');
  assert.ok(indexHtml.indexOf('specular-button.js?v=spec2') < indexHtml.indexOf('app.js?v=interact35'),
    'the module loads before the app so the first render can mount it');
  assert.match(indexHtml, /app\.js\?v=interact35[^"]*-spec1/);
  assert.match(indexHtml, /id="auth-submit" data-specular data-specular-line="#ffe7ef" data-specular-base="#4a1220" data-specular-size="12"/);
  assert.match(appSource, /<a class="screening-button primary" data-specular data-specular-line="#fff4d9" data-specular-base="#5b222c"/);
  assert.match(appSource, /<button type="button" class="screening-button solid-dark" data-specular data-specular-line="#ffd9a6" data-specular-base="#2a0f17"/);
  assert.match(appSource, /<button type="button" class="screening-button primary" data-specular data-specular-line="#fff4d9"/,
    'the empty-library fallback keeps the same rim');
  assert.match(appSource, /function mountExtraFx\(root\)[\s\S]*?meTubeSpecular\?\.mount\(root\)/);
  assert.match(appSource, /function unmountExtraFx\(\)[\s\S]*?meTubeSpecular\?\.unmount\(\)/);
  assert.match(appSource, /window\.meTubeSpecular\?\.mount\(\$\('#auth-page'\)\)/);
  assert.match(appSource, /window\.meTubeSpecular\?\.unmount\(\$\('#auth-page'\)\)/,
    'leaving the login page tears its rim down before the shell renders');
});

test('the stylesheet only paints a transparent ring around the host', () => {
  assert.match(css, /\.has-specular-rim \{\s*position: relative;\s*isolation: isolate;\s*\}/);
  assert.match(css, /\.specular-rim-light \{[\s\S]*?position: absolute;[\s\S]*?inset: -12px;[\s\S]*?pointer-events: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.specular-rim-light \{ display: none; \}\s*\}/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.specular-rim-light \{ display: none; \}\s*\}/);
  assert.doesNotMatch(css, /background\s*:|border\s*:/, 'the layer never repaints the button itself');
});

test('the module is a self-contained WebGL2 overlay that never rebuilds the button', () => {
  assert.match(source, /#version 300 es/);
  assert.match(source, /roundedBox\(vec2 p, vec2 b, float r\)/);
  assert.match(source, /loopPosition\(vec2 p, vec2 b, float r\)/);
  assert.match(source, /canvas\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(source, /getContext\('webgl2'/);
  assert.match(source, /window\.meTubeSpecular = \{/);
  assert.match(source, /get count\(\) \{ return all\.size; \}/);
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /hover:hover\) and \(pointer:fine\)/, 'touch devices keep the idle rim but do not aim');
  assert.match(source, /IntersectionObserver/, 'a folded CTA stops the loop');
  assert.match(source, /MutationObserver/, 'a label rewrite does not take the rim with it');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/);
  assert.doesNotMatch(source, /style\.(transform|width|height|top|left|margin|padding)\s*=/,
    'the host keeps its own layout');
});

test('mount draws one decorative canvas per tagged CTA and ignores the rest', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    assert.equal(f.api.count, 1);
    const login = f.button('login');
    const canvas = login.querySelector('.specular-rim-light');
    assert.ok(canvas, 'the login submit carries the rim canvas');
    assert.equal(canvas.getAttribute('aria-hidden'), 'true');
    assert.equal(login.classList.contains('has-specular-rim'), true);
    assert.equal(f.button('plain').childElementCount, 0, 'an untagged button is untouched');
    assert.equal(f.button('plain').classList.contains('has-specular-rim'), false);
    assert.equal(canvas.width, (RECT.width + 24) * 2, 'the buffer keeps the 12px pad at 2x');
    assert.equal(canvas.height, (RECT.height + 24) * 2);

    f.run(120);
    assert.ok(f.calls.draws > 0);
    assert.equal(f.frames.size, 0, 'the idle sweep settles and stands down');
    assert.equal(f.observers.length, 2, 'one resize and one visibility observer');
    assert.deepEqual(f.observers.map(observer => observer.targets.length), [1, 1]);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a label rewrite keeps the rim attached', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    const login = f.button('login');
    login.textContent = '登录中…';
    await new Promise(resolve => setTimeout(resolve, 20));
    const canvas = login.querySelector('canvas.specular-rim-light');
    assert.ok(canvas, 'textContent clears the button, so the canvas is put back');
    assert.equal(canvas.getAttribute('aria-hidden'), 'true');
    assert.equal(login.textContent.trim(), '登录中…', 'the swapped label stays the only text');
    f.api.unmount();
    assert.equal(login.childElementCount, 0);
    login.textContent = '登录 MeTube →';
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(login.querySelector('canvas.specular-rim-light'), null, 'an unmounted button is not resurrected');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('the pointer pulls the rim toward it and leaving hands it back to the idle corner', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    f.run(120);
    const rest = f.calls.spot.at(-1);
    assert.ok(Number.isFinite(rest));

    f.move(250, 210);
    f.run(200);
    const aimed = f.calls.spot.at(-1);
    assert.ok(Math.abs(aimed - rest) > 0.05, `the highlight glides around the corner, ${rest} -> ${aimed}`);
    assert.equal(f.frames.size, 0, 'the light settles once it catches up');
    assert.equal(f.api.count, 1, 'hovering never adds a second canvas');

    f.leave();
    f.run(240);
    const back = f.calls.spot.at(-1);
    assert.ok(Math.abs(back - rest) < 0.01, `leaving returns the rim to its idle corner, ${back} vs ${rest}`);
    assert.equal(f.frames.size, 0);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a press brightens the rim once, then the light decays', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    f.run(120);
    assert.equal(f.frames.size, 0);
    f.down(210, 226);
    assert.ok(f.frames.size > 0, 'a press wakes the overlay');
    f.run(4);
    const peak = f.calls.intensity.at(-1);
    f.run(240);
    const rest = f.calls.intensity.at(-1);
    assert.ok(peak > rest, `the press flares the light, ${peak} vs ${rest}`);
    assert.equal(f.frames.size, 0);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('no WebGL2 leaves the plain button in place', async () => {
  const f = makeWindow({ webgl: false });
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    assert.equal(f.api.count, 0);
    assert.equal(f.button('login').childElementCount, 0);
    assert.equal(f.button('login').classList.contains('has-specular-rim'), false);
    f.api.mount(f.document.getElementById('auth-page'));
    assert.equal(f.api.count, 0, 'the unsupported button is not retried on every render');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('reduced motion keeps the plain button until the preference changes', async () => {
  const f = makeWindow();
  try {
    f.window.meTubeMotion = { effective: 'reduced' };
    f.api.mount(f.document.getElementById('auth-page'));
    assert.equal(f.api.count, 0);
    assert.equal(f.button('login').childElementCount, 0);
    f.window.meTubeMotion.effective = 'full';
    f.api.mount(f.document.getElementById('auth-page'));
    assert.equal(f.api.count, 1);
    assert.ok(f.button('login').querySelector('.specular-rim-light'));
  } finally {
    await f.window.happyDOM.close();
  }
});

test('unmount removes the canvas, the class and every GL resource', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('auth-page'));
    f.run(30);
    f.api.unmount();
    assert.equal(f.api.count, 0);
    const login = f.button('login');
    assert.equal(login.childElementCount, 0);
    assert.equal(login.classList.contains('has-specular-rim'), false);
    assert.equal(f.frames.size, 0);
    assert.equal(f.calls.lose, 1, 'the context is released, not leaked');
    assert.deepEqual(f.observers.map(observer => observer.disconnected), [true, true]);

    f.move(250, 210);
    f.down(210, 226);
    f.run(30);
    assert.equal(f.frames.size, 0, 'an unmounted button hears no pointer');
    assert.equal(f.api.count, 0);
  } finally {
    await f.window.happyDOM.close();
  }
});
