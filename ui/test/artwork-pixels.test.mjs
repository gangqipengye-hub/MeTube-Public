// Offline tests for the artwork lightbox pixel dissolve.
// No browser, network, real timers, image decoding or canvas implementation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
// Only the exporter's immutable marker selects clean-candidate expectations.
const cleanMarker = new URL('../../src/main/resources/metube-clean-template.flag', import.meta.url);
async function isCleanCandidate() {
  try {
    assert.equal(await readFile(cleanMarker, 'utf8'), 'Always enable clean preview in this private candidate.\n');
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
async function assertOmitted(url) {
  await assert.rejects(stat(url), { code: 'ENOENT' });
}

const [pixelSource, pixelCss, appSource, indexHtml] = await Promise.all([
  read('js/artwork-pixels.js'),
  read('css/artwork-pixels.css'),
  read('js/app.js'),
  read('index.html')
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
      matches: query.includes('reduced-motion') ? reduced : true,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => entry.listeners.delete(listener);
    entries.push(entry);
    return entry;
  };
  const toggleReduced = value => {
    const entry = entries.find(item => item.query.includes('reduced-motion'));
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggleReduced };
}

const box = (left, top, width, height) => ({
  left, top, width, height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top
});

function setBox(element, rect) {
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => rect });
}

function timerFixture(window) {
  const timers = new Map();
  let id = 0;
  window.setTimeout = (callback, ms) => { timers.set(++id, { callback, ms }); return id; };
  window.clearTimeout = which => timers.delete(which);
  return {
    timers,
    runNext() {
      const next = timers.entries().next();
      if (next.done) return false;
      const [timerId, timer] = next.value;
      timers.delete(timerId);
      timer.callback();
      return true;
    }
  };
}

function pixelFixture({ reduced = false, complete = true, context = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  const clocks = timerFixture(window);
  const document = window.document;
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  document.body.innerHTML = `
    <dialog open>
      <div class="artwork-stage">
        <button class="round-control artwork-prev" type="button"></button>
        <img id="artwork-image" alt="樱花树下的长发少女">
        <button class="round-control artwork-next" type="button"></button>
      </div>
    </dialog>`;
  const stage = document.querySelector('.artwork-stage');
  const image = document.getElementById('artwork-image');
  setBox(stage, box(0, 0, 1000, 600));
  setBox(image, box(100, 50, 800, 450));
  Object.defineProperty(image, 'offsetLeft', { configurable: true, value: 100 });
  Object.defineProperty(image, 'offsetTop', { configurable: true, value: 50 });
  Object.defineProperty(image, 'offsetWidth', { configurable: true, value: 800 });
  Object.defineProperty(image, 'offsetHeight', { configurable: true, value: 450 });
  let draws = 0;
  let decoded = complete;
  Object.defineProperty(image, 'complete', { configurable: true, get: () => decoded });
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 800 });
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => {
      if (!context) return null;
      return {
        drawImage() { draws += 1; },
        getImageData: () => ({ data: new Uint8ClampedArray(26 * 16 * 4).fill(255) })
      };
    }
  });
  window.eval(pixelSource);
  return {
    window, document, stage, image, media, clocks,
    api: window.meTubeArtworkPixels,
    layer: () => stage.querySelector('.artwork-pixel-layer'),
    setDecoded(value) { decoded = value; },
    get draws() { return draws; }
  };
}

test('Pixel transition samples the real artwork, covers from the click origin and clears', () => {
  const f = pixelFixture();
  f.api.reveal(f.stage, f.image, { x: 500, y: 300 });
  const layer = f.layer();
  assert.ok(layer, 'a decorative pixel layer is mounted');
  assert.equal(layer.getAttribute('aria-hidden'), 'true');
  assert.equal(parseFloat(layer.style.left), 100, 'the layer stays over the rendered image, not the whole stage');
  assert.equal(parseFloat(layer.style.top), 50);
  assert.equal(parseFloat(layer.style.width), 800);
  assert.equal(parseFloat(layer.style.height), 450);
  const cells = [...layer.querySelectorAll('i')];
  assert.equal(cells.length, 15 * 9, 'the grid is derived from the real rendered size');
  assert.equal(cells[0].style.getPropertyValue('--apx-color'), 'rgb(255, 255, 255)', 'solid colours come from the artwork pixels');
  assert.equal(f.draws, 1, 'one small sampling canvas is enough');
  assert.equal(f.stage.classList.contains('is-pixel-transitioning'), true);
  assert.equal(f.image.classList.contains('is-pixel-covering'), true, 'the incoming image waits under the mosaic');
  assert.equal(layer.classList.contains('is-covering'), true);

  assert.equal(f.clocks.runNext(), true);
  assert.equal(f.layer()?.classList.contains('is-clearing'), true, 'the mosaic clears after it has covered the image');
  assert.equal(f.image.classList.contains('is-pixel-covering'), false, 'the full image is restored before the mosaic clears');
  assert.ok(cells[0].style.transitionDelay.endsWith('ms'), 'each pixel receives its own exit delay');
  assert.equal(f.clocks.runNext(), true);
  assert.equal(f.layer(), null, 'the layer removes itself after the dissolve');
  assert.equal(f.stage.classList.contains('is-pixel-transitioning'), false);
  assert.equal(f.clocks.timers.size, 0);
});

test('Pixel transition keeps the lightbox controls outside the overlay and cancels repeated navigation', () => {
  const f = pixelFixture();
  f.api.reveal(f.stage, f.image, { x: 100, y: 50 });
  const first = f.layer();
  f.api.reveal(f.stage, f.image, { x: 900, y: 500 });
  const second = f.layer();
  assert.notEqual(first, second, 'rapid previous/next replaces the stale layer');
  assert.equal(f.stage.querySelectorAll('.artwork-pixel-layer').length, 1);
  assert.equal(first.isConnected, false, 'the previous layer is removed immediately');
  assert.equal(f.clocks.timers.size, 2, 'only the active transition owns timers');

  f.api.cancel(f.stage);
  assert.equal(f.layer(), null);
  assert.equal(f.stage.classList.contains('is-pixel-transitioning'), false);
  assert.equal(f.clocks.timers.size, 0);
  assert.match(pixelCss, /\.artwork-pixel-layer\{[^}]*pointer-events:none/);
  assert.match(pixelCss, /\.artwork-stage img\.is-pixel-covering\{opacity:0\}/);
  assert.match(pixelCss, /\.artwork-stage>\.round-control\{z-index:3\}/);
  assert.equal(f.document.querySelectorAll('.round-control').length, 2, 'the native controls remain untouched');
});

test('Pixel transition falls back, upgrades sampled colours on load and respects reduced motion', () => {
  const fallback = pixelFixture({ context: false });
  fallback.api.reveal(fallback.stage, fallback.image, { x: 200, y: 200 });
  const cells = [...fallback.layer().querySelectorAll('i')];
  assert.ok(cells.length > 0);
  assert.match(cells[0].style.getPropertyValue('--apx-color'), /^#/);
  fallback.api.cancel(fallback.stage);

  const late = pixelFixture({ complete: false });
  late.api.reveal(late.stage, late.image, { x: 400, y: 240 });
  assert.equal(late.layer(), null, 'an undecoded image waits instead of building a mis-sized mosaic');
  assert.equal(late.clocks.timers.size, 1, 'a load timeout guards an image that never decodes');
  late.setDecoded(true);
  late.image.dispatchEvent(new late.window.Event('load'));
  const lateCell = late.layer().querySelector('i');
  assert.match(lateCell.style.getPropertyValue('--apx-color'), /^rgb\(/, 'the real artwork colours are sampled once the image decodes');
  late.api.cancel(late.stage);
  assert.equal(late.layer(), null);
  assert.equal(late.clocks.timers.size, 0, 'cancel stops both the transition and the load timeout');

  const lost = pixelFixture({ complete: false });
  lost.api.reveal(lost.stage, lost.image, { x: 200, y: 200 });
  assert.equal(lost.clocks.runNext(), true);
  assert.equal(lost.layer(), null, 'a timed-out image load leaves no mosaic');
  lost.setDecoded(true);
  lost.image.dispatchEvent(new lost.window.Event('load'));
  assert.equal(lost.layer(), null, 'a timed-out load listener is cleaned up');

  const still = pixelFixture({ reduced: true });
  still.api.reveal(still.stage, still.image, { x: 100, y: 100 });
  assert.equal(still.layer(), null, 'reduced motion never builds the mosaic');

  const switched = pixelFixture();
  switched.api.reveal(switched.stage, switched.image);
  assert.ok(switched.layer());
  switched.media.toggleReduced(true);
  assert.equal(switched.layer(), null, 'turning reduced motion on cancels a running dissolve');
  Object.defineProperty(switched.document, 'hidden', { configurable: true, value: true });
  switched.media.toggleReduced(false);
  switched.api.reveal(switched.stage, switched.image);
  assert.equal(switched.layer(), null, 'a hidden tab skips the decorative transition');
});

test('The lightbox wires click origins, cancels on close and ships cache-safe assets', () => {
  assert.match(appSource, /function showArtwork\(index,trigger,origin\)/);
  assert.match(appSource, /meTubeArtworkPixels\?\.cancel\(d\.querySelector\('\.artwork-stage'\)\)/, 'closing the dialog cancels the transition');
  assert.match(appSource, /meTubeArtworkPixels\?\.reveal\(d\.querySelector\('\.artwork-stage'\),\$\('#artwork-image'\),origin\)/);
  assert.match(appSource, /async function action\(button,event\)/);
  assert.match(appSource, /showArtwork\(Number\(button\.dataset\.index\),button,\{x:event\?\.clientX,y:event\?\.clientY\}\)/);
  assert.match(appSource, /showArtwork\(artworkIndex\+\(action==='artwork-prev'\?-1:1\),undefined,\{x:event\?\.clientX,y:event\?\.clientY\}\)/);
  assert.match(appSource, /action\(button,e\)\.catch/);
  assert.match(indexHtml, /artwork-pixels\.css\?v=pixel2/);
  assert.match(indexHtml, /artwork-pixels\.js\?v=pixel2/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(pixelCss, /@media\(prefers-reduced-motion:reduce\)\{\.artwork-pixel-layer\{display:none\}\}/);
});

test('the artwork catalogue keeps thirty unique paths and enforces the selected asset profile', async () => {
  const catalogue = appSource.match(/const artworks=\[([\s\S]*?)\n\];/);
  assert.ok(catalogue, 'the artwork catalogue is present');
  const files = [...catalogue[1].matchAll(/\{file:'([^']+)'/g)].map(m => m[1]);
  assert.equal(files.length, 30, 'all thirty artwork paths stay in the catalogue');
  assert.equal(new Set(files).size, 30, 'artwork files are unique');
  const clean = await isCleanCandidate();
  for (const file of files) {
    const url = new URL(`images/metube/${file}`, base);
    if (clean) await assertOmitted(url);
    else assert.ok((await stat(url)).size > 0, `${file} exists locally`);
  }
  if (clean) await assertOmitted(new URL('images/metube/', base));
});
