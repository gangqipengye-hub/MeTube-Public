// Card Swap, Bounce Cards and the ASCII footer brand: the third React Bits
// wave. These are additive decorative modules; the tests pin their markup,
// cache versions, accessibility contract and reduced-motion behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, swapSource, swapCss, bounceSource, bounceCss,
  asciiSource, asciiCss, rollSource, rollCss] = await Promise.all([
  read('index.html'), read('js/app.js'),
  read('js/card-swap.js'), read('css/card-swap.css'),
  read('js/bounce-cards.js'), read('css/bounce-cards.css'),
  read('js/ascii-text.js'), read('css/ascii-text.css'),
  read('js/rolling-gallery.js'), read('css/rolling-gallery.css')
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
    get matches() {
      return query.includes('reduced-motion') ? reduced : false;
    },
    addEventListener() {},
    removeEventListener() {}
  });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  let raf = 0;
  const frames = new Map();
  window.requestAnimationFrame = callback => { frames.set(++raf, callback); return raf; };
  window.cancelAnimationFrame = id => frames.delete(id);
  return {
    window,
    frames,
    runFrame(now = 16) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

function observers(window) {
  const instances = [];
  window.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      instances.push(this);
    }
    observe(target) { this.target = target; }
    unobserve() {}
    disconnect() { this.disconnected = true; }
  };
  return instances;
}

const click = (window, el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('the three modules ship before the app with pinned cache versions', () => {
  for (const asset of [
    'static/css/card-swap.css?v=swap3',
    'static/js/card-swap.js?v=swap3',
    'static/css/bounce-cards.css?v=bounce1',
    'static/js/bounce-cards.js?v=bounce1',
    'static/css/ascii-text.css?v=ascii4',
    'static/js/ascii-text.js?v=ascii5',
    'static/css/rolling-gallery.css?v=roll1',
    'static/js/rolling-gallery.js?v=roll2'
  ]) {
    assert.ok(indexHtml.includes(asset), `${asset} is linked`);
    assert.ok(indexHtml.indexOf(asset) < indexHtml.indexOf('app.js?v='), `${asset} loads before the app`);
  }
  assert.match(indexHtml, /app\.js\?v=[^"]*swap3-bounce1-ascii5-roll2/);
  for (const css of [swapCss, bounceCss, rollCss]) {
    assert.match(css, /prefers-reduced-motion/);
  }
  // The footer canvas handles reduced motion in script: one static frame.
  assert.match(asciiSource, /const still = reduced\.matches;/);
  for (const source of [swapSource, bounceSource, asciiSource]) {
    assert.doesNotMatch(source, /style="/, 'CSP style-src self: modules style through CSSOM only');
    assert.match(source, /window\.meTube(?:CardSwap|BounceCards|AsciiText) = \{ mount, unmount, version/);
  }
  // The footer word keeps its accessible name; only the canvas is decorative.
  assert.match(indexHtml, /data-ascii-text data-ascii-value="MeTube"/);
  assert.match(indexHtml, /<span class="footer-brand-text">MeTube<\/span><canvas class="footer-ascii" aria-hidden="true">/);
  // WebKit clips the parent's gradient through the hidden span, so the live
  // state must drop the gradient before the canvas takes over.
  assert.match(asciiCss, /\.footer-brand\.is-live \{\s*background-image: none;\s*animation: none;\s*\}/);
  assert.match(asciiCss, /footer:has\(\.footer-brand\)/);
  assert.match(asciiSource, /const INK = \['#', '%', '@', '&', 'W', 'M'\]/);
  assert.match(asciiSource, /const MID = \['\+', '\*', '='\]/);
  assert.match(asciiSource, /const EDGE = \['\.', ':', '-'\]/);
  // The lightbox grid keeps its depth stage and static fallback.
  assert.match(swapCss, /perspective:\s*1100px/);
  assert.match(swapCss, /\.playlist-swap:not\(\.is-live\) \.playlist-swap-card/);
  assert.match(bounceCss, /\.empty-visual:not\(\.is-live\) \.bounce-card/);
  assert.match(bounceCss, /pointer-events:\s*none/);
  // App wiring: route mounts, auth unmounts and the boot-time footer mount.
  assert.match(appSource, /window\.meTubeCardSwap\?\.mount\(root\);window\.meTubeBounceCards\?\.mount\(root\);/);
  assert.match(appSource, /window\.meTubeCardSwap\?\.unmount\(\$\('#main'\)\);window\.meTubeBounceCards\?\.unmount\(\$\('#main'\)\)/);
  assert.match(appSource, /window\.meTubeAsciiText\?\.mount\(document\);/);
  assert.match(appSource, /data-bounce-cards aria-hidden="true"/);
  assert.match(appSource, /<section class="playlist-swap" data-card-swap/);
  // Card Swap also pages by swipe and arrow keys.
  assert.match(swapSource, /Math\.abs\(dragged\) > 36/);
  assert.match(swapSource, /event\.key === 'ArrowRight'/);
  // Rolling Gallery: library wiring, static fallback and reduced motion.
  assert.match(appSource, /data-rolling-gallery/);
  assert.match(appSource, /window\.meTubeRollingGallery\?\.mount\(root\);/);
  assert.match(appSource, /window\.meTubeRollingGallery\?\.unmount\(\$\('#main'\)\);/);
  assert.match(rollCss, /\.rolling-gallery:not\(\.is-live\) \.rolling-gallery-card/);
  assert.match(rollCss, /perspective:\s*1000px/);
  assert.match(rollSource, /window\.meTubeRollingGallery = \{ mount, unmount, version/);
  assert.match(rollSource, /const DELAY = 4200;/);
  assert.doesNotMatch(rollSource, /style="/, 'rolling gallery must not use CSP-blocked inline styles');
});

function swapFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  const timers = [];
  window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  window.clearTimeout = id => { if (id) timers[id - 1] = null; };
  fixture.observers = observers(window);
  const cards = [0, 1, 2, 3].map(i =>
    `<a class="playlist-swap-card" href="#playlist/${i}" data-swap-card data-swap-index="${i}"><img src="cover-${i}.jpg" alt=""><span data-swap-veil></span><strong>清单 ${i}</strong></a>`).join('');
  const dots = [0, 1, 2, 3].map(i => `<button class="playlist-swap-dot" data-swap-dot="${i}" aria-label="显示播放列表 ${i}"></button>`).join('');
  const root = window.document.createElement('section');
  root.className = 'playlist-swap';
  root.dataset.cardSwap = '';
  root.innerHTML = `<div class="playlist-swap-copy"><button data-swap-prev aria-label="上一组"></button><span class="playlist-swap-dots">${dots}</span><button data-swap-next aria-label="下一组"></button><span class="playlist-swap-count"><b data-swap-index>01</b> / 04</span></div><div class="playlist-swap-stage" data-swap-stage><div class="playlist-swap-deck" data-swap-deck>${cards}</div></div>`;
  window.document.body.append(root);
  window.eval(swapSource);
  window.meTubeCardSwap.mount(window.document.body);
  const front = () => [...root.querySelectorAll('[data-swap-card]')].findIndex(card => card.classList.contains('is-front'));
  return { ...fixture, root, timers, front };
}

test('a playlist stack mounts once, exposes one focusable card and advances', () => {
  const fixture = swapFixture();
  const { root, window } = fixture;
  assert.equal(root.classList.contains('is-live'), true);
  assert.equal(fixture.front(), 0);
  const cards = [...root.querySelectorAll('[data-swap-card]')];
  assert.deepEqual(cards.map(card => card.tabIndex), [0, -1, -1, -1]);
  assert.deepEqual(cards.map(card => card.getAttribute('aria-hidden')), [null, 'true', 'true', 'true']);
  const dots = [...root.querySelectorAll('[data-swap-dot]')];
  assert.equal(dots[0].getAttribute('aria-current'), 'true');
  assert.equal(root.querySelector('[data-swap-index]').textContent, '01');

  // The timer is scheduled on mount; firing it advances exactly one card.
  const auto = fixture.timers.filter(Boolean);
  assert.equal(auto.length, 1);
  assert.equal(auto[0].ms, 4600);
  auto[0].fn();
  assert.equal(fixture.front(), 1);
  assert.equal(root.querySelector('[data-swap-index]').textContent, '02');
  assert.equal(dots[1].getAttribute('aria-current'), 'true');
  assert.equal(cards[0].getAttribute('aria-hidden'), 'true');
  assert.equal(cards[1].tabIndex, 0);

  click(window, root.querySelector('[data-swap-next]'));
  assert.equal(fixture.front(), 2);
  click(window, dots[0]);
  assert.equal(fixture.front(), 0, 'dots jump straight to a card');
  assert.equal(root.querySelector('[data-swap-index]').textContent, '01');

  window.meTubeCardSwap.unmount(window.document.body);
  assert.equal(root.classList.contains('is-live'), false);
  click(window, root.querySelector('[data-swap-next]'));
  assert.equal(fixture.front(), 0, 'unmount removes the listeners');
});

test('reduced motion keeps the stack still and never arms the autoplay timer', () => {
  const fixture = swapFixture({ reduced: true });
  const { root, window } = fixture;
  assert.equal(root.classList.contains('is-live'), true);
  assert.equal(fixture.timers.filter(Boolean).length, 0);
  const first = root.querySelector('[data-swap-card]');
  assert.match(first.style.transform, /translate3d\(-?[\d.]+px, -?[\d.]+px, 0\.00px\)/);
  click(window, root.querySelector('[data-swap-next]'));
  assert.equal(fixture.front(), 1);
  assert.equal(fixture.frames.size, 0, 'no spring animation is started');
  window.meTubeCardSwap.unmount(window.document.body);
});

function bounceFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  let clock = 1000;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => clock });
  fixture.setClock = value => { clock = value; };
  const observed = observers(window);
  const surface = window.document.createElement('div');
  surface.className = 'empty';
  surface.innerHTML = `<div class="empty-visual" data-bounce-cards aria-hidden="true">${[['-34', '5', '-12'], ['0', '-4', '0'], ['34', '5', '12']].map(([x, y, rotate]) => `<span class="bounce-card" data-bounce-card data-x="${x}" data-y="${y}" data-rotate="${rotate}"></span>`).join('')}</div><h3>稍后观看清单还没有视频</h3>`;
  window.document.body.append(surface);
  window.eval(bounceSource);
  window.meTubeBounceCards.mount(window.document);
  const root = surface.querySelector('[data-bounce-cards]');
  const cards = [...surface.querySelectorAll('[data-bounce-card]')];
  const transforms = () => cards.map(card => card.style.transform);
  const scales = () => transforms().map(value => Number(/scale\(([\d.]+)\)/.exec(value)?.[1] ?? NaN));
  const xs = () => transforms().map(value => Number(/translate3d\((-?[\d.]+)px/.exec(value)?.[1] ?? NaN));
  return { ...fixture, surface, root, cards, transforms, scales, xs, observed };
}

test('bounce cards enter when the empty state is seen and fan while hovered', () => {
  const fixture = bounceFixture();
  const { root, surface, window } = fixture;
  assert.equal(root.classList.contains('is-live'), true);
  assert.deepEqual(fixture.transforms(), ['', '', ''], 'no inline pose before the entrance runs');
  fixture.observed[0].callback([{ isIntersecting: true }]);
  let now = 1016;
  for (let i = 0; i < 45; i++) {
    fixture.setClock(now);
    fixture.runFrame(now);
    now += 16;
  }
  assert.ok(fixture.scales().every(scale => scale > 0.9), `all three cards pop in: ${fixture.scales()}`);
  const resting = fixture.xs();
  assert.ok(Math.abs(resting[0] + 34) < 2 && Math.abs(resting[2] - 34) < 2, `fan holds its slots: ${resting}`);

  // Hover fans the stack outward; leaving lets it settle back.
  surface.dispatchEvent(new window.Event('pointerenter'));
  for (let i = 0; i < 40; i++) {
    fixture.setClock(now);
    fixture.runFrame(now);
    now += 16;
  }
  const fanned = fixture.xs();
  assert.ok(fanned[0] < resting[0] - 4 && fanned[2] > resting[2] + 4, `hover fans the deck: ${fanned}`);
  surface.dispatchEvent(new window.Event('pointerleave'));
  for (let i = 0; i < 40; i++) {
    fixture.setClock(now);
    fixture.runFrame(now);
    now += 16;
  }
  const settled = fixture.xs();
  assert.ok(Math.abs(settled[0] - resting[0]) < 2 && Math.abs(settled[2] - resting[2]) < 2, `leave relaxes the fan: ${settled}`);

  window.meTubeBounceCards.unmount(window.document);
  assert.equal(root.classList.contains('is-live'), false);
});

test('reduced motion renders the empty-state fan static and focusable-free', () => {
  const fixture = bounceFixture({ reduced: true });
  const { root, window } = fixture;
  assert.equal(root.classList.contains('is-live'), true);
  assert.deepEqual(fixture.scales(), [1, 1, 1]);
  assert.equal(root.querySelectorAll('a,button,[tabindex]').length, 0, 'the art adds no tab stops');
  fixture.observed[0].callback([{ isIntersecting: true }]);
  fixture.runFrame(5000);
  assert.equal(fixture.frames.size, 0, 'no idle loop under reduced motion');
  window.meTubeBounceCards.unmount(window.document);
});

function asciiFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  let clock = 1000;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => clock });
  fixture.setClock = value => { clock = value; };
  const glyphs = [];
  window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type !== '2d') return null;
    const owner = this;
    return {
      font: '',
      textAlign: '',
      textBaseline: '',
      fillStyle: '',
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      clearRect() {},
      drawImage() {},
      fillText(glyph) { glyphs.push({ owner, glyph }); },
      getImageData(x, y, width, height) {
        const data = new Uint8ClampedArray(width * height * 4);
        if (width === 1000 && height === 480) {
          for (let py = 120; py < 360; py++) {
            for (let px = 260; px < 740; px++) data[(py * width + px) * 4 + 3] = 255;
          }
        } else {
          const alphas = [255, 120, 55, 10];
          for (let i = 0; i < width * height; i++) data[i * 4 + 3] = alphas[i % alphas.length];
        }
        return { data };
      }
    };
  };
  const observed = observers(window);
  const link = window.document.createElement('a');
  link.className = 'footer-brand';
  link.dataset.asciiText = '';
  link.dataset.asciiValue = 'MeTube';
  link.href = '#home';
  link.innerHTML = '<span class="footer-brand-text">MeTube</span><canvas class="footer-ascii" aria-hidden="true"></canvas>';
  link.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 48, right: 300, bottom: 48, x: 0, y: 0 });
  window.document.body.append(link);
  window.eval(asciiSource);
  window.meTubeAsciiText.mount(window.document);
  const canvas = link.querySelector('canvas');
  const drawn = () => glyphs.filter(item => item.owner === canvas).map(item => item.glyph);
  return { ...fixture, link, canvas, observed, drawn };
}

const INK = new Set(['#', '%', '@', '&', 'W', 'M']);
const MID = new Set(['+', '*', '=']);
const EDGE = new Set(['.', ':', '-']);

test('the footer brand waits for the viewport, then draws tiered glyphs around the word', () => {
  const fixture = asciiFixture();
  const { link, canvas, window } = fixture;
  assert.equal(link.classList.contains('is-live'), false, 'nothing paints before the footer is seen');
  assert.equal(fixture.observed.length, 1);
  fixture.observed[0].callback([{ isIntersecting: true }]);
  fixture.setClock(3000);
  fixture.runFrame(3000);
  assert.equal(link.classList.contains('is-live'), true);
  const glyphs = fixture.drawn();
  assert.ok(glyphs.some(glyph => INK.has(glyph)), 'dense pixels take the ink tier');
  assert.ok(glyphs.some(glyph => MID.has(glyph)), 'mid coverage takes the mid tier');
  assert.ok(glyphs.some(glyph => EDGE.has(glyph)), 'thin coverage keeps an edge tier');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(link.querySelector('.footer-brand-text').textContent, 'MeTube', 'the accessible name survives');
  const idle = glyphs.length;
  assert.ok(fixture.frames.size > 0, 'the idle shimmer keeps a frame queued');

  // Pointer movement scrambles the cells around the cursor.
  fixture.setClock(3160);
  link.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 24, pointerType: 'mouse' }));
  fixture.runFrame(3160);
  const hoverGlyphs = fixture.drawn().slice(idle);
  assert.ok(hoverGlyphs.some(glyph => /[0-9a-z]/.test(glyph)), 'hover swaps in noise glyphs');
  link.dispatchEvent(new window.Event('pointerleave'));
  window.meTubeAsciiText.unmount(window.document);
  assert.equal(link.classList.contains('is-live'), false);
});

test('reduced motion paints a single static footer frame', () => {
  const fixture = asciiFixture({ reduced: true });
  const { link, window } = fixture;
  fixture.observed[0].callback([{ isIntersecting: true }]);
  fixture.setClock(2000);
  fixture.runFrame(2000);
  assert.equal(link.classList.contains('is-live'), true);
  assert.ok(fixture.drawn().length > 0);
  assert.equal(fixture.frames.size, 0, 'no shimmer loop under reduced motion');
  window.meTubeAsciiText.unmount(window.document);
});
