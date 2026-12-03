// Contract and runtime tests for GlideSelect (React Bits GlideSelect adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/glide-select.css'), read('js/glide-select.js')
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
  window.matchMedia = query => ({
    query,
    matches: query.includes('reduced-motion') ? reduced : false,
    addEventListener() {},
    removeEventListener() {}
  });
}

test('index.html registers GlideSelect CSS and JS in contract order', () => {
  const cssPos = indexHtml.indexOf('static/css/glide-select.css?v=gs2');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/glide-select.js?v=gs1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'glide-select.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'glide-select.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-gs2/);
  assert.match(css, /label:not\(\.speed-option\)\s*>\s*\.glide-select\s*\{[^}]*margin-top:\s*7px/);
  assert.match(css, /--anime-edge/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /html\[data-glass="off"\]\s+\.glide-select__menu/);
});

test('enhances targeted selects cleanly while keeping upload-category/creator-select untouched', () => {
  const win = makeWindow();
  mediaFixture(win);
  win.document.body.innerHTML = `
    <form class="anime-search-form" id="anime-form">
      <label class="anime-field">
        <span>片源</span>
        <select name="ruleId">
          <option value="">全部片源</option>
          <option value="1">线路一</option>
          <option value="2">线路二</option>
        </select>
      </label>
    </form>
    <label class="speed-option">
      <span>倍速</span>
      <select id="playback-rate">
        <option value="0.75">0.75x</option>
        <option value="1" selected>1.0x</option>
        <option value="1.5">1.5x</option>
      </select>
    </label>
    <select id="upload-category"><option value="1">动画</option></select>
    <select id="creator-select"><option value="1">UP</option></select>
  `;

  let changeCount = 0;
  const form = win.document.getElementById('anime-form');
  const rateSelect = win.document.getElementById('playback-rate');
  const ruleSelect = form.ruleId;
  ruleSelect.addEventListener('change', () => { changeCount += 1; });

  win.eval(source);

  assert.equal(win.document.querySelectorAll('.glide-select').length, 2);
  assert.equal(win.document.getElementById('upload-category').hasAttribute('data-gs-enhanced'), false);
  assert.equal(win.document.getElementById('creator-select').hasAttribute('data-gs-enhanced'), false);
  assert.equal(form.ruleId, ruleSelect, 'form.ruleId keeps resolving directly to native select');

  const ruleTrigger = ruleSelect.previousElementSibling;
  assert.equal(ruleTrigger.classList.contains('glide-select__trigger'), true);
  assert.equal(ruleTrigger.querySelector('.glide-select__value').textContent, '全部片源');

  // Open menu and pick option 2 -> syncs native select and fires bubbling change
  ruleTrigger.click();
  assert.equal(ruleTrigger.getAttribute('aria-expanded'), 'true');
  const menu = win.document.getElementById(ruleTrigger.getAttribute('aria-controls'));
  assert.equal(menu.getAttribute('data-open'), 'true');

  const opts = menu.querySelectorAll('.glide-select__option');
  assert.equal(opts.length, 3);
  opts[2].click();

  assert.equal(ruleSelect.value, '2');
  assert.equal(form.ruleId.value, '2');
  assert.equal(changeCount, 1);
  assert.equal(ruleTrigger.querySelector('.glide-select__value').textContent, '线路二');
  assert.equal(menu.getAttribute('data-open'), 'false');

  // Verify playback-rate select also starts on 1.0x
  const rateTrigger = rateSelect.previousElementSibling;
  assert.equal(rateTrigger.querySelector('.glide-select__value').textContent, '1.0x');

  win.close();
});

test('gliding pill tracks hover and pointer scrub drag selection, and keyboard skips disabled options', () => {
  const win = makeWindow();
  mediaFixture(win);
  win.document.body.innerHTML = `
    <label class="speed-option">
      <select data-glide-select="true">
        <option value="0.5">0.5x</option>
        <option value="1" selected>1.0x</option>
        <option value="1.25" disabled>1.25x</option>
        <option value="2">2.0x</option>
      </select>
    </label>
  `;
  const select = win.document.querySelector('select');
  let lastChangedValue = '';
  select.addEventListener('change', () => { lastChangedValue = select.value; });

  win.eval(source);

  const trigger = select.previousElementSibling;
  const menu = win.document.getElementById(trigger.getAttribute('aria-controls'));
  const list = menu.querySelector('.glide-select__list');

  // Open via ArrowDown, skip disabled 1.25x option straight to 2.0x
  trigger.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.equal(menu.getAttribute('data-open'), 'true');
  trigger.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.equal(list.querySelector('[data-highlighted="true"]').getAttribute('data-value'), '2');

  // Enter commits 2.0x
  trigger.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(select.value, '2');
  assert.equal(lastChangedValue, '2');
  assert.equal(menu.getAttribute('data-open'), 'false');

  // Open again and simulate pointer scrub drag over option 0 ('0.5')
  trigger.click();
  const optEls = menu.querySelectorAll('.glide-select__option');
  optEls[0].getBoundingClientRect = () => ({ left: 0, top: 20, right: 120, bottom: 52, width: 120, height: 32 });
  optEls[1].getBoundingClientRect = () => ({ left: 0, top: 54, right: 120, bottom: 86, width: 120, height: 32 });
  optEls[2].getBoundingClientRect = () => ({ left: 0, top: 88, right: 120, bottom: 120, width: 120, height: 32 });
  optEls[3].getBoundingClientRect = () => ({ left: 0, top: 122, right: 120, bottom: 154, width: 120, height: 32 });

  list.dispatchEvent(new win.PointerEvent('pointerdown', { clientX: 40, clientY: 70, button: 0, bubbles: true }));
  list.dispatchEvent(new win.PointerEvent('pointermove', { clientX: 40, clientY: 32, bubbles: true }));
  assert.equal(list.getAttribute('data-pill-visible'), 'true');
  assert.equal(list.style.getPropertyValue('--gs-pill-y'), '0px');
  list.dispatchEvent(new win.PointerEvent('pointerup', { clientX: 40, clientY: 32, bubbles: true }));

  assert.equal(select.value, '0.5');
  assert.equal(trigger.querySelector('.glide-select__value').textContent, '0.5x');

  // Typeahead picks '2.0x' even when closed
  trigger.dispatchEvent(new win.KeyboardEvent('keydown', { key: '2', bubbles: true }));
  assert.equal(select.value, '2');

  win.close();
});

test('MutationObserver syncs late async options, marks reduced motion, and unmount restores native select', async () => {
  const win = makeWindow();
  mediaFixture(win, { reduced: true });
  win.document.body.innerHTML = `
    <form class="anime-search-form">
      <select name="ruleId"><option value="">全部片源</option></select>
    </form>
  `;
  const form = win.document.querySelector('form');
  const select = form.ruleId;

  win.eval(source);

  const trigger = select.previousElementSibling;
  const menu = win.document.getElementById(trigger.getAttribute('aria-controls'));
  trigger.click();
  assert.equal(menu.getAttribute('data-reduced-motion'), 'true');

  // Async options added later (e.g. after /api/anime/rules fetch)
  const lateOpt = win.document.createElement('option');
  lateOpt.value = '99';
  lateOpt.textContent = '新番专线';
  select.appendChild(lateOpt);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(menu.querySelectorAll('.glide-select__option').length, 2);

  // Disabled sync
  select.disabled = true;
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(trigger.disabled, true);

  // Unmount cleanly removes wrapper + portal menu and leaves native select in place
  win.meTubeGlideSelect.unmount();
  assert.equal(win.document.querySelector('.glide-select'), null);
  assert.equal(win.document.querySelector('.glide-select__menu'), null);
  assert.equal(select.parentElement, form);
  assert.equal(select.hasAttribute('aria-hidden'), false);

  win.close();
});
