// Offline tests for the Radar empty state, ChromaGrid gallery and Lattice loader.
// No browser, network, canvas implementation or real timers are required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [radarSource, chromaSource, latticeSource, radarCss, chromaCss, latticeCss] = await Promise.all([
  read('js/radar.js'),
  read('js/chroma-grid.js'),
  read('js/lattice-loader.js'),
  read('css/radar.css'),
  read('css/chroma-grid.css'),
  read('css/lattice-loader.css')
]);

function makeWindow() {
  return new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
}

function mediaFixture(window, { fine = true, reduced = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : fine,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => entry.listeners.delete(listener);
    entries.push(entry);
    return entry;
  };
  const toggle = (kind, value) => {
    const entry = entries.find(item => kind === 'reduced'
      ? item.query.includes('reduced-motion')
      : item.query.includes('pointer: fine'));
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggle };
}

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    frames,
    run(now) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    },
    get size() { return frames.size; }
  };
}

function pointer(window, target, type, init = {}) {
  const event = new window.PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerType: 'mouse',
    ...init
  });
  target.dispatchEvent(event);
  return event;
}

const box = (left, top, width, height) => ({
  left, top, width, height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top
});

function setBox(element, rect) {
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => rect });
}

function canvasContext() {
  const calls = [];
  const record = name => (...args) => { calls.push([name, ...args]); };
  const context = {
    calls,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineWidth: 1,
    fillStyle: '',
    strokeStyle: '',
    shadowColor: '',
    shadowBlur: 0,
    clearRect: record('clearRect'),
    save: record('save'),
    restore: record('restore'),
    beginPath: record('beginPath'),
    arc: record('arc'),
    fill: record('fill'),
    stroke: record('stroke'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    closePath: record('closePath'),
    setTransform: record('setTransform')
  };
  return context;
}

function radarFixture({ fine = true, reduced = false, canvas = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const frames = frameFixture(window);
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  const context = canvas ? canvasContext() : null;
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => context
  });
  const document = window.document;
  document.body.innerHTML = `
    <main id="main">
      <div data-radar data-radar-query="&lt;img&gt;">
        <div class="radar-scope">
          <span class="radar-fallback"></span>
          <canvas class="radar-canvas"></canvas>
        </div>
      </div>
    </main>`;
  const main = document.getElementById('main');
  const root = main.querySelector('[data-radar]');
  const scope = root.querySelector('.radar-scope');
  const canvasEl = root.querySelector('.radar-canvas');
  setBox(scope, box(20, 40, 196, 196));
  window.eval(radarSource);
  return {
    window, document, main, root, scope, canvasEl, context, media, frames, api: window.meTubeRadar,
    setNow(value) { now = value; }
  };
}

test('Radar paints one Canvas scope, tracks a fine pointer and cleans every loop on unmount', async () => {
  const f = radarFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.ok(f.frames.size <= 1, 'a repeated mount never adds a second loop');
    assert.ok(f.scope.classList.contains('is-live'));
    assert.equal(f.canvasEl.width, 196);
    assert.equal(f.canvasEl.height, 196);
    assert.ok(f.context.calls.some(([name]) => name === 'arc'), 'the scope draws real rings');
    assert.ok(f.context.calls.some(([name]) => name === 'setTransform'));

    pointer(f.window, f.scope, 'pointermove', { clientX: 118, clientY: 138 });
    f.setNow(40);
    f.frames.run(40);
    assert.ok(f.context.calls.filter(([name]) => name === 'arc').length > 20, 'the sweep keeps drawing');
    assert.ok(f.frames.size === 1);

    f.api.unmount(f.main);
    assert.equal(f.frames.size, 0);
    assert.equal(f.scope.classList.contains('is-live'), false);
    pointer(f.window, f.scope, 'pointermove', { clientX: 118, clientY: 138 });
    assert.equal(f.frames.size, 0, 'unmount removes pointer listeners as well as the RAF');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Radar degrades to a static frame for reduced motion and to CSS when Canvas is unavailable', async () => {
  const reduced = radarFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main);
    assert.equal(reduced.frames.size, 0, 'reduced motion never starts an animation loop');
    assert.ok(reduced.scope.classList.contains('is-live'));
    assert.ok(reduced.context.calls.length > 0, 'one static scope is still drawn');
    reduced.media.toggle('reduced', false);
    assert.equal(reduced.frames.size, 1, 'leaving reduced motion resumes the sweep');
    reduced.media.toggle('reduced', true);
    assert.equal(reduced.frames.size, 0);
    reduced.media.toggle('fine', false);
    pointer(reduced.window, reduced.scope, 'pointermove', { clientX: 100, clientY: 100 });
    assert.equal(reduced.frames.size, 0, 'coarse pointers never heat the scope');
    reduced.api.unmount(reduced.main);
  } finally {
    await reduced.window.happyDOM.close();
  }

  const fallback = radarFixture({ canvas: false });
  try {
    fallback.api.mount(fallback.main);
    assert.equal(fallback.frames.size, 0);
    assert.equal(fallback.scope.classList.contains('is-live'), false, 'the CSS sweep stays visible without Canvas');
    assert.equal(fallback.canvasEl.width, 300, 'the fallback canvas element is never resized without a context');
  } finally {
    await fallback.window.happyDOM.close();
  }
});

function chromaFixture({ fine = true, reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const frames = frameFixture(window);
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  const document = window.document;
  document.body.innerHTML = `
    <main id="main">
      <div class="depth-browser is-depth-ready is-depth-grid">
        <div class="depth-source artwork-grid" data-chroma>
          <button class="artwork-card"><span class="artwork-thumb"><img alt=""><img class="chroma-color" alt="" aria-hidden="true"></span></button>
          <button class="artwork-card"><span class="artwork-thumb"><img alt=""><img class="chroma-color" alt="" aria-hidden="true"></span></button>
        </div>
      </div>
    </main>`;
  const main = document.getElementById('main');
  const browser = main.querySelector('.depth-browser');
  const root = main.querySelector('[data-chroma]');
  const cards = [...root.querySelectorAll('.artwork-card')];
  setBox(root, box(0, 0, 600, 300));
  setBox(cards[0], box(0, 0, 300, 150));
  setBox(cards[1], box(300, 0, 300, 150));
  window.eval(chromaSource);
  const settle = () => {
    let guard = 0;
    while (frames.size && guard++ < 120) {
      now += 16.7;
      frames.run(now);
    }
  };
  return {
    window, document, main, browser, root, cards, media, frames, api: window.meTubeChroma,
    settle,
    setNow(value) { now = value; }
  };
}

test('ChromaGrid reveals real colour under a damped spotlight and writes per-card offsets', async () => {
  const f = chromaFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.ok(f.root.classList.contains('is-chroma-ready'));
    assert.equal(f.cards[0].style.getPropertyValue('--chroma-ox'), '0.00px');
    assert.equal(f.cards[1].style.getPropertyValue('--chroma-ox'), '300.00px');
    assert.equal(f.cards[1].style.getPropertyValue('--chroma-oy'), '0.00px');
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '', 'no inline spotlight exists before the pointer enters');

    pointer(f.window, f.cards[0], 'pointermove', { clientX: 100, clientY: 60 });
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '', 'pointer motion leaves painting to the single RAF');
    assert.equal(f.frames.size, 1);
    f.setNow(16.7);
    f.frames.run(16.7);
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '100.00px');
    const opening = Number(f.root.style.getPropertyValue('--chroma-power'));
    assert.ok(opening > 0 && opening < 1, 'the spotlight fades in instead of snapping');

    pointer(f.window, f.cards[1], 'pointermove', { clientX: 420, clientY: 90 });
    f.setNow(33.4);
    f.frames.run(33.4);
    const mid = parseFloat(f.root.style.getPropertyValue('--chroma-x'));
    assert.ok(mid > 100 && mid < 420, 'the light follows with damping');

    f.settle();
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '420.00px');
    assert.equal(f.root.style.getPropertyValue('--chroma-y'), '90.00px');
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '1.0000');
    assert.equal(f.frames.size, 0, 'the loop stops once the spotlight settles');

    // Page scroll keeps the pointer clientY fixed while the gallery moves up.
    setBox(f.root, box(0, -200, 600, 300));
    f.window.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(f.frames.size, 1, 'scroll re-aims the spotlight at the same pointer');
    f.settle();
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '420.00px');
    assert.equal(f.root.style.getPropertyValue('--chroma-y'), '290.00px');
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '1.0000');

    setBox(f.root, box(0, -500, 600, 300));
    f.window.dispatchEvent(new f.window.Event('scroll'));
    f.settle();
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '0.0000', 'scrolling the gallery from under the pointer fades the light');
    setBox(f.root, box(0, 0, 600, 300));
    f.window.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(f.frames.size, 0, 'a scrolled-away pointer never revives the light');

    pointer(f.window, f.cards[0], 'pointermove', { clientX: 60, clientY: 40 });
    f.settle();
    pointer(f.window, f.root, 'pointerleave');
    f.settle();
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '0.0000');
    assert.equal(f.frames.size, 0);

    pointer(f.window, f.cards[0], 'pointermove', { pointerType: 'touch', clientX: 50, clientY: 50 });
    assert.equal(f.frames.size, 0, 'touch motion never starts the pointer light');

    f.browser.classList.remove('is-depth-grid');
    pointer(f.window, f.cards[0], 'pointermove', { clientX: 10, clientY: 10 });
    assert.equal(f.frames.size, 0, 'the stack carousel keeps its own Holo layer, not Chroma');
    f.browser.classList.add('is-depth-grid');

    pointer(f.window, f.cards[0], 'pointermove', { clientX: 60, clientY: 40 });
    f.setNow(100);
    f.frames.run(100);
    assert.ok(Number(f.root.style.getPropertyValue('--chroma-power')) > 0);
    f.media.toggle('reduced', true);
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '0');
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '');
    pointer(f.window, f.cards[0], 'pointermove', { clientX: 60, clientY: 40 });
    assert.equal(f.frames.size, 0, 'reduced motion freezes the spotlight');
    f.media.toggle('reduced', false);

    pointer(f.window, f.cards[0], 'pointermove', { clientX: 80, clientY: 50 });
    f.api.unmount(f.main);
    assert.equal(f.root.classList.contains('is-chroma-ready'), false);
    assert.equal(f.root.style.getPropertyValue('--chroma-x'), '');
    assert.equal(f.root.style.getPropertyValue('--chroma-power'), '');
    assert.equal(f.cards[0].style.getPropertyValue('--chroma-ox'), '');
    assert.equal(f.cards[1].style.getPropertyValue('--chroma-oy'), '');
    pointer(f.window, f.cards[0], 'pointermove', { clientX: 10, clientY: 10 });
    assert.equal(f.frames.size, 0, 'unmount removes the pointer listeners');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('ChromaGrid starts colourless and lets coarse pointers use the full artwork', async () => {
  const coarse = chromaFixture({ fine: false });
  try {
    coarse.api.mount(coarse.main);
    pointer(coarse.window, coarse.cards[0], 'pointermove', { clientX: 30, clientY: 30 });
    assert.equal(coarse.frames.size, 0, 'coarse pointers keep the static gallery');
    assert.ok(coarse.root.classList.contains('is-chroma-ready'));
    coarse.api.unmount(coarse.main);
  } finally {
    await coarse.window.happyDOM.close();
  }
});

function latticeFixture({ label = '正在读取收藏 <&>' } = {}) {
  const window = makeWindow();
  const document = window.document;
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  const intervals = new Map();
  let id = 0;
  window.setInterval = (callback, ms) => { intervals.set(++id, { callback, ms }); return id; };
  window.clearInterval = which => intervals.delete(which);
  document.body.innerHTML = '<main id="main"><div class="skeleton-loader" data-lattice-loader data-lattice-label="正在加载"><span class="lattice-fallback">正在加载</span></div></main>';
  const main = document.getElementById('main');
  const loader = main.querySelector('[data-lattice-loader]');
  loader.setAttribute('data-lattice-label', label);
  window.eval(latticeSource);
  const tick = () => {
    for (const [timerId, timer] of [...intervals]) {
      timer.callback();
      if (!intervals.has(timerId)) continue;
    }
  };
  return {
    window, document, main, loader, intervals, tick, api: window.meTubeLattice,
    setNow(value) { now = value; }
  };
}

test('LatticeLoader hydrates a real status, keeps the official orbit and measures only elapsed time', async () => {
  const f = latticeFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.ok(f.loader.classList.contains('lattice-loader'));
    assert.equal(f.loader.dataset.latticeMounted, 'true');
    assert.equal(f.loader.dataset.status, 'working');
    assert.equal(f.loader.dataset.shape, 'round');
    assert.equal(f.loader.getAttribute('role'), 'status');
    assert.equal(f.loader.style.getPropertyValue('--ll-cycle'), '864ms');
    assert.equal(f.loader.querySelector('.lattice-fallback'), null);
    assert.equal(f.loader.querySelectorAll('.lattice-loader__cell').length, 9);
    assert.equal(f.loader.querySelectorAll('[data-hole]').length, 1);
    const cells = [...f.loader.querySelectorAll('.lattice-loader__cell')];
    assert.equal(cells[4].hasAttribute('data-hole'), true);
    assert.deepEqual(
      cells.map(cell => cell.hasAttribute('data-hole') ? '-' : cell.style.animationDelay),
      ['0ms', '108ms', '216ms', '756ms', '-', '324ms', '648ms', '540ms', '432ms']
    );
    assert.equal(f.loader.querySelector('.lattice-loader__label').textContent, '正在读取收藏 <&>');
    assert.equal(f.loader.querySelector('.lattice-loader__timer').textContent, '0.0s');
    assert.equal(f.loader.querySelector('.lattice-loader__timer').getAttribute('aria-hidden'), 'true');
    assert.equal(f.loader.querySelector('.lattice-loader__sr').textContent, '正在读取收藏 <&>');
    assert.doesNotMatch(f.loader.textContent, /%/, 'no fake percentage is shown');
    assert.equal(f.intervals.size, 1);
    assert.equal([...f.intervals.values()][0].ms, 100);

    f.setNow(1234);
    f.tick();
    assert.equal(f.loader.querySelector('.lattice-loader__timer').textContent, '1.2s');
    f.setNow(65500);
    f.tick();
    assert.equal(f.loader.querySelector('.lattice-loader__timer').textContent, '1m 5.5s');
    f.setNow(600000);
    f.tick();
    assert.equal(f.loader.querySelector('.lattice-loader__timer').textContent, '10m 0.0s');

    f.loader.remove();
    f.tick();
    assert.equal(f.intervals.size, 0, 'a detached loader stops its own timer');
    f.api.unmount(f.main);
    assert.equal(f.loader.classList.contains('lattice-loader'), false);
    assert.equal(f.loader.dataset.latticeMounted, 'false');
    f.api.unmount(f.main);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('LatticeLoader mounts route updates once and unmount clears a connected timer', async () => {
  const f = latticeFixture({ label: '正在准备播放' });
  try {
    f.api.mount(f.main);
    assert.equal(f.intervals.size, 1);
    const late = f.document.createElement('div');
    late.className = 'skeleton-loader';
    late.setAttribute('data-lattice-loader', '');
    late.setAttribute('data-lattice-label', '正在加载内容');
    f.main.append(late);
    f.api.mount(f.main);
    assert.equal(f.intervals.size, 2, 'only the new loader is hydrated on a repeat mount');
    assert.equal(late.querySelectorAll('.lattice-loader__cell').length, 9);
    f.api.unmount(f.main);
    assert.equal(f.intervals.size, 0, 'unmount clears every connected loader timer');
    assert.equal(late.classList.contains('lattice-loader'), false);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('New effects keep their decoration scoped and their reduced-motion contracts explicit', () => {
  assert.match(radarCss, /\.radar-scope\.is-live \.radar-fallback\s*\{[\s\S]*?opacity:\s*0/);
  assert.match(radarCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(radarSource, /cursor:\s*none/);
  assert.match(chromaCss, /\[data-chroma\] \.artwork-thumb\s*\{[\s\S]*?transform:\s*none !important/);
  assert.match(chromaCss, /\[data-chroma\] \.artwork-thumb \.chroma-color\s*\{[\s\S]*?display:\s*none/, 'the colour copy stays hidden until the script mounts');
  assert.match(chromaCss, /mask-image:\s*radial-gradient/);
  assert.match(chromaCss, /\.artwork-card:focus-visible \.artwork-thumb \.chroma-color/);
  assert.match(chromaCss, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(chromaCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(latticeCss, /@keyframes lattice-on/);
  assert.match(latticeCss, /\.lattice-loader__cell:nth-child\(2\)\s*\{[\s\S]*?opacity:\s*var\(--ll-peak\)/);
  assert.doesNotMatch(latticeCss, /\.lattice-loader__cell:nth-child\(5\)/, 'the still frame must not highlight the orbit hole');
  assert.match(latticeCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(latticeSource, /Math\.random|width:\s*\d+%|progress/i, 'the loader never fakes progress');
});
