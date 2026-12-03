// Contract and runtime tests for AnimatedContent (React Bits AnimatedContent adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/animated-content.css'), read('js/animated-content.js')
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

function mediaFixture(window, { reduced = false } = {}) {
  const entries = new Map();
  window.matchMedia = query => {
    if (entries.has(query)) return entries.get(query);
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : false,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.set(query, entry);
    return entry;
  };
  const toggle = (key, value) => {
    for (const [q, entry] of entries) {
      if (q.includes(key)) {
        entry.matches = value;
        for (const listener of entry.listeners) listener({ matches: value });
      }
    }
  };
  return { toggle };
}

function ioFixture(window) {
  const observed = new Set();
  let callback = null;
  window.IntersectionObserver = class {
    constructor(cb) { callback = cb; }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
    disconnect() { observed.clear(); }
  };
  const intersectAll = () => {
    if (!callback) return;
    const entries = [...observed].map(target => ({ target, isIntersecting: true }));
    if (entries.length) callback(entries);
  };
  return { observed, intersectAll };
}

function timerFixture(window) {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  window.setTimeout = (fn, delay = 0) => {
    const id = nextId++;
    tasks.set(id, { id, fn, runAt: now + Math.max(0, Number(delay) || 0) });
    return id;
  };
  window.clearTimeout = id => tasks.delete(id);
  window.requestAnimationFrame = fn => fn();
  const advance = ms => {
    const target = now + ms;
    while (true) {
      let earliest = null;
      for (const task of tasks.values()) {
        if (task.runAt <= target && (!earliest || task.runAt < earliest.runAt)) earliest = task;
      }
      if (!earliest) break;
      tasks.delete(earliest.id);
      now = earliest.runAt;
      earliest.fn();
    }
    now = target;
  };
  return { advance };
}

test('index.html registers AnimatedContent CSS and JS in contract order', () => {
  const cssPos = indexHtml.indexOf('static/css/animated-content.css?v=ac1');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/animated-content.js?v=ac1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'animated-content.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'animated-content.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-ac1/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /html\[data-glass="off"\]\s+\.ac-item/);
});

test('staggers delays up to 252ms, skips skeletons & hidden items, reveals via IntersectionObserver, and settles clean', () => {
  const win = makeWindow();
  const io = ioFixture(win);
  const timers = timerFixture(win);
  mediaFixture(win);

  const cardsHtml = Array.from({ length: 12 }, (_, i) => `<a class="anime-card" id="c${i}">C${i}</a>`).join('');
  win.document.body.innerHTML = `
    <div class="anime-grid">
      <span class="anime-skeleton" id="sk"></span>
      ${cardsHtml}
    </div>
    <div class="anime-episode-grid">
      <button class="anime-episode" id="ep-vis">Ep1</button>
      <button class="anime-episode" id="ep-hid" hidden>Ep2</button>
    </div>
  `;

  win.eval(source);

  const skel = win.document.getElementById('sk');
  assert.equal(skel.hasAttribute('data-ac-state'), false, 'skeletons must not be animated');
  assert.equal(win.document.getElementById('ep-hid').hasAttribute('data-ac-state'), false, 'hidden episodes stay skipped');

  const c0 = win.document.getElementById('c0');
  const c9 = win.document.getElementById('c9');
  const c11 = win.document.getElementById('c11');
  assert.equal(c0.getAttribute('data-ac-state'), 'pending');
  assert.equal(c0.style.getPropertyValue('--ac-delay'), '0ms');
  assert.equal(c9.style.getPropertyValue('--ac-delay'), '252ms');
  assert.equal(c11.style.getPropertyValue('--ac-delay'), '252ms', 'stagger delay capped at 252ms');

  io.intersectAll();
  assert.equal(c0.getAttribute('data-ac-state'), 'entering');

  // Settle safely clears transform-blocking attributes & leaves data-ac-settled="1"
  timers.advance(900);
  assert.equal(c0.getAttribute('data-ac-settled'), '1');
  assert.equal(c0.hasAttribute('data-ac-state'), false);
  assert.equal(c0.classList.contains('ac-item'), false);
  assert.equal(win.document.getElementById('ep-vis').getAttribute('data-ac-settled'), '1');

  win.close();
});

test('MutationObserver reveals dynamically inserted cards and hidden->visible road tabs', async () => {
  const win = makeWindow();
  const io = ioFixture(win);
  const timers = timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <div class="anime-grid" id="grid"></div>
    <div class="anime-episode-grid">
      <button class="anime-episode" id="road2-ep" hidden>EpR2</button>
    </div>
  `;

  win.eval(source);

  const grid = win.document.getElementById('grid');
  grid.innerHTML = '<a class="anime-card" id="dyn">NewCard</a>';
  const road2 = win.document.getElementById('road2-ep');
  road2.hidden = false;

  await new Promise(resolve => setTimeout(resolve, 10));

  const dyn = win.document.getElementById('dyn');
  assert.equal(dyn.getAttribute('data-ac-state'), 'pending');
  assert.equal(road2.getAttribute('data-ac-state'), 'pending');

  io.intersectAll();
  assert.equal(dyn.getAttribute('data-ac-state'), 'entering');
  assert.equal(road2.getAttribute('data-ac-state'), 'entering');

  timers.advance(700);
  assert.equal(dyn.getAttribute('data-ac-settled'), '1');
  assert.equal(road2.getAttribute('data-ac-settled'), '1');

  win.close();
});

test('reduced-motion skips hiding items, immediately settles pending items on toggle, and unmount cleans up', () => {
  const win = makeWindow();
  ioFixture(win);
  timerFixture(win);
  const media = mediaFixture(win, { reduced: false });
  win.document.body.innerHTML = `<div class="anime-grid"><a class="anime-card" id="c0">C0</a></div>`;

  win.eval(source);
  const c0 = win.document.getElementById('c0');
  assert.equal(c0.getAttribute('data-ac-state'), 'pending');

  media.toggle('reduced-motion', true);
  assert.equal(c0.hasAttribute('data-ac-state'), false);
  assert.equal(c0.getAttribute('data-ac-settled'), '1');

  win.meTubeAnimatedContent.unmount();
  assert.equal(c0.hasAttribute('data-ac-settled'), false);

  win.close();
});
