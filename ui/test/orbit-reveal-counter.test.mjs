// Offline contracts for the OrbitImages island, scroll reveal, rolling
// counters and rotating browse words. No browser, network or real timers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const readUi = file => readFile(new URL(`../../ui/${file}`, import.meta.url), 'utf8');
const [revealSource, countSource, rotateSource, revealCss, countCss, rotateCss, appSource, indexHtml, mainSource, orbitSource, orbitCss, galleryCss] = await Promise.all([
  read('js/scroll-reveal.js'),
  read('js/count-roll.js'),
  read('js/rotating-text.js'),
  read('css/scroll-reveal.css'),
  read('css/count-roll.css'),
  read('css/rotating-text.css'),
  read('js/app.js'),
  read('index.html'),
  readUi('src/main.jsx'),
  readUi('src/orbit/ArtworkOrbitRail.jsx'),
  readUi('src/orbit/artwork-orbit-rail.css'),
  readUi('src/orbit-gallery.css')
]);

function makeWindow({ reduced = false } = {}) {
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
    matches: query.includes('reduced-motion') ? reduced : false,
    addEventListener() {},
    removeEventListener() {}
  });
  return window;
}

function observerFixture(window) {
  const instances = [];
  class FakeObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      this.disconnected = false;
      instances.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
    trigger(targets = [...this.targets]) {
      this.callback(targets.map(target => ({ target, isIntersecting: true })), this);
    }
  }
  window.IntersectionObserver = FakeObserver;
  return instances;
}

function timerFixture(window) {
  const timers = new Map();
  let id = 0;
  window.setTimeout = (callback, ms) => { timers.set(++id, { callback, ms }); return id; };
  window.clearTimeout = which => timers.delete(which);
  return {
    timers,
    run() {
      for (const [which, timer] of [...timers]) {
        timers.delete(which);
        timer.callback();
      }
    }
  };
}

function animationFixture(window) {
  const animations = [];
  window.Element.prototype.animate = function animate(keyframes, options) {
    const animation = {
      element: this,
      keyframes,
      options,
      cancelled: false,
      cancel() { animation.cancelled = true; }
    };
    animation.finished = Promise.resolve(animation);
    animations.push(animation);
    return animation;
  };
  return animations;
}

const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
const setBox = (element, rect) => Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => rect });

function revealFixture({ reduced = false, viewport = 900 } = {}) {
  const window = makeWindow({ reduced });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport });
  const observers = observerFixture(window);
  window.document.body.innerHTML = '<main id="main"><section class="home-section" id="visible"></section><section class="home-section" id="below-a"></section><section class="home-section" id="below-b"></section></main>';
  const main = window.document.getElementById('main');
  setBox(window.document.getElementById('visible'), box(0, 100, 900, 300));
  setBox(window.document.getElementById('below-a'), box(0, 1200, 900, 300));
  setBox(window.document.getElementById('below-b'), box(0, 1600, 900, 300));
  window.eval(revealSource);
  return { window, main, observers, api: window.meTubeScrollReveal, visible: window.document.getElementById('visible'), belowA: window.document.getElementById('below-a'), belowB: window.document.getElementById('below-b') };
}

test('Scroll reveal only hides below-the-fold sections and reveals them once', async () => {
  const f = revealFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.observers.length, 1, 'a repeated mount reuses one observer');
    assert.equal(f.visible.classList.contains('reveal-target'), false, 'content already on screen is never hidden');
    assert.equal(f.belowA.classList.contains('reveal-target'), true);
    assert.equal(f.belowB.classList.contains('reveal-target'), true);
    assert.equal(f.belowA.style.getPropertyValue('--reveal-delay'), '0ms');
    assert.equal(f.belowB.style.getPropertyValue('--reveal-delay'), '60ms', 'siblings stagger by 60ms');
    assert.equal(f.observers[0].targets.size, 2);
    assert.equal(f.observers[0].options.rootMargin, '0px 0px -6% 0px');
    f.observers[0].trigger();
    assert.equal(f.belowA.classList.contains('is-revealed'), true);
    assert.equal(f.belowB.classList.contains('is-revealed'), true);
    assert.equal(f.observers[0].targets.size, 0, 'revealed sections stop being observed');
    f.api.unmount(f.main);
    assert.equal(f.observers[0].disconnected, true);
    assert.equal(f.belowA.classList.contains('reveal-target'), false);
    assert.equal(f.belowB.classList.contains('is-revealed'), false);
    assert.equal(f.belowA.style.getPropertyValue('--reveal-delay'), '');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Scroll reveal skips everything for reduced motion and outside the main scope', async () => {
  const f = revealFixture({ reduced: true });
  try {
    f.api.mount(f.main);
    assert.equal(f.observers.length, 0);
    assert.equal(f.belowA.classList.contains('reveal-target'), false);
  } finally {
    await f.window.happyDOM.close();
  }
});

function countFixture({ reduced = false, animate = true } = {}) {
  const window = makeWindow({ reduced });
  const timers = timerFixture(window);
  const animations = animate ? animationFixture(window) : [];
  if (!animate) delete window.Element.prototype.animate;
  window.document.body.innerHTML = '<main id="main"><strong data-count="12">12</strong><strong data-count="0">0</strong><strong>文本</strong></main>';
  const main = window.document.getElementById('main');
  window.eval(countSource);
  return { window, main, timers, animations, api: window.meTubeCountRoll, value: main.querySelector('[data-count="12"]') };
}

test('Rolling counters keep the real value, restore plain text and clean up', async () => {
  const f = countFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.value.querySelectorAll('.count-roll-digit').length, 2);
    assert.equal(f.value.querySelector('.count-roll-strip').children.length, 21, 'two cycles plus the landing digit');
    assert.equal(f.animations.length, 2, 'one strip animation per digit');
    assert.equal(f.value.getAttribute('aria-label'), '12');
    assert.equal(f.value.classList.contains('is-count-rolling'), true);
    assert.equal(f.main.querySelector('[data-count="0"]').querySelector('.count-roll'), null, 'zero stays plain');
    f.timers.run();
    assert.equal(f.value.textContent, '12');
    assert.equal(f.value.querySelector('.count-roll'), null, 'decorative strips are removed');
    assert.equal(f.value.classList.contains('is-count-rolling'), false);
    assert.equal(f.value.getAttribute('data-count-rolling'), null);
    assert.equal(f.value.getAttribute('aria-label'), null);
    f.api.unmount(f.main);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Rolling counters cancel mid-flight and fall back without WAAPI or motion', async () => {
  const f = countFixture();
  try {
    f.api.mount(f.main);
    f.api.unmount(f.main);
    assert.equal(f.value.textContent, '12');
    assert.equal(f.animations.every(animation => animation.cancelled), true);
    assert.equal(f.timers.timers.size, 0);
  } finally {
    await f.window.happyDOM.close();
  }
  const reduced = countFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main);
    assert.equal(reduced.value.textContent, '12');
    assert.equal(reduced.value.querySelector('.count-roll'), null);
    assert.equal(reduced.animations.length, 0);
  } finally {
    await reduced.window.happyDOM.close();
  }
  const plain = countFixture({ animate: false });
  try {
    plain.api.mount(plain.main);
    assert.equal(plain.value.textContent, '12');
    assert.equal(plain.value.querySelector('.count-roll'), null);
  } finally {
    await plain.window.happyDOM.close();
  }
});

function rotateFixture({ reduced = false } = {}) {
  const window = makeWindow({ reduced });
  const timers = timerFixture(window);
  const animations = animationFixture(window);
  window.document.body.innerHTML = '<main id="main"><span class="discover-eyebrow"><span class="browse-rotate" data-rotate-words="按分类找片|按最新找片|按播放找片" aria-label="按分类、最新或播放找片"><span class="rotate-word" aria-hidden="true">按分类找片</span></span></span></main>';
  const main = window.document.getElementById('main');
  const host = main.querySelector('[data-rotate-words]');
  window.eval(rotateSource);
  return { window, main, host, timers, animations, api: window.meTubeRotatingText };
}

test('Rotating browse words cycle real labels, pause on hover and restore on unmount', async () => {
  const f = rotateFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.host.querySelectorAll('.rotate-word').length, 1);
    assert.equal(f.host.querySelector('.rotate-word').textContent, '按分类找片');
    assert.equal(f.timers.timers.size, 1);
    f.timers.run();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(f.host.querySelector('.rotate-word').textContent, '按最新找片');
    assert.equal(f.animations.length, 2, 'leave and enter animations run for each change');
    f.host.dispatchEvent(new f.window.Event('pointerenter'));
    assert.equal(f.timers.timers.size, 0, 'hover pauses the rotation');
    f.host.dispatchEvent(new f.window.Event('pointerleave'));
    assert.equal(f.timers.timers.size, 1);
    f.api.unmount(f.main);
    assert.equal(f.timers.timers.size, 0);
    assert.equal(f.host.textContent, '按分类找片', 'unmount restores the first real word');
    assert.equal(f.host.querySelector('.rotate-word'), null);
    f.host.dispatchEvent(new f.window.Event('pointerenter'));
    assert.equal(f.timers.timers.size, 0, 'unmount removes the hover listener');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Rotating words leave the static label untouched for reduced motion', async () => {
  const f = rotateFixture({ reduced: true });
  try {
    f.api.mount(f.main);
    assert.equal(f.timers.timers.size, 0);
    assert.equal(f.animations.length, 0);
    assert.equal(f.host.textContent, '按分类找片');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('ArtworkOrbitRail is an independent React implementation mounted through the shared bundle', async () => {
  assert.match(orbitSource, /export default function ArtworkOrbitRail/);
  assert.match(orbitSource, /onItemClick\?\.\(idx,\s*callbacksRef\.current\.sources\[idx\]\)/);
  assert.match(orbitSource, /aria-label=\{interactive \? item\.alt : undefined\}/);
  assert.match(orbitSource, /IntersectionObserver/);
  assert.match(orbitSource, /prefers-reduced-motion: reduce/);
  assert.match(orbitSource, /visibilitychange/);
  assert.doesNotMatch(orbitSource, /picsum\.photos|from ['"](motion|gsap|three|@react-bits)/, 'the independent orbit rail adds zero third-party or external URL dependencies');
  assert.match(orbitCss, /\.orbit-container/);
  assert.match(orbitCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(mainSource, /import ArtworkOrbitRail from '\.\/orbit\/ArtworkOrbitRail'/);
  assert.match(mainSource, /class OrbitBoundary/);
  assert.match(mainSource, /window\.meTubeOrbit = \{ mount: mountOrbit, unmount: unmountOrbit \}/);
  assert.match(mainSource, /const open = index =>/);
  assert.match(mainSource, /onOpen=\{open\}/);
  assert.match(mainSource, /data-orbit-gallery/);
  assert.match(mainSource, /const targetIndex = meta\?\.sourceIndex \?\? index/);
  assert.match(appSource, /function artworkOrbit\(\)/);
  assert.match(appSource, /data-orbit-gallery role="group"/);
  assert.match(appSource, /aria-describedby="orbit-help"/);
  assert.match(appSource, /window\.meTubeArtwork=\{open:showArtwork\}/);
  assert.match(appSource, /window\.meTubeOrbit\?\.mount\(\$\('#main'\)\)/);
  assert.equal((appSource.match(/window\.meTubeOrbit\?\.unmount\(\$\('#main'\)\)/g) || []).length, 3);
  assert.match(appSource, /<span class="browse-rotate" data-rotate-words="按分类找片\|按最新找片\|按播放找片\|按标题找片"/);
  assert.match(appSource, /window\.meTubeCountRoll/);
  assert.match(appSource, /window\.meTubeScrollReveal\?\.mount/);
  assert.match(revealCss, /prefers-reduced-motion: no-preference/);
  assert.match(countCss, /count-roll-digit/);
  assert.match(rotateCss, /browse-rotate/);
});

test('Orbit and depth galleries defer until they approach the viewport', async () => {
  assert.match(mainSource, /const DEPTH_PRELOAD_MARGIN = 900/);
  assert.match(mainSource, /rootMargin: `\$\{DEPTH_PRELOAD_MARGIN\}px 0px`/);
  assert.match(mainSource, /rect\.top < viewport \+ DEPTH_PRELOAD_MARGIN && rect\.bottom > -DEPTH_PRELOAD_MARGIN/);
  assert.match(mainSource, /const \[armed, setArmed\] = useState\(false\)/);
  assert.match(mainSource, /\{armed && width > 0 && <ArtworkOrbitRail/);
  assert.match(mainSource, /const ready = \(\) => host\.classList\.add\('is-orbit-ready'\)/);
  assert.match(mainSource, /onReady=\{ready\}/);
  assert.match(mainSource, /item\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(mainSource, /items\[\(next \+ items\.length\) % items\.length\]\?\.focus\(\)/);
  assert.match(mainSource, /new MutationObserver\(\(\) => setActive\(active\)\)/);
  assert.match(galleryCss, /\[data-orbit-size="wide"\] \.artwork-orbit-stage \{\s*aspect-ratio: 1507 \/ 527/);
  assert.match(galleryCss, /@keyframes orbit-border-sheen/);
  assert.match(galleryCss, /mask-composite: exclude/);
  assert.doesNotMatch(galleryCss, /\.artwork-orbit-stage \{\s*min-height: 440px/);
  assert.match(galleryCss, /prefers-reduced-motion: reduce[\s\S]*animation: none/);
});

test('The new assets ship with cache versions before app.js', async () => {
  assert.match(indexHtml, /depth-carousel\.css\?v=orbit3/);
  assert.match(indexHtml, /depth-carousel\.js\?v=orbit2/);
  assert.match(indexHtml, /scroll-reveal\.css\?v=reveal2/);
  assert.match(indexHtml, /scroll-reveal\.js\?v=reveal2[^>]*defer/);
  assert.match(indexHtml, /count-roll\.css\?v=count1/);
  assert.match(indexHtml, /count-roll\.js\?v=count1[^>]*defer/);
  assert.match(indexHtml, /rotating-text\.css\?v=rotate1/);
  assert.match(indexHtml, /rotating-text\.js\?v=rotate1[^>]*defer/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  const app = indexHtml.indexOf('app.js?v=interact35');
  for (const name of ['scroll-reveal.js', 'count-roll.js', 'rotating-text.js']) {
    const position = indexHtml.indexOf(name);
    assert.ok(position >= 0 && position < app, `${name} loads before the SPA entry`);
  }
});
