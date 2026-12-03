// Contract and runtime tests for the scene dock proximity magnification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, glassCss, dockSource] = await Promise.all([
  read('index.html'), read('css/glass-shell.css'), read('js/scene-dock.js')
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

function framesTo(fixture, count = 100, start = 1000) {
  for (let i = 0; i < count; i += 1) fixture.frames.run(start + i * 16);
}

function rect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
}

function numbers(button) {
  return {
    scale: Number(button.style.getPropertyValue('--dock-scale')),
    lift: Number.parseFloat(button.style.getPropertyValue('--dock-lift')),
    glow: Number(button.style.getPropertyValue('--dock-glow'))
  };
}

function dockFixture(options = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, options);
  const frames = frameFixture(window);
  if ('ResizeObserver' in window) window.ResizeObserver = undefined;
  window.document.body.innerHTML = `
    <div class="scene-dock" role="region" aria-label="背景画面控制">
      <div class="scene-dock-readout"><strong>Clannad</strong></div>
      <div class="scene-dock-actions">
        <button class="scene-dock-button" data-action="scene-shuffle"></button>
        <button class="scene-dock-button" data-action="scene-prev"></button>
        <button class="scene-dock-button scene-auto" id="scene-auto" data-action="scene-auto"></button>
        <button class="scene-dock-button" data-action="scene-next"></button>
        <button class="scene-dock-button" id="scene-picker-toggle" data-action="scene-picker"></button>
      </div>
    </div>`;
  const dock = window.document.querySelector('.scene-dock');
  const actions = window.document.querySelector('.scene-dock-actions');
  const buttons = [...actions.querySelectorAll('.scene-dock-button')];
  dock.getBoundingClientRect = () => rect(930, 470, 330, 48);
  actions.getBoundingClientRect = () => rect(1080, 480, 170, 32);
  buttons.forEach((button, index) => {
    button.getBoundingClientRect = () => rect(1088 + index * 34, 480, 32, 32);
  });

  window.eval(dockSource);
  const center = index => {
    const box = buttons[index].getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };
  return {
    window, dock, actions, buttons, frames, media, center,
    api: window.meTubeSceneDock,
    enter(index) {
      const point = center(index);
      actions.dispatchEvent(new window.MouseEvent('pointerenter', { clientX: point.x, clientY: point.y }));
    },
    move(index) {
      const point = center(index);
      actions.dispatchEvent(new window.MouseEvent('pointermove', { clientX: point.x, clientY: point.y }));
    },
    leave() { actions.dispatchEvent(new window.MouseEvent('pointerleave')); }
  };
}

test('the scene dock ships a dedicated deferred module and magnifying styles', () => {
  assert.match(indexHtml, /glass-shell\.css\?v=glass\d+/);
  assert.match(indexHtml, /<script src="static\/js\/scene-dock\.js\?v=dock1" defer><\/script>/);
  assert.ok(indexHtml.indexOf('scene-dock.js?v=dock1') < indexHtml.indexOf('app.js?v=interact35'));
  assert.doesNotMatch(indexHtml, /scene-dock\.js\?v=dock1" defer><\/script><script src="static\/js\/scene-dock/);
  assert.match(glassCss, /transform: translate3d\(0, calc\(var\(--dock-lift, 0px\) \* -1\), 0\) scale\(var\(--dock-scale, 1\)\)/);
  assert.match(glassCss, /transform-origin: 50% 100%;/);
  assert.match(glassCss, /\.scene-dock\[data-dock-active="true"\]/);
  assert.match(glassCss, /opacity: var\(--dock-glow, 0\);/);
  assert.match(glassCss, /\.scene-dock\.is-dock-ready \.scene-dock-button \{ will-change: transform; \}/);
  assert.match(glassCss, /@media \(max-width: 700px\), \(hover: none\), \(pointer: coarse\) \{\s*\.scene-dock-button \{\s*transform: none;/);
  assert.match(glassCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.scene-dock-button \{\s*transform: none !important;/);
  assert.match(glassCss, /@media \(max-width: 860px\) \{\s*body\[data-page="watch"\] \.scene-dock \{ display: none; \}/);
  assert.match(glassCss, /\.scene-auto \{ width: auto; padding: 0 9px; white-space: nowrap; \}/,
    'the mobile auto pill keeps its content width so the 自动 label never wraps vertically');
  assert.ok(glassCss.indexOf('.scene-dock-button { width: 34px; height: 34px; }') < glassCss.indexOf('.scene-auto { width: auto; padding: 0 9px; white-space: nowrap; }'),
    'the auto width override lands after the square mobile button rule');
  assert.match(dockSource, /version: '1\.0\.0'/);
  assert.match(dockSource, /MAX_SCALE = 1\.34/);
  assert.match(dockSource, /RADIUS = 84/);
  assert.match(dockSource, /SMOOTH_MS = 85/);
  assert.match(dockSource, /1 - Math\.exp\(-dt \/ SMOOTH_MS\)/);
  assert.match(dockSource, /data-dock-active/);
  assert.match(dockSource, /pointerenter/);
  assert.match(dockSource, /pointerleave/);
  assert.match(dockSource, /ResizeObserver/);
  assert.match(dockSource, /DOMContentLoaded/);
  assert.doesNotMatch(dockSource, /webgl|WebGL|shader/i);
});

test('mounting seeds the rest state and stays idempotent', () => {
  const fixture = dockFixture();
  assert.equal(fixture.api.version, '1.0.0');
  assert.ok(fixture.dock.classList.contains('is-dock-ready'));
  assert.equal(fixture.dock.hasAttribute('data-dock-active'), false);
  assert.equal(fixture.api.mount(fixture.window.document), 5);
  assert.equal(fixture.frames.size, 0);
  for (const button of fixture.buttons) {
    assert.deepEqual(numbers(button), { scale: 1, lift: 0, glow: 0 });
  }
  fixture.enter(1);
  assert.equal(fixture.frames.size, 1);
  assert.equal(fixture.api.mount(fixture.window.document), 5, 'a repeated mount keeps the live loop');
  framesTo(fixture, 100);
  assert.ok(numbers(fixture.buttons[1]).scale > 1.30);
});

test('the button under the pointer grows while its neighbours ease by distance', () => {
  const fixture = dockFixture();
  fixture.enter(1);
  assert.equal(fixture.dock.getAttribute('data-dock-active'), 'true');
  assert.ok(fixture.actions.classList.contains('is-dock-moving'));
  framesTo(fixture, 120);
  const second = numbers(fixture.buttons[1]);
  const first = numbers(fixture.buttons[0]);
  const third = numbers(fixture.buttons[2]);
  assert.ok(second.scale > 1.33 && second.scale <= 1.34, 'the nearest control reaches full scale');
  assert.ok(second.lift > 5.8 && second.lift <= 6, 'the nearest control lifts');
  assert.ok(second.glow > 0.98);
  assert.ok(first.scale > 1.0 && first.scale < second.scale, 'the left neighbour gets a partial scale');
  assert.ok(third.scale > 1.0 && third.scale < second.scale, 'the right neighbour gets a partial scale');
  assert.ok(Math.abs(first.scale - third.scale) < 0.02, 'equal distances share the scale');
  assert.ok(Number(fixture.buttons[1].style.zIndex) > Number(fixture.buttons[0].style.zIndex || 0));
  assert.equal(fixture.actions.classList.contains('is-dock-moving'), false, 'the loop stops once settled');
  assert.equal(fixture.frames.size, 0);

  fixture.move(3);
  framesTo(fixture, 120, 4000);
  assert.ok(numbers(fixture.buttons[3]).scale > 1.33, 'the hovered control takes over');
  assert.ok(numbers(fixture.buttons[1]).scale < 1.12, 'the previous control releases');
  assert.equal(fixture.dock.getAttribute('data-dock-active'), 'true');
});

test('leaving eases every control back to rest and clears the active shell', () => {
  const fixture = dockFixture();
  fixture.enter(2);
  framesTo(fixture, 100);
  fixture.leave();
  assert.equal(fixture.dock.hasAttribute('data-dock-active'), false);
  assert.ok(fixture.actions.classList.contains('is-dock-moving'));
  framesTo(fixture, 120, 3000);
  for (const button of fixture.buttons) {
    assert.deepEqual(numbers(button), { scale: 1, lift: 0, glow: 0 });
    assert.equal(button.style.getPropertyValue('z-index'), '');
  }
  assert.equal(fixture.actions.classList.contains('is-dock-moving'), false);
  assert.equal(fixture.frames.size, 0);
});

test('reduced motion, coarse pointers and narrow layouts keep the dock static', () => {
  for (const options of [{ reduced: true }, { coarse: true }, { narrow: true }]) {
    const fixture = dockFixture(options);
    fixture.enter(1);
    assert.equal(fixture.frames.size, 0, `${JSON.stringify(options)} does not start a loop`);
    assert.equal(fixture.dock.hasAttribute('data-dock-active'), false);
    for (const button of fixture.buttons) {
      assert.deepEqual(numbers(button), { scale: 1, lift: 0, glow: 0 });
    }
  }

  const fixture = dockFixture({ reduced: true });
  fixture.enter(1);
  fixture.media.toggle('reduced-motion', false);
  assert.ok(numbers(fixture.buttons[1]).scale > 1.33, 'lifting reduced motion applies the cached pointer immediately');
  fixture.move(2);
  framesTo(fixture, 100);
  assert.ok(numbers(fixture.buttons[2]).scale > 1.33);
});

test('unmount clears inline geometry, listeners and the ready marker', () => {
  const fixture = dockFixture();
  fixture.enter(1);
  framesTo(fixture, 100);
  fixture.api.unmount();
  assert.equal(fixture.dock.classList.contains('is-dock-ready'), false);
  assert.equal(fixture.actions.classList.contains('is-dock-moving'), false);
  assert.equal(fixture.dock.hasAttribute('data-dock-active'), false);
  for (const button of fixture.buttons) {
    assert.equal(button.style.getPropertyValue('--dock-scale'), '');
    assert.equal(button.style.getPropertyValue('--dock-lift'), '');
    assert.equal(button.style.getPropertyValue('--dock-glow'), '');
    assert.equal(button.style.getPropertyValue('z-index'), '');
  }
  assert.equal(fixture.frames.size, 0);
  fixture.move(1);
  fixture.enter(1);
  assert.equal(fixture.frames.size, 0, 'listeners leave with the module');
});
