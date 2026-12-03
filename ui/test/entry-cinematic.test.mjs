// Offline tests for the cinematic entry island (window.meTubeEntry).
// No browser, network or WebGL is used; React updates settle asynchronously. The built IIFE bundle
// is evaluated inside a happy-dom window exactly like app.js would do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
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

const [bundleSource, bundleCss, artworkCss, indexHtml] = await Promise.all([
  read('js/entry-cinematic.js'),
  read('css/entry-cinematic.css'),
  read('css/entry-artwork.css'),
  read('index.html')
]);

function makeWindow(url = 'https://fixture.invalid/yingku/') {
  return new Window({
    url,
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
}

function mediaFixture(window, { reduced = false, fine = true } = {}) {
  window.matchMedia = query => ({
    query,
    matches: query.includes('reduced-motion') ? reduced : query.includes('max-width') ? false : fine,
    addEventListener() {},
    removeEventListener() {}
  });
}

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    frames,
    run(now) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

function fixture(t, { reduced = false, injectRaysError = false, fine = true, cached = false, search = '' } = {}) {
  const window = makeWindow(`https://fixture.invalid/yingku/${search}`);
  mediaFixture(window, { reduced, fine });
  const proto = window.HTMLImageElement.prototype;
  const origComplete = Object.getOwnPropertyDescriptor(proto, 'complete');
  const origNaturalWidth = Object.getOwnPropertyDescriptor(proto, 'naturalWidth');
  if (cached) {
    Object.defineProperty(proto, 'complete', { configurable: true, get: () => true });
    Object.defineProperty(proto, 'naturalWidth', { configurable: true, get: () => 2880 });
  }
  const frames = frameFixture(window);
  window.document.body.innerHTML = `
    <section class="auth-page metube-entry" id="auth-page">
      <div class="entry-stage" id="entry-stage"></div>
    </section>`;
  if (injectRaysError) window.__meTubeEntryInjectRaysError = true;
  window.eval(bundleSource);
  const stage = window.document.getElementById('entry-stage');
  t.after(async () => {
    window.meTubeEntry?.unmount();
    frames.frames.clear();
    if (cached) {
      if (origComplete) Object.defineProperty(proto, 'complete', origComplete);
      else delete proto.complete;
      if (origNaturalWidth) Object.defineProperty(proto, 'naturalWidth', origNaturalWidth);
      else delete proto.naturalWidth;
    }
    await window.happyDOM.close();
  });
  return { window, document: window.document, stage, frames, api: window.meTubeEntry };
}

async function click(window, element) {
  element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  await settle();
}
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

function mountOptions() {
  return {
    calls: { primary: 0, register: 0, error: 0, scenes: [] },
    onPrimary() { this.calls.primary += 1; },
    onRegister() { this.calls.register += 1; },
    onError() { this.calls.error += 1; },
    onSceneError() { this.calls.sceneError = (this.calls.sceneError || 0) + 1; },
    onSceneChange(index, total) { this.calls.scenes.push([index, total]); }
  };
}

test('bundle exposes meTubeEntry without auto-mounting; mount renders headline and wired CTAs idempotently', async t => {
  const f = fixture(t);
  assert.equal(typeof f.api.mount, 'function');
  assert.equal(typeof f.api.unmount, 'function');
  assert.equal(typeof f.api.setFormOpen, 'function');
  assert.equal(typeof f.api.setReducedMotion, 'function');
  assert.equal(typeof f.api.setPaused, 'function');
  assert.equal(f.stage.querySelector('.entry-root'), null, 'the bundle must never auto-mount');

  const options = mountOptions();
  assert.equal(f.api.mount(f.stage, options), true);
  assert.equal(f.stage.querySelectorAll('.entry-root').length, 1);

  const title = f.stage.querySelector('.entry-headline__title');
  assert.ok(title, 'the stable main title renders');
  assert.match(title.textContent, /你的视频库，就在本机。/);
  const sub = f.stage.querySelector('.entry-headline__sub p');
  assert.ok(sub, 'the subtitle renders');
  assert.match(sub.textContent, /登录后查看自己的视频、收藏和播放记录。/);

  const primary = f.stage.querySelector('.entry-cta--primary');
  assert.ok(primary);
  assert.equal(primary.getAttribute('data-magnet'), '', 'the main CTA is tagged for native magnet');
  await click(f.window, primary);
  assert.equal(options.calls.primary, 1, 'the main CTA invokes onPrimary');

  const register = f.stage.querySelector('.entry-cta:not(.entry-cta--primary)');
  assert.ok(register, 'the register CTA renders');
  await click(f.window, register);
  assert.equal(options.calls.register, 1, 'the register CTA invokes onRegister');

  // Idempotent mount: a second call reuses the same root and the same handlers.
  assert.equal(f.api.mount(f.stage, {}), true);
  assert.equal(f.stage.querySelectorAll('.entry-root').length, 1);
  await click(f.window, f.stage.querySelector('.entry-cta--primary'));
  assert.equal(options.calls.primary, 2, 'the repeated mount kept the original root and handlers');

  assert.deepEqual(options.calls.scenes.at(-1), [0, 30], 'the initial scene change is reported as (0, 15)');

  f.api.unmount();
  assert.equal(f.stage.querySelector('.entry-root'), null, 'unmount removes the React tree');
  f.api.unmount(); // safe to repeat
  assert.equal(f.api.setFormOpen(true), undefined);
});

test('scene controls advance through all thirty scenes with wrap-around and pause the reel', async t => {
  const f = fixture(t);
  const options = mountOptions();
  f.api.mount(f.stage, options);

  const count = () => f.stage.querySelector('.entry-controls__count').textContent;
  assert.equal(count(), '01 / 30');
  assert.equal(f.stage.querySelectorAll('.entry-controls__btn').length, 5, 'prev, pause, next, a counter and the film-strip toggle exist');

  const [prev, pause, next] = f.stage.querySelectorAll('.entry-controls__btn');
  await click(f.window, next);
  assert.equal(count(), '02 / 30');
  assert.deepEqual(options.calls.scenes.at(-1), [1, 30]);
  await click(f.window, next);
  assert.equal(count(), '03 / 30');
  assert.deepEqual(options.calls.scenes.at(-1), [2, 30]);
  await click(f.window, prev);
  assert.equal(count(), '02 / 30');
  await click(f.window, prev);
  assert.equal(count(), '01 / 30');
  await click(f.window, prev);
  assert.equal(count(), '30 / 30', 'manual previous wraps backwards');
  assert.deepEqual(options.calls.scenes.at(-1), [29, 30]);
  await click(f.window, next);
  assert.equal(count(), '01 / 30', 'manual next wraps forwards');
  assert.deepEqual(options.calls.scenes.at(-1), [0, 30]);

  assert.equal(pause.getAttribute('aria-pressed'), 'true', 'manual navigation pauses autoplay');
  await click(f.window, pause);
  assert.equal(pause.getAttribute('aria-pressed'), 'false', 'the pause control resumes autoplay');
  await click(f.window, pause);
  assert.equal(pause.getAttribute('aria-pressed'), 'true');

  f.api.unmount();
});

test('setFormOpen and setReducedMotion flip stage classes and disable light layers', async t => {
  const f = fixture(t);
  f.api.mount(f.stage, mountOptions());
  const root = () => f.stage.querySelector('.entry-root');

  assert.ok(f.stage.querySelector('.light-rays'), 'LightRays mounts in normal mode');

  f.api.setFormOpen(true);
  assert.ok(root().classList.contains('is-form-open'), 'form-open adds the scope class');
  assert.equal(f.stage.querySelector('.light-rays'), null, 'typing removes the live light renderer');
  f.api.setFormOpen(false);
  assert.equal(root().classList.contains('is-form-open'), false);

  f.api.setReducedMotion(true);
  assert.ok(root().classList.contains('is-reduced'), 'reduced motion adds the scope class');
  assert.equal(f.stage.querySelector('.light-rays'), null, 'reduced motion drops the WebGL rays');
  assert.equal(f.stage.querySelector('.split-parent'), null, 'the reduced headline is static text');

  f.api.setPaused(true);
  f.api.setPaused(false);
  f.api.unmount();
});

test('failed or pending artwork keeps the previous scene visible and mobile pictures fall back locally', async t => {
  const f = fixture(t, { reduced: true });
  f.api.mount(f.stage, mountOptions());
  const images = f.stage.querySelectorAll('.entry-bg__img');
  assert.equal(images.length, 30, 'picture chooses a single source per scene');
  images[0].dispatchEvent(new f.window.Event('load'));
  await settle();
  assert.ok(f.stage.querySelector('.entry-bg.is-on img') === images[0], `loaded image is active: ${images[0].className}; active=${f.stage.querySelectorAll('.entry-bg.is-on').length}`);
  await click(f.window, f.stage.querySelector('[aria-label="下一张场景"]'));
  assert.ok(f.stage.querySelector('.entry-bg.is-on img') === images[0], 'pending next scene does not blank the stage');
  images[1].dispatchEvent(new f.window.Event('error'));
  await settle();
  assert.equal(images[1].closest('picture').querySelector('source'), null, 'failed mobile source retries the desktop image');
  assert.ok(f.stage.querySelector('.entry-bg.is-on img') === images[0], 'the previous loaded image remains active');
  images[1].dispatchEvent(new f.window.Event('load'));
  await settle();
  assert.ok(f.stage.querySelector('.entry-bg.is-on img') === images[1], 'the requested image appears after load');
});

test('hidden pages, external pause and coarse pointers release the live background', async t => {
  const f = fixture(t);
  f.api.mount(f.stage, mountOptions());
  f.api.setPaused(true);
  assert.equal(f.stage.querySelector('.light-rays'), null);
  assert.ok(f.stage.querySelector('.entry-root.is-paused'));
  f.api.setPaused(false);
  assert.ok(f.stage.querySelector('.light-rays'));
  Object.defineProperty(f.document, 'hidden', { configurable: true, value: true });
  f.document.dispatchEvent(new f.window.Event('visibilitychange'));
  await settle();
  assert.equal(f.stage.querySelector('.light-rays'), null);
});

test('a LightRays/WebGL failure leaves the actual scene and its controls intact', async t => {
  const f = fixture(t, { injectRaysError: true });
  const options = mountOptions();
  assert.equal(f.api.mount(f.stage, options), true);
  assert.equal(options.calls.error, 0, 'decorative failure must not activate a second native CTA');
  assert.equal(options.calls.sceneError, undefined, 'the graphics error stays inside the light layer');
  assert.ok(f.stage.querySelector('.entry-stage__scene'), 'the artwork scene survives the light failure');
  assert.equal(f.stage.querySelectorAll('.entry-bg__img').length, 30);
  assert.ok(f.stage.querySelector('.entry-poster strong'), 'poster typography remains visible');

  const primary = f.stage.querySelector('.entry-cta--primary');
  assert.ok(primary, 'the headline CTA survives the boundary fallback');
  assert.match(f.stage.querySelector('.entry-headline__title').textContent, /你的视频库/);
  await click(f.window, primary);
  assert.equal(options.calls.primary, 1, 'the CTA still triggers onPrimary after the failure');

  f.api.unmount();
});

test('a decoded cached image appears even if its load event was missed', t => {
  const f = fixture(t, { cached: true, reduced: true });
  f.api.mount(f.stage, mountOptions());
  const active = f.stage.querySelector('.entry-bg.is-on img');
  assert.ok(active, 'the first already-decoded image is selected without a load event');
  assert.match(active.getAttribute('src'), /entry\/hd1920\/clannad-group\.jpg\?v=hd2$/);
});

test('only the visible plate and its neighbours request image URLs', t => {
  const f = fixture(t, { search: '?scene=12' });
  f.api.mount(f.stage, mountOptions());
  const images = [...f.stage.querySelectorAll('.entry-bg__img')];
  assert.equal(images.length, 30, 'all plates stay mounted for stable crossfades');
  const loaded = images.filter(image => image.getAttribute('src'));
  assert.equal(loaded.length, 7, `scenes 9..15 are in range for scene 12, got ${loaded.length }`);
  assert.ok(images[11].getAttribute('src'), 'the active plate is the one that must load');
  assert.equal(images[0].getAttribute('src'), null, 'far plates stay off the network');
});

test('the first scene and native fallback have a separately loaded local image on desktop and mobile', async () => {
  assert.match(indexHtml, /entry-cinematic\.css\?v=entry\d+[^]*entry-artwork\.css\?v=entry\d+/);
  assert.match(artworkCss, /#auth-page\.metube-entry #entry-stage/);
  assert.match(artworkCss, /#auth-page\.metube-entry \.entry-scene--fallback/);
  assert.match(artworkCss, /#auth-page\.metube-entry \.entry-fallback/);
  assert.match(artworkCss, /clannad-group\.jpg/);
  assert.match(artworkCss, /pink-spring\.jpg/);
  const clean = await isCleanCandidate();
  for (const name of ['clannad-group.jpg','pink-spring.jpg']) {
    const url = new URL('images/metube/'+name, base);
    if (clean) await assertOmitted(url);
    else assert.ok((await stat(url)).size > 0);
  }
});

function jpegSize(buffer) {
  let i = 2;
  while (i < buffer.length - 9) {
    if (buffer[i] !== 0xff) { i += 1; continue; }
    const marker = buffer[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xda) break;
    const length = buffer.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: buffer.readUInt16BE(i + 7), height: buffer.readUInt16BE(i + 5) };
    }
    i += 2 + length;
  }
  return null;
}

test('the 30 desktop scenes ship 2880x1620 masters behind an hd cache key', async () => {
  assert.match(bundleSource, /images\/metube\/entry\/\$\{[A-Za-z_$][\w$]*\}\?v=hd1/);
  assert.match(indexHtml, /entry-cinematic\.js\?v=entry\d+/);
  const dir = new URL('images/metube/entry/', base);
  if (await isCleanCandidate()) {
    await assertOmitted(dir);
    return;
  }
  const files = (await readdir(dir)).filter(name => name.endsWith('.jpg')).sort();
  assert.equal(files.length, 30);
  let total = 0;
  for (const file of files) {
    const bytes = await readFile(new URL(file, dir));
    total += bytes.length;
    assert.deepEqual(jpegSize(bytes), { width: 2880, height: 1620 }, file);
  }
  assert.ok(total > 15 * 1024 * 1024, 'the masters keep real detail instead of compressing to mush');
  assert.ok(total < 32 * 1024 * 1024, 'the desktop entry keeps a sane download budget');
});

test('bundle assets stay local, scoped to .metube-entry and carry the Ken Burns treatment', () => {
  assert.match(bundleSource, /window\.meTubeEntry\s*=\s*\{/);
  assert.match(bundleCss, /\.metube-entry\s+#entry-stage/);
  assert.match(bundleCss, /@keyframes entry-kenburns/);
  const timing = bundleCss.match(/\.entry-bg\{[^}]*transition:opacity\s*([\d.]+)(ms|s)/);
  assert.ok(timing, 'the background has an opacity transition');
  const milliseconds = Number(timing[1]) * (timing[2] === 's' ? 1000 : 1);
  assert.ok(milliseconds >= 650 && milliseconds <= 900, 'the crossfade remains between 650 and 900ms');
  assert.doesNotMatch(bundleCss, /url\(https?:/i, 'no remote font/image URLs in the scoped styles');
  assert.doesNotMatch(bundleSource, /\b(?:fetch|import)\(["']https?:/i, 'no remote executable dependency; license links are allowed');
});

test('film strip lists all thirty plates, marks the current one and jumps on pick', async t => {
  const f = fixture(t);
  f.api.mount(f.stage, mountOptions());

  const film = f.stage.querySelector('.entry-controls__film');
  assert.ok(film, 'the film-strip toggle exists next to the counter');
  assert.equal(film.getAttribute('aria-expanded'), 'false');

  await click(f.window, film);
  const strip = f.stage.querySelector('.entry-strip');
  assert.ok(strip, 'the strip opens on click');
  assert.equal(film.getAttribute('aria-expanded'), 'true');
  assert.equal(strip.querySelectorAll('.entry-strip__item').length, 30, 'one thumbnail per plate');
  assert.equal(strip.querySelector('.entry-strip__item.is-active').textContent.trim(), '01');

  await click(f.window, strip.querySelectorAll('.entry-strip__item')[11]);
  assert.equal(f.stage.querySelector('.entry-controls__count').textContent, '12 / 30');
  assert.equal(f.stage.querySelector('.entry-strip'), null, 'the strip closes after a pick');
  assert.equal(film.getAttribute('aria-expanded'), 'false');
});

test('?scene=12 opens on the twelfth plate and labels it', async t => {
  const f = fixture(t, { search: '?scene=12' });
  f.api.mount(f.stage, mountOptions());
  assert.equal(f.stage.querySelector('.entry-controls__count').textContent, '12 / 30');
  assert.equal(f.stage.querySelector('.entry-caption__num').textContent, '12');
  assert.equal(f.stage.querySelector('.entry-caption__text').textContent, '网球社');
});
test('?scene=<id> resolves a plate by its slug', async t => {
  const f = fixture(t, { search: '?scene=tomoyo-kick' });
  f.api.mount(f.stage, mountOptions());
  assert.equal(f.stage.querySelector('.entry-controls__count').textContent, '18 / 30');
  assert.equal(f.stage.querySelector('.entry-caption__text').textContent, '智代的踢球');
});

test('?scene=200 clamps back to the first plate', async t => {
  const f = fixture(t, { search: '?scene=200' });
  f.api.mount(f.stage, mountOptions());
  assert.equal(f.stage.querySelector('.entry-controls__count').textContent, '01 / 30');
});

function wipeCanvasFixture(window) {
  const pixels = new Set();
  const contexts = [];
  let ops = 0;
  window.HTMLCanvasElement.prototype.getContext = function getContext(kind) {
    if (kind !== '2d') return null;
    const context = {
      fillStyle: '',
      fillRect(x, y, w, h) {
        ops++;
        if (w === 1 && h === 1) pixels.add(x + 22 * y);
      },
      clearRect(x, y, w, h) {
        ops++;
        if (w === 22 && h === 22) pixels.clear();
        else pixels.delete(x + 22 * y);
      }
    };
    contexts.push({ canvas: this, context });
    return context;
  };
  return { pixels, contexts, get ops() { return ops; } };
}

function captureMediaMatches(window) {
  const listeners = new Map();
  let reduced = false;
  window.matchMedia = query => ({
    query,
    get matches() {
      return query.includes('reduced-motion') ? reduced : query.includes('max-width') ? false : true;
    },
    addEventListener(type, fn) {
      if (!listeners.has(query)) listeners.set(query, new Set());
      if (type === 'change') listeners.get(query).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(query)?.delete(fn);
    }
  });
  return {
    setReduced(value) {
      reduced = Boolean(value);
      for (const [query, fns] of listeners) {
        if (query.includes('reduced-motion')) {
          for (const fn of [...fns]) fn({ matches: reduced });
        }
      }
    },
    listenerCount(substr) {
      let count = 0;
      for (const [query, fns] of listeners) if (query.includes(substr)) count += fns.size;
      return count;
    }
  };
}

function wipeTimerFixture(window) {
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const holds = new Map();
  window.setTimeout = (fn, delay = 0, ...args) => {
    if (delay >= 700 && delay <= 1600) {
      const id = 900000 + holds.size + 1;
      holds.set(id, () => fn(...args));
      return id;
    }
    return realSetTimeout(fn, delay, ...args);
  };
  window.clearTimeout = id => {
    if (holds.delete(id)) return;
    realClearTimeout(id);
  };
  return {
    holds,
    flushHolds() {
      const pending = [...holds.values()];
      holds.clear();
      for (const fn of pending) fn();
    }
  };
}

test('manual scene switches drive the 22x22 canvas wipe, commit incoming before reveal, and stay clean across jumps/unmount', async t => {
  const f = fixture(t);
  const canvasState = wipeCanvasFixture(f.window);
  const media = captureMediaMatches(f.window);
  const timers = wipeTimerFixture(f.window);
  f.api.mount(f.stage, mountOptions());
  const baseReducedListeners = media.listenerCount('reduced-motion');

  const next = f.stage.querySelector('[aria-label="下一张场景"]');
  await click(f.window, next);

  let wipe = f.stage.querySelector('.entry-wipe');
  let canvas = f.stage.querySelector('.entry-wipe__canvas');
  assert.ok(wipe, 'manual next mounts .entry-wipe');
  assert.ok(canvas, 'SceneWipe renders .entry-wipe__canvas');
  assert.equal(canvas.width, 22);
  assert.equal(canvas.height, 22);
  assert.equal(wipe.getAttribute('data-wipe-state'), 'outgoing');
  assert.equal(media.listenerCount('reduced-motion'), baseReducedListeners + 1, 'active wipe attaches one reduced-motion listener');
  assert.equal(canvasState.contexts.at(-1).context.fillStyle, '#fdf6e7');

  f.frames.run(0);
  f.frames.run(170);
  assert.ok(canvasState.pixels.size > 0 && canvasState.pixels.size < 484, 'partial cover paints subset of 484 cells');
  assert.equal(wipe.getAttribute('data-wipe-state'), 'outgoing', 'swap waits until full cover');

  // At 340ms with unready incoming plate: hold opaque 484-cell cream cover until load completes!
  f.frames.run(340);
  assert.equal(canvasState.pixels.size, 484, 'all 484 cells covered before reveal');
  assert.equal(wipe.getAttribute('data-wipe-state'), 'outgoing', 'unloaded incoming holds full opaque cover before reveal');
  const incomingImg = wipe.querySelectorAll('.entry-wipe__plate img')[0];
  Object.defineProperty(incomingImg, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(incomingImg, 'naturalWidth', { configurable: true, get: () => 1920 });
  incomingImg.dispatchEvent(new f.window.Event('load'));
  await settle();
  f.frames.run(400);
  assert.equal(wipe.getAttribute('data-wipe-state'), 'incoming', 'onSwap commits incoming plate synchronously before reveal');
  const platesAtSwap = [...wipe.querySelectorAll('.entry-wipe__plate')];
  assert.equal(platesAtSwap.length, 1, 'outgoing plate is removed on swap');
  assert.notEqual(platesAtSwap[0].style.visibility, 'hidden', 'incoming plate is visible before reveal clears a cell');
  assert.match(platesAtSwap[0].querySelector('img').getAttribute('src'), /clannad-road\.jpg/);

  f.frames.run(570);
  assert.equal(canvasState.pixels.size, 242, 'half of the cells reveal cleanly');

  f.frames.run(740);
  assert.equal(canvasState.pixels.size, 0, 'all cells clear at reveal completion');
  const opsAfterReveal = canvasState.ops;
  for (let i = 1; i <= 15; i++) f.frames.run(740 + i * 16);
  assert.equal(canvasState.ops, opsAfterReveal, 'wipe stops mutating canvas after reveal completion');
  assert.equal(f.frames.frames.size, 0, 'no continuous rAF runs during idle hold');
  assert.equal(timers.holds.size, 1, 'hold timer keeps wipe mounted until stage crossfade finishes');
  assert.ok(f.stage.querySelector('.entry-wipe'), '.entry-wipe remains mounted during hold');

  timers.flushHolds();
  await settle();
  assert.equal(f.stage.querySelector('.entry-wipe'), null, '.entry-wipe unmounts when hold expires');
  assert.equal(media.listenerCount('reduced-motion'), baseReducedListeners, 'wipe completion detaches wipe listener');

  // Rapid repeated scene jumps: mark incoming decoded so swap proceeds cleanly at 340ms.
  await click(f.window, next);
  f.frames.run(0);
  f.frames.run(170);
  assert.ok(canvasState.pixels.size > 0);
  await click(f.window, next);
  wipe = f.stage.querySelector('.entry-wipe');
  assert.ok(wipe && wipe.getAttribute('data-wipe-state') === 'outgoing');
  const thirdIncoming = wipe.querySelectorAll('.entry-wipe__plate img')[0];
  Object.defineProperty(thirdIncoming, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(thirdIncoming, 'naturalWidth', { configurable: true, get: () => 1920 });
  thirdIncoming.dispatchEvent(new f.window.Event('load'));
  await settle();
  f.frames.run(0);
  f.frames.run(340);
  assert.equal(wipe.querySelectorAll('.entry-wipe__plate').length, 1);
  assert.match(wipe.querySelector('.entry-wipe__plate img').getAttribute('src'), /hero-sakura\.jpg/);

  // Runtime reduced-motion toggle finishes active wipe cleanly without leaking frames/listeners.
  media.setReduced(true);
  await settle();
  assert.equal(f.stage.querySelector('.entry-wipe'), null, 'reduced motion completes and unmounts active wipe');
  assert.equal(media.listenerCount('reduced-motion'), baseReducedListeners, 'reduced-motion wipe clears wipe media listeners');

  // Restore normal motion, start wipe, and verify unmount disposes RAF/timers/canvas cleanly.
  media.setReduced(false);
  f.api.setReducedMotion(false);
  await click(f.window, next);
  f.frames.run(0);
  f.frames.run(170);
  assert.ok(canvasState.pixels.size > 0);
  f.api.unmount();
  assert.equal(canvasState.pixels.size, 0, 'unmount clears canvas pixels');
  assert.equal(f.frames.frames.size, 0, 'unmount cancels wipe animation frame');
  assert.equal(timers.holds.size, 0, 'unmount cancels pending wipe timer');
  assert.equal(media.listenerCount('reduced-motion'), 0, 'unmount cleans up all entry listeners');
});

test('SceneWipe enforces strict decode promise gate, isolates stale promises, keeps visible outgoing on jumps, and degrades safely on failure', async t => {
  const f = fixture(t);
  const canvasState = wipeCanvasFixture(f.window);
  const timers = wipeTimerFixture(f.window);
  const pendingDecodes = [];
  f.window.HTMLImageElement.prototype.decode = function decodeMock() {
    return new Promise((resolve, reject) => {
      pendingDecodes.push({ img: this, resolve, reject });
    });
  };
  f.api.mount(f.stage, mountOptions());

  // Mark initial scene 0 loaded so CinematicScene tracks displayed = 0 as visible scene.
  const firstStageImg = f.stage.querySelectorAll('.entry-bg__img')[0];
  Object.defineProperty(firstStageImg, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(firstStageImg, 'naturalWidth', { configurable: true, get: () => 1920 });
  firstStageImg.dispatchEvent(new f.window.Event('load'));
  await settle();

  const next = f.stage.querySelector('[aria-label="下一张场景"]');
  await click(f.window, next);
  let wipe = f.stage.querySelector('.entry-wipe');
  const firstIncoming = wipe.querySelectorAll('.entry-wipe__plate img')[0];
  Object.defineProperty(firstIncoming, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(firstIncoming, 'naturalWidth', { configurable: true, get: () => 1920 });
  firstIncoming.dispatchEvent(new f.window.Event('load'));
  await settle();
  assert.equal(pendingDecodes.length, 1, 'onLoad initiates async decode() promise');

  // Pending decode must hold full cover even though complete=true and naturalWidth=1920!
  f.frames.run(0);
  f.frames.run(340);
  assert.equal(canvasState.pixels.size, 484, 'full cover painted at 340ms');
  assert.equal(wipe.getAttribute('data-wipe-state'), 'outgoing', 'complete/naturalWidth without resolved decode must NOT bypass gate');

  // Resolve decode() for scene 1 -> next frame commits incoming before reveal.
  pendingDecodes[0].resolve();
  await settle();
  f.frames.run(400);
  assert.equal(wipe.getAttribute('data-wipe-state'), 'incoming', 'resolved decode allows synchronous swap');

  // Start jump to scene 2 while still active, then jump immediately to scene 3 before scene 2 swaps.
  await click(f.window, next); // logical 1 -> 2 (visible still 1)
  wipe = f.stage.querySelector('.entry-wipe');
  const secondIncoming = wipe.querySelectorAll('.entry-wipe__plate img')[0];
  Object.defineProperty(secondIncoming, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(secondIncoming, 'naturalWidth', { configurable: true, get: () => 1920 });
  secondIncoming.dispatchEvent(new f.window.Event('load'));
  await settle();
  assert.equal(pendingDecodes.length, 2);

  await click(f.window, next); // logical 2 -> 3, but outgoing must remain visible scene 1 (clannad-road)!
  wipe = f.stage.querySelector('.entry-wipe');
  const outgoingSrc = wipe.querySelectorAll('.entry-wipe__plate img')[1].getAttribute('src');
  assert.match(outgoingSrc, /clannad-road\.jpg/, 'continuous jump uses actually visible scene instead of undecoded scene 2');

  // Stale rejection from scene 2's decode promise must NOT fail scene 3!
  pendingDecodes[1].reject(new Error('stale decode abort'));
  await settle();
  f.frames.run(0);
  f.frames.run(340);
  assert.equal(wipe.getAttribute('data-wipe-state'), 'outgoing', 'stale decode rejection does not contaminate new generation');

  // Now fail incoming double onError (mobile <source> then desktop <img>) -> safe fallback keeps outgoing intact!
  const thirdIncoming = wipe.querySelectorAll('.entry-wipe__plate img')[0];
  thirdIncoming.dispatchEvent(new f.window.Event('error'));
  await settle();
  thirdIncoming.dispatchEvent(new f.window.Event('error'));
  await settle();
  f.frames.run(380);
  assert.equal(wipe.getAttribute('data-wipe-state'), 'fallback', 'failed incoming transitions to safe fallback state');
  const plates = wipe.querySelectorAll('.entry-wipe__plate img');
  assert.equal(plates.length, 1, 'only intact outgoing plate remains during fallback reveal');
  assert.match(plates[0].getAttribute('src'), /clannad-road\.jpg/);

  f.frames.run(720);
  assert.equal(canvasState.pixels.size, 0);
  timers.flushHolds();
  await settle();
  assert.equal(f.stage.querySelector('.entry-wipe'), null);
});

test('entry bundle uses grid canvas wipe CSS and drops PixelTransition runtime styles', () => {
  assert.match(bundleCss, /\.metube-entry\s+\.entry-wipe__canvas\{[^}]*image-rendering:\s*pixelated/);
  assert.doesNotMatch(bundleCss, /pixelated-image-card/);
  assert.doesNotMatch(bundleSource, /pixelated-image-card/);
});