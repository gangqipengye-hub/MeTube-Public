// Contract and runtime tests for WarmTooltip (React Bits WarmTooltip adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/warm-tooltip.css'), read('js/warm-tooltip.js')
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

function mediaFixture(window, { reduced = false, coarse = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : (query.includes('coarse') || query.includes('hover: none') ? coarse : false),
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggle = (key, value) => {
    const entry = entries.find(item => item.query.includes(key));
    if (!entry) return;
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggle };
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
  window.clearTimeout = id => {
    tasks.delete(id);
  };
  window.requestAnimationFrame = fn => window.setTimeout(() => fn(now), 16);
  window.cancelAnimationFrame = id => window.clearTimeout(id);

  function advance(ms) {
    const target = now + ms;
    while (true) {
      let earliest = null;
      for (const task of tasks.values()) {
        if (task.runAt <= target && (!earliest || task.runAt < earliest.runAt)) {
          earliest = task;
        }
      }
      if (!earliest) break;
      tasks.delete(earliest.id);
      now = earliest.runAt;
      earliest.fn();
    }
    now = target;
  }

  return { advance, pendingCount: () => tasks.size };
}

function rectOf(x, y, w = 36, h = 36) {
  return () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
}

test('index.html registers WarmTooltip CSS and JS in contract order', () => {
  const cssPos = indexHtml.indexOf('static/css/warm-tooltip.css?v=wt1');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/warm-tooltip.js?v=wt1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'warm-tooltip.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'warm-tooltip.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-wt1/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /body\.theme-dark\s+\.warm-tooltip__box/);
  assert.match(css, /html\[data-glass="off"\]\s+\.warm-tooltip__box/);
});

test('cold hover delays opening, suppresses native title, then switches warmly across triggers', () => {
  const win = makeWindow();
  const timers = timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <header class="topbar">
      <button id="btn-a" type="button" title="切换主题" data-wt-kbd="T">A</button>
      <button id="btn-b" type="button" title="个人资料">B</button>
    </header>
  `;
  const btnA = win.document.getElementById('btn-a');
  const btnB = win.document.getElementById('btn-b');
  btnA.getBoundingClientRect = rectOf(100, 12, 36, 36);
  btnB.getBoundingClientRect = rectOf(152, 12, 36, 36);

  win.eval(source);
  const api = win.meTubeWarmTooltip;
  assert.equal(api.isWarm(), false);

  btnA.dispatchEvent(new win.MouseEvent('pointerenter', { bubbles: false }));
  assert.equal(btnA.getAttribute('title'), null, 'title must be suppressed immediately on hover');
  assert.equal(btnA.getAttribute('data-wt-title'), '切换主题');

  const portal = win.document.getElementById('warm-tooltip-portal');
  assert.ok(portal);
  assert.equal(portal.getAttribute('data-state'), 'idle');

  timers.advance(200);
  assert.equal(portal.getAttribute('data-state'), 'idle', 'tooltip waits out cold delay');
  timers.advance(140);

  assert.equal(portal.getAttribute('data-state'), 'open');
  assert.equal(portal.getAttribute('data-warm'), 'false');
  assert.equal(api.isWarm(), true);
  assert.equal(portal.querySelector('.warm-tooltip__text').textContent, '切换主题');
  assert.equal(portal.querySelector('.warm-tooltip__kbd').textContent, 'T');
  assert.equal(portal.querySelector('.warm-tooltip__kbd').hidden, false);
  const firstX = parseInt(portal.style.getPropertyValue('--wt-x'), 10);

  // Switch immediately while warm -> no cold delay, smooth travel, old title restored.
  btnB.dispatchEvent(new win.MouseEvent('pointerenter', { bubbles: false }));
  assert.equal(btnA.getAttribute('title'), '切换主题', 'previous trigger title restored on switch');
  assert.equal(portal.getAttribute('data-warm'), 'true');
  assert.equal(portal.querySelector('.warm-tooltip__text').textContent, '个人资料');
  assert.equal(portal.querySelector('.warm-tooltip__kbd').hidden, true);
  const secondX = parseInt(portal.style.getPropertyValue('--wt-x'), 10);
  assert.ok(secondX > firstX, `tooltip X moved right from ${firstX} to ${secondX}`);

  win.close();
});

test('leave grace keeps tooltip warm across brief gaps and cools down after memory window', () => {
  const win = makeWindow();
  const timers = timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <div class="scene-dock">
      <button id="sd-1" type="button" class="scene-dock-button" title="上一张场景">Prev</button>
      <button id="sd-2" type="button" class="scene-dock-button" title="下一张场景">Next</button>
    </div>
  `;
  const sd1 = win.document.getElementById('sd-1');
  const sd2 = win.document.getElementById('sd-2');
  sd1.getBoundingClientRect = rectOf(20, 680);
  sd2.getBoundingClientRect = rectOf(64, 680);

  win.eval(source);
  const api = win.meTubeWarmTooltip;
  const portal = win.document.getElementById('warm-tooltip-portal');

  sd1.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
  timers.advance(330);
  assert.equal(portal.getAttribute('data-state'), 'open');

  sd1.dispatchEvent(new win.MouseEvent('mouseout', { bubbles: true }));
  timers.advance(90);
  assert.equal(portal.getAttribute('data-state'), 'idle');
  assert.equal(sd1.getAttribute('title'), '上一张场景');
  assert.equal(api.isWarm(), true, 'group stays warm briefly after leave');

  sd2.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
  assert.equal(portal.getAttribute('data-state'), 'moving');
  assert.equal(portal.querySelector('.warm-tooltip__text').textContent, '下一张场景');

  sd2.dispatchEvent(new win.MouseEvent('mouseout', { bubbles: true }));
  timers.advance(600);
  assert.equal(api.isWarm(), false, 'group cools down after WARM_MEMORY_MS');

  win.close();
});

test('keyboard focus-visible reveals immediately and Escape resets; GlassIcons & uncollapsed sidebar are skipped', () => {
  const win = makeWindow();
  timerFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <aside class="sidebar">
      <nav>
        <a id="nav-home" href="#home" title="首页">首页</a>
      </nav>
    </aside>
    <div class="player-toolbar">
      <button id="gi-btn" type="button" class="icon-button" data-gi-live="1" title="全屏">F</button>
    </div>
    <div class="anime-danmaku-bar">
      <button id="danmaku-toggle" type="button" class="icon-button" title="开关弹幕">D</button>
    </div>
  `;
  const navHome = win.document.getElementById('nav-home');
  const giBtn = win.document.getElementById('gi-btn');
  const dBtn = win.document.getElementById('danmaku-toggle');

  win.eval(source);
  const api = win.meTubeWarmTooltip;
  const portal = win.document.getElementById('warm-tooltip-portal');

  // Non-collapsed sidebar & [data-gi-live] must be excluded
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  navHome.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  assert.equal(api.activeTrigger(), null, 'sidebar item without sidebar-collapsed must not trigger');

  giBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  assert.equal(api.activeTrigger(), null, '[data-gi-live] trigger must be excluded');

  // Collapsed sidebar item should activate
  win.document.body.classList.add('sidebar-collapsed');
  navHome.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  assert.equal(api.activeTrigger(), navHome);
  assert.equal(portal.getAttribute('data-state'), 'open');
  assert.equal(portal.getAttribute('data-placement'), 'right');

  // Escape dismisses and resets warm state
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(portal.getAttribute('data-state'), 'idle');
  assert.equal(api.isWarm(), false);
  assert.equal(navHome.getAttribute('title'), '首页');

  // Focus on danmaku icon opens immediately too
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  dBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  assert.equal(portal.querySelector('.warm-tooltip__text').textContent, '开关弹幕');

  api.unmount();
  assert.equal(dBtn.getAttribute('title'), '开关弹幕');
  assert.equal(win.document.getElementById('warm-tooltip-portal'), null);

  win.close();
});

test('reduced-motion disables tooltips and re-enables dynamically when toggled off', () => {
  const win = makeWindow();
  const timers = timerFixture(win);
  const media = mediaFixture(win, { reduced: true });
  win.document.body.innerHTML = `<div class="topbar"><button id="tb" type="button" title="帮助">?</button></div>`;
  const tb = win.document.getElementById('tb');

  win.eval(source);
  const portal = win.document.getElementById('warm-tooltip-portal');

  tb.dispatchEvent(new win.MouseEvent('pointerenter', { bubbles: false }));
  timers.advance(400);
  assert.equal(portal.getAttribute('data-state'), 'idle');
  assert.equal(tb.getAttribute('title'), '帮助', 'title stays untouched when disabled');

  media.toggle('reduced-motion', false);
  tb.dispatchEvent(new win.MouseEvent('pointerenter', { bubbles: false }));
  timers.advance(340);
  assert.equal(portal.getAttribute('data-state'), 'open');
  assert.equal(portal.querySelector('.warm-tooltip__text').textContent, '帮助');

  win.close();
});
