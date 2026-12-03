// Contract and runtime tests for the screening page pointer tilt and scroll drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, roomCss, stageSource] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/screening-room.css'), read('js/screening-stage.js')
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

function mediaFixture(window, { reduced = false, fine = true } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const isReduced = query.includes('reduced-motion');
    const entry = { query, matches: isReduced ? reduced : fine, listeners: new Set() };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggleReduced = value => {
    const entry = entries.find(item => item.query.includes('reduced-motion'));
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggleReduced };
}

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    run(now) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

function stageFixture({ reduced = false, fine = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced, fine });
  const frames = frameFixture(window);
  const state = { scrollX: 0, scrollY: 0, reads: 0, now: 0 };
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
  for (const [name, key] of [['scrollX', 'scrollX'], ['pageXOffset', 'scrollX'], ['scrollY', 'scrollY'], ['pageYOffset', 'scrollY']]) {
    Object.defineProperty(window, name, { configurable: true, get: () => state[key] });
  }
  // Keep the fixture deterministic: no async font/observer remeasure after mount.
  if (window.document.fonts) Object.defineProperty(window.document, 'fonts', { configurable: true, value: undefined });
  if ('ResizeObserver' in window) window.ResizeObserver = undefined;

  window.document.body.innerHTML = `
    <main id="main">
      <section class="screening-page">
        <section class="screening-hero">
          <span class="screening-hero-backdrop"><img id="backdrop" data-screening-drift="0.12" alt=""></span>
          <button id="hero" class="screening-hero-frame" data-screening-tilt="5" data-screening-drift="0.03" data-screening-lift="-4"><img alt=""></button>
          <button id="poster" class="screening-poster-media" data-screening-tilt="4" data-screening-drift="0.04"><img alt=""></button>
          <button id="strip" class="screening-frame" data-screening-drift="0.05"><img alt=""><span class="screening-frame-label">厨房</span></button>
        </section>
      </section>
    </main>`;
  const main = window.document.getElementById('main');
  const hero = window.document.getElementById('hero');
  const poster = window.document.getElementById('poster');
  const strip = window.document.getElementById('strip');
  const backdrop = window.document.getElementById('backdrop');

  function setLayout(element, next) {
    element.__layout = { left: 0, top: 0, width: 0, height: 0, ...(element.__layout || {}), ...next };
    if (element.__layoutBound) return;
    element.__layoutBound = true;
    for (const [property, key] of [['offsetLeft', 'left'], ['offsetTop', 'top'], ['offsetWidth', 'width'], ['offsetHeight', 'height']]) {
      Object.defineProperty(element, property, {
        configurable: true,
        get() { state.reads += 1; return element.__layout[key]; }
      });
    }
    Object.defineProperty(element, 'offsetParent', { configurable: true, value: null });
  }

  setLayout(hero, { left: 0, top: 0, width: 200, height: 100 });
  setLayout(poster, { left: 0, top: 300, width: 200, height: 100 });
  setLayout(strip, { left: 0, top: 700, width: 200, height: 200 });
  setLayout(backdrop, { left: 0, top: 100, width: 800, height: 200 });

  window.eval(stageSource);

  const settle = (max = 120) => {
    for (let i = 0; i < max && frames.size; i += 1) {
      state.now += 16.67;
      frames.run(state.now);
    }
    assert.equal(frames.size, 0, 'the stage loop settles and stops scheduling frames');
  };

  return {
    window, document: window.document, main, hero, poster, strip, backdrop, frames, media, state, setLayout, settle,
    api: window.meTubeScreeningStage,
    pointer(target, type, init = {}) {
      target.dispatchEvent(new window.PointerEvent(type, {
        bubbles: type !== 'pointerenter' && type !== 'pointerleave',
        cancelable: true,
        pointerType: 'mouse',
        ...init
      }));
    },
    scroll(y) {
      state.scrollY = y;
      window.dispatchEvent(new window.Event('scroll'));
    },
    resize() {
      window.dispatchEvent(new window.Event('resize'));
    }
  };
}

test('the stage ships cached tilt, drift and ambient styles', () => {
  assert.match(indexHtml, /screening-room\.css\?v=room6/);
  assert.match(indexHtml, /screening-stage\.js\?v=stage2[^>]*defer/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(appJs, /window\.meTubeScreeningStage\?\.mount\(\$\('#main'\)\)/);
  assert.ok((appJs.match(/window\.meTubeScreeningStage\?\.unmount/g) || []).length >= 3, 'route change, auth and error paths all clean up stage listeners');
  assert.match(appJs, /data-screening-lift="-4"/);
  assert.match(stageSource, /global\.meTubeScreeningStage = \{ mount, unmount, version: '2\.0\.0' \}/);
  assert.match(stageSource, /Math\.exp\(-dt \/ \(ctrl\.pointer \? ANGLE_MS : RELEASE_MS\)\)/);
  assert.match(roomCss, /screening-beam 30s/);
  assert.match(roomCss, /screening-title-sheen 11s/);
  assert.match(roomCss, /screening-cta-pan 22s/);
  assert.match(roomCss, /\.screening-cta::before/);
  assert.match(roomCss, /\.screening-hero-frame\[data-screening-tilt\]/);
  assert.match(roomCss, /\.screening-poster-media\[data-screening-tilt\]\.is-tilting/);
  assert.doesNotMatch(roomCss, /transition-duration: \.12s/);
  assert.match(roomCss, /\[data-screening-drift\] \{ translate: none !important; \}/);
  assert.match(appJs, /screening-frame-label/);
});

test('pointer tilt eases to bounded angles, lifts the card and releases cleanly', () => {
  const f = stageFixture();
  try {
    f.api.mount(f.main);
    assert.ok(f.main.classList.contains('is-stage-ready'));
    f.settle();
    assert.equal(f.hero.style.getPropertyValue('translate'), '0 6.00px', 'hero drift clamps to 6px before hover');

    f.pointer(f.hero, 'pointerenter', { clientX: 150, clientY: 75 });
    f.pointer(f.hero, 'pointermove', { clientX: 150, clientY: 75 });
    assert.equal(f.frames.size, 1, 'pointer movement is coalesced into one frame');
    f.settle();
    assert.equal(f.hero.style.getPropertyValue('--st-rx'), '-1.52deg');
    assert.equal(f.hero.style.getPropertyValue('--st-ry'), '2.50deg');
    assert.ok(f.hero.classList.contains('is-tilting'));
    assert.equal(f.hero.style.getPropertyValue('translate'), '0 2.00px', 'hover lift is merged into the drift translate');

    f.pointer(f.poster, 'pointermove', { clientX: 0, clientY: 300 });
    f.settle();
    assert.equal(f.poster.style.getPropertyValue('--st-rx'), '3.20deg');
    assert.equal(f.poster.style.getPropertyValue('--st-ry'), '-4.00deg');

    f.pointer(f.hero, 'pointerleave');
    assert.equal(f.frames.size, 1, 'release starts a single easing frame');
    f.settle();
    assert.equal(f.hero.style.getPropertyValue('--st-rx'), '');
    assert.equal(f.hero.style.getPropertyValue('--st-ry'), '');
    assert.ok(!f.hero.classList.contains('is-tilting'));
    assert.equal(f.hero.style.getPropertyValue('translate'), '0 6.00px', 'lift returns to the drift baseline');

    f.api.unmount(f.main);
    assert.ok(!f.main.classList.contains('is-stage-ready'));
    assert.equal(f.hero.style.getPropertyValue('translate'), '');
    assert.equal(f.poster.style.getPropertyValue('--st-ry'), '');
    f.scroll(300);
    f.pointer(f.hero, 'pointermove', { clientX: 150, clientY: 75 });
    assert.equal(f.frames.size, 0, 'unmount removes listeners and cancels the loop');
  } finally {
    f.window.happyDOM.close();
  }
});

test('scroll drift uses measured geometry, clamps and scrolls without layout reads', () => {
  const f = stageFixture();
  try {
    f.api.mount(f.main);
    f.settle();
    assert.equal(f.backdrop.style.getPropertyValue('translate'), '0 24.00px');
    assert.equal(f.poster.style.getPropertyValue('translate'), '0 2.00px');
    assert.equal(f.strip.style.getPropertyValue('translate'), '0 -6.00px');

    f.state.reads = 0;
    f.scroll(600);
    assert.equal(f.frames.size, 1, 'scroll wakes the stage once');
    f.settle();
    assert.equal(f.state.reads, 0, 'scrolling never reads layout');
    assert.equal(f.poster.style.getPropertyValue('translate'), '0 6.00px');
    assert.equal(f.strip.style.getPropertyValue('translate'), '0 6.00px');

    f.setLayout(f.backdrop, { top: 600 });
    f.resize();
    f.scroll(0);
    f.settle();
    assert.equal(f.backdrop.style.getPropertyValue('translate'), '0 -24.00px', 'remeasuring picks up layout changes and clamps negative drift');

    f.api.unmount(f.main);
    assert.equal(f.backdrop.style.getPropertyValue('translate'), '');
    f.scroll(200);
    assert.equal(f.frames.size, 0, 'unmount removes the scroll listener');
  } finally {
    f.window.happyDOM.close();
  }
});

test('coarse pointers skip tilt and reduced motion disables both effects until it is lifted', () => {
  const coarse = stageFixture({ fine: false });
  try {
    coarse.api.mount(coarse.main);
    coarse.settle();
    coarse.pointer(coarse.hero, 'pointermove', { clientX: 150, clientY: 75 });
    assert.equal(coarse.hero.style.getPropertyValue('--st-rx'), '');
    assert.ok(!coarse.hero.classList.contains('is-tilting'));
    assert.equal(coarse.frames.size, 0);
    assert.notEqual(coarse.backdrop.style.getPropertyValue('translate'), '', 'scroll drift still works with a coarse pointer');
  } finally {
    coarse.window.happyDOM.close();
  }

  const reduced = stageFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main);
    assert.equal(reduced.frames.size, 0, 'reduced motion does not schedule a drift frame');
    assert.equal(reduced.backdrop.style.getPropertyValue('translate'), '');
    reduced.pointer(reduced.hero, 'pointermove', { clientX: 150, clientY: 75 });
    assert.equal(reduced.frames.size, 0);
    assert.equal(reduced.hero.style.getPropertyValue('--st-rx'), '');

    reduced.media.toggleReduced(false);
    assert.equal(reduced.frames.size, 1, 'lifting reduced motion restarts the stage');
    reduced.settle();
    assert.equal(reduced.backdrop.style.getPropertyValue('translate'), '0 24.00px');
    reduced.pointer(reduced.hero, 'pointermove', { clientX: 150, clientY: 75 });
    reduced.settle();
    assert.equal(reduced.hero.style.getPropertyValue('--st-ry'), '2.50deg');

    reduced.media.toggleReduced(true);
    assert.equal(reduced.frames.size, 0);
    assert.equal(reduced.backdrop.style.getPropertyValue('translate'), '');
    assert.equal(reduced.hero.style.getPropertyValue('--st-ry'), '');
    reduced.pointer(reduced.hero, 'pointermove', { clientX: 150, clientY: 75 });
    assert.equal(reduced.hero.style.getPropertyValue('--st-ry'), '');
  } finally {
    reduced.window.happyDOM.close();
  }
});
