// Contract and runtime tests for GradualBlur (React Bits GradualBlur adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/gradual-blur.css'), read('js/gradual-blur.js')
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
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : false,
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
  return { toggle };
}

test('index.html registers GradualBlur CSS and JS in contract order', () => {
  const cssPos = indexHtml.indexOf('static/css/gradual-blur.css?v=gb1');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/gradual-blur.js?v=gb1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'gradual-blur.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'gradual-blur.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-gb1/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /html\[data-glass="off"\]\s+\.gradual-blur/);
});

test('buildStack produces monotonic exponential stepped layers for top and bottom edges', () => {
  const win = makeWindow();
  mediaFixture(win);
  win.eval(source);

  const bottom = win.meTubeGradualBlur.buildStack({ edge: 'bottom', layerCount: 5, maxBlur: 12 });
  assert.equal(bottom.length, 5);
  assert.match(bottom[0].mask, /^linear-gradient\(to bottom,/);
  for (let i = 1; i < bottom.length; i += 1) {
    assert.ok(bottom[i].blurPx > bottom[i - 1].blurPx, 'blur must increase monotonically toward edge');
  }
  assert.equal(bottom[bottom.length - 1].blurPx, 12);

  const top = win.meTubeGradualBlur.buildStack({ edge: 'top', layerCount: 4, maxBlur: 8 });
  assert.equal(top.length, 4);
  assert.match(top[0].mask, /^linear-gradient\(to top,/);

  win.close();
});

test('mounts overlays inside .gb-host without mutating scroller children and updates --gradual-blur-reveal', () => {
  const win = makeWindow();
  mediaFixture(win);
  win.getComputedStyle = el => ({ position: el.tagName === 'SECTION' ? 'fixed' : 'static' });
  win.document.body.innerHTML = `
    <div class="anime-play-side">
      <div class="anime-side-list"><button>Ep1</button><button>Ep2</button></div>
    </div>
    <section class="scene-picker" id="scene-picker">
      <div id="scene-picker-list"><button>S1</button></div>
    </section>
  `;

  const sideHost = win.document.querySelector('.anime-play-side');
  const sideList = win.document.querySelector('.anime-side-list');
  const scenePicker = win.document.getElementById('scene-picker');
  const sceneList = win.document.getElementById('scene-picker-list');

  Object.defineProperty(sideList, 'scrollHeight', { value: 600, configurable: true });
  Object.defineProperty(sideList, 'clientHeight', { value: 300, configurable: true });
  Object.defineProperty(sideList, 'scrollTop', { value: 0, writable: true, configurable: true });
  Object.defineProperty(sceneList, 'scrollHeight', { value: 200, configurable: true });
  Object.defineProperty(sceneList, 'clientHeight', { value: 240, configurable: true });
  Object.defineProperty(sceneList, 'scrollTop', { value: 0, writable: true, configurable: true });

  win.eval(source);

  assert.equal(sideList.children.length, 2, 'scroller direct children must not be mutated');
  assert.equal(sideHost.classList.contains('gb-host--positioned'), true);
  assert.equal(scenePicker.classList.contains('gb-host--positioned'), false, 'fixed scene-picker keeps fixed positioning');

  const topBlur = sideHost.querySelector('.gradual-blur--top');
  const bottomBlur = sideHost.querySelector('.gradual-blur--bottom');
  assert.ok(topBlur && bottomBlur);
  assert.equal(topBlur.querySelectorAll('.gradual-blur-layer').length, 5);
  assert.equal(topBlur.style.getPropertyValue('--gradual-blur-reveal'), '0');
  assert.equal(bottomBlur.style.getPropertyValue('--gradual-blur-reveal'), '1');

  // Non-overflowing scene-picker-list keeps both reveals at 0
  assert.equal(scenePicker.querySelector('.gradual-blur--bottom').style.getPropertyValue('--gradual-blur-reveal'), '0');

  // Scroll to middle -> both edges visible
  sideList.scrollTop = 120;
  sideList.dispatchEvent(new win.Event('scroll'));
  assert.equal(topBlur.style.getPropertyValue('--gradual-blur-reveal'), '1');
  assert.equal(bottomBlur.style.getPropertyValue('--gradual-blur-reveal'), '1');

  // Scroll to bottom -> bottom hides smoothly
  sideList.scrollTop = 300;
  sideList.dispatchEvent(new win.Event('scroll'));
  assert.equal(topBlur.style.getPropertyValue('--gradual-blur-reveal'), '1');
  assert.equal(bottomBlur.style.getPropertyValue('--gradual-blur-reveal'), '0');

  // unmount restores clean DOM
  win.meTubeGradualBlur.unmount();
  assert.equal(sideHost.querySelectorAll('.gradual-blur').length, 0);
  assert.equal(sideHost.classList.contains('gb-host'), false);
  assert.equal(sideList.hasAttribute('data-gb-bound'), false);

  win.close();
});

test('prefers-reduced-motion detaches overlays and recovers when disabled', () => {
  const win = makeWindow();
  const media = mediaFixture(win, { reduced: true });
  win.document.body.innerHTML = `<div id="wrap"><div data-gradual-blur="1">item</div></div>`;

  win.eval(source);
  const wrap = win.document.getElementById('wrap');
  assert.equal(wrap.querySelectorAll('.gradual-blur').length, 0);

  media.toggle('reduced-motion', false);
  assert.equal(wrap.querySelectorAll('.gradual-blur').length, 2);

  media.toggle('reduced-motion', true);
  assert.equal(wrap.querySelectorAll('.gradual-blur').length, 0);

  win.close();
});
