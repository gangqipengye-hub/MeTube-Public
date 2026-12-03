// Offline tests for the Orb, Click Spark, Animated List, Spotlight Card and
// Magic Bento surfaces. No browser, network, canvas implementation or real
// timers are required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [
  orbSource, sparkSource, listSource, spotlightSource, bentoSource,
  orbCss, sparkCss, listCss, spotlightCss, bentoCss, appSource, indexHtml
] = await Promise.all([
  read('js/orb.js'), read('js/click-spark.js'), read('js/animated-list.js'),
  read('js/spotlight-card.js'), read('js/magic-bento.js'),
  read('css/orb.css'), read('css/click-spark.css'), read('css/animated-list.css'),
  read('css/spotlight-card.css'), read('css/magic-bento.css'),
  read('js/app.js'), read('index.html')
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
    },
    get size() { return frames.size; }
  };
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

function canvasContext() {
  const calls = [];
  const record = name => (...args) => { calls.push([name, ...args]); };
  const gradient = () => ({ addColorStop: record('addColorStop') });
  return {
    calls,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    clearRect: record('clearRect'),
    setTransform: record('setTransform'),
    fillRect: record('fillRect'),
    beginPath: record('beginPath'),
    arc: record('arc'),
    ellipse: record('ellipse'),
    fill: record('fill'),
    stroke: record('stroke'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    createLinearGradient: (...args) => { record('createLinearGradient')(...args); return gradient(); },
    createRadialGradient: (...args) => { record('createRadialGradient')(...args); return gradient(); }
  };
}

function installCanvas(window, context) {
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => context
  });
}

function pointer(window, target, type, init = {}) {
  target.dispatchEvent(new window.PointerEvent(type, {
    bubbles: type !== 'pointerenter' && type !== 'pointerleave',
    cancelable: true,
    pointerType: 'mouse',
    ...init
  }));
}

function orbFixture({ reduced = false, visible = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  const frames = frameFixture(window);
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  const context = canvasContext();
  installCanvas(window, context);
  window.document.body.innerHTML = `
    <section class="auth-page" id="auth-page" ${visible ? '' : 'hidden'}>
      <div class="auth-intro"><h1>每一份喜欢，都有专属的位置。</h1></div>
      <div class="auth-form-wrap"><form id="auth-form"><h2>欢迎回来</h2></form></div>
    </section>`;
  const page = window.document.getElementById('auth-page');
  const wrap = window.document.querySelector('.auth-form-wrap');
  setBox(wrap, box(0, 0, 800, 900));
  window.eval(orbSource);
  window.meTubeOrb.autoMount();
  return {
    window, page, wrap, context, frames, media, api: window.meTubeOrb,
    setNow(value) { now = value; }
  };
}

function sparkFixture({ reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  const frames = frameFixture(window);
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
  const context = canvasContext();
  installCanvas(window, context);
  window.document.body.innerHTML = `
    <main>
      <button id="play">播放</button>
      <a id="home" href="#home">首页</a>
      <div id="plain">普通文本</div>
      <button id="off" disabled>禁用</button>
      <dialog id="modal"><button id="modal-button">关闭</button></dialog>
    </main>`;
  window.eval(sparkSource);
  window.meTubeClickSpark.mount();
  return {
    window, document: window.document, context, frames, media, api: window.meTubeClickSpark,
    setNow(value) { now = value; }
  };
}

function listFixture() {
  const window = makeWindow();
  mediaFixture(window);
  const frames = frameFixture(window);
  window.document.body.innerHTML = `
    <section id="panel" data-animated-list hidden>
      <div class="notification-item" data-animated-item><span class="notification-avatar">✓</span><div><strong>暂无新通知</strong></div></div>
    </section>
    <div id="picker" data-animated-list role="list">
      <button id="one" data-animated-item role="listitem">周末重温</button>
      <button id="two" data-animated-item role="listitem">学习清单</button>
      <button id="three" data-animated-item role="listitem">父亲的老电影</button>
    </div>`;
  window.eval(listSource);
  window.meTubeAnimatedList.mountAll();
  frames.run(0);
  return {
    window,
    document: window.document,
    frames,
    api: window.meTubeAnimatedList,
    panel: window.document.getElementById('panel'),
    picker: window.document.getElementById('picker')
  };
}

function spotlightFixture() {
  const window = makeWindow();
  mediaFixture(window);
  window.document.body.innerHTML = `
    <main id="main">
      <section class="profile-hero">
        <div class="profile-stats" data-spotlight>
          <a href="#uploads"><strong>2</strong><span>上传</span></a>
          <a href="#favorites"><strong>5</strong><span>收藏</span></a>
          <a href="#history"><strong>8</strong><span>看过</span></a>
          <a href="#playlists"><strong>3</strong><span>播放列表</span></a>
        </div>
      </section>
    </main>`;
  window.eval(spotlightSource);
  const main = window.document.getElementById('main');
  return { window, document: window.document, main, api: window.meTubeSpotlight };
}

function bentoFixture({ reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  window.document.body.innerHTML = `
    <main id="main">
      <div class="stats bento" data-magic-bento>
        <div class="stat stat-plays"><span class="stat-label">累计播放</span><strong>42</strong><span class="stat-icon">▷</span></div>
        <div class="stat stat-bytes"><span class="stat-label">存储空间</span><strong>1.2 GB</strong><div class="slosh"><i></i></div><small>DISK RAM // 14</small></div>
        <div class="stat stat-users"><span class="stat-label">注册用户</span><strong>2</strong><span class="stat-icon">♙</span></div>
        <div class="stat stat-videos"><span class="stat-label">视频总数</span><strong>9</strong><span class="stat-icon">▦</span></div>
        <div class="stat stat-categories"><span class="stat-label">视频分类</span><strong>4</strong><span class="stat-icon">▤</span></div>
      </div>
    </main>`;
  window.eval(bentoSource);
  const main = window.document.getElementById('main');
  return {
    window, document: window.document, main, media, api: window.meTubeMagicBento,
    setNow(value) { now = value; }
  };
}

test('Orb draws behind the login form, pauses while the auth page is hidden and respects reduced motion', () => {
  const f = orbFixture();
  const canvas = f.wrap.querySelector('.orb-canvas');
  assert.ok(canvas, 'Orb mounts into the form column');
  assert.ok(f.wrap.classList.contains('has-orb'));
  assert.equal(f.wrap.querySelectorAll('.orb-canvas').length, 1);
  assert.equal(f.window.document.querySelector('.auth-intro .orb-canvas'), null, 'the intro Ember canvas is not replaced');
  assert.equal(f.frames.size, 1, 'one loop starts only after the auth page is visible');
  f.frames.run(40);
  assert.ok(f.context.calls.some(call => call[0] === 'ellipse'), 'the gyroscope rings are drawn');
  assert.ok(f.context.calls.some(call => call[0] === 'createRadialGradient'));

  f.page.hidden = true;
  f.api.active.sync();
  assert.equal(f.frames.size, 0, 'hiding the auth page stops the loop');
  f.page.hidden = false;
  f.api.active.sync();
  assert.equal(f.frames.size, 1, 'showing it resumes exactly one loop');

  f.api.active.destroy();
  assert.equal(f.wrap.querySelector('.orb-canvas'), null);
  assert.equal(f.wrap.classList.contains('has-orb'), false);
  assert.equal(f.api.active, null);

  const reduced = orbFixture({ reduced: true });
  assert.equal(reduced.frames.size, 0, 'reduced motion never starts a loop');
  assert.ok(reduced.context.calls.some(call => call[0] === 'ellipse'), 'reduced motion still paints one static frame');
  reduced.api.active.destroy();

  const hidden = orbFixture({ visible: false });
  assert.equal(hidden.frames.size, 0, 'a hidden login page skips drawing');
  hidden.page.hidden = false;
  hidden.api.active.sync();
  assert.equal(hidden.frames.size, 1);
  hidden.api.active.destroy();
});

test('Click Spark bursts once per real action and skips plain, disabled, dialog and reduced-motion clicks', () => {
  const f = sparkFixture();
  assert.ok(f.document.querySelector('.click-spark-canvas'));
  assert.equal(f.api.active.canvas.width, 1280);

  f.document.getElementById('plain').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 20, clientY: 30, detail: 1
  }));
  assert.equal(f.frames.size, 0, 'plain text does not spark');

  f.document.getElementById('play').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 120, clientY: 90, detail: 1
  }));
  assert.equal(f.frames.size, 1, 'a real button starts one animation loop');
  f.frames.run(16);
  assert.ok(f.context.calls.some(call => call[0] === 'lineTo'), 'spark rays are stroked');
  f.api.active.clear();
  assert.equal(f.frames.size, 0);

  f.document.getElementById('off').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 50, clientY: 50, detail: 1
  }));
  f.document.getElementById('modal-button').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 60, clientY: 60, detail: 1
  }));
  assert.equal(f.frames.size, 0, 'disabled controls and dialog-top-layer clicks are skipped');

  f.document.getElementById('play').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, detail: 0
  }));
  assert.equal(f.frames.size, 1, 'keyboard activation sparks from the control centre');
  f.api.active.clear();

  f.api.unmount();
  assert.equal(f.document.querySelector('.click-spark-canvas'), null);
  f.document.getElementById('play').dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 120, clientY: 90, detail: 1
  }));
  assert.equal(f.frames.size, 0, 'unmount removes the document click listener');

  const reduced = sparkFixture({ reduced: true });
  reduced.document.getElementById('play').dispatchEvent(new reduced.window.MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: 120, clientY: 90, detail: 1
  }));
  assert.equal(reduced.frames.size, 0, 'reduced motion never spawns particles');
  reduced.api.unmount();
});

test('Animated List staggers real notification and playlist items, tracks the pointer and supports arrow keys', () => {
  const f = listFixture();
  const picker = f.picker;
  const items = [...picker.querySelectorAll('[data-animated-item]')];
  assert.ok(f.picker.classList.contains('is-in'));
  assert.ok(f.panel.classList.contains('is-in'));
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(item => item.style.getPropertyValue('--al-i')), ['0', '1', '2']);
  assert.ok(items.every(item => item.querySelector('.animated-list__glow')), 'each real item gets one sheen layer');
  assert.equal(f.panel.querySelector('.notification-item').style.getPropertyValue('--al-i'), '0');
  assert.equal(picker.style.getPropertyValue('--al-count'), '3');

  setBox(items[0], box(10, 10, 200, 40));
  pointer(f.window, items[0], 'pointermove', { clientX: 90, clientY: 30 });
  assert.ok(items[0].classList.contains('is-hover'));
  assert.equal(items[0].style.getPropertyValue('--al-x'), '40.00%');
  assert.equal(items[0].style.getPropertyValue('--al-y'), '50.00%');
  picker.dispatchEvent(new f.window.Event('pointerleave'));
  assert.equal(items[0].classList.contains('is-hover'), false);

  items[0].focus();
  items[0].dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  assert.equal(f.document.activeElement, items[1], 'ArrowDown moves focus to the next real item');
  items[1].dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  assert.equal(f.document.activeElement, items[0]);
  items[0].dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  assert.equal(f.document.activeElement, items[2]);
  items[2].dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
  assert.equal(f.document.activeElement, items[0]);

  const added = f.document.createElement('button');
  added.dataset.animatedItem = '';
  added.textContent = '新列表';
  picker.appendChild(added);
  assert.equal(f.api.refresh(picker).length, 4);
  assert.equal(added.style.getPropertyValue('--al-i'), '3');
  assert.ok(added.querySelector('.animated-list__glow'));

  picker.classList.remove('is-in');
  f.api.enter(picker);
  assert.equal(picker.classList.contains('is-in'), false, 'enter resets before the next frame');
  f.frames.run(0);
  assert.ok(picker.classList.contains('is-in'), 'enter replays the stagger on open');

  f.api.unmount(picker);
  assert.equal(picker.classList.contains('animated-list'), false);
  assert.equal(picker.querySelector('.animated-list__glow'), null);
});

test('Spotlight Card decorates the four profile stat links without touching their links or counts', () => {
  const f = spotlightFixture();
  const markup = f.main.innerHTML;
  f.main.innerHTML = '<section class="profile-hero"></section>';
  assert.equal(f.api.mount(f.main), 0, 'a page without stat cards mounts cleanly');
  f.main.innerHTML = markup;
  assert.equal(f.api.mount(f.main), 4, 'a later page with cards is not skipped by the earlier empty mount');
  const links = [...f.document.querySelectorAll('.profile-stats a')];
  assert.ok(links.every(link => link.classList.contains('spotlight-card')));
  assert.ok(links.every(link => link.querySelector(':scope > .spotlight-card__glow')));
  assert.deepEqual(links.map(link => link.getAttribute('href')), ['#uploads', '#favorites', '#history', '#playlists']);

  setBox(links[0], box(100, 100, 120, 60));
  pointer(f.window, links[0], 'pointerenter', { clientX: 130, clientY: 130 });
  assert.ok(links[0].classList.contains('is-spotlight'));
  assert.equal(links[0].style.getPropertyValue('--sp-x'), '25.00%');
  assert.equal(links[0].style.getPropertyValue('--sp-y'), '50.00%');
  links[0].dispatchEvent(new f.window.FocusEvent('focus'));
  assert.equal(links[0].style.getPropertyValue('--sp-x'), '50%');
  links[0].dispatchEvent(new f.window.FocusEvent('blur'));
  assert.equal(links[0].classList.contains('is-spotlight'), false);

  assert.equal(f.api.mount(f.main), 4, 'a repeated mount is idempotent');
  assert.equal(f.document.querySelectorAll('.profile-stats .spotlight-card__glow').length, 4);

  const oldLink = links[0];
  f.main.innerHTML = `<section class="profile-hero"><div class="profile-stats" data-spotlight><a href="#uploads"><strong>1</strong><span>上传</span></a></div></section>`;
  assert.equal(f.api.mount(f.main), 1, 'a replaced profile binds its new link');
  assert.equal(oldLink.classList.contains('spotlight-card'), false, 'the detached card is cleaned up');
  const fresh = f.main.querySelector('.profile-stats a');
  assert.ok(fresh.classList.contains('spotlight-card'));
  f.api.unmount(f.main);
  assert.equal(fresh.classList.contains('spotlight-card'), false);
  assert.equal(fresh.querySelector('.spotlight-card__glow'), null);
});

test('Magic Bento lights every real admin stat and spawns capped edge sparks; reduced motion keeps the glow only', () => {
  const f = bentoFixture();
  const markup = f.main.innerHTML;
  f.main.innerHTML = '<section></section>';
  assert.equal(f.api.mount(f.main), 0, 'a page without stat cards mounts cleanly');
  f.main.innerHTML = markup;
  assert.equal(f.api.mount(f.main), 5, 'a later page with cards is not skipped by the earlier empty mount');
  const cards = [...f.main.querySelectorAll('.stats.bento > .stat')];
  assert.ok(cards.every(card => card.classList.contains('magic-bento')));
  assert.ok(cards.every(card => card.firstElementChild.classList.contains('magic-bento__aura')));
  assert.ok(cards.every(card => card.querySelector('.slosh, [data-count], .stat-icon')), 'real stat children stay in place');

  const card = cards[1];
  setBox(card, box(10, 20, 300, 120));
  pointer(f.window, card, 'pointerenter', { clientX: 160, clientY: 80 });
  assert.ok(card.classList.contains('is-bento-hot'));
  assert.equal(card.style.getPropertyValue('--mb-x'), '50.00%');
  assert.equal(card.style.getPropertyValue('--mb-y'), '50.00%');
  assert.equal(card.querySelectorAll('.magic-bento__spark').length, 3, 'entry seeds a small spark burst');

  f.setNow(400);
  pointer(f.window, card, 'pointermove', { clientX: 220, clientY: 90 });
  assert.equal(card.querySelectorAll('.magic-bento__spark').length, 4, 'moves add sparks on a throttle');
  for (let i = 0; i < 12; i++) {
    f.setNow(1000 + i * 200);
    pointer(f.window, card, 'pointermove', { clientX: 230, clientY: 100 });
  }
  assert.ok(card.querySelectorAll('.magic-bento__spark').length <= 6, 'particles stay capped');
  const spark = card.querySelector('.magic-bento__spark');
  spark.dispatchEvent(new f.window.Event('animationend'));
  assert.equal(spark.isConnected, false);
  pointer(f.window, card, 'pointerleave');
  assert.equal(card.classList.contains('is-bento-hot'), false);
  f.api.unmount(f.main);
  assert.equal(f.main.querySelector('.magic-bento__aura'), null);
  assert.equal(card.classList.contains('magic-bento'), false);

  const reduced = bentoFixture({ reduced: true });
  assert.equal(reduced.api.mount(reduced.main), 5);
  const quiet = reduced.main.querySelector('.stat');
  setBox(quiet, box(0, 0, 280, 110));
  pointer(reduced.window, quiet, 'pointerenter', { clientX: 100, clientY: 60 });
  assert.ok(quiet.classList.contains('is-bento-hot'));
  assert.equal(quiet.querySelectorAll('.magic-bento__spark').length, 0, 'reduced motion spawns no particles');
  reduced.api.unmount(reduced.main);
});

test('The five effects are wired to real surfaces with cache-safe assets and reduced-motion fallbacks', () => {
  assert.match(indexHtml, /orb\.css\?v=orb1/);
  assert.match(indexHtml, /orb\.js\?v=orb1/);
  assert.match(indexHtml, /click-spark\.css\?v=spark1/);
  assert.match(indexHtml, /click-spark\.js\?v=spark1/);
  assert.match(indexHtml, /animated-list\.css\?v=alist1/);
  assert.match(indexHtml, /animated-list\.js\?v=alist1/);
  assert.match(indexHtml, /spotlight-card\.css\?v=spot1/);
  assert.match(indexHtml, /spotlight-card\.js\?v=spot1/);
  assert.match(indexHtml, /magic-bento\.css\?v=bento1/);
  assert.match(indexHtml, /magic-bento\.js\?v=bento1/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /notification-panel[^>]*data-animated-list/);
  assert.match(indexHtml, /notification-item[^>]*data-animated-item/);
  assert.match(indexHtml, /playlist-picker-list[^>]*data-animated-list/);

  assert.match(appSource, /stats bento" data-magic-bento/);
  assert.match(appSource, /profile-stats" data-spotlight/);
  assert.match(appSource, /data-animated-item role="listitem"/);
  assert.match(appSource, /meTubeAnimatedList\?\.refresh\(\$\('#playlist-picker-list'\)\)/);
  assert.match(appSource, /scopedDialogs\.open\('playlist-picker',trigger\);window\.meTubeAnimatedList\?\.enter\(\$\('#playlist-picker-list'\)\)/);
  assert.match(appSource, /dialog\.showModal\(\);\s*return record;/);
  assert.match(appSource, /if\(open\)window\.meTubeAnimatedList\?\.enter\(el\)/);
  assert.match(appSource, /window\.meTubeSpotlight\?\.mount\(root\);window\.meTubeMagicBento\?\.mount\(root\)/);

  assert.match(orbCss, /\.auth-form-wrap\.has-orb \.orb-canvas\{[^}]*position:absolute/);
  assert.match(orbCss, /\.auth-form-wrap\.has-orb #auth-form\{position:relative;z-index:1\}/);
  assert.match(sparkCss, /z-index:10070/);
  assert.match(sparkCss, /prefers-reduced-motion:reduce\)\{\s*\.click-spark-canvas\{display:none\}/);
  assert.match(listCss, /animation:animated-list-in/);
  assert.match(listCss, /prefers-reduced-motion:reduce\)\{[\s\S]*?\.animated-list\.is-in \.animated-list__item\{animation:none\}/);
  assert.match(spotlightCss, /radial-gradient\(160px circle at var\(--sp-x/);
  assert.match(bentoCss, /magic-bento__spark[^}]*animation:magic-bento-spark/);
  assert.match(bentoCss, /prefers-reduced-motion:reduce\)\{[\s\S]*?\.magic-bento__spark\{display:none\}/);
});
