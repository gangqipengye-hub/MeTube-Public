// Contract and runtime tests for the screening page CTA star trail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, starsCss, starsSource] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/screening-stars.css'), read('js/screening-stars.js')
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

function fakeContext() {
  const counts = { clear: 0, stroke: 0, fill: 0, arc: 0, gradient: 0 };
  const gradient = { addColorStop() {} };
  const ctx = {
    counts,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    globalCompositeOperation: 'source-over',
    setTransform() {},
    clearRect() { counts.clear += 1; },
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    stroke() { counts.stroke += 1; },
    fill() { counts.fill += 1; },
    arc() { counts.arc += 1; },
    createRadialGradient() { counts.gradient += 1; return gradient; }
  };
  return ctx;
}

function mediaFixture(window, { reduced = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const isReduced = query.includes('reduced-motion');
    const entry = {
      query,
      matches: isReduced ? reduced : false,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggle = value => {
    const entry = entries.find(item => item.query.includes('reduced-motion'));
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
    get size() { return frames.size; },
    run(now) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

function starsFixture({ reduced = false, io = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  const frames = frameFixture(window);
  const ctx = fakeContext();
  const observers = [];
  window.HTMLCanvasElement.prototype.getContext = function () { return ctx; };
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2.5 });
  if (window.document.fonts) Object.defineProperty(window.document, 'fonts', { configurable: true, value: undefined });
  if ('ResizeObserver' in window) window.ResizeObserver = undefined;
  if ('IntersectionObserver' in window) window.IntersectionObserver = undefined;
  if (io) {
    window.IntersectionObserver = class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target) { this.targets.push(target); }
      disconnect() { this.targets = []; }
    };
  }

  window.document.body.innerHTML = `
    <main id="main">
      <section class="screening-page">
        <a id="primary" class="screening-button primary" data-star-border="#fff4d9" data-magnet href="#watch/1">开始放映</a>
        <button id="cta" class="screening-button solid-dark" data-star-border="#ffd9a6" data-magnet>上传视频</button>
      </section>
    </main>`;
  const main = window.document.getElementById('main');
  const primary = window.document.getElementById('primary');
  const cta = window.document.getElementById('cta');
  for (const button of [primary, cta]) {
    Object.defineProperty(button, 'offsetWidth', { configurable: true, value: 160 });
    Object.defineProperty(button, 'offsetHeight', { configurable: true, value: 44 });
    button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 44, right: 160, bottom: 44, x: 0, y: 0 });
  }

  window.eval(starsSource);
  return {
    window, main, primary, cta, frames, media, ctx, observers,
    api: window.meTubeScreeningStars,
    canvas: primary.querySelector('canvas'),
    pointer(type, x = 40, y = 12) {
      primary.dispatchEvent(new window.MouseEvent(type, { clientX: x, clientY: y, button: 0 }));
    },
    intersectAll() {
      for (const observer of observers) {
        observer.callback(observer.targets.map(target => ({ target, isIntersecting: true })));
      }
    }
  };
}

test('the star trail ships scoped assets, a composited canvas layer and bounded idle work', () => {
  assert.match(indexHtml, /screening-stars\.css\?v=stars2/);
  assert.match(indexHtml, /screening-stars\.js\?v=stars2/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(starsCss, /\.has-star-border \{[\s\S]*?isolation: isolate/);
  assert.match(starsCss, /\.screening-starline \{[\s\S]*?inset: -28px[\s\S]*?pointer-events: none/);
  assert.match(starsCss, /z-index: -1/);
  assert.match(starsSource, /version: '1\.1\.0'/);
  assert.match(starsSource, /Math\.min\(global\.devicePixelRatio \|\| 1, 1\.5\)/);
  assert.match(starsSource, /timestamp - instance\.lastPaint < 33/);
  assert.match(starsSource, /prefers-reduced-motion/);
  assert.match(starsSource, /IntersectionObserver/);
  assert.doesNotMatch(starsSource, /webgl|WebGL|shader/i);
  assert.equal((appJs.match(/data-star-border="/g) || []).length, 3, 'the hero branch pair and the closing CTA all carry the trail');
  assert.match(appJs, /data-star-border="#fff4d9"/);
  assert.match(appJs, /data-star-border="#ffd9a6"/);
  assert.ok((appJs.match(/window\.meTubeScreeningStars\?\.unmount/g) || []).length >= 3);
});

test('mount attaches one overlay canvas per CTA and paints idle laps at 30fps', () => {
  const fixture = starsFixture();
  assert.equal(fixture.api.version, '1.1.0');
  assert.equal(fixture.api.mount(fixture.main), 2);
  assert.ok(fixture.primary.classList.contains('has-star-border'));
  assert.ok(fixture.cta.classList.contains('has-star-border'));
  const canvas = fixture.primary.querySelector('canvas');
  assert.ok(canvas, 'the canvas is appended without touching the label');
  assert.equal(canvas.className, 'screening-starline');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(canvas.width, Math.round((160 + 56) * 1.5));
  assert.equal(canvas.height, Math.round((44 + 56) * 1.5));
  assert.equal(fixture.primary.textContent.trim(), '开始放映', 'the CTA text stays intact');
  assert.equal(fixture.frames.size, 1);

  fixture.frames.run(1000);
  assert.equal(fixture.ctx.counts.clear, 2, 'both CTAs paint one idle frame');
  assert.ok(fixture.ctx.counts.stroke > 0);
  fixture.frames.run(1016);
  assert.equal(fixture.ctx.counts.clear, 2, 'an idle frame under 33ms is skipped');
  fixture.frames.run(1034);
  assert.equal(fixture.ctx.counts.clear, 4);
});

test('hover lifts the trail to every frame, and a press sends a pulse and sparks', () => {
  const fixture = starsFixture();
  fixture.api.mount(fixture.main);
  fixture.frames.run(1000);

  fixture.primary.dispatchEvent(new fixture.window.Event('pointerenter'));
  fixture.frames.run(1016);
  assert.equal(fixture.ctx.counts.clear, 3, 'the hovered CTA paints every frame while the idle one stays gated');
  fixture.frames.run(1032);
  assert.equal(fixture.ctx.counts.clear, 4);

  const arcsBefore = fixture.ctx.counts.arc;
  fixture.pointer('pointerdown', 80, 6);
  fixture.frames.run(1048);
  assert.ok(fixture.ctx.counts.arc > arcsBefore, 'the press pulse draws head dots and sparks');
  assert.ok(fixture.ctx.counts.gradient > 0);

  fixture.primary.dispatchEvent(new fixture.window.Event('pointerleave'));
  for (let now = 1064; now < 3000; now += 16) fixture.frames.run(now);
  const settled = fixture.ctx.counts.clear;
  for (let now = 3000; now < 3960; now += 16) fixture.frames.run(now);
  const idleDraws = fixture.ctx.counts.clear - settled;
  assert.ok(idleDraws > 20 && idleDraws < 45, `leaving returns to a gated idle cadence (${idleDraws} draws / 60 frames)`);
});

test('reduced motion draws one still frame, ignores presses and resumes on change', () => {
  const fixture = starsFixture({ reduced: true });
  fixture.api.mount(fixture.main);
  assert.equal(fixture.frames.size, 0);
  assert.equal(fixture.ctx.counts.clear, 2, 'one static glow is painted per CTA');
  assert.ok(fixture.primary.querySelector('canvas'));

  fixture.pointer('pointerdown', 80, 6);
  assert.equal(fixture.frames.size, 0, 'presses do not start animation under reduced motion');

  fixture.media.toggle(false);
  assert.equal(fixture.frames.size, 1, 'lifting reduced motion resumes the orbit');
  fixture.frames.run(2000);
  assert.ok(fixture.ctx.counts.clear >= 3);
});

test('reduced motion survives a late visibility measurement without losing its glow', () => {
  const fixture = starsFixture({ reduced: true, io: true });
  fixture.api.mount(fixture.main);
  assert.equal(fixture.ctx.counts.clear, 2);

  fixture.intersectAll();
  assert.equal(fixture.ctx.counts.clear, 4, 'the still frame is repainted after the visibility check');
  assert.equal(fixture.frames.size, 0, 'the repaint does not start a loop');
});

test('unmount removes the canvas, classes, listeners and pending frames', () => {
  const fixture = starsFixture();
  fixture.api.mount(fixture.main);
  fixture.frames.run(1000);
  fixture.api.unmount(fixture.main);
  assert.equal(fixture.primary.querySelector('canvas'), null);
  assert.equal(fixture.cta.querySelector('canvas'), null);
  assert.equal(fixture.primary.classList.contains('has-star-border'), false);
  assert.equal(fixture.cta.classList.contains('has-star-border'), false);
  assert.equal(fixture.frames.size, 0);
  const clears = fixture.ctx.counts.clear;
  fixture.primary.dispatchEvent(new fixture.window.Event('pointerenter'));
  assert.equal(fixture.frames.size, 0);
  assert.equal(fixture.ctx.counts.clear, clears);
});
