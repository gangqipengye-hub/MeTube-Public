// Offline tests for Magnet, Glare Hover and the footer Logo Loop. No browser,
// network, real timers or database access is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [
  magnetSource, glareSource, loopSource,
  magnetCss, glareCss, loopCss, appSource, indexHtml
] = await Promise.all([
  read('js/magnet.js'), read('js/glare-hover.js'), read('js/logo-loop.js'),
  read('css/magnet.css'), read('css/glare-hover.css'), read('css/logo-loop.css'),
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

function mediaFixture(window, { reduced = false, fine = true } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : query.includes('pointer: fine') ? fine : true,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => entry.listeners.delete(listener);
    entries.push(entry);
    return entry;
  };
  return { entries };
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

function pointer(window, target, type, init = {}) {
  target.dispatchEvent(new window.PointerEvent(type, {
    bubbles: type !== 'pointerenter' && type !== 'pointerleave',
    cancelable: true,
    pointerType: 'mouse',
    ...init
  }));
}

function magnetFixture({ reduced = false, fine = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced, fine });
  const frames = frameFixture(window);
  window.document.body.innerHTML = `
    <main id="main">
      <a id="magnet" data-magnet href="#library">探索我的视频</a>
    </main>`;
  window.eval(magnetSource);
  const main = window.document.getElementById('main');
  return { window, document: window.document, main, frames, media, api: window.meTubeMagnet };
}

function glareFixture({ reduced = false, fine = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced, fine });
  window.document.body.innerHTML = `
    <main id="main">
      <div id="login" class="auth-form-wrap" data-glare><form><input name="username"></form></div>
      <a id="resume" class="resume-feature" href="#watch/1">
        <div class="resume-cover" data-glare><img src="cover.jpg" alt=""><span aria-hidden="true">播放</span></div>
      </a>
    </main>`;
  window.eval(glareSource);
  const main = window.document.getElementById('main');
  return { window, document: window.document, main, media, api: window.meTubeGlare };
}

function loopFixture() {
  const window = makeWindow();
  window.document.body.innerHTML = '<footer><div id="footer-loop" aria-hidden="true" hidden></div></footer>';
  window.eval(loopSource);
  return { window, document: window.document, host: window.document.getElementById('footer-loop'), api: window.meTubeLogoLoop };
}

test('Magnet pulls real actions a few pixels, resets on leave and respects motion and device fallbacks', () => {
  const f = magnetFixture();
  const link = f.document.getElementById('magnet');
  assert.equal(f.api.mount(f.main), 1);
  assert.ok(link.classList.contains('magnet-surface'));
  assert.equal(link.getAttribute('href'), '#library', 'the real link target is untouched');

  setBox(link, box(10, 20, 200, 40));
  pointer(f.window, link, 'pointerenter', { clientX: 20, clientY: 30 });
  assert.ok(link.classList.contains('is-magnet-active'));
  f.frames.run(0);
  assert.equal(link.style.transform, 'translate3d(-8.10px, -3.50px, 0)');

  pointer(f.window, link, 'pointermove', { clientX: 110, clientY: 40 });
  f.frames.run(16);
  assert.equal(link.style.transform, 'translate3d(0.00px, 0.00px, 0)');

  pointer(f.window, link, 'pointerleave');
  assert.equal(link.classList.contains('is-magnet-active'), false);
  assert.equal(link.style.transform, '');
  assert.equal(f.frames.size, 0, 'leaving cancels the pending frame');

  link.setAttribute('aria-disabled', 'true');
  pointer(f.window, link, 'pointerenter', { clientX: 110, clientY: 40 });
  pointer(f.window, link, 'pointermove', { clientX: 110, clientY: 40 });
  f.frames.run(20);
  assert.equal(link.style.transform, '', 'disabled controls are never pulled');
  link.removeAttribute('aria-disabled');

  assert.equal(f.api.mount(f.main), 1, 'a repeated mount is idempotent');
  const old = link;
  f.main.innerHTML = '<a id="fresh" data-magnet href="#home">返回首页</a>';
  assert.equal(f.api.mount(f.main), 1, 'replaced SPA markup binds its new CTA');
  assert.equal(old.classList.contains('magnet-surface'), false, 'the detached CTA is cleaned up');
  const fresh = f.document.getElementById('fresh');
  assert.ok(fresh.classList.contains('magnet-surface'));
  f.api.unmount(f.main);
  assert.equal(fresh.classList.contains('magnet-surface'), false);

  const reduced = magnetFixture({ reduced: true });
  const quiet = reduced.document.getElementById('magnet');
  assert.equal(reduced.api.mount(reduced.main), 1);
  setBox(quiet, box(0, 0, 180, 40));
  pointer(reduced.window, quiet, 'pointerenter', { clientX: 10, clientY: 10 });
  pointer(reduced.window, quiet, 'pointermove', { clientX: 10, clientY: 10 });
  reduced.frames.run(0);
  assert.equal(quiet.style.transform, '', 'reduced motion never translates the CTA');
  reduced.api.unmount(reduced.main);

  const coarse = magnetFixture({ fine: false });
  const touch = coarse.document.getElementById('magnet');
  assert.equal(coarse.api.mount(coarse.main), 1);
  setBox(touch, box(0, 0, 180, 40));
  pointer(coarse.window, touch, 'pointerenter', { clientX: 10, clientY: 10 });
  pointer(coarse.window, touch, 'pointermove', { clientX: 10, clientY: 10 });
  coarse.frames.run(0);
  assert.equal(touch.style.transform, '', 'coarse pointers never translate the CTA');
  coarse.api.unmount(coarse.main);
});

test('Glare Hover decorates real dark surfaces and keeps their links, form and stacking intact', () => {
  const f = glareFixture();
  assert.equal(f.api.mount(f.main), 2);
  const login = f.document.getElementById('login');
  const resume = f.document.querySelector('.resume-cover');
  for (const host of [login, resume]) {
    assert.ok(host.classList.contains('glare-host'));
    assert.equal(host.firstElementChild.classList.contains('glare-hover__layer'), true, 'the sheen is the first decorative child');
    assert.equal(host.querySelector(':scope > .glare-hover__layer').getAttribute('aria-hidden'), 'true');
  }
  assert.equal(login.firstElementChild.nextElementSibling.tagName, 'FORM');
  assert.equal(resume.querySelector('img').getAttribute('src'), 'cover.jpg');
  assert.equal(resume.parentElement.getAttribute('href'), '#watch/1');

  setBox(login, box(0, 0, 400, 300));
  pointer(f.window, login, 'pointerenter', { clientX: 200, clientY: 150 });
  assert.ok(login.classList.contains('is-glaring'));
  assert.equal(login.style.getPropertyValue('--gh-x'), '50.00%');
  assert.equal(login.style.getPropertyValue('--gh-y'), '50.00%');
  pointer(f.window, login, 'pointermove', { clientX: 100, clientY: 75 });
  assert.equal(login.style.getPropertyValue('--gh-x'), '25.00%');
  assert.equal(login.style.getPropertyValue('--gh-y'), '25.00%');
  pointer(f.window, login, 'pointerleave');
  assert.equal(login.classList.contains('is-glaring'), false);

  resume.dispatchEvent(new f.window.FocusEvent('focusin', { bubbles: true }));
  assert.ok(resume.classList.contains('is-glaring'), 'keyboard focus still earns a centred sheen');
  assert.equal(resume.style.getPropertyValue('--gh-x'), '50%');
  resume.dispatchEvent(new f.window.FocusEvent('focusout', { bubbles: true }));
  assert.equal(resume.classList.contains('is-glaring'), false);

  assert.equal(f.api.mount(f.main), 2, 'a repeated mount is idempotent');
  assert.equal(f.document.querySelectorAll('.glare-hover__layer').length, 2);
  const oldLogin = login;
  f.main.innerHTML = '<div id="only" data-glare><form></form></div>';
  assert.equal(f.api.mount(f.main), 1, 'a replaced page binds its new surface');
  assert.equal(oldLogin.querySelector('.glare-hover__layer'), null, 'the detached surface is cleaned up');
  const only = f.document.getElementById('only');
  assert.ok(only.querySelector(':scope > .glare-hover__layer'));
  f.api.unmount(f.main);
  assert.equal(only.classList.contains('glare-host'), false);
  assert.equal(only.querySelector('.glare-hover__layer'), null);

  const reduced = glareFixture({ reduced: true });
  const quiet = reduced.document.getElementById('login');
  assert.equal(reduced.api.mount(reduced.main), 2);
  setBox(quiet, box(0, 0, 400, 300));
  pointer(reduced.window, quiet, 'pointerenter', { clientX: 200, clientY: 150 });
  pointer(reduced.window, quiet, 'pointermove', { clientX: 100, clientY: 100 });
  quiet.dispatchEvent(new reduced.window.FocusEvent('focusin', { bubbles: true }));
  assert.equal(quiet.classList.contains('is-glaring'), false, 'reduced motion keeps the layer static');
  assert.equal(quiet.style.getPropertyValue('--gh-x'), '');
  reduced.api.unmount(reduced.main);

  const coarse = glareFixture({ fine: false });
  const touch = coarse.document.getElementById('login');
  assert.equal(coarse.api.mount(coarse.main), 2);
  setBox(touch, box(0, 0, 400, 300));
  pointer(coarse.window, touch, 'pointerenter', { clientX: 200, clientY: 150 });
  assert.equal(touch.classList.contains('is-glaring'), false, 'coarse pointers do not track glare');
  coarse.api.unmount(coarse.main);
});

test('Logo Loop builds a decorative two-group reel from real categories, escapes names and updates without rebuilding', () => {
  const f = loopFixture();
  const categories = [
    { id: 2, name: '动画', videoCount: 5 },
    { id: 7, name: '<b>测试</b>', videoCount: 0 }
  ];
  assert.equal(f.api.sync(categories), 2);
  assert.equal(f.host.hidden, false);
  assert.equal(f.host.getAttribute('aria-hidden'), 'true');
  assert.equal(f.host.querySelectorAll('.footer-loop__group').length, 2);
  const groups = [...f.host.querySelectorAll('.footer-loop__group')];
  assert.equal(groups[1].getAttribute('aria-hidden'), 'true');
  assert.deepEqual(
    groups.map(group => group.querySelectorAll('.footer-loop__item').length),
    [2, 2]
  );
  assert.equal(f.host.querySelectorAll('a,button').length, 0, 'the decorative reel adds no focus targets');
  assert.equal(f.host.querySelectorAll('.footer-loop__item > b').length, 4, 'category markup is inserted as text, not parsed');
  assert.equal(groups[0].querySelector('.footer-loop__name').textContent, '动画');
  assert.equal(groups[0].querySelectorAll('.footer-loop__name')[1].textContent, '<b>测试</b>');
  assert.match(groups[0].querySelector('.footer-loop__item small').textContent, /5 个视频/);
  assert.equal(f.host.style.getPropertyValue('--loop-duration'), '24s');

  const firstTrack = f.host.querySelector('.footer-loop__track');
  assert.equal(f.api.sync(categories.map(category => ({ ...category }))), 2);
  assert.equal(f.host.querySelector('.footer-loop__track'), firstTrack, 'unchanged data does not restart the reel');

  assert.equal(f.api.sync([{ id: 2, name: '动画', videoCount: 9 }]), 1);
  assert.notEqual(f.host.querySelector('.footer-loop__track'), firstTrack);
  assert.match(f.host.textContent, /9 个视频/);

  assert.equal(f.api.sync([]), 0);
  assert.equal(f.host.hidden, true);
  assert.equal(f.host.querySelector('.footer-loop__track'), null);
  assert.equal(f.api.sync([]), 0, 'an empty library stays empty without a rebuild');

  f.api.sync(categories);
  f.api.destroy();
  assert.equal(f.host.hidden, true);
  assert.equal(f.host.querySelector('.footer-loop__track'), null);
  f.host.remove();
  assert.equal(f.api.sync(categories), 0, 'a removed footer host is tolerated');
});

test('The three motion effects are wired to real surfaces with cache-safe assets and honest fallbacks', () => {
  assert.match(indexHtml, /magnet\.css\?v=magnet1/);
  assert.match(indexHtml, /magnet\.js\?v=magnet1/);
  assert.match(indexHtml, /glare-hover\.css\?v=glare2/);
  assert.match(indexHtml, /glare-hover\.js\?v=glare1/);
  assert.match(indexHtml, /logo-loop\.css\?v=logoloop2/);
  assert.match(indexHtml, /logo-loop\.js\?v=logoloop1/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /<div class="entry-panel-body"><form id="auth-form">/);
  assert.doesNotMatch(indexHtml, /id="auth-submit" data-magnet/, 'auth submission remains stationary');
  assert.match(indexHtml, /id="footer-loop"[^>]*aria-hidden="true"[^>]*hidden/);

  assert.match(appSource, /class="button primary" data-magnet>.*?去视频库/);
  assert.match(appSource, /class="resume-cover" data-glare/);
  assert.match(appSource, /class="playlist-folder-stage" aria-hidden="true" data-glare/);
  assert.match(appSource, /window\.meTubeMagnet\?\.mount\(content\)/);
  assert.match(appSource, /window\.meTubeMagnet\?\.mount\(\$\('#auth-page'\)\)/);
  assert.match(appSource, /window\.meTubeEntryDialog\?\.reset\(\)/);
  assert.match(appSource, /window\.meTubeSpotlight\?\.mount\(root\);window\.meTubeMagicBento\?\.mount\(root\);window\.meTubeMagnet\?\.mount\(root\);window\.meTubeGlare\?\.mount\(root\)/);
  assert.match(appSource, /window\.meTubeLogoLoop\?\.sync\(state\.categories\)/);
  assert.match(appSource, /window\.meTubeMagnet\?\.unmount\(\$\('#main'\)\);window\.meTubeGlare\?\.unmount\(\$\('#main'\)\)/);

  assert.match(magnetCss, /transition: transform 320ms/);
  assert.match(magnetCss, /prefers-reduced-motion: reduce\)[\s\S]*?\.magnet-surface \{[\s\S]*?transform: none !important/);
  assert.match(glareCss, /\.glare-host > \.glare-hover__layer \{[\s\S]*?inset: 0;[\s\S]*?transform: none;[\s\S]*?mix-blend-mode: screen/);
  assert.match(glareCss, /\.playlist-folder-stage\[data-glare\] > \.glare-hover__layer \{[\s\S]*?z-index: 4/);
  assert.match(glareCss, /\.resume-cover\[data-glare\] > span:not\(\.glare-hover__layer\) \{ z-index: 3; \}/);
  assert.match(glareCss, /prefers-reduced-motion: reduce\) \{\s*\.glare-host > \.glare-hover__layer \{ display: none; \}/);
  assert.match(loopCss, /animation: footer-loop-scroll var\(--loop-duration\) linear infinite/);
  assert.match(loopCss, /@media \(max-width: 900px\) \{\s*\.footer-loop \{ display: none; \}/);
  assert.match(loopCss, /prefers-reduced-motion: reduce\) \{\s*\.footer-loop__track \{ animation: none; \}/);
});
