// Offline tests for the decrypted headings and the home hero image trail.
// No browser, network, real timers or real animation frames are required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [decryptSource, trailSource, decryptCss, trailCss, cyberCss, appSource, indexHtml] = await Promise.all([
  read('js/decrypt-text.js'),
  read('js/image-trail.js'),
  read('css/decrypt-text.css'),
  read('css/image-trail.css'),
  read('css/cyber-ui.css'),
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

function pointer(window, target, type, init = {}) {
  const event = new window.PointerEvent(type, {
    bubbles: type !== 'pointerenter',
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

function decryptFixture({ fine = true, reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const document = window.document;
  const intervals = new Map();
  let id = 0;
  window.setInterval = (callback, ms) => { intervals.set(++id, { callback, ms }); return id; };
  window.clearInterval = which => intervals.delete(which);
  document.body.innerHTML = '<main id="main"><div class="page-heading"><h1 data-text="视频库"><span class="decrypt-text" data-decrypt>视频库</span></h1></div></main>';
  const main = document.getElementById('main');
  const heading = main.querySelector('h1');
  const visual = main.querySelector('[data-decrypt]');
  Object.defineProperty(heading, 'offsetHeight', { configurable: true, value: 64 });
  window.eval(decryptSource);
  const tick = () => {
    for (const [timerId, timer] of [...intervals]) {
      timer.callback();
      if (!intervals.has(timerId)) continue;
    }
  };
  return {
    window, document, main, heading, visual, intervals, media, api: window.meTubeDecrypt,
    tick,
    sr: () => main.querySelector('.decrypt-sr')
  };
}

test('Decrypted text keeps the real title readable while the decorative copy resolves', async () => {
  const f = decryptFixture();
  try {
    f.api.mount(f.main);
    f.api.mount(f.main);
    assert.equal(f.main.querySelectorAll('.decrypt-sr').length, 1, 'a repeated mount adds only one readable copy');
    assert.equal(f.sr().textContent, '视频库', 'the readable copy is the real title');
    assert.equal(f.visual.getAttribute('aria-hidden'), 'true');
    assert.equal(f.visual.dataset.decryptMounted, 'true');
    assert.equal(f.heading.getAttribute('aria-label'), '视频库', 'the heading keeps the exact real title as its accessible name');
    assert.ok(f.visual.classList.contains('is-decrypting'));
    assert.equal(f.intervals.size, 1, 'one reveal timer per visual title');
    assert.equal(f.heading.style.minHeight, '64px', 'the measured heading height prevents a layout jump');

    for (let i = 0; i < 40 && f.intervals.size; i++) f.tick();
    assert.equal(f.intervals.size, 0);
    assert.equal(f.visual.textContent, '视频库', 'the final title is exact, never a scrambled string');
    assert.equal(f.visual.classList.contains('is-decrypting'), false);
    assert.equal(f.heading.style.minHeight, '', 'the temporary height is removed');
    assert.equal(f.sr().textContent, '视频库');

    pointer(f.window, f.heading, 'pointerenter');
    assert.equal(f.intervals.size, 1, 'a fine pointer can replay the reveal after it settles');
    f.api.unmount(f.main);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.visual.textContent, '视频库');
    assert.equal(f.visual.getAttribute('aria-hidden'), null);
    assert.equal('decryptMounted' in f.visual.dataset, false);
    assert.equal(f.heading.getAttribute('aria-label'), null, 'unmount restores the original heading attributes');
    assert.equal(f.sr(), null, 'unmount removes the generated readable copy');
    pointer(f.window, f.heading, 'pointerenter');
    assert.equal(f.intervals.size, 0, 'unmount removes the pointer listener');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Decrypted text never animates for reduced motion and still exposes the real title', async () => {
  const f = decryptFixture({ reduced: true });
  try {
    f.api.mount(f.main);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.visual.classList.contains('is-decrypting'), false);
    assert.equal(f.visual.textContent, '视频库');
    assert.equal(f.sr().textContent, '视频库');
    assert.equal(f.heading.getAttribute('aria-label'), '视频库');
    assert.equal(f.heading.style.minHeight, '');
    pointer(f.window, f.heading, 'pointerenter');
    assert.equal(f.intervals.size, 0, 'hover cannot bypass the reduced-motion preference');
    f.media.toggle('reduced', false);
    pointer(f.window, f.heading, 'pointerenter');
    assert.equal(f.intervals.size, 1, 'turning reduced motion off restores the hover reveal');
    f.api.unmount(f.main);
  } finally {
    await f.window.happyDOM.close();
  }
});

function trailFixture({ fine = true, reduced = false } = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, { fine, reduced });
  const frames = frameFixture(window);
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  const document = window.document;
  document.body.innerHTML = '<main id="main"><section class="spotlight" data-image-trail></section></main>';
  const main = document.getElementById('main');
  const root = main.querySelector('[data-image-trail]');
  setBox(root, box(0, 0, 600, 276));
  window.eval(trailSource);
  return {
    window, document, main, root, frames, media, api: window.meTubeImageTrail,
    layer: () => root.querySelector('.image-trail-layer'),
    items: () => [...root.querySelectorAll('.image-trail-item')],
    setNow(value) { now = value; }
  };
}

test('Image trail spawns real artwork along a fine pointer and clears every frame on unmount', async () => {
  const f = trailFixture();
  try {
    f.api.mount(f.main, ['/art/a.jpg', '/art/b.jpg']);
    f.api.mount(f.main, ['/art/a.jpg', '/art/b.jpg']);
    assert.equal(f.root.querySelectorAll('.image-trail-layer').length, 1, 'a repeated mount adds one overlay');
    assert.ok(f.root.classList.contains('is-image-trail-ready'));
    assert.equal(f.items().length, 0, 'nothing is spawned before the pointer moves');

    pointer(f.window, f.root, 'pointermove', { clientX: 100, clientY: 80 });
    f.setNow(200);
    pointer(f.window, f.root, 'pointermove', { clientX: 220, clientY: 140 });
    assert.equal(f.items().length, 1);
    assert.equal(f.items()[0].getAttribute('src'), '/art/a.jpg');
    assert.equal(f.frames.size, 1, 'one RAF drives every trail image');

    f.setNow(300);
    f.frames.run(300);
    const first = f.items()[0];
    assert.match(first.style.transform, /rotate\(/);
    assert.match(first.style.transform, /scale\(/);
    assert.ok(Number(first.style.opacity) > 0);

    f.setNow(460);
    pointer(f.window, f.root, 'pointermove', { clientX: 380, clientY: 60 });
    assert.equal(f.items().length, 2);
    assert.equal(f.items()[1].getAttribute('src'), '/art/b.jpg', 'the real artwork pool cycles');

    for (let i = 0; i < 18; i++) {
      f.setNow(560 + i * 100);
      pointer(f.window, f.root, 'pointermove', { clientX: 80 + (i % 6) * 80, clientY: 50 + (i % 2) * 140 });
    }
    assert.equal(f.items().length, 14, 'the trail caps its decorative image count');

    f.setNow(3300);
    f.frames.run(3300);
    assert.equal(f.items().length, 0, 'every trail image expires');
    assert.equal(f.frames.size, 0, 'the loop stops once the trail is empty');

    f.api.unmount(f.main);
    assert.equal(f.layer(), null);
    assert.equal(f.root.classList.contains('is-image-trail-ready'), false);
    pointer(f.window, f.root, 'pointermove', { clientX: 200, clientY: 100 });
    assert.equal(f.frames.size, 0, 'unmount removes the pointer listeners');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('Image trail stays off for coarse or reduced pointers and clears live particles when they change', async () => {
  const reduced = trailFixture({ reduced: true });
  try {
    reduced.api.mount(reduced.main, ['/art/a.jpg']);
    pointer(reduced.window, reduced.root, 'pointermove', { clientX: 100, clientY: 80 });
    reduced.setNow(200);
    pointer(reduced.window, reduced.root, 'pointermove', { clientX: 220, clientY: 140 });
    assert.equal(reduced.items().length, 0);
    assert.equal(reduced.frames.size, 0);

    reduced.media.toggle('reduced', false);
    pointer(reduced.window, reduced.root, 'pointermove', { clientX: 240, clientY: 100 });
    reduced.setNow(400);
    pointer(reduced.window, reduced.root, 'pointermove', { clientX: 340, clientY: 180 });
    assert.equal(reduced.items().length, 1, 'leaving reduced motion restores the trail');

    reduced.media.toggle('fine', false);
    assert.equal(reduced.items().length, 0, 'a coarse pointer clears existing decoration');
    assert.equal(reduced.frames.size, 0);
    reduced.api.unmount(reduced.main);
  } finally {
    await reduced.window.happyDOM.close();
  }

  const empty = trailFixture();
  try {
    empty.api.mount(empty.main, []);
    assert.equal(empty.layer(), null, 'no real image pool means no overlay');
    assert.equal(empty.root.classList.contains('is-image-trail-ready'), false);
  } finally {
    await empty.window.happyDOM.close();
  }
});

test('Both effects stay wired to the real SPA templates and scoped CSS', () => {
  assert.match(indexHtml, /decrypt-text\.css\?v=decrypt1/);
  assert.match(indexHtml, /image-trail\.css\?v=trail1/);
  assert.match(indexHtml, /decrypt-text\.js\?v=decrypt1/);
  assert.match(indexHtml, /image-trail\.js\?v=trail1/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /cyber-ui\.css\?v=cyber7/);

  assert.match(appSource, /class="decrypt-text" data-decrypt/);
  assert.match(appSource, /function pageHead\(title,subtitle,action=''\)[\s\S]*?data-decrypt/);
  assert.match(appSource, /class="watch-copy"><h1[^>]*><span class="decrypt-text" data-decrypt>/);
  assert.doesNotMatch(appSource, /class="spotlight" data-image-trail/, 'the cinema hero has no thumbnail trail over the artwork');
  assert.match(appSource, /meTubeDecrypt\?\.mount\(root\)/);
  assert.doesNotMatch(appSource, /meTubeImageTrail\?\.mount\(root,features\.map\(f=>imagePath\(artworks\[f\.art\]\.file\)\)\)/);
  assert.ok((appSource.match(/meTubeDecrypt\?\.unmount/g) || []).length >= 3, 'every route exit unmounts decrypted headings');
  assert.ok((appSource.match(/meTubeImageTrail\?\.unmount/g) || []).length >= 3, 'every route exit unmounts the trail');

  assert.match(decryptSource, /aria-hidden/);
  assert.match(decryptSource, /setAttribute\('aria-label', text\)/);
  assert.doesNotMatch(decryptSource, /innerHTML/, 'scrambled characters never pass through HTML parsing');
  assert.match(decryptSource, /textContent = text/);
  assert.match(decryptSource, /prefers-reduced-motion/);
  assert.match(decryptCss, /\.decrypt-sr\s*\{[\s\S]*?position:\s*absolute/);
  assert.match(decryptCss, /\.decrypt-text\.is-decrypting\s*\{[\s\S]*?text-shadow:/);
  assert.match(decryptCss, /@media \(prefers-reduced-motion: reduce\)/);

  assert.match(trailSource, /requestAnimationFrame/);
  assert.match(trailSource, /cancelAnimationFrame/);
  assert.match(trailCss, /\.image-trail-layer\s*\{[\s\S]*?z-index:\s*1[\s\S]*?pointer-events:\s*none/);
  assert.match(trailCss, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(trailCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(cyberCss, /\.home-experience \.spotlight-bottom\{[^}]*pointer-events:none[^}]*\}/, 'the full-width hero footer never blocks the CTA');
  assert.match(cyberCss, /\.home-experience \.spotlight-bottom>\*\{pointer-events:auto\}/, 'hero dots and paging stay clickable');
});
