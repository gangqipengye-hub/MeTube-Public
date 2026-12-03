// Contract and runtime tests for the shell sidebar proximity effect.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, sidebarCss, sidebarSource] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/line-sidebar.css'), read('js/line-sidebar.js')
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

function rect(top, height = 46) {
  return { top, left: 0, width: 232, height, bottom: top + height, right: 232, x: 0, y: top };
}

function sidebarFixture(options = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, options);
  const frames = frameFixture(window);
  if ('ResizeObserver' in window) window.ResizeObserver = undefined;
  window.document.body.innerHTML = `
    <aside class="sidebar">
      <nav aria-label="主导航" data-line-sidebar>
        <a id="home" class="active" data-nav="home">首页推荐</a>
        <a id="library" data-nav="library">全部视频</a>
        <a id="admin" data-nav="admin" hidden>管理后台</a>
      </nav>
    </aside>`;
  const nav = window.document.querySelector('nav');
  const links = [...nav.querySelectorAll('a')];
  nav.getBoundingClientRect = () => rect(100, 600);
  links.forEach((link, index) => {
    link.getBoundingClientRect = () => rect(100 + index * 200);
  });

  window.eval(sidebarSource);
  const effect = link => Number(link.style.getPropertyValue('--ls-effect'));
  return {
    window, nav, links, frames, media, effect,
    api: window.meTubeLineSidebar,
    enter(y) { nav.dispatchEvent(new window.MouseEvent('pointerenter', { clientY: y })); },
    move(y) { nav.dispatchEvent(new window.MouseEvent('pointermove', { clientY: y })); },
    leave() { nav.dispatchEvent(new window.MouseEvent('pointerleave')); }
  };
}

test('the shell sidebar ships scoped assets and keeps navigation semantics', () => {
  assert.match(indexHtml, /line-sidebar\.css\?v=ls3/);
  assert.match(indexHtml, /line-sidebar\.js\?v=ls3/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /<nav aria-label="主导航" data-line-sidebar>/);
  assert.ok(indexHtml.indexOf('line-sidebar.js?v=ls3') < indexHtml.indexOf('app.js?v=interact35'));
  assert.match(sidebarCss, /--ls-effect/);
  assert.match(sidebarCss, /\.ls-marker/);
  assert.match(sidebarCss, /height: calc\(6px \+ var\(--ls-effect\) \* 14px\)/);
  assert.doesNotMatch(sidebarCss, /data-line-sidebar\] > a::after/);
  assert.match(sidebarCss, /body\.sidebar-collapsed/);
  assert.match(sidebarCss, /prefers-reduced-motion: reduce/);
  assert.match(sidebarCss, /@media \(hover: none\), \(pointer: coarse\), \(max-width: 900px\)/);
  assert.match(sidebarSource, /version: '1\.0\.1'/);
  assert.match(sidebarSource, /ls-marker/);
  assert.match(sidebarSource, /BASE_ACTIVE = 0\.35/);
  assert.match(sidebarSource, /1 - Math\.exp\(-dt \/ SMOOTH_MS\)/);
  assert.match(sidebarSource, /MutationObserver/);
  assert.match(sidebarSource, /ResizeObserver/);
  assert.doesNotMatch(sidebarSource, /webgl|WebGL|shader/i);
  assert.match(appJs, /window\.meTubeLineSidebar\?\.mount\(document\)/);
  assert.match(appJs, /window\.meTubeLineSidebar\?\.unmount\(\)/);
});

test('mount seeds the active row and eases the nearest row toward the pointer', () => {
  const fixture = sidebarFixture();
  assert.equal(fixture.api.version, '1.0.1');
  assert.equal(fixture.api.mount(fixture.window.document), 3);
  assert.ok(fixture.nav.classList.contains('is-line-ready'));
  assert.equal(fixture.effect(fixture.links[0]), 0.35);
  assert.equal(fixture.effect(fixture.links[1]), 0);
  assert.equal(fixture.effect(fixture.links[2]), 0, 'the hidden admin row stays still');
  assert.equal(fixture.frames.size, 0);
  for (const link of fixture.links) {
    const marker = link.querySelector('.ls-marker');
    assert.ok(marker, 'each row gets its own marker');
    assert.equal(marker.getAttribute('aria-hidden'), 'true');
  }

  fixture.enter(323);
  assert.equal(fixture.frames.size, 1);
  framesTo(fixture, 100);
  assert.ok(fixture.effect(fixture.links[1]) > 0.95, 'the second row reaches full proximity');
  assert.ok(fixture.effect(fixture.links[0]) >= 0.34 && fixture.effect(fixture.links[0]) < 0.36, 'the active row holds its base');
  assert.equal(fixture.effect(fixture.links[2]), 0);
  assert.equal(fixture.frames.size, 0, 'the loop stops once settled');

  fixture.move(123);
  framesTo(fixture, 100, 3000);
  assert.ok(fixture.effect(fixture.links[0]) > 0.95, 'the first row takes over near the pointer');
  assert.ok(fixture.effect(fixture.links[1]) < 0.05, 'the second row releases');
});

test('leaving returns to the active baseline and mounting twice is idempotent', () => {
  const fixture = sidebarFixture();
  assert.equal(fixture.api.mount(fixture.window.document), 3);
  fixture.enter(323);
  framesTo(fixture, 100);
  assert.equal(fixture.api.mount(fixture.window.document), 3);
  assert.ok(fixture.effect(fixture.links[1]) > 0.95, 'a repeated mount does not reset the loop');

  fixture.leave();
  framesTo(fixture, 100, 3000);
  assert.equal(fixture.effect(fixture.links[1]), 0);
  assert.ok(Math.abs(fixture.effect(fixture.links[0]) - 0.35) < 0.001);
  assert.equal(fixture.frames.size, 0);
});

test('reduced motion, coarse pointers and narrow layouts keep the static rows', () => {
  for (const options of [{ reduced: true }, { coarse: true }, { narrow: true }]) {
    const fixture = sidebarFixture(options);
    fixture.api.mount(fixture.window.document);
    fixture.enter(173);
    assert.equal(fixture.frames.size, 0, `${JSON.stringify(options)} does not start a loop`);
    assert.equal(fixture.effect(fixture.links[1]), 0);
    assert.ok(Math.abs(fixture.effect(fixture.links[0]) - 0.35) < 0.001);
  }

  const fixture = sidebarFixture({ reduced: true });
  fixture.api.mount(fixture.window.document);
  fixture.enter(173);
  fixture.media.toggle('reduced-motion', false);
  fixture.move(123);
  framesTo(fixture, 100);
  assert.ok(fixture.effect(fixture.links[0]) > 0.95, 'lifting reduced motion resumes proximity');
});

test('the collapsed rail ignores proximity and the toggle refreshes immediately', () => {
  const fixture = sidebarFixture();
  fixture.api.mount(fixture.window.document);
  fixture.window.document.body.classList.add('sidebar-collapsed');
  fixture.enter(323);
  assert.equal(fixture.frames.size, 0);
  assert.equal(fixture.effect(fixture.links[1]), 0);

  const toggle = fixture.window.document.createElement('button');
  toggle.dataset.action = 'toggle-sidebar';
  fixture.window.document.body.appendChild(toggle);
  fixture.window.document.body.classList.remove('sidebar-collapsed');
  toggle.click();
  assert.equal(fixture.frames.size, 1, 'the toggle schedules a geometry refresh');
  framesTo(fixture, 1);
  assert.ok(fixture.effect(fixture.links[1]) > 0.99, 'the expanded rail applies the cached pointer immediately');
});

test('unmount clears inline state, observers and listeners; active changes wake the loop', async () => {
  const fixture = sidebarFixture();
  fixture.api.mount(fixture.window.document);
  fixture.links[0].classList.remove('active');
  fixture.links[1].classList.add('active');
  await new Promise(resolve => setTimeout(resolve, 10));
  framesTo(fixture, 100);
  assert.ok(fixture.effect(fixture.links[0]) < 0.05);
  assert.ok(Math.abs(fixture.effect(fixture.links[1]) - 0.35) < 0.001);

  fixture.enter(323);
  framesTo(fixture, 100, 3000);
  fixture.api.unmount();
  assert.equal(fixture.nav.classList.contains('is-line-ready'), false);
  assert.equal(fixture.nav.classList.contains('is-line-moving'), false);
  for (const link of fixture.links) {
    assert.equal(link.style.getPropertyValue('--ls-effect'), '');
    assert.equal(link.querySelector('.ls-marker'), null, 'markers leave with the effect');
  }
  assert.equal(fixture.frames.size, 0);

  fixture.move(123);
  assert.equal(fixture.frames.size, 0);
  fixture.links[0].classList.add('active');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fixture.frames.size, 0);
});
