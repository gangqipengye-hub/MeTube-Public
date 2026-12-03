// Offline tests for Holo Card, Target Cursor and the Lanyard loader.
// No browser, service, WebGL or network access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [holoSource, targetSource, lanyardSource, holoCss, targetCss, lanyardCss] = await Promise.all([
  read('js/holo-card.js'),
  read('js/target-cursor.js'),
  read('js/lanyard-loader.js'),
  read('css/holo-card.css'),
  read('css/target-cursor.css'),
  read('css/profile-lanyard.css')
]);
const settle = () => new Promise(resolve => setImmediate(resolve));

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

function mediaFixture(window, { fine = true, reduced = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : fine,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => entry.listeners.delete(listener);
    entries.push(entry);
    return entry;
  };
  const toggle = (kind, value) => {
    const entry = entries.find(item => kind === 'reduced'
      ? item.query.includes('reduced-motion')
      : item.query.includes('pointer: fine'));
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggle };
}

function pointer(window, target, type, init = {}) {
  const event = new window.PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerType: 'mouse',
    ...init
  });
  target.dispatchEvent(event);
  return event;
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

function holoFixture({ fine = true, reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const frames = new Map();
  let frameId = 0;
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  window.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  window.document.body.innerHTML = `
    <main id="main" data-holo>
      <article class="video-card"><a class="cover" href="#watch/1"><img alt=""></a></article>
      <article class="video-card compact-card"><a class="cover" href="#watch/2"><img alt=""></a></article>
      <button class="artwork-card"><span class="artwork-thumb"><img alt=""></span></button>
      <div class="depth-carousel__card" aria-hidden="false"><div class="depth-carousel__tint"></div></div>
      <div class="depth-carousel__card" aria-hidden="true"><div class="depth-carousel__tint"></div></div>
    </main>`;
  const document = window.document;
  const main = document.getElementById('main');
  const cover = main.querySelector('.video-card:not(.compact-card) > .cover');
  const compact = main.querySelector('.compact-card > .cover');
  const artwork = main.querySelector('.artwork-thumb');
  const activeCard = main.querySelector('.depth-carousel__card[aria-hidden="false"]');
  setBox(cover, box(100, 200, 400, 225));
  setBox(compact, box(100, 500, 160, 90));
  setBox(artwork, box(100, 700, 300, 300));
  setBox(activeCard, box(500, 200, 480, 270));
  window.eval(holoSource);
  const runFrames = () => {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(now);
  };
  return {
    window, document, main, cover, compact, artwork, activeCard, media, frames, runFrames,
    api: window.meTubeHolo,
    advance(value) { now = value; },
    unmount: () => window.meTubeHolo.unmount(main)
  };
}

test('Holo Card decorates once, follows the pointer with foil/tilt, and never tilts the carousel stage', async () => {
  const f = holoFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.cover.querySelectorAll('.holo-foil').length, 1);
    assert.equal(f.artwork.querySelectorAll('.holo-foil').length, 1);
    assert.equal(f.compact.querySelectorAll('.holo-foil').length, 0, 'compact cards stay untouched');
    assert.equal(f.activeCard.querySelectorAll('.holo-foil').length, 0, 'carousel reuses its existing tint layer');

    pointer(f.window, f.cover, 'pointermove', { clientX: 200, clientY: 300 });
    assert.ok(f.cover.classList.contains('is-holo-active'));
    f.runFrames();
    assert.equal(f.cover.style.getPropertyValue('--holo-x'), '25.0%');
    assert.equal(f.cover.style.getPropertyValue('--holo-y'), '44.4%');
    assert.equal(f.cover.style.getPropertyValue('--holo-angle'), '123.3deg');
    assert.equal(f.cover.style.getPropertyValue('--holo-shine'), '0.375');
    assert.equal(f.cover.style.getPropertyValue('--tilt-rx'), '0.39deg');
    assert.equal(f.cover.style.getPropertyValue('--tilt-ry'), '-2.00deg');
    assert.equal(f.cover.style.getPropertyValue('--glare-x'), '25.0%');
    assert.equal(f.cover.style.getPropertyValue('--glare-y'), '44.4%');

    pointer(f.window, f.cover, 'pointerout', { relatedTarget: f.main });
    assert.equal(f.cover.classList.contains('is-holo-active'), false);
    assert.equal(f.cover.style.getPropertyValue('--holo-x'), '');
    assert.equal(f.cover.style.getPropertyValue('--tilt-rx'), '');

    pointer(f.window, f.activeCard, 'pointermove', { clientX: 600, clientY: 300 });
    f.runFrames();
    assert.ok(f.activeCard.classList.contains('is-holo-active'));
    assert.equal(f.activeCard.style.getPropertyValue('--holo-x'), '20.8%');
    assert.equal(f.activeCard.style.getPropertyValue('--tilt-rx'), '', 'the outer carousel keeps its own 3D transform');
    assert.equal(f.activeCard.style.getPropertyValue('--tilt-ry'), '');

    pointer(f.window, f.activeCard, 'pointermove', { pointerType: 'touch', clientX: 620, clientY: 310 });
    assert.equal(f.activeCard.classList.contains('is-holo-active'), false);

    pointer(f.window, f.cover, 'pointermove', { clientX: 200, clientY: 300 });
    f.window.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(f.cover.classList.contains('is-holo-active'), false);
    assert.equal(f.cover.style.getPropertyValue('--holo-x'), '');

    f.media.toggle('reduced', true);
    pointer(f.window, f.cover, 'pointermove', { clientX: 200, clientY: 300 });
    assert.equal(f.cover.classList.contains('is-holo-active'), false, 'reduced motion disables the dynamic layer');
    f.media.toggle('reduced', false);
    f.media.toggle('fine', false);
    pointer(f.window, f.cover, 'pointermove', { clientX: 200, clientY: 300 });
    assert.equal(f.cover.classList.contains('is-holo-active'), false, 'coarse pointers never start the effect');
    f.media.toggle('fine', true);

    const late = f.document.createElement('article');
    late.className = 'video-card';
    late.innerHTML = '<a class="cover" href="#watch/3"><img alt=""></a>';
    f.main.append(late);
    await settle();
    assert.equal(late.querySelectorAll('.holo-foil').length, 1, 'route HTML mutations are decorated');

    f.unmount();
    const after = f.document.createElement('article');
    after.className = 'video-card';
    after.innerHTML = '<a class="cover" href="#watch/4"><img alt=""></a>';
    f.main.append(after);
    await settle();
    assert.equal(after.querySelectorAll('.holo-foil').length, 0, 'unmount disconnects the observer');
    pointer(f.window, f.cover, 'pointermove', { clientX: 200, clientY: 300 });
    assert.equal(f.cover.classList.contains('is-holo-active'), false, 'unmount removes pointer listeners');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Holo Card keeps an existing foil and only decorates supported real surfaces', async () => {
  const f = holoFixture();
  try {
    f.cover.insertAdjacentHTML('beforeend', '<span class="holo-foil" aria-hidden="true"></span>');
    f.api.mount(f.main);
    assert.equal(f.cover.querySelectorAll('.holo-foil').length, 1);
    assert.equal(f.cover.querySelector('.holo-foil').getAttribute('aria-hidden'), 'true');
    assert.equal(f.main.querySelectorAll('.compact-card .holo-foil').length, 0);
    f.unmount();
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Holo Card leaves Chroma grid artwork to the spotlight layer', async () => {
  const window = makeWindow();
  mediaFixture(window);
  const document = window.document;
  document.body.innerHTML = `
    <main id="main" data-holo>
      <article class="video-card"><a class="cover" href="#watch/1"><img alt=""></a></article>
      <div data-chroma><button class="artwork-card"><span class="artwork-thumb"><img alt=""></span></button></div>
    </main>`;
  const main = document.getElementById('main');
  const cover = main.querySelector('.cover');
  const artwork = main.querySelector('.artwork-thumb');
  window.eval(holoSource);
  try {
    window.meTubeHolo.mount(main);
    assert.equal(cover.querySelectorAll('.holo-foil').length, 1);
    assert.equal(artwork.querySelectorAll('.holo-foil').length, 0, 'the grid owns its colour layer');
    pointer(window, artwork, 'pointermove', { clientX: 20, clientY: 20 });
    assert.equal(artwork.classList.contains('is-holo-active'), false);
    assert.equal(artwork.style.getPropertyValue('--holo-x'), '');
    window.meTubeHolo.unmount(main);
  } finally {
    await window.happyDOM.close();
  }
});

test('Holo Card CSS scopes the foil, overrides the carousel tint opacity and degrades statically', () => {
  assert.match(holoCss, /\[data-holo\] \.video-card:not\(\.compact-card\) > \.cover/);
  assert.match(holoCss, /\.holo-foil\s*\{[\s\S]*?pointer-events:\s*none/);
  assert.match(holoCss, /opacity:\s*0\.52 !important/);
  assert.match(holoCss, /is-holo-active \.depth-carousel__tint::after[\s\S]*?opacity:\s*0\.55/);
  assert.doesNotMatch(holoCss, /\.depth-carousel__stage[^{]*\{[^}]*transform/, 'the React outer stage is never restyled');
  assert.match(holoCss, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(holoCss, /@media \(prefers-reduced-motion: reduce\)/);
});

function targetFixture({ fine = true, reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const document = window.document;
  document.body.innerHTML = `
    <div id="shell">
      <aside class="sidebar"><nav aria-label="主导航"><a id="nav" href="#home">首页</a></nav></aside>
      <button id="upload-button" class="button primary">上传视频</button>
      <main id="main">
        <a class="cover" id="cover" href="#watch/1"><img alt=""></a>
        <button class="button" id="action">操作</button>
        <input id="field" aria-label="text">
        <div class="player-wrap"><button class="button" id="player-action">播放器</button></div>
        <div class="depth-carousel__card" id="card" aria-hidden="false"></div>
      </main>
    </div>
    <dialog id="dialog"><button class="button" id="dialog-action">确定</button></dialog>`;
  const byId = id => document.getElementById(id);
  const nav = byId('nav');
  const upload = byId('upload-button');
  const cover = byId('cover');
  const action = byId('action');
  const field = byId('field');
  const playerAction = byId('player-action');
  const card = byId('card');
  const dialog = byId('dialog');
  setBox(nav, box(0, 60, 160, 40));
  setBox(upload, box(10, 10, 120, 32));
  setBox(cover, box(20, 200, 400, 225));
  setBox(action, box(30, 450, 90, 36));
  setBox(field, box(30, 500, 200, 32));
  setBox(playerAction, box(30, 550, 90, 36));
  setBox(card, box(500, 200, 480, 270));
  let under = null;
  document.elementFromPoint = () => under;
  window.eval(targetSource);
  const root = document.querySelector('.target-cursor');
  const frame = root.querySelector('.target-cursor__frame');
  return {
    window, document, media, nav, upload, cover, action, field, playerAction, card, dialog, root, frame,
    api: window.meTubeTargetCursor,
    setUnder(element) { under = element; },
    setBox,
    box
  };
}

test('Target Cursor locks real shell targets, excludes native/player/dialog contexts and keeps the system cursor', async () => {
  const f = targetFixture();
  try {
    assert.ok(f.root);
    assert.equal(f.root.getAttribute('aria-hidden'), 'true');
    assert.equal(f.frame.querySelectorAll('.target-cursor__corner').length, 4);
    assert.equal(f.root.contains(f.document.body), false);

    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.ok(f.frame.classList.contains('is-visible'));
    assert.ok(f.document.body.classList.contains('is-target-locked'));
    assert.equal(f.frame.dataset.target, 'button');
    assert.equal(f.frame.style.width, '128px');
    assert.equal(f.frame.style.height, '40px');
    assert.equal(f.frame.style.transform, 'translate3d(6px, 6px, 0)');

    pointer(f.window, f.nav, 'pointerover', { clientX: 20, clientY: 70 });
    assert.equal(f.frame.dataset.target, 'a');
    assert.equal(f.frame.style.width, '168px');

    pointer(f.window, f.cover, 'pointerover', { clientX: 100, clientY: 250 });
    assert.ok(f.frame.classList.contains('is-visible'));
    pointer(f.window, f.cover, 'pointerdown', { button: 0, buttons: 1 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'pressing a cover releases the decoration');

    pointer(f.window, f.card, 'pointerover', { clientX: 600, clientY: 300 });
    assert.equal(f.frame.dataset.target, 'div');
    pointer(f.window, f.card, 'pointerdown', { button: 0, buttons: 1 });
    assert.equal(f.frame.classList.contains('is-visible'), false);

    f.dialog.setAttribute('open', '');
    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'no brackets remain above an open dialog');
    f.dialog.removeAttribute('open');

    pointer(f.window, f.field, 'pointerover', { clientX: 40, clientY: 510 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'text fields keep their native caret');
    pointer(f.window, f.playerAction, 'pointerover', { clientX: 40, clientY: 560 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'the native player owns its controls');

    pointer(f.window, f.action, 'pointerover', { clientX: 40, clientY: 460 });
    assert.ok(f.frame.classList.contains('is-visible'));
    f.action.setAttribute('aria-hidden', 'true');
    pointer(f.window, f.action, 'pointerover', { clientX: 40, clientY: 460 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'hidden targets never get brackets');
    f.action.removeAttribute('aria-hidden');
    f.action.disabled = true;
    pointer(f.window, f.action, 'pointerover', { clientX: 40, clientY: 460 });
    assert.equal(f.frame.classList.contains('is-visible'), false);
    f.action.disabled = false;

    pointer(f.window, f.action, 'pointerover', { clientX: 40, clientY: 460 });
    f.setUnder(f.action);
    f.setBox(f.action, f.box(30, 400, 100, 36));
    f.window.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(f.frame.style.width, '108px');
    assert.equal(f.frame.style.transform, 'translate3d(26px, 396px, 0)');
    f.setBox(f.action, f.box(30, 400, 0, 0));
    f.window.dispatchEvent(new f.window.Event('resize'));
    assert.equal(f.frame.classList.contains('is-visible'), false, 'zero-sized targets clear stale brackets');
    f.setBox(f.action, f.box(30, 450, 90, 36));

    pointer(f.window, f.cover, 'pointerover', { clientX: 100, clientY: 250 });
    f.cover.remove();
    await settle();
    assert.equal(f.frame.classList.contains('is-visible'), false, 'route replacement clears a removed target');

    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    assert.equal(f.frame.classList.contains('is-visible'), false);

    f.media.toggle('fine', false);
    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'coarse pointers keep their native touch behaviour');
    f.media.toggle('fine', true);
    f.media.toggle('reduced', true);
    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.equal(f.frame.classList.contains('is-visible'), false);
    f.media.toggle('reduced', false);

    pointer(f.window, f.upload, 'pointerover', { pointerType: 'touch', clientX: 20, clientY: 20 });
    assert.equal(f.frame.classList.contains('is-visible'), false, 'touch motion never activates the lock');

    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.ok(f.frame.classList.contains('is-visible'));
    f.api.destroy();
    assert.equal(f.document.querySelector('.target-cursor'), null);
    pointer(f.window, f.upload, 'pointerover', { clientX: 20, clientY: 20 });
    assert.equal(f.document.querySelector('.target-cursor'), null, 'destroy removes listeners as well as the overlay');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Target Cursor uses no per-target animation loop and its CSS never hides the native cursor', () => {
  assert.doesNotMatch(targetSource, /requestAnimationFrame/);
  assert.match(targetSource, /matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)/);
  assert.match(targetCss, /\.target-cursor\s*\{[\s\S]*?pointer-events:\s*none/);
  assert.match(targetCss, /z-index:\s*10080/);
  assert.doesNotMatch(targetCss, /cursor:\s*none/);
  assert.match(targetCss, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(targetCss, /@media \(prefers-reduced-motion: reduce\)/);
});

function lanyardFixture({ width = 1440, reduced = false, hardware = 8, saveData = false, webgl = true } = {}) {
  const window = makeWindow();
  const document = window.document;
  const media = mediaFixture(window, { reduced });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width, writable: true });
  Object.defineProperty(window.navigator, 'hardwareConcurrency', { configurable: true, value: hardware });
  Object.defineProperty(window.navigator, 'connection', { configurable: true, value: { saveData } });
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value() {
      if (!webgl) return null;
      return { getExtension: () => ({ loseContext() {} }) };
    }
  });
  // Happy DOM eagerly reports a fetch error for connected scripts. Keep the
  // generated bundle detached so each test controls load/error explicitly.
  const scripts = [];
  const detached = document.createDocumentFragment();
  const append = document.head.append.bind(document.head);
  document.head.append = (...nodes) => {
    for (const node of nodes) {
      if (node.tagName === 'SCRIPT' && node.dataset.lanyardBundle) {
        scripts.push(node);
        detached.append(node);
      } else {
        append(node);
      }
    }
  };
  document.body.innerHTML = `
    <main id="main">
      <section id="profile-lanyard">
        <div class="profile-lanyard-stage" id="profile-lanyard-stage">
          <div class="lanyard-static" data-lanyard-static>
            <div class="lanyard-static__inner"><div class="lanyard-static__face"></div></div>
          </div>
          <div class="lanyard-webgl" id="profile-lanyard-webgl" hidden></div>
          <button type="button" class="button compact lanyard-flip" data-lanyard-flip aria-pressed="false">翻到背面</button>
        </div>
        <p id="profile-lanyard-status" role="status">初始状态</p>
      </section>
    </main>`;
  window.eval(lanyardSource);
  const main = document.getElementById('main');
  const stage = document.getElementById('profile-lanyard-stage');
  const host = document.getElementById('profile-lanyard-webgl');
  return {
    window, document, main, stage, host, media,
    card: stage.querySelector('[data-lanyard-static]'),
    flip: stage.querySelector('[data-lanyard-flip]'),
    status: document.getElementById('profile-lanyard-status'),
    scripts: () => scripts,
    api: window.meTubeLanyard
  };
}

const lanyardPayload = {
  id: 1, username: 'admin', role: 'ADMIN', created: '2026-09-22', initial: 'A',
  stats: { uploads: 2, favorites: 2, history: 2, playlists: 0 }
};

test('Lanyard loads one official bundle lazily, passes real profile data and cleans up on route leave', async () => {
  const f = lanyardFixture();
  const calls = { mount: 0, unmount: 0, payload: null, hosts: [] };
  try {
    f.api.mount(f.main, lanyardPayload);
    assert.equal(f.scripts().length, 1);
    const bundle = await readFile(new URL('js/profile-lanyard.js', base));
    const hash = createHash('sha256').update(bundle).digest('hex').slice(0,12);
    assert.equal(new URL(f.scripts()[0].src).pathname, '/yingku/static/js/profile-lanyard.js');
    assert.equal(new URL(f.scripts()[0].src).searchParams.get('v'), 'lanyard4-b'+hash);
    assert.ok(f.stage.classList.contains('is-lanyard-loading'));
    assert.equal(f.status.textContent, '正在加载账号卡…');
    assert.equal(f.host.hidden, true);

    f.window.meTubeProfileLanyard = {
      mount(host, payload, options) {
        calls.mount += 1;
        calls.payload = payload;
        calls.hosts.push(host);
        assert.equal(typeof options.onFallback, 'function');
        host.innerHTML = '<canvas class="lanyard-canvas"></canvas>';
        return Promise.resolve(true);
      },
      unmount(host) {
        calls.unmount += 1;
        host.innerHTML = '';
      }
    };
    f.scripts()[0].dispatchEvent(new f.window.Event('load'));
    await settle();

    assert.equal(calls.mount, 1);
    assert.deepEqual(calls.payload, lanyardPayload);
    assert.ok(f.stage.classList.contains('is-webgl-ready'));
    assert.equal(f.stage.classList.contains('is-lanyard-loading'), false);
    assert.equal(f.host.hidden, false);
    assert.equal(f.host.querySelectorAll('.lanyard-canvas').length, 1);
    assert.equal(f.card.getAttribute('aria-hidden'), 'true');
    assert.equal(f.flip.hidden, true);
    assert.match(f.status.textContent, /可以拖动/);

    f.api.mount(f.main, lanyardPayload);
    await settle();
    assert.equal(calls.unmount, 1, 'a repeated mount releases the previous scene');
    assert.equal(calls.mount, 2);
    assert.equal(f.scripts().length, 1, 'the bundle itself is requested once');

    f.api.unmount(f.main);
    assert.equal(calls.unmount, 2);
    assert.equal(f.host.hidden, true);
    assert.equal(f.host.innerHTML, '');
    assert.equal(f.stage.classList.contains('is-webgl-ready'), false);
    assert.equal(f.stage.classList.contains('is-lanyard-loading'), false);
    assert.equal(f.card.hasAttribute('aria-hidden'), false);
    assert.equal(f.flip.hidden, false);
    f.flip.click();
    assert.equal(f.card.classList.contains('is-flipped'), false, 'unmount aborts the static fallback controller');

    f.api.mount(f.main, lanyardPayload);
    await settle();
    assert.equal(f.scripts().length, 1, 're-entering the profile reuses the loaded bundle');
    assert.equal(calls.mount, 3);
    f.api.unmount(f.main);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Lanyard intro releases from a shallow tilt that stays inside the 430px canvas', async () => {
  const bundle = await read('js/profile-lanyard.js');
  assert.match(bundle, /introTilt:/, 'the QA hook exposes the intro tilt for acceptance checks');
  const fractions = [...bundle.matchAll(/Math\.PI\/(\d+)/g)].map(match => Number(match[1]));
  assert.equal(fractions.filter(n => n === 9).length, 1, 'the intro releases at π/9 (20°), not π/5');
  assert.equal(fractions.includes(5), false, 'a 36° release swings the card past the canvas edge');
});

test('Lanyard falls back for reduced motion, narrow screens, save-data, low performance and missing WebGL', async t => {
  const cases = [
    ['reduced motion', { reduced: true }, /减少动效/],
    ['narrow screen', { width: 390 }, /窄屏/],
    ['save data', { saveData: true }, /省流量/],
    ['low performance', { hardware: 2 }, /低性能/],
    ['no WebGL', { webgl: false }, /WebGL/]
  ];
  for (const [label, options, text] of cases) {
    await t.test(label, async () => {
      const f = lanyardFixture(options);
      try {
        f.api.mount(f.main, lanyardPayload);
        assert.equal(f.scripts().length, 0, 'incapable devices never download the 3D bundle');
        assert.match(f.status.textContent, text);
        assert.equal(f.host.hidden, true);
        assert.equal(f.flip.hidden, false);
        assert.equal(f.card.hasAttribute('aria-hidden'), false);
      } finally {
        await f.window.happyDOM.close();
      }
    });
  }
});

test('Lanyard static card flips with real data controls and stays inert after unmount', async () => {
  const f = lanyardFixture({ width: 390 });
  try {
    f.api.mount(f.main, lanyardPayload);
    assert.equal(f.flip.getAttribute('aria-pressed'), 'false');
    assert.equal(f.flip.textContent, '翻到背面');
    f.flip.click();
    assert.ok(f.card.classList.contains('is-flipped'));
    assert.equal(f.flip.getAttribute('aria-pressed'), 'true');
    assert.equal(f.flip.textContent, '翻回正面');
    f.flip.click();
    assert.equal(f.card.classList.contains('is-flipped'), false);
    assert.equal(f.flip.getAttribute('aria-pressed'), 'false');
    f.flip.click();
    assert.ok(f.card.classList.contains('is-flipped'));
    f.api.unmount(f.main);
    f.flip.click();
    assert.ok(f.card.classList.contains('is-flipped'), 'the unmounted card ignores stale controls');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Lanyard module failures fall back exactly once and can retry a failed bundle request', async () => {
  const f = lanyardFixture();
  const calls = { mount: 0, unmount: 0 };
  try {
    f.window.meTubeProfileLanyard = {
      mount(host) {
        calls.mount += 1;
        host.innerHTML = '<canvas></canvas>';
        return Promise.resolve(false);
      },
      unmount() { calls.unmount += 1; }
    };
    f.api.mount(f.main, lanyardPayload);
    f.scripts()[0].dispatchEvent(new f.window.Event('load'));
    await settle();
    assert.equal(calls.mount, 1);
    assert.equal(calls.unmount, 1);
    assert.match(f.status.textContent, /静态账号卡/);
    assert.equal(f.host.hidden, true);
    assert.equal(f.stage.classList.contains('is-webgl-ready'), false);
    assert.equal(f.card.hasAttribute('aria-hidden'), false);
    f.api.unmount(f.main);
    assert.equal(calls.unmount, 1, 'fallback releases the 3D module only once');

    const missing = lanyardFixture();
    try {
      missing.api.mount(missing.main, lanyardPayload);
      missing.scripts()[0].dispatchEvent(new missing.window.Event('error'));
      await settle();
      assert.match(missing.status.textContent, /资源没能加载/);
      assert.equal(missing.host.hidden, true);
      missing.api.mount(missing.main, lanyardPayload);
      assert.equal(missing.scripts().length, 2, 'a failed request can be retried');
      missing.window.meTubeProfileLanyard = { mount: () => Promise.resolve(true), unmount() {} };
      missing.scripts()[1].dispatchEvent(new missing.window.Event('load'));
      await settle();
      assert.ok(missing.stage.classList.contains('is-webgl-ready'));
      missing.api.unmount(missing.main);
    } finally {
      await missing.window.happyDOM.close();
    }
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Lanyard reduced-motion changes release a live scene without leaving WebGL state behind', async () => {
  const f = lanyardFixture();
  const calls = { mount: 0, unmount: 0 };
  try {
    f.window.meTubeProfileLanyard = {
      mount(host) {
        calls.mount += 1;
        host.innerHTML = '<canvas class="lanyard-canvas"></canvas>';
        return Promise.resolve(true);
      },
      unmount(host) {
        calls.unmount += 1;
        host.innerHTML = '';
      }
    };
    f.api.mount(f.main, lanyardPayload);
    f.scripts()[0].dispatchEvent(new f.window.Event('load'));
    await settle();
    assert.ok(f.stage.classList.contains('is-webgl-ready'));
    f.media.toggle('reduced', true);
    assert.equal(calls.unmount, 1);
    assert.equal(f.host.querySelectorAll('canvas').length, 0);
    assert.equal(f.host.hidden, true);
    assert.equal(f.stage.classList.contains('is-webgl-ready'), false);
    assert.equal(f.card.hasAttribute('aria-hidden'), false);
    assert.equal(f.flip.hidden, false);
    assert.match(f.status.textContent, /减少动效/);
    f.api.unmount(f.main);
    assert.equal(calls.unmount, 1, 'route cleanup after a fallback is a no-op');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Lanyard CSS keeps a readable static card and hides it only for a ready WebGL scene', () => {
  assert.match(lanyardCss, /\.lanyard-static\s*\{[\s\S]*?aspect-ratio:\s*16 \/ 22\.5/);
  assert.match(lanyardCss, /\.is-webgl-ready \.lanyard-static,[\s\S]*?visibility:\s*hidden/);
  assert.match(lanyardCss, /\.lanyard-webgl\[hidden\]\s*\{[\s\S]*?display:\s*none/);
  assert.match(lanyardCss, /@media \(max-width: 900px\)/);
  assert.match(lanyardCss, /@media \(prefers-reduced-motion: reduce\)/);
});
