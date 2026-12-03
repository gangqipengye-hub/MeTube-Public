// Contract and runtime tests for the screening page scroll-expand reel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, reelCss, reelSource] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/screening-reel.css'), read('js/screening-reel.js')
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

function mediaFixture(window, { reduced = false, compact = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const isReduced = query.includes('reduced-motion');
    const isCompact = query.includes('hover: none');
    const entry = {
      query,
      matches: isReduced ? reduced : isCompact ? compact : false,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggle = (value, kind = 'reduced') => {
    const needle = kind === 'reduced' ? 'reduced-motion' : 'hover: none';
    const entry = entries.find(item => item.query.includes(needle));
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

function reelFixture({ reduced = false, compact = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced, compact });
  const frames = frameFixture(window);
  const state = { scrollY: 0, reads: 0, now: 0 };
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  for (const name of ['scrollY', 'pageYOffset']) {
    Object.defineProperty(window, name, { configurable: true, get: () => state.scrollY });
  }
  if (window.document.fonts) Object.defineProperty(window.document, 'fonts', { configurable: true, value: undefined });
  if ('ResizeObserver' in window) window.ResizeObserver = undefined;

  window.document.body.innerHTML = `
    <main id="main">
      <section class="screening-page">
        <section class="screening-reel" data-screening-reel aria-label="放映室画面展开">
          <div class="screening-reel__track" data-reel-track>
            <div class="screening-reel__stage" data-reel-stage>
              <div class="screening-reel__frame" data-reel-frame>
                <img data-reel-media alt="樱花坡道上的五位角色">
                <span data-reel-scrim></span>
                <div class="screening-reel__overlay" data-reel-overlay inert>
                  <h2>有些画面，值得再亮一次。</h2>
                  <button type="button" data-action="artwork" data-index="1">看这张画面</button>
                </div>
              </div>
              <p class="screening-reel__title" data-reel-title>把喜欢的故事，铺满整个画面。</p>
              <p class="screening-reel__hint" data-reel-hint>继续向下滚动</p>
            </div>
          </div>
        </section>
      </section>
    </main>`;

  const main = window.document.getElementById('main');
  const host = main.querySelector('[data-screening-reel]');
  const track = main.querySelector('[data-reel-track]');
  const stage = main.querySelector('[data-reel-stage]');
  const frame = main.querySelector('[data-reel-frame]');
  const image = main.querySelector('[data-reel-media]');
  const scrim = main.querySelector('[data-reel-scrim]');
  const title = main.querySelector('[data-reel-title]');
  const hint = main.querySelector('[data-reel-hint]');
  const overlay = main.querySelector('[data-reel-overlay]');

  const defineLayout = (element, { top = 0, height = 0, width = 0, left = 0 }) => {
    for (const [property, value] of [
      ['offsetTop', top], ['offsetHeight', height], ['offsetWidth', width], ['offsetLeft', left]
    ]) {
      Object.defineProperty(element, property, {
        configurable: true,
        get() { state.reads += 1; return value; }
      });
    }
    Object.defineProperty(element, 'offsetParent', {
      configurable: true,
      get() { state.reads += 1; return null; }
    });
  };
  defineLayout(track, { top: 1000 });
  defineLayout(stage, { height: 500, width: 1200 });

  const baseStyle = window.getComputedStyle.bind(window);
  window.getComputedStyle = element => (element === stage ? { top: '72px' } : baseStyle(element));

  window.eval(reelSource);
  const api = window.meTubeScreeningReel;

  const settle = (max = 160) => {
    for (let i = 0; i < max && frames.size; i += 1) {
      state.now += 16.67;
      frames.run(state.now);
    }
    assert.equal(frames.size, 0, 'the reel loop settles and stops scheduling frames');
  };

  return {
    window, main, host, track, stage, frame, image, scrim, title, hint, overlay,
    frames, media, state, api, settle,
    scrollTo(value) { state.scrollY = value; window.dispatchEvent(new window.Event('scroll')); }
  };
}

test('the screening reel ships scoped assets, cached geometry and a static fallback', () => {
  assert.match(indexHtml, /screening-reel\.css\?v=reel3/);
  assert.match(indexHtml, /screening-reel\.js\?v=reel2/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(reelCss, /\.screening-reel\.is-scroll \.screening-reel__stage \{[\s\S]*?position: sticky/);
  assert.match(reelCss, /clip-path: inset\(19% 28% 19% 28% round 24px\)/);
  assert.match(reelCss, /\.screening-reel\.is-static \.screening-reel__title/);
  assert.match(reelCss, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(reelCss, /backdrop-filter/, 'the reel stays on a composited clip rather than a blur layer');
  assert.match(reelSource, /version: '1\.1\.0'/);
  assert.match(reelSource, /const SMOOTH_MS = 110/);
  assert.match(reelSource, /offsetChain/);
  assert.match(reelSource, /scrollY\(\) \+ entry\.sticky - entry\.top/);
  assert.match(reelSource, /addEventListener\('load', onContent, true\)/);
  assert.match(reelSource, /new global\.ResizeObserver/);
  assert.doesNotMatch(reelSource.slice(reelSource.indexOf('const onScroll')), /getBoundingClientRect|offsetHeight|offsetTop/);
  assert.match(appJs, /data-screening-reel/);
  assert.match(appJs, /data-reel-frame/);
  assert.ok((appJs.match(/window\.meTubeScreeningReel\?\.unmount/g) || []).length >= 3);
});

test('the reel opens from a rounded window to full bleed without reading layout while scrolling', () => {
  const fixture = reelFixture();
  const { api, main, host, track, frame, image, overlay, title, hint, state } = fixture;
  assert.equal(api.version, '1.1.0');
  assert.equal(api.mount(main), 1);
  assert.ok(host.classList.contains('is-reel-ready'));
  assert.ok(host.classList.contains('is-scroll'));
  assert.equal(track.style.height, '1275px');

  assert.match(frame.style.clipPath, /inset\(19\.00% 28\.00% 19\.00% 28\.00% round 24\.0px\)/);
  assert.equal(image.style.transform, 'scale(1.350)');
  assert.equal(title.style.opacity, '1.000');
  assert.equal(hint.style.opacity, '1.000');
  assert.equal(overlay.style.opacity, '0.000');
  assert.ok(overlay.hasAttribute('inert'));

  state.reads = 0;
  fixture.scrollTo(1228);
  fixture.settle();
  assert.equal(state.reads, 0, 'scroll progress uses cached geometry only');
  assert.match(frame.style.clipPath, /inset\(9\.50% 14\.00% 9\.50% 14\.00% round 12\.0px\)/);
  assert.equal(image.style.transform, 'scale(1.175)');
  assert.equal(hint.style.opacity, '0.000');
  assert.equal(overlay.style.opacity, '0.000');
  assert.ok(overlay.hasAttribute('inert'));

  fixture.scrollTo(1528);
  fixture.settle();
  assert.match(frame.style.clipPath, /inset\(0\.00% 0\.00% 0\.00% 0\.00% round 0\.0px\)/);
  assert.equal(image.style.transform, 'scale(1.000)');
  assert.equal(title.style.opacity, '0.000');
  assert.equal(overlay.style.opacity, '1.000');
  assert.ok(overlay.classList.contains('is-open'));
  assert.equal(overlay.hasAttribute('inert'), false);
  assert.ok(host.classList.contains('is-expanded'));

  fixture.scrollTo(0);
  fixture.settle();
  assert.match(frame.style.clipPath, /inset\(19\.00% 28\.00% 19\.00% 28\.00% round 24\.0px\)/);
  assert.ok(overlay.hasAttribute('inert'));
});

test('late media loads remeasure the reel before the next scroll frame', () => {
  const fixture = reelFixture();
  const { api, main, track, image, frame, overlay, state } = fixture;
  api.mount(main);
  fixture.scrollTo(1228);
  fixture.settle();
  assert.match(frame.style.clipPath, /inset\(9\.50% 14\.00%/);

  Object.defineProperty(track, 'offsetTop', {
    configurable: true,
    get() { state.reads += 1; return 1600; }
  });
  image.dispatchEvent(new fixture.window.Event('load'));
  fixture.settle();
  assert.match(frame.style.clipPath, /inset\(19\.00% 28\.00%/);
  assert.ok(overlay.hasAttribute('inert'), 'the overlay closes again with the corrected geometry');
});

test('coarse pointers and reduced motion render the opened frame as a static banner', () => {
  for (const options of [{ compact: true }, { reduced: true }]) {
    const fixture = reelFixture(options);
    const { api, main, host, track, overlay, state } = fixture;
    assert.equal(api.mount(main), 1);
    assert.ok(host.classList.contains('is-static'));
    assert.equal(host.classList.contains('is-scroll'), false);
    assert.equal(track.style.height, '');
    assert.match(fixture.frame.style.clipPath, /inset\(0\.00% 0\.00% 0\.00% 0\.00% round 0\.0px\)/);
    assert.equal(overlay.style.opacity, '1.000');
    assert.ok(overlay.classList.contains('is-open'));
    assert.equal(overlay.hasAttribute('inert'), false);

    state.reads = 0;
    fixture.scrollTo(1400);
    assert.equal(fixture.frames.size, 0, 'static mode does not start a scroll loop');
    assert.equal(state.reads, 0);
    api.unmount(main);
  }
});

test('mode changes, resize and teardown restore the scroll reel and clear inline styles', () => {
  const fixture = reelFixture({ reduced: true });
  const { api, main, host, track, frame, image, title, hint, overlay, media } = fixture;
  api.mount(main);
  assert.ok(host.classList.contains('is-static'));

  media.toggle(false);
  assert.ok(host.classList.contains('is-scroll'));
  assert.equal(host.classList.contains('is-static'), false);
  assert.equal(track.style.height, '1275px');
  assert.equal(overlay.hasAttribute('inert'), true);

  fixture.window.dispatchEvent(new fixture.window.Event('resize'));
  assert.equal(track.style.height, '1275px');

  api.unmount(main);
  assert.equal(host.className, 'screening-reel');
  assert.equal(track.style.height, '');
  assert.equal(frame.style.clipPath, '');
  assert.equal(image.style.transform, '');
  assert.equal(title.style.opacity, '');
  assert.equal(hint.style.opacity, '');
  assert.equal(overlay.style.opacity, '');
  assert.ok(overlay.hasAttribute('inert'));
  assert.equal(fixture.frames.size, 0);
});
