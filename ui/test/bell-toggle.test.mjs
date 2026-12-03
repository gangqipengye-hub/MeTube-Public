// Contract and runtime tests for BellToggle (notification chime & follow pill feedback).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/bell-toggle.css'), read('js/bell-toggle.js')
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

test('index.html registers BellToggle CSS and JS in contract order', () => {
  const cssPos = indexHtml.indexOf('static/css/bell-toggle.css?v=bt1');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/bell-toggle.js?v=bt1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'bell-toggle.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'bell-toggle.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-bt1/);
  assert.match(css, /@keyframes\s+bt-bell-ring/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /html\[data-glass="off"\]\s+\.bell-toggle__wave/);
});

test('notification bell rings on hover (with cooldown), click, and unread count increase', async () => {
  const win = makeWindow();
  const timers = timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <button id="bell" class="icon-button notification-trigger" type="button">
      <svg class="ui-icon"></svg>
      <span class="notification-badge">0</span>
    </button>
  `;
  const bell = win.document.getElementById('bell');

  win.eval(source);
  assert.equal(bell.getAttribute('data-bt-live'), '1');
  assert.equal(bell.querySelectorAll('.bell-toggle__wave').length, 2);

  bell.dispatchEvent(new win.PointerEvent('pointerenter', { pointerType: 'mouse' }));
  assert.equal(bell.getAttribute('data-bt-ringing'), 'true');
  timers.advance(700);
  assert.equal(bell.hasAttribute('data-bt-ringing'), false);

  // Unread increment triggers ring automatically via MutationObserver
  bell.querySelector('.notification-badge').textContent = '3';
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(bell.getAttribute('data-bt-ringing'), 'true');
  timers.advance(700);
  assert.equal(bell.hasAttribute('data-bt-ringing'), false);

  // Click rings without blocking click handler
  let clicked = 0;
  bell.addEventListener('click', () => { clicked += 1; });
  bell.click();
  assert.equal(clicked, 1);
  assert.equal(bell.getAttribute('data-bt-ringing'), 'true');

  win.close();
});

test('follow button plays burst on aria-pressed false->true and subtle settle on unfollow', async () => {
  const win = makeWindow();
  const timers = timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <button id="follow" type="button" class="button follow-button" data-action="follow" aria-pressed="false">
      <svg class="ui-icon"></svg><span>关注</span>
    </button>
  `;
  const follow = win.document.getElementById('follow');

  win.eval(source);
  assert.equal(follow.getAttribute('data-bt-live'), '1');

  follow.setAttribute('aria-pressed', 'true');
  follow.classList.add('is-following');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(follow.getAttribute('data-bt-burst'), 'true');
  timers.advance(700);
  assert.equal(follow.hasAttribute('data-bt-burst'), false);

  follow.setAttribute('aria-pressed', 'false');
  follow.classList.remove('is-following');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(follow.getAttribute('data-bt-unfollow'), 'true');
  timers.advance(350);
  assert.equal(follow.hasAttribute('data-bt-unfollow'), false);

  win.close();
});

test('reduced-motion suppresses ringing waves, recovers dynamically, and unmount cleans up', () => {
  const win = makeWindow();
  timerFixture(win);
  const media = mediaFixture(win, { reduced: true });
  win.document.body.innerHTML = `<button id="bell" class="notification-trigger"><svg class="ui-icon"></svg></button>`;
  const bell = win.document.getElementById('bell');

  win.eval(source);
  const api = win.meTubeBellToggle;
  assert.equal(bell.hasAttribute('data-bt-live'), false);
  assert.equal(api.ring(bell), false);

  media.toggle('reduced-motion', false);
  assert.equal(bell.getAttribute('data-bt-live'), '1');
  assert.equal(api.ring(bell), true);
  assert.equal(bell.getAttribute('data-bt-ringing'), 'true');

  api.unmount();
  assert.equal(bell.hasAttribute('data-bt-live'), false);
  assert.equal(bell.querySelector('.bell-toggle__wave'), null);

  win.close();
});
