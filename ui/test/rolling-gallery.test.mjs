// Rolling Gallery: the fourth React Bits wave. The module is a decorative
// cover-flow rail whose cards are real video links; tests pin the cache
// versions, autoplay, drag/arrow paging and reduced-motion contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, rollSource, rollCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('js/rolling-gallery.js'), read('css/rolling-gallery.css')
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
      instances.push(this);
    }
    observe(target) { this.target = target; }
    unobserve() {}
    disconnect() {}
  };
  return instances;
}

const click = (window, el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

function fixture({ reduced = false } = {}) {
  const state = makeWindow({ reduced });
  const { window } = state;
  const timers = [];
  window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  window.clearTimeout = id => { if (id) timers[id - 1] = null; };
  const observed = observers(window);
  const cards = [0, 1, 2, 3, 4, 5].map(i =>
    `<a class="rolling-gallery-card" href="#watch/${i}" data-roll-card data-roll-at="${i}" aria-label="播放视频 ${i}"><img src="cover-${i}.jpg" alt=""><strong>视频 ${i}</strong></a>`).join('');
  const root = window.document.createElement('section');
  root.className = 'rolling-gallery';
  root.dataset.rollingGallery = '';
  root.innerHTML = `<div class="rolling-gallery-copy"><button data-roll-prev aria-label="上一张"></button><span class="rolling-gallery-count"><b data-roll-index>01</b> / 06</span><button data-roll-next aria-label="下一张"></button></div><div class="rolling-gallery-stage" data-roll-stage tabindex="0" role="region" aria-roledescription="carousel"><div class="rolling-gallery-ring" data-roll-ring>${cards}</div><span class="rolling-gallery-hint">拖动</span></div>`;
  window.document.body.append(root);
  window.eval(rollSource);
  window.meTubeRollingGallery.mount(window.document);
  const all = [...root.querySelectorAll('[data-roll-card]')];
  const label = () => root.querySelector('[data-roll-index]').textContent;
  const front = () => all.findIndex(card => card.classList.contains('is-front'));
  return { ...state, root, cards: all, label, front, observed, timers };
}

test('the rolling gallery is pinned, wired and falls back without collapsing', () => {
  for (const asset of ['static/css/rolling-gallery.css?v=roll1', 'static/js/rolling-gallery.js?v=roll2']) {
    assert.ok(indexHtml.includes(asset), `${asset} is linked`);
    assert.ok(indexHtml.indexOf(asset) < indexHtml.indexOf('app.js?v='), `${asset} loads before the app`);
  }
  assert.match(indexHtml, /app\.js\?v=[^"]*swap3-bounce1-ascii5-roll2/);
  assert.match(appSource, /data-rolling-gallery/);
  assert.match(appSource, /data-roll-at="\$\{i\}"/);
  assert.match(appSource, /window\.meTubeRollingGallery\?\.mount\(root\);/);
  assert.match(appSource, /window\.meTubeRollingGallery\?\.unmount\(\$\('#main'\)\);/);
  assert.match(appSource, /rollingGallery\(items\)/);
  assert.match(rollCss, /\.rolling-gallery:not\(\.is-live\) \.rolling-gallery-card/);
  assert.match(rollCss, /perspective:\s*1000px/);
  assert.match(rollCss, /prefers-reduced-motion/);
  assert.match(rollSource, /window\.meTubeRollingGallery = \{ mount, unmount, version/);
  assert.match(rollSource, /const DELAY = 4200;/);
  assert.doesNotMatch(rollSource, /style="/, 'CSP style-src self: modules style through CSSOM only');
});

test('the rail mounts once, marks one front card and advances on its timer', () => {
  const state = fixture();
  const { root, window } = state;
  assert.equal(root.classList.contains('is-live'), true);
  assert.equal(state.front(), 0);
  assert.equal(state.cards[0].getAttribute('aria-current'), 'true');
  assert.deepEqual(state.cards.map(card => card.tabIndex), [0, 0, -1, -1, -1, 0]);
  assert.equal(state.label(), '01');
  assert.match(state.cards[0].style.transform, /translate3d\(0\.00px, 0\.00px, 0\.00px\) rotateY\(0\.00deg\)/);

  const auto = state.timers.filter(Boolean);
  assert.equal(auto.length, 1);
  assert.equal(auto[0].ms, 4200);
  auto[0].fn();
  let now = 16;
  for (let i = 0; i < 60; i++) {
    state.runFrame(now);
    now += 16;
  }
  assert.equal(state.front(), 1);
  assert.equal(state.label(), '02');
  assert.equal(state.cards[1].getAttribute('aria-current'), 'true');
  assert.equal(state.cards[0].getAttribute('aria-current'), null);

  click(window, root.querySelector('[data-roll-next]'));
  assert.equal(state.label(), '03');
  click(window, root.querySelector('[data-roll-prev]'));
  assert.equal(state.label(), '02');
  assert.equal(state.timers.filter(Boolean).at(-1).ms, 4200, 'manual paging re-arms a timer');

  window.meTubeRollingGallery.unmount(window.document);
  assert.equal(root.classList.contains('is-live'), false);
  click(window, root.querySelector('[data-roll-next]'));
  assert.equal(state.label(), '02', 'unmount removes the listeners');
});

test('arrow keys and a drag move the rail without leaving the page scroll trapped', () => {
  const state = fixture();
  const { root, window } = state;
  const stage = root.querySelector('[data-roll-stage]');
  stage.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(state.label(), '02');
  stage.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  assert.equal(state.label(), '01');

  // A left drag of two card widths advances to the third card.
  stage.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 320, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 90, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 90, clientY: 100 }));
  assert.equal(state.label(), '03', 'drag snaps to the nearest card');
  assert.match(state.cards[0].style.transform, /translate3d\(-/);

  // Swiping over a card must not also open it.
  let opened = 0;
  state.cards[3].addEventListener('click', () => { opened++; });
  stage.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 120, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 120, clientY: 100 }));
  click(window, state.cards[3]);
  assert.equal(opened, 0, 'the click that follows a swipe is swallowed');
  window.meTubeRollingGallery.unmount(window.document);
});

test('a card click stays a native link unless the pointer really swiped', () => {
  const state = fixture();
  const { root, window } = state;
  const stage = root.querySelector('[data-roll-stage]');
  const card = state.cards[0];
  let opened = 0;
  card.addEventListener('click', () => { opened++; });

  // A press with a few pixels of jitter is still a click, not a drag.
  stage.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 296, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 296, clientY: 100 }));
  assert.equal(click(window, card), true, 'the link click must not be cancelled before any real swipe');
  assert.equal(opened, 1);
  assert.equal(state.label(), '01');

  stage.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 120, clientY: 100 }));
  stage.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 120, clientY: 100 }));
  assert.equal(click(window, card), false, 'the click that follows a real swipe is swallowed');
  assert.equal(opened, 1);
  window.meTubeRollingGallery.unmount(window.document);
});

test('reduced motion keeps the rail still with no autoplay or animation frames', () => {
  const state = fixture({ reduced: true });
  const { root, window } = state;
  assert.equal(root.classList.contains('is-live'), true);
  assert.equal(state.timers.filter(Boolean).length, 0);
  click(window, root.querySelector('[data-roll-next]'));
  assert.equal(state.label(), '02');
  assert.equal(state.frames.size, 0, 'buttons snap under reduced motion');
  assert.match(state.cards[1].style.transform, /rotateY\(0\.00deg\)/);
  window.meTubeRollingGallery.unmount(window.document);
});
