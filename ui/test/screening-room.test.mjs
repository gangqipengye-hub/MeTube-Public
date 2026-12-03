// Contract and runtime tests for the independent screening room page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, roomCss, petalsSource] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/screening-room.css'), read('js/screening-petals.js')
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
    const entry = { query, matches: query.includes('reduced-motion') ? reduced : false, listeners: new Set() };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggleReduced = value => {
    const entry = entries.find(item => item.query.includes('reduced-motion'));
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { toggleReduced };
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

function canvasContext() {
  const calls = [];
  const record = name => (...args) => { calls.push([name, ...args]); };
  return {
    calls,
    fillStyle: '',
    clearRect: record('clearRect'),
    save: record('save'),
    restore: record('restore'),
    translate: record('translate'),
    rotate: record('rotate'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    ellipse: record('ellipse'),
    fill: record('fill'),
    setTransform: record('setTransform')
  };
}

function petalsFixture({ reduced = false, canvas = true, width = 800, height = 500 } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { reduced });
  const frames = frameFixture(window);
  const context = canvas ? canvasContext() : null;
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => context
  });
  window.devicePixelRatio = 3;
  let ioCallback = null;
  let ioDisconnects = 0;
  let roDisconnects = 0;
  window.IntersectionObserver = class {
    constructor(callback) { ioCallback = callback; }
    observe() {}
    disconnect() { ioDisconnects++; }
  };
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() { roDisconnects++; }
  };
  const document = window.document;
  document.body.innerHTML = '<main id="main"><section class="screening-hero"><canvas data-screening-petals></canvas></section></main>';
  const main = document.getElementById('main');
  const hero = main.querySelector('.screening-hero');
  const canvasEl = main.querySelector('canvas');
  Object.defineProperty(hero, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 })
  });
  window.eval(petalsSource);
  return {
    window, document, main, hero, canvasEl, context, media, frames,
    api: window.meTubeScreeningPetals,
    intersect(value) { ioCallback([{ isIntersecting: value }]); },
    get ioDisconnects() { return ioDisconnects; },
    get roDisconnects() { return roDisconnects; }
  };
}

test('the screening route ships its own scoped page, styles and petals module', () => {
  assert.match(indexHtml, /screening-room\.css\?v=room6/);
  assert.match(indexHtml, /screening-petals\.js\?v=petals3/);
  assert.match(indexHtml, /screening-stage\.js\?v=stage2/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /href="#screening" data-nav="screening" aria-label="温馨放映室"/);
  assert.match(appJs, /screening:"温馨放映室"/);
  assert.match(appJs, /screening:'正在布置放映室'/);
  assert.match(appJs, /route==='screening'\)html=await screening\(\)/);
  assert.match(appJs, /route==='screening'\)\{window\.meTubeScreeningPetals\?\.mount\(\$\('#main'\)\);window\.meTubeScreeningStage\?\.mount\(\$\('#main'\)\);window\.meTubeScreeningReel\?\.mount\(\$\('#main'\)\);window\.meTubeScreeningStars\?\.mount\(\$\('#main'\)\);window\.meTubeScreeningTheater\?\.mount\(\$\('#main'\)\);\}/);
  assert.ok((appJs.match(/window\.meTubeScreeningPetals\?\.unmount/g) || []).length >= 3, 'route change, auth and error paths all clean up petals');
  assert.ok((appJs.match(/window\.meTubeScreeningStage\?\.unmount/g) || []).length >= 3, 'route change, auth and error paths all clean up stage listeners');
  assert.match(appJs, /const mainRoutes=\[.*'screening'/);

  assert.match(roomCss, /\.screening-page \{/);
  assert.match(roomCss, /\.screening-hero \{/);
  assert.match(roomCss, /backdrop-filter: blur\(12px\)/);
  assert.match(roomCss, /prefers-reduced-motion: reduce/);
  assert.match(roomCss, /@media \(max-width: 760px\)/);
  assert.doesNotMatch(roomCss, /\.screening-stats-section \.screening-numbers \{ grid-template-columns: 1fr; \}/, 'the four numbers stay two-up on narrow phones');
  assert.match(roomCss, /body\[data-page="screening"\] \.scene-dock \{ display: none; \}/, 'the fixed scene dock does not cover posters on phones');

  assert.match(petalsSource, /window\.meTubeScreeningPetals = \{ mount, unmount \}/);
  assert.match(petalsSource, /Math\.min\(1\.5, window\.devicePixelRatio \|\| 1\)/);
  assert.match(appJs, /Math\.min\(1\.5,window\.devicePixelRatio\|\|1\)/);
  assert.match(appJs, /now-lastPaint<15/);
});

test('the renderer reads real stats and recent videos and reuses local artwork', () => {
  const start = appJs.indexOf('async function screening()');
  const end = appJs.indexOf('function pageHead', start);
  const source = appJs.slice(start, end);
  assert.ok(start > 0 && end > start, 'the screening renderer is present');
  assert.match(source, /Promise\.allSettled\(\[api\('\/stats'\),api\('\/videos\?size=6'\)\]\)/);
  assert.match(source, /state\.homeVideos=recent/);
  assert.match(source, /syncSidebarStatus\(stats\)/);
  assert.match(source, /data-screening-petals/);
  assert.match(source, /data-screening-drift="0.12"/);
  assert.match(source, /data-screening-tilt="5"/);
  assert.match(source, /data-screening-tilt="4" data-screening-drift="0.04"/);
  assert.match(source, /data-screening-drift="0.05" data-glare/);
  assert.match(source, /screening-button primary" data-specular[^>]*data-magnet/);
  assert.match(source, /screening-frame-label/);
  assert.match(source, /data-action="artwork" data-index="\$\{poster\.art\}"/);
  assert.match(source, /data-count="\$\{plays\}"/);
  assert.match(source, /screening-numbers/);
  assert.match(source, /recent\.map\(v=>videoCard\(v,\{showAvatar:false\}\)\)/);
  assert.doesNotMatch(source, /128|342|520/, 'the landing page demo numbers are not copied');
});

test('the film strip becomes a hover accordion only on wide fine pointers', () => {
  assert.match(roomCss, /\.screening-filmstrip \{ display: grid; grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); gap: 10px; \}/, 'the grid stays the default');
  assert.match(roomCss, /@media \(min-width: 1201px\) and \(hover: hover\) and \(pointer: fine\)/);
  assert.match(roomCss, /\.screening-filmstrip \{ display: flex; gap: 10px; height: clamp\(300px, 30vw, 420px\); \}/);
  assert.match(roomCss, /flex-grow: 5\.4/);
  assert.match(roomCss, /\.screening-frame:focus-visible/);
  assert.match(roomCss, /grayscale\(\.62\) saturate\(\.82\) brightness\(\.8\)/);
  assert.match(roomCss, /\.screening-filmstrip:hover \.screening-frame:not\(:hover\) img/);
  assert.match(roomCss, /\.screening-frame-bar \{\s*display: none;/s, 'the bar is hidden in the grid fallback');
  assert.match(roomCss, /\.screening-frame-bar \{\s*display: block;/s, 'the bar is enabled in the accordion');
  assert.match(roomCss, /prefers-reduced-motion: reduce/);
  assert.match(appJs, /screening-frame-bar/);
  assert.match(appJs, /screening-frame-title/);
  assert.match(appJs, /悬停展开某一格/);
  assert.doesNotMatch(appJs, /data-accordion-gallery/, 'the effect stays CSS-only and does not add unused hooks');
});

test('petals animate only on a visible hero and clean up every observer and listener', async () => {
  const f = petalsFixture();
  try {
    f.api.mount(f.main);
    assert.equal(f.canvasEl.width, 1200, '3x DPR is capped at 1.5');
    assert.equal(f.canvasEl.height, 750);
    assert.equal(f.canvasEl.style.width, '800px');
    assert.equal(f.frames.size, 1, 'one animation loop starts on mount');
    f.frames.run(16);
    const painted = f.context.calls.filter(([name]) => name === 'ellipse').length;
    assert.ok(painted > 0, 'petals are painted on the canvas');
    assert.equal(f.context.calls.filter(([name]) => name === 'moveTo').length, painted,
      'each petal opens its own subpath so the batched fill never chains connecting wedges');
    assert.equal(f.frames.size, 1, 'the loop schedules exactly one next frame');

    f.frames.run(30);
    assert.equal(f.context.calls.filter(([name]) => name === 'ellipse').length, painted, 'frames under 15ms are skipped to cap paint cost');
    assert.equal(f.frames.size, 1, 'skipped frames still keep the loop alive');
    f.frames.run(46);
    assert.ok(f.context.calls.filter(([name]) => name === 'ellipse').length > painted, 'the next 60fps slot paints again');

    f.intersect(false);
    assert.equal(f.frames.size, 0, 'an offscreen hero pauses the loop');
    f.intersect(true);
    assert.equal(f.frames.size, 1, 'returning to the hero resumes it');

    f.api.mount(f.main);
    assert.equal(f.frames.size, 1, 'a repeated mount replaces the previous loop instead of stacking');
    assert.ok(f.ioDisconnects >= 1 && f.roDisconnects >= 1);

    f.api.unmount();
    assert.equal(f.frames.size, 0);
    f.document.dispatchEvent(new f.window.Event('visibilitychange'));
    f.window.dispatchEvent(new f.window.Event('resize'));
    assert.equal(f.frames.size, 0, 'unmount removes visibility and resize listeners');
    assert.equal(f.canvasEl.getAttribute('data-screening-petals'), '', 'the canvas element stays in the DOM for the next mount');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('petals honour reduced motion with a static frame and tolerate a missing canvas', async () => {
  const reduced = petalsFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main);
    assert.equal(reduced.frames.size, 0, 'reduced motion never starts an animation loop');
    assert.ok(reduced.context.calls.some(([name]) => name === 'ellipse'), 'one static frame is still painted');
    reduced.media.toggleReduced(false);
    assert.equal(reduced.frames.size, 1, 'leaving reduced motion starts the loop');
    reduced.media.toggleReduced(true);
    assert.equal(reduced.frames.size, 0, 'entering reduced motion pauses the loop again');
    reduced.api.unmount();
  } finally {
    await reduced.window.happyDOM.close();
  }

  const noCanvas = petalsFixture({ canvas: false });
  try {
    assert.doesNotThrow(() => noCanvas.api.mount(noCanvas.main));
    assert.equal(noCanvas.frames.size, 0);
  } finally {
    await noCanvas.window.happyDOM.close();
  }
});

test('the artwork framing arrives through CSSOM, never as a style attribute', async () => {
  assert.doesNotMatch(appJs, /style="/, 'no template writes a style attribute, which this site CSP would drop whole');
  assert.equal((appJs.match(/data-art-position="\$\{[a-zA-Z.]+\.position\}"/g) || []).length, 5,
    'every framed image carries its hint as data');
  assert.match(appJs, /hydrateDurations\(\);hydrateArtFraming\(\$\('#main'\)\);hydrateGauges/,
    'the room hydrates the framing in the same pass as the durations');

  const start = appJs.indexOf('function hydrateArtFraming');
  assert.ok(start > 0, 'the helper is present');
  const source = appJs.slice(start, appJs.indexOf('\n', appJs.indexOf('}', start)));
  assert.match(source, /img\.style\.objectPosition=img\.dataset\.artPosition/, 'it writes through the style object');

  const window = makeWindow();
  try {
    const hydrate = new Function(`${source};return hydrateArtFraming;`)();
    window.document.body.innerHTML =
      '<img data-art-position="65% 38%"><img data-art-position="50% 22%"><span data-art-position="10% 10%"></span>';
    hydrate(window.document.body);
    const [first, second, notAnImage] = [...window.document.querySelectorAll('[data-art-position]')];
    assert.equal(first.style.objectPosition, '65% 38%', 'the hint lands');
    assert.equal(second.style.objectPosition, '50% 22%', 'each image gets its own');
    assert.equal(notAnImage.style.objectPosition, '', 'only images are framed');
    assert.equal(first.getAttribute('data-art-position'), '65% 38%', 'the data stays for the next render');
  } finally {
    await window.happyDOM.close();
  }
});
