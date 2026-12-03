// Offline tests for the page header title shine (React Bits Shiny Text port).
// No browser, network, real timers or animation frames are required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [shinySource, shinyCss, appSource, indexHtml] = await Promise.all([
  read('js/shiny-title.js'),
  read('css/shiny-title.css'),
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

function mediaFixture(window, { reduced = false, fine = true } = {}) {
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

function pointer(window, target, type) {
  target.dispatchEvent(new window.PointerEvent(type, {
    bubbles: type !== 'pointerenter',
    cancelable: true,
    pointerType: 'mouse'
  }));
}

function shineFixture({ reduced = false, fine = true } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced, fine });
  const observers = [];
  window.IntersectionObserver = class {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.elements = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(element) { this.elements.push(element); }
    disconnect() { this.disconnected = true; }
  };
  const document = window.document;
  document.body.innerHTML = `
    <main id="main">
      <div class="page-heading"><div><h1 data-text="视频库"><span class="decrypt-text" data-decrypt>视频库</span></h1><p>全部本地视频</p></div></div>
      <div class="discover-heading"><h1 aria-label="今天看点什么"><span class="rb-blur-piece rb-title-accent" aria-hidden="true">看点什么</span></h1></div>
      <div class="watch-copy"><h1><span class="decrypt-text" data-decrypt>一段视频标题</span></h1></div>
    </main>`;
  const main = document.getElementById('main');
  const host = main.querySelector('.page-heading .decrypt-text');
  const accent = main.querySelector('.rb-title-accent');
  const watch = main.querySelector('.watch-copy .decrypt-text');
  window.eval(shinySource);
  return {
    window, document, main, host, accent, watch, media, observers,
    api: window.meTubeShinyTitle,
    classOf: element => element.classList.contains('is-shiny-title')
  };
}

test('Page header titles get one bounded shine layer that replays on a fine pointer', async () => {
  const f = shineFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.classOf(f.host), true, 'the real page title carries the sweep class');
    assert.equal(f.classOf(f.accent), false, 'the home blur-piece title keeps its entrance animation');
    assert.equal(f.classOf(f.watch), false, 'watch titles stay plain');
    assert.equal(f.observers.length, 1, 'a repeated mount observes the title once');
    assert.deepEqual(f.observers[0].elements, [f.host]);

    let reflows = 0;
    Object.defineProperty(f.host, 'offsetWidth', { configurable: true, get: () => { reflows += 1; return 120; } });
    pointer(f.window, f.host, 'pointerenter');
    assert.equal(reflows, 1, 'a hover replays the pass through a forced reflow');
    assert.equal(f.host.classList.contains('is-shiny-restart'), false, 'the restart marker never lingers');

    f.media.toggle('fine', false);
    pointer(f.window, f.host, 'pointerenter');
    assert.equal(reflows, 1, 'a coarse pointer cannot restart the sweep');
    f.media.toggle('fine', true);

    f.observers[0].callback([{ isIntersecting: false }]);
    assert.equal(f.host.classList.contains('is-shiny-paused'), true, 'offscreen titles stop spending paint');
    f.observers[0].callback([{ isIntersecting: true }]);
    assert.equal(f.host.classList.contains('is-shiny-paused'), false);

    f.api.unmount(f.main);
    assert.equal(f.classOf(f.host), false);
    assert.equal(f.observers[0].disconnected, true, 'unmount disconnects the visibility observer');
    pointer(f.window, f.host, 'pointerenter');
    assert.equal(reflows, 1, 'unmount removes the pointer listener');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Reduced motion keeps the static gradient and never builds a sweep', async () => {
  const reduced = shineFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main);
    assert.equal(reduced.classOf(reduced.host), false);
    assert.equal(reduced.observers.length, 0);
    reduced.media.toggle('reduced', false);
    reduced.api.mount(reduced.main);
    assert.equal(reduced.classOf(reduced.host), true, 'turning reduced motion off allows a later mount');

    reduced.media.toggle('reduced', true);
    assert.equal(reduced.classOf(reduced.host), false, 'enabling reduced motion removes a live sweep');
    assert.equal(reduced.observers[0].disconnected, true);
    reduced.api.unmount(reduced.main);
  } finally {
    await reduced.window.happyDOM.close();
  }
});

test('The shine stays wired to the real SPA templates and scoped CSS', () => {
  assert.match(indexHtml, /shiny-title\.css\?v=shiny1/);
  assert.match(indexHtml, /shiny-title\.js\?v=shiny1/);
  assert.match(indexHtml, /app\.js\?v=interact35[^"]*shiny1/);
  assert.match(indexHtml, /decrypt-text\.css\?v=decrypt1/);
  assert.match(indexHtml, /decrypt-text\.js\?v=decrypt1/);

  assert.match(appSource, /function pageHead\(title,subtitle,action=''\)[\s\S]*?class="decrypt-text" data-decrypt/);
  assert.match(appSource, /meTubeDecrypt\?\.mount\(root\);window\.meTubeShinyTitle\?\.mount\(root\)/);
  assert.ok((appSource.match(/meTubeShinyTitle\?\.unmount/g) || []).length >= 3, 'every route exit unmounts the title shine');

  assert.match(shinySource, /prefers-reduced-motion/);
  assert.match(shinySource, /pointerenter/);
  assert.match(shinySource, /IntersectionObserver/);
  assert.match(shinySource, /classList\.add\('is-shiny-title'\)/);
  assert.doesNotMatch(shinySource, /innerHTML/, 'the title text and its accessible name are never rewritten');
  assert.doesNotMatch(shinySource, /rb-title-accent/, 'the home entrance animation is not replaced by the sweep');

  assert.match(shinyCss, /\.page-heading h1 \.decrypt-text\.is-shiny-title\s*\{[\s\S]*?background-size:\s*240% 100%, 100% 100%/);
  assert.match(shinyCss, /-webkit-background-clip:\s*text/);
  assert.match(shinyCss, /@keyframes shiny-title-sweep/);
  assert.match(shinyCss, /body\[data-page\]:not\(\[data-page="auth"\]\) \.page-heading h1 \.decrypt-text\.is-shiny-title\.is-shiny-restart\s*\{\s*animation:\s*none/, 'the restart override must outrank the theme-scoped sweep');
  assert.match(shinyCss, /\.is-shiny-paused\s*\{\s*animation-play-state:\s*paused/);
  assert.match(shinyCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(shinyCss, /-webkit-text-fill-color/, 'the decrypt phase sets color and must stay visible');
});
