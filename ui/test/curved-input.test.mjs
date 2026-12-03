// Contract and runtime tests for the arc-bent field shell (React Bits Curved Input adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/curved-input.css'), read('js/curved-input.js')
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

function mediaFixture(window, { reduced = false, coarse = false, narrow = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : query.includes('max-width') ? narrow : coarse,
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

function framesTo(fixture, count = 120, start = 1000) {
  for (let i = 0; i < count; i += 1) fixture.frames.run(start + i * 16);
}

function rect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
}

function size(input, width, height) {
  Object.defineProperty(input, 'offsetWidth', { configurable: true, value: width });
  Object.defineProperty(input, 'offsetHeight', { configurable: true, value: height });
  input.getBoundingClientRect = () => rect(40, 120, width, height);
}

// A page that is hidden keeps its nodes in the tree, so a field reports no layout.
function hide(input) {
  Object.defineProperty(input, 'offsetWidth', { configurable: true, value: 0 });
}

// The arc radius on the band's top edge shrinks as the sagitta grows, so it is
// a stable proxy for how far the shell has bent.
function arcRadius(d) {
  const match = d.match(/A ([\d.]+) [\d.]+ 0 0 [01]/);
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

// A layout change inside the host must repaint the shell on the following frame.
function observerFixture(window) {
  const targets = new Set();
  let callback = null;
  window.ResizeObserver = class {
    constructor(fn) { callback = fn; }
    observe(node) { targets.add(node); }
    unobserve(node) { targets.delete(node); }
    disconnect() { targets.clear(); }
  };
  return { targets, fire: () => callback && callback([]) };
}

function fixture(options = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, options);
  const frames = frameFixture(window);
  const observer = observerFixture(window);
  window.document.body.innerHTML = `
    <form id="auth-form">
      <label id="user-label">用户名<input id="username" name="username" placeholder="输入你的用户名"></label>
      <label id="pass-label">密码<input id="password" name="password" type="password" placeholder="输入密码，至少 8 位"></label>
    </form>
    <div class="admin-table-toolbar" id="toolbar"><input class="admin-search" type="search" placeholder="搜索视频"></div>`;
  for (const input of window.document.querySelectorAll('input')) size(input, 320, 42);
  for (const host of window.document.querySelectorAll('#user-label, #pass-label, #toolbar')) {
    host.getBoundingClientRect = () => rect(40, 100, 320, 80);
  }
  window.eval(source);
  const inputs = ['username', 'password', 'admin-search'].map(id =>
    id === 'admin-search' ? window.document.querySelector('.admin-search') : window.document.getElementById(id));
  const shellFor = input => [...input.parentElement.querySelectorAll('svg.ci-shell')].pop() || null;
  const bandOf = input => {
    const svg = shellFor(input);
    return svg ? svg.querySelector('.ci-band').getAttribute('d') : null;
  };
  return {
    window, inputs, frames, media, observer, shellFor, bandOf,
    api: window.meTubeCurvedInput,
    focus(index) { inputs[index].dispatchEvent(new window.Event('focus')); },
    blur(index) { inputs[index].dispatchEvent(new window.Event('blur')); },
    enter(index) { inputs[index].dispatchEvent(new window.MouseEvent('pointerenter')); },
    leave(index) { inputs[index].dispatchEvent(new window.MouseEvent('pointerleave')); }
  };
}

test('the curved field ships a dedicated module, style sheet and cache hooks', () => {
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/curved-input\.css\?v=curve5">/);
  assert.match(indexHtml, /<script src="static\/js\/curved-input\.js\?v=curve5" defer><\/script>/);
  assert.ok(indexHtml.indexOf('curved-input.css?v=curve5') > indexHtml.indexOf('circular-seal.css?v=seal2'));
  assert.ok(indexHtml.indexOf('curved-input.js?v=curve5') < indexHtml.indexOf('app.js?v=interact35'));
  assert.match(css, /\.ci-shell \{ position: absolute; z-index: -1; overflow: visible; pointer-events: none;/);
  assert.match(css, /\.ci-host \{ position: relative; isolation: isolate; \}/);
  assert.match(css, /\.ci-host > input\[data-ci-live\] \{\s*background: transparent !important;/);
  assert.match(css, /border-color: transparent !important;\s*box-shadow: none !important;/);
  assert.match(css, /\.ci-band \{ fill: rgba\(6, 12, 21, \.62\)/);
  assert.match(css, /\.ci-host:focus-within \.ci-band \{ fill: rgba\(7, 15, 26, \.78\)/);
  assert.match(css, /\.ci-host:focus-within \.ci-ring \{ opacity: \.3; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.ci-band, \.ci-ring \{ transition: none; \}/);
  assert.match(source, /version: '1\.0\.0'/);
  assert.match(source, /function buildGeometry/);
  assert.match(source, /function bentRectPath/);
  assert.match(source, /function edgeSeg/);
  assert.match(source, /STIFFNESS = 190/);
  assert.match(source, /DAMPING = 22/);
  assert.match(source, /#auth-form input/);
  assert.match(source, /#password-form input/);
  assert.match(source, /\.admin-search/);
  assert.match(source, /function scheduleRefresh/);
  assert.match(source, /new global\.ResizeObserver\(scheduleRefresh\)/);
  assert.match(source, /addEventListener\('resize', scheduleRefresh/);
  assert.match(source, /function releaseable/);
  assert.match(source, /Math\.round\(thickness \* 0\.44\)/);
  assert.match(source, /const HOVER_RATIO = 0\.42/);
  assert.doesNotMatch(source, /#search-input/, 'the composite search pill keeps its own chrome');
  assert.doesNotMatch(source, /webgl|shader|gsap|\bimport\b|\brequire\(|fetch\(|XMLHttpRequest|localStorage/i);
  assert.equal((indexHtml.match(/curved-input\.js/g) || []).length, 1);
});

test('mounting bends only the painted shell and leaves the real input alone', () => {
  const fix = fixture();
  assert.equal(fix.api.version, '1.0.0');
  assert.equal(fix.inputs.length, 3);
  for (const [index, input] of fix.inputs.entries()) {
    const shell = fix.shellFor(input);
    assert.ok(shell, `field ${index} gets a shell`);
    assert.equal(shell.getAttribute('aria-hidden'), 'true');
    assert.equal(shell.getAttribute('focusable'), 'false');
    assert.equal(input.parentElement.querySelector('.ci-shell') === shell, true, 'the shell sits in the field host');
    assert.equal(shell.compareDocumentPosition(input) & 4, 4, 'the shell is painted before the input');
    assert.equal(input.dataset.ciLive, 'true');
    assert.ok(input.parentElement.classList.contains('ci-host'));
    assert.equal(shell.getAttribute('width'), '334');
    assert.equal(shell.getAttribute('height'), '74');
    assert.equal(shell.getAttribute('viewBox'), '0 0 334 74');
    assert.equal(shell.querySelector('g').getAttribute('transform'), 'translate(7 0)');
    const paths = shell.querySelectorAll('path');
    assert.equal(paths.length, 3);
    assert.deepEqual([...paths].map(node => node.getAttribute('class')), ['ci-ring', 'ci-band', 'ci-hair']);
    assert.ok(fix.bandOf(input).startsWith('M 11 16'), `flat band starts at the field corner: ${fix.bandOf(input).slice(0, 12)}`);
    assert.doesNotMatch(fix.bandOf(input), /A /, 'a resting bar stays straight');
  }
  assert.equal(fix.frames.size, 0, 'mounting does not start a loop');
  assert.equal(fix.api.mount(fix.window.document), 3, 'mounting is idempotent');
});

test('focus drives the sagitta with a spring and blur eases it back flat', () => {
  const fix = fixture();
  const flat = fix.bandOf(fix.inputs[0]);
  const box = fix.shellFor(fix.inputs[0]);
  const top = box.style.top;
  fix.focus(0);
  assert.equal(fix.frames.size, 1);
  framesTo(fix, 140);
  const bent = fix.bandOf(fix.inputs[0]);
  assert.notEqual(bent, flat, 'the band redraws along an arc');
  assert.match(bent, /A /, 'the bent edges are circular arcs');
  assert.ok(arcRadius(bent) < Number.POSITIVE_INFINITY);
  assert.equal(box.style.top, top, 'only the path moves; the reserved box stays put');
  assert.equal(fix.frames.size, 0, 'the spring settles and stops the loop');

  fix.blur(0);
  framesTo(fix, 160, 5000);
  assert.equal(fix.bandOf(fix.inputs[0]), flat, 'blur returns the bar to its resting path');
  assert.equal(fix.frames.size, 0);
});

test('hover bends part way and each field keeps its own spring', () => {
  const fix = fixture();
  fix.enter(1);
  framesTo(fix, 120);
  const hover = arcRadius(fix.bandOf(fix.inputs[1]));
  assert.ok(Number.isFinite(hover), 'hover bends the bar');
  fix.focus(1);
  framesTo(fix, 160, 4000);
  const focus = arcRadius(fix.bandOf(fix.inputs[1]));
  assert.ok(focus < hover, `focus bends harder than hover (${focus} < ${hover})`);
  assert.match(fix.bandOf(fix.inputs[0]), /M 11 16/, 'the untouched neighbour stays flat');
  assert.equal(fix.shellFor(fix.inputs[2]).querySelectorAll('path').length, 3);
  fix.blur(1);
  fix.leave(1);
  framesTo(fix, 200, 9000);
  assert.equal(fix.bandOf(fix.inputs[1]), fix.bandOf(fix.inputs[0]), 'blur then pointer leave drops back to rest');
});

test('reduced motion, coarse pointers and narrow layouts keep the native field', () => {
  for (const options of [{ reduced: true }, { coarse: true }, { narrow: true }]) {
    const fix = fixture(options);
    assert.equal(fix.api.mount(fix.window.document), 0, JSON.stringify(options));
    for (const input of fix.inputs) {
      assert.equal(fix.shellFor(input), null);
      assert.equal(input.hasAttribute('data-ci-live'), false);
      assert.equal(input.parentElement.classList.contains('ci-host'), false);
    }
    fix.focus(0);
    fix.enter(0);
    assert.equal(fix.frames.size, 0, `${JSON.stringify(options)} starts no loop`);
  }

  const fix = fixture({ reduced: true });
  fix.focus(0);
  assert.equal(fix.frames.size, 0, 'no listeners are attached while the fallback is active');
  fix.media.toggle('reduced-motion', false);
  assert.ok(fix.shellFor(fix.inputs[0]), 'clearing reduced motion mounts the shell');
  fix.focus(0);
  framesTo(fix, 140);
  assert.match(fix.bandOf(fix.inputs[0]), /A /, 'focusing the freshly mounted field bends it');
});

test('unmount removes every shell, marker and listener', () => {
  const fix = fixture();
  fix.enter(0);
  framesTo(fix, 60);
  fix.api.unmount();
  for (const input of fix.inputs) {
    assert.equal(fix.shellFor(input), null);
    assert.equal(input.hasAttribute('data-ci-live'), false);
    assert.equal(input.parentElement.classList.contains('ci-host'), false);
  }
  assert.equal(fix.frames.size, 0, 'the loop is cancelled');
  fix.focus(0);
  fix.enter(0);
  assert.equal(fix.frames.size, 0, 'listeners leave with the module');
  assert.equal(fix.api.mount(fix.window.document), 3, 'mounting again rebuilds every shell');
  assert.match(fix.bandOf(fix.inputs[0]), /M 11 16/);
});

test('a field that is already focused when the sheet opens bends without a focus event', () => {
  const fix = fixture();
  fix.api.unmount();
  const input = fix.inputs[0];
  input.focus();
  assert.equal(fix.window.document.activeElement, input);
  fix.api.mount(fix.window.document);
  assert.equal(fix.frames.size, 1, 'mounting an active field starts the spring');
  framesTo(fix, 140, 500);
  assert.match(fix.bandOf(input), /A /, 'the shell settles bent at the field limit');
  assert.equal(fix.frames.size, 0);
});

test('SPA re-renders swap fields without leaking shells', async () => {
  const fix = fixture();
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 3);
  const toolbar = fix.window.document.getElementById('toolbar');
  toolbar.innerHTML = '<input class="admin-search" type="search" placeholder="搜索用户名">';
  const fresh = toolbar.querySelector('input');
  size(fresh, 260, 36);
  await new Promise(resolve => setTimeout(resolve, 0));
  fix.frames.run(2000);
  for (let guard = 0; guard < 10 && fix.frames.size; guard += 1) fix.frames.run(2100);
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 3, 'the removed field releases its shell');
  const shell = fix.shellFor(fresh);
  assert.ok(shell, 'the re-rendered field is adopted');
  assert.equal(shell.getAttribute('width'), '274');
  assert.equal(shell.getAttribute('height'), '66');
  fix.api.unmount();
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 0);
});

test('a field its page hides releases its shell and is re-adopted when shown', async () => {
  const fix = fixture();
  const tick = async now => {
    await new Promise(resolve => setTimeout(resolve, 0));
    fix.frames.run(now);
  };
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 3);

  hide(fix.inputs[0]);
  fix.window.document.body.appendChild(fix.window.document.createElement('div'));
  await tick(1500);
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 2, 'a hidden field lets go of its shell');
  assert.equal(fix.inputs[0].hasAttribute('data-ci-live'), false);
  assert.equal(fix.inputs[0].parentElement.classList.contains('ci-host'), false);

  size(fix.inputs[0], 320, 42);
  fix.window.document.body.appendChild(fix.window.document.createElement('div'));
  await tick(1700);
  assert.ok(fix.shellFor(fix.inputs[0]), 'showing the field again paints a fresh shell');
  assert.equal(fix.window.document.querySelectorAll('svg.ci-shell').length, 3);
  assert.equal(fix.shellFor(fix.inputs[0]).getAttribute('width'), '334');
});

test('a layout change in the host re-measures the shell on the next frame', () => {
  const fix = fixture();
  const input = fix.inputs[0];
  assert.equal(fix.observer.targets.size, 3, 'every field host is watched for layout changes');
  assert.equal(fix.shellFor(input).getAttribute('width'), '334');
  size(input, 280, 42);
  fix.observer.fire();
  assert.equal(fix.frames.size, 1, 'notifications collapse into a single frame');
  fix.frames.run(1500);
  const shell = fix.shellFor(input);
  assert.equal(shell.getAttribute('width'), '294', 'the shell takes the new field width');
  assert.equal(shell.getAttribute('viewBox'), '0 0 294 74');
  assert.match(shell.querySelector('.ci-band').getAttribute('d'), /^M 11 16/, 'the repainted bar keeps its resting corners');
  fix.api.unmount();
  assert.equal(fix.observer.targets.size, 0, 'unmount disconnects the watcher');
});
