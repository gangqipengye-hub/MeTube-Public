// MaskedHeading, ScrollVelocity, ElectricBorder, surface polish and the history
// shredder: the second React Bits wave, kept as optional additive modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, maskedSource, maskedCss, ribbonSource, ribbonCss,
  electricSource, electricCss, surfacesSource, surfacesCss, shredderSource, shredderCss] = await Promise.all([
  read('index.html'), read('js/app.js'),
  read('js/masked-heading.js'), read('css/masked-heading.css'),
  read('js/scroll-velocity.js'), read('css/scroll-velocity.css'),
  read('js/electric-border.js'), read('css/electric-border.css'),
  read('js/fx-surfaces.js'), read('css/fx-surfaces.css'),
  read('js/shredder.js'), read('css/shredder.css')
]);

function makeWindow({ reduced = false, fine = true, width = 0 } = {}) {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
  window.matchMedia = query => ({
    get matches() {
      if (query.includes('reduced-motion')) return reduced;
      if (query.includes('hover') || query.includes('pointer')) return fine;
      return false;
    },
    addEventListener() {},
    removeEventListener() {}
  });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  if (!('IntersectionObserver' in window)) window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  let raf = 0;
  const frames = new Map();
  window.requestAnimationFrame = callback => { frames.set(++raf, callback); return raf; };
  window.cancelAnimationFrame = id => frames.delete(id);
  return {
    window,
    frames,
    runFrame(now = 16) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

function rect({ left = 0, top = 0, width = 320, height = 180 } = {}) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
}

const event = (window, type, options = {}) => {
  const created = new window.Event(type, { bubbles: true, cancelable: true, ...options });
  for (const [key, value] of Object.entries(options)) {
    if (key in created) continue;
    Object.defineProperty(created, key, { value, configurable: true });
  }
  return created;
};

test('all five modules ship before the app with their own cache versions', () => {
  for (const sheet of ['masked-heading.css?v=fx2', 'scroll-velocity.css?v=fx2', 'electric-border.css?v=fx1', 'fx-surfaces.css?v=fx1', 'shredder.css?v=shred3']) {
    assert.ok(indexHtml.includes(`static/css/${sheet}`), `${sheet} is linked`);
    assert.ok(indexHtml.indexOf(sheet) < indexHtml.indexOf('<script src="static/js/music.js'), `${sheet} loads before the first script`);
  }
  for (const script of ['masked-heading.js?v=fx2', 'scroll-velocity.js?v=fx1', 'electric-border.js?v=fx1', 'fx-surfaces.js?v=fx1', 'shredder.js?v=shred2']) {
    assert.ok(indexHtml.indexOf(script) > 0, `${script} is loaded`);
    assert.ok(indexHtml.indexOf(script) < indexHtml.indexOf('app.js?v=interact35'), `${script} loads before the app`);
  }
  assert.match(indexHtml, /app\.js\?v=interact35/);
  // The CSP is style-src 'self': these modules may only style through CSSOM.
  for (const source of [maskedSource, ribbonSource, electricSource, surfacesSource, shredderSource]) {
    assert.doesNotMatch(source, /style="/);
  }
  for (const css of [maskedCss, ribbonCss, electricCss, surfacesCss, shredderCss]) {
    assert.match(css, /prefers-reduced-motion/);
  }
  assert.match(ribbonCss, /\.velocity-ribbon[\s\S]*pointer-events:\s*none/);
  assert.match(electricCss, /\.electric-border-canvas[\s\S]*pointer-events:\s*none/);
  assert.match(maskedCss, /-webkit-text-fill-color:\s*transparent/);
  // Readability floor: the white veil + brightness must lift even a near-black
  // cover, and the no-image fallback must stay light (never dark-on-dark).
  const veil = [...maskedCss.matchAll(/rgba\(255,\s*255,\s*255,\s*\.(\d+)\)/g)].map(m => +`0.${m[1]}`);
  assert.ok(veil.length >= 3 && Math.min(...veil) >= 0.4, 'mask veil floor keeps dark covers readable');
  assert.match(maskedCss, /brightness\(1\.2\d*\)/, 'mask brightness lifts dark covers');
  assert.match(maskedCss, /background-color:\s*#d8ece7/, 'mask no-image fallback is a light tone');
  assert.match(shredderCss, /\.video-card\.is-shredded/);
  assert.match(shredderCss, /\.depth-carousel__card\.is-shredded/);
  assert.match(shredderCss, /\.shredder-dock__label\s*\{[^}]*font:\s*11px\//, 'the dock label stays on the 11px floor');
});

async function maskedFixture({ reduced = false, loaded = true } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  let observed = 0, disconnected = 0;
  const probes = [];
  window.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { observed++; this.target = target; }
    unobserve() {}
    disconnect() { disconnected++; }
  };
  window.Image = class {
    constructor() { probes.push(this); }
    set src(value) { this._src = value; }
    get src() { return this._src; }
  };
  const root = window.document.createElement('div');
  root.innerHTML = '<section class="home-section"><div class="section-heading"><h2 id="heading">最近观看</h2></div>' +
    '<a class="cover"><img id="cover" src="static/images/scene-01.jpg" alt=""></a></section>';
  window.document.body.append(root);
  window.eval(maskedSource);
  const heading = root.querySelector('#heading');
  let pointer = 0;
  root.querySelector('.home-section').getBoundingClientRect = () => { pointer++; return rect({ left: 100, top: 50, width: 400, height: 200 }); };
  window.meTubeMaskedHeading.mount(root);
  return { ...fixture, root, heading, probes, observed: () => observed, disconnected: () => disconnected, get pointer() { return pointer; } };
}

test('a section title only takes its cover once that cover has loaded', async () => {
  const fixture = await maskedFixture();
  const { heading, probes } = fixture;
  assert.equal(probes.length, 1, 'the cover is probed before use');
  assert.equal(heading.classList.contains('has-mask-image'), false, 'no transparent letters before the image decodes');
  probes[0].onload();
  assert.equal(heading.classList.contains('has-mask-image'), true);
  assert.match(heading.style.getPropertyValue('--mask-image'), /scene-01\.jpg/);
  assert.equal(fixture.observed(), 1, 'the reveal waits for the section to enter the viewport');

  // Pointer parallax only paints through requestAnimationFrame.
  fixture.window.document.querySelector('.home-section').dispatchEvent(event(fixture.window, 'pointermove', { clientX: 420, clientY: 60, pointerType: 'mouse' }));
  fixture.runFrame(16);
  assert.notEqual(heading.style.getPropertyValue('--mask-x'), '0.0px');
  assert.notEqual(heading.style.getPropertyValue('--mask-y'), '0.0px');

  fixture.window.meTubeMaskedHeading.unmount();
  assert.equal(fixture.disconnected(), 1);
  heading.style.setProperty('--mask-x', '0px');
  fixture.window.document.querySelector('.home-section').dispatchEvent(event(fixture.window, 'pointermove', { clientX: 120, clientY: 60, pointerType: 'mouse' }));
  fixture.runFrame(32);
  assert.equal(heading.style.getPropertyValue('--mask-x'), '0px', 'unmount removes the pointer listeners');
});

test('a broken cover leaves the title in its solid colour and reduced motion reveals at once', async () => {
  const broken = await maskedFixture();
  broken.probes[0].onerror();
  assert.equal(broken.heading.classList.contains('has-mask-image'), false);
  assert.equal(broken.heading.classList.contains('is-mask-revealed'), true);

  const reduced = await maskedFixture({ reduced: true });
  reduced.probes[0].onload();
  assert.equal(reduced.heading.classList.contains('has-mask-image'), true);
  assert.equal(reduced.heading.classList.contains('is-mask-revealed'), true, 'no observer is needed');
  assert.equal(reduced.observed(), 0);
});

async function ribbonFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  delete window.IntersectionObserver;
  Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
  Object.defineProperty(window.document, 'hidden', { value: false, writable: true, configurable: true });
  const nativeRect = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains('velocity-ribbon__group')) return rect({ width: 600, height: 60 });
    return nativeRect.call(this);
  };
  const root = window.document.createElement('div');
  root.innerHTML = '<div class="velocity-ribbon" data-scroll-velocity data-direction="1" data-speed=".5" data-velocity-text="夏日雨声 · 樱花落下 ·" aria-hidden="true"></div>';
  window.document.body.append(root);
  window.eval(ribbonSource);
  window.meTubeScrollVelocity.mount(root);
  return { ...fixture, root, ribbon: root.querySelector('.velocity-ribbon') };
}

test('the ribbon is decorative duplicate text and accelerates with the scroll', async () => {
  const fixture = await ribbonFixture();
  const { ribbon, window } = fixture;
  const groups = ribbon.querySelectorAll('.velocity-ribbon__group');
  assert.equal(groups.length, 2);
  assert.equal(groups[0].children.length, 3, 'three copies make the loop seamless');
  assert.equal(groups[0].firstElementChild.textContent, '夏日雨声 · 樱花落下 ·');
  assert.equal(ribbon.querySelectorAll('button,a,[tabindex]').length, 0, 'nothing inside is focusable');

  const track = ribbon.querySelector('.velocity-ribbon__track');
  assert.ok(fixture.frames.size > 0, 'the loop starts on mount');
  window.scrollY = 400;
  fixture.runFrame(16);
  fixture.runFrame(32);
  assert.match(track.style.transform, /^translate3d\(-[\d.]+px,0,0\)$/);
  const before = Number(/-?([\d.]+)px/.exec(track.style.transform)[1]);
  window.scrollY = 900;
  fixture.runFrame(48);
  fixture.runFrame(64);
  const after = Number(/-?([\d.]+)px/.exec(track.style.transform)[1]);
  assert.ok(after > before, 'scrolling adds speed to the marquee');

  fixture.window.meTubeScrollVelocity.unmount();
  assert.equal(fixture.frames.size, 0, 'unmount cancels the loop');
});

test('reduced motion keeps the ribbon still and never starts a frame loop', async () => {
  const fixture = await ribbonFixture({ reduced: true });
  assert.equal(fixture.frames.size, 0);
  const track = fixture.ribbon.querySelector('.velocity-ribbon__track');
  assert.equal(track.style.transform, 'translate3d(0,0,0)');
});

async function electricFixture({ reduced = false, context = true } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  const drawn = [];
  window.HTMLCanvasElement.prototype.getContext = function () {
    if (!context) return null;
    return {
      setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      globalCompositeOperation: 'source-over', globalAlpha: 1, lineWidth: 1, strokeStyle: '', shadowBlur: 0, shadowColor: ''
    };
  };
  window.performance.now = () => 1000;
  window.setTimeout = (callback, delay) => { drawn.push({ callback, delay }); return drawn.length; };
  window.clearTimeout = () => {};
  const root = window.document.createElement('div');
  root.innerHTML = '<div class="player-wrap" id="wrap"><video id="player"></video></div>';
  window.document.body.append(root);
  window.eval(electricSource);
  const wrap = root.querySelector('#wrap');
  wrap.getBoundingClientRect = () => rect({ left: 10, top: 20, width: 640, height: 360 });
  const dispose = window.meTubeElectric.bind(wrap);
  return { ...fixture, wrap, dispose, timers: drawn };
}

test('the electric border wakes on hover, sleeps on leave, and never holds the pointer', async () => {
  const fixture = await electricFixture();
  const { wrap, window } = fixture;
  const canvas = wrap.querySelector('.electric-border-canvas');
  assert.ok(canvas, 'the canvas lives inside the player wrap');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  assert.ok(fixture.timers.some(timer => timer.delay === 420), 'a short welcome burst is scheduled');

  wrap.dispatchEvent(event(window, 'pointerenter'));
  assert.equal(wrap.classList.contains('is-electric-active'), true);
  assert.ok(fixture.frames.size > 0);
  fixture.runFrame(1016);

  wrap.dispatchEvent(event(window, 'pointerleave'));
  fixture.runFrame(1500);
  assert.equal(wrap.classList.contains('is-electric-active'), false, 'the canvas fades out after the idle grace');

  fixture.dispose();
  assert.equal(wrap.querySelector('.electric-border-canvas'), null, 'cleanup removes the canvas');
  wrap.dispatchEvent(event(window, 'pointerenter'));
  assert.equal(wrap.classList.contains('is-electric-active'), false, 'listeners are gone after unbind');
});

test('reduced motion or a missing 2D context leaves the player untouched', async () => {
  const reduced = await electricFixture({ reduced: true });
  assert.equal(reduced.wrap.querySelector('.electric-border-canvas'), null);
  reduced.dispose();

  const noContext = await electricFixture({ context: false });
  assert.equal(noContext.wrap.querySelector('.electric-border-canvas'), null);
  noContext.dispose();
});

async function surfacesFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  window.setTimeout = () => 1;
  window.clearTimeout = () => {};
  window.document.body.innerHTML = '<header class="topbar"><button class="notification-trigger" id="bell"><span class="ui-icon"></span></button></header>' +
    '<main><a class="section-link" id="link">查看全部 <span aria-hidden="true">→</span></a><button class="button primary" id="cta">开始上传</button></main>' +
    '<footer><a class="footer-brand">MeTube</a></footer>';
  window.eval(surfacesSource);
  if (!window.document.querySelector('.topbar-blur')) {
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  }
  return { ...fixture, window };
}

test('surfaces wrap link text, add the specular sheen and ring the bell', async () => {
  const { window } = await surfacesFixture();
  const document = window.document;
  const link = document.querySelector('#link');
  assert.equal(link.classList.contains('has-shiny'), true);
  assert.equal(link.querySelector('.shiny-text').textContent.trim(), '查看全部');
  assert.equal(link.querySelector('[aria-hidden="true"]').textContent, '→', 'the arrow is not swallowed');
  assert.equal(document.querySelectorAll('.shiny-text').length, 1);

  const cta = document.querySelector('#cta');
  cta.getBoundingClientRect = () => rect({ left: 40, top: 40, width: 160, height: 40 });
  cta.dispatchEvent(event(window, 'pointermove', { clientX: 120, clientY: 60, pointerType: 'mouse' }));
  const sheen = cta.querySelector('.specular-sheen');
  assert.ok(sheen);
  assert.equal(sheen.getAttribute('aria-hidden'), 'true');
  assert.equal(cta.classList.contains('has-specular'), true);
  assert.equal(cta.style.getPropertyValue('--specular-x'), '80.0px');
  assert.equal(cta.style.getPropertyValue('--specular-y'), '20.0px');
  assert.equal(cta.querySelectorAll('.specular-sheen').length, 1, 'the sheen is not stacked twice');
  document.dispatchEvent(event(window, 'pointerout', { relatedTarget: document.body }));
  assert.equal(cta.classList.contains('has-specular'), false);

  const bell = document.querySelector('#bell');
  bell.dispatchEvent(event(window, 'click'));
  assert.equal(bell.classList.contains('is-ringing'), true);
  assert.equal(bell.querySelector('.bell-wave').classList.contains('is-live'), true);
  bell.dispatchEvent(event(window, 'click'));
  assert.equal(bell.querySelectorAll('.bell-wave').length, 1, 'ringing again reuses the same wave');

  assert.ok(document.querySelector('.topbar-blur'));
  assert.ok(document.querySelector('.footer-blur'));
  const veils = [...document.querySelectorAll('.topbar-blur, .footer-blur')];
  assert.ok(veils.every(veil => veil.getAttribute('aria-hidden') === 'true' && veil.tagName === 'SPAN'));
});

test('reduced motion keeps the bell still', async () => {
  const { window } = await surfacesFixture({ reduced: true });
  const bell = window.document.querySelector('#bell');
  bell.dispatchEvent(event(window, 'click'));
  assert.equal(bell.classList.contains('is-ringing'), false);
  assert.equal(bell.querySelector('.bell-wave'), null);
});

async function shredderFixture({ reduced = false } = {}) {
  const fixture = makeWindow({ reduced });
  const { window } = fixture;
  const animations = [];
  const nativeRect = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains('shredder-dock')) return rect({ left: 1200, top: 620, width: 90, height: 44 });
    if (this.tagName === 'IMG') return rect({ left: 100, top: 300, width: 360, height: 200 });
    return nativeRect.call(this);
  };
  window.Element.prototype.animate = function (frames, options) {
    const animation = { frames, options, finished: Promise.resolve(), cancel() { this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  const root = window.document.createElement('div');
  root.innerHTML = '<article class="video-card" id="card"><a class="cover"><img src="static/images/scene-02.jpg" alt=""></a>' +
    '<button data-action="remove-history" id="remove">移除</button></article>';
  window.document.body.append(root);
  window.eval(shredderSource);
  window.meTubeShredder.mount(root);
  return { ...fixture, root, card: root.querySelector('#card'), animations };
}

test('removing a history card shreds its cover into the dock before the row hides', async () => {
  const fixture = await shredderFixture();
  const { window, card, animations } = fixture;
  assert.ok(window.document.querySelector('.shredder-dock'), 'mount creates the dock only on the history page');
  const handle = window.meTubeShredder.begin([card]);
  assert.ok(handle);
  const dock = window.document.querySelector('.shredder-dock');
  assert.equal(dock.classList.contains('is-shredding'), true);
  const strips = window.document.querySelectorAll('.shredder-strip');
  assert.equal(strips.length, 9, 'the cover is cut into nine vertical strips');
  assert.equal(animations.length, 9);
  assert.equal(animations[0].options.fill, 'forwards');
  assert.match(strips[0].style.backgroundImage, /scene-02\.jpg/);
  assert.equal(strips[0].style.pointerEvents, '');

  await handle.done;
  assert.equal(window.document.querySelector('.shredder-burst'), null, 'the burst layer is removed when done');
  assert.equal(dock.classList.contains('is-shredding'), false);
});

test('a cancelled shred restores the card, and reduced motion skips the theatre', async () => {
  const fixture = await shredderFixture();
  const handle = fixture.window.meTubeShredder.begin([fixture.card]);
  handle.cancel();
  assert.equal(fixture.window.document.querySelector('.shredder-burst'), null);
  assert.equal(fixture.card.classList.contains('is-shredded'), false);

  const reduced = await shredderFixture({ reduced: true });
  assert.equal(reduced.window.meTubeShredder.begin([reduced.card]), null);
  assert.equal(reduced.window.document.querySelectorAll('.shredder-strip').length, 0);
});

async function depthShredderFixture() {
  const fixture = makeWindow();
  const { window } = fixture;
  const animations = [];
  const nativeRect = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains('shredder-dock')) return rect({ left: 1200, top: 620, width: 90, height: 44 });
    if (this.classList?.contains('depth-carousel__card')) return rect({ left: 100, top: 300, width: 480, height: 270 });
    if (this.tagName === 'IMG' && this.closest('.cover')) return rect({ left: 0, top: 0, width: 0, height: 0 });
    if (this.tagName === 'IMG' && this.closest('.depth-carousel__card')) return rect({ left: 101, top: 301, width: 478, height: 268 });
    return nativeRect.call(this);
  };
  window.Element.prototype.animate = function (frames, options) {
    const animation = { frames, options, finished: Promise.resolve(), cancel() { this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  window.getComputedStyle = () => ({ opacity: '1' });
  const root = window.document.createElement('div');
  root.innerHTML = '<div class="depth-browser is-depth-ready"><div class="depth-island"></div>' +
    '<div class="depth-source video-grid">' +
    '<article class="video-card" id="s0"><a class="cover"><img src="static/images/hidden.jpg" alt=""></a><button data-action="remove-history">移除</button></article>' +
    '<article class="video-card" id="s1"><a class="cover"><img src="static/images/hidden.jpg" alt=""></a><button data-action="remove-history">移除</button></article>' +
    '</div><div class="depth-carousel"><div class="depth-carousel__stage">' +
    '<div class="depth-carousel__card"><img src="static/images/slide-0.jpg" alt=""></div>' +
    '<div class="depth-carousel__card"><img src="static/images/slide-1.jpg" alt=""></div>' +
    '</div></div></div>';
  window.document.body.append(root);
  window.eval(shredderSource);
  window.meTubeShredder.mount(root);
  return { ...fixture, root, source: root.querySelectorAll('.depth-source > .video-card'), slides: root.querySelectorAll('.depth-carousel__card'), animations };
}

test('the depth gallery shreds the visible slide matched by source order', async () => {
  const fixture = await depthShredderFixture();
  const { window, source, slides } = fixture;
  const handle = window.meTubeShredder.begin([source[1]]);
  assert.ok(handle, 'a hidden source cover resolves through the carousel slide');
  const strips = window.document.querySelectorAll('.shredder-strip');
  assert.equal(strips.length, 9);
  assert.match(strips[0].style.backgroundImage, /slide-1\.jpg/);
  await new Promise(resolve => setTimeout(resolve, 170));
  assert.equal(slides[1].classList.contains('is-shredded'), true, 'the visible slide hides while the strips fall');
  assert.equal(source[1].classList.contains('is-shredded'), true);
  handle.cancel();
  assert.equal(slides[1].classList.contains('is-shredded'), false);
  assert.equal(source[1].classList.contains('is-shredded'), false);
});

test('the app wires each module into its own lifecycle', () => {
  assert.match(appSource, /<div class="player-wrap" data-electric-border>/);
  assert.match(appSource, /stopElectric=window\.meTubeElectric\?\.bind\(wrap\)\|\|\(\(\)=>\{\}\)/);
  assert.match(appSource, /stopAmbient\(\);stopGlow\(\);stopElectric\(\);/);
  assert.match(appSource, /data-video-id="\$\{v\.id\}"/);
  assert.match(appSource, /function velocityRibbon\(text,direction='1',speed='\.42'\)/);
  assert.equal((appSource.match(/velocityRibbon\('/g) || []).length, 2, 'one ribbon on home, one in the screening room');
  assert.match(appSource, /function mountExtraFx\(root\)\{window\.meTubeMaskedHeading\?\.mount\(root\);window\.meTubeScrollVelocity\?\.mount\(root\);window\.meTubeSurfaces\?\.mount\(root\);window\.meTubeShredder\?\.mount\(root\);window\.meTubeTextPressure\?\.mount\(root\);window\.meTubeSpecular\?\.mount\(root\);\}/);
  assert.match(appSource, /function unmountExtraFx\(\)\{window\.meTubeMaskedHeading\?\.unmount\(\);window\.meTubeScrollVelocity\?\.unmount\(\);window\.meTubeShredder\?\.unmount\(\);window\.meTubeTextPressure\?\.unmount\(\);window\.meTubeSpecular\?\.unmount\(\);\}/);
  assert.match(appSource, /mountMediaInteractions\(\);mountExtraFx\(\$\('#main'\)\);/);
  assert.match(appSource, /window\.meTubeShredder\?\.begin\(\[\.\.\.document\.querySelectorAll\('#main \.video-card'\)\]\)/);
  assert.match(appSource, /window\.meTubeShredder\?\.begin\(card\?\[card\]:\[\]\)/);
  assert.match(appSource, /if\(shred\)await shred\.done;/);
  assert.match(appSource, /shred\?\.cancel\(\);throw error;/);
});
