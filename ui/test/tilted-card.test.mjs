// Contract and runtime tests for TiltedCard (React Bits TiltedCard adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/tilted-card.css'), read('js/tilted-card.js')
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

function mediaFixture(window, { reduced = false, coarse = false } = {}) {
  const entries = new Map();
  window.matchMedia = query => {
    if (entries.has(query)) return entries.get(query);
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : (query.includes('coarse') || query.includes('hover: none') ? coarse : false),
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.set(query, entry);
    return entry;
  };
  const toggle = (key, value) => {
    for (const [q, entry] of entries) {
      if (q.includes(key)) {
        entry.matches = value;
        for (const listener of entry.listeners) listener({ matches: value });
      }
    }
  };
  return { toggle };
}

function frameFixture(window) {
  let now = 0;
  let seq = 1;
  const frames = new Map();
  window.requestAnimationFrame = fn => {
    const id = seq++;
    frames.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = id => {
    frames.delete(id);
  };
  const step = (dt = 16, count = 1) => {
    for (let i = 0; i < count; i += 1) {
      const batch = [...frames.entries()];
      if (!batch.length) break;
      frames.clear();
      now += dt;
      for (const [, fn] of batch) fn(now);
    }
  };
  return { step, pendingFrames: () => frames.size };
}

test('index.html registers TiltedCard CSS and JS in contract order with specificity/theme rules', () => {
  const cssPos = indexHtml.indexOf('static/css/tilted-card.css?v=tc1');
  const musicPos = indexHtml.indexOf('static/js/music.js');
  const jsPos = indexHtml.indexOf('static/js/tilted-card.js?v=tc1" defer');
  const appPos = indexHtml.indexOf('static/js/app.js?v=');
  assert.ok(cssPos > -1 && cssPos < musicPos, 'tilted-card.css must load before music.js');
  assert.ok(jsPos > -1 && jsPos < appPos, 'tilted-card.js must load deferred before app.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-tc1/);
  assert.match(css, /\.anime-page\s+\.anime-card\.tilted-card\[data-tc-live="1"\]:hover/);
  assert.match(css, /html\[data-glass="off"\]\s+\.tilted-card__glare/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('mounts only on eligible cards and skips skeletons, [data-holo], .depth-carousel, and [data-tilted-card="off"]', () => {
  const win = makeWindow();
  frameFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <div class="anime-page">
      <a id="card-1" class="anime-card" href="#animeDetail/1">
        <span class="anime-card-media"><img alt=""></span>
      </a>
      <span id="skel" class="anime-card anime-skeleton"></span>
      <button id="off-card" class="anime-card" data-tilted-card="off"></button>
      <div class="anime-detail-cover" id="hero-cover"></div>
    </div>
    <div class="watch-related">
      <article id="rel-1" class="video-card compact-card"><a class="cover" href="#watch/1"></a></article>
    </div>
    <section data-holo="1">
      <article id="holo-skipped" data-tilted-card="1"></article>
    </section>
    <div class="depth-carousel">
      <div id="depth-skipped" data-tilted-card="1"></div>
    </div>
  `;

  win.eval(source);
  const api = win.meTubeTiltedCard;
  assert.equal(api.count(), 3);
  assert.equal(win.document.getElementById('card-1').getAttribute('data-tc-live'), '1');
  assert.ok(win.document.querySelector('#card-1 .anime-card-media > .tilted-card__glare'));
  assert.ok(win.document.querySelector('#hero-cover > .tilted-card__glare'));
  assert.ok(win.document.querySelector('#rel-1 .cover > .tilted-card__glare'));
  assert.equal(win.document.getElementById('skel').hasAttribute('data-tc-live'), false);
  assert.equal(win.document.getElementById('off-card').hasAttribute('data-tc-live'), false);
  assert.equal(win.document.getElementById('holo-skipped').hasAttribute('data-tc-live'), false);
  assert.equal(win.document.getElementById('depth-skipped').hasAttribute('data-tc-live'), false);

  win.close();
});

test('pointer tracking updates 3D tilt vars & glare, springs back on leave, and stops idle rAF', () => {
  const win = makeWindow();
  const raf = frameFixture(win);
  mediaFixture(win);
  win.document.body.innerHTML = `
    <div class="anime-page">
      <a id="card" class="anime-card" href="#animeDetail/1">
        <span class="anime-card-media"></span>
      </a>
    </div>
  `;
  const card = win.document.getElementById('card');
  card.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 350, width: 200, height: 250 });

  win.eval(source);

  // Move to top-right quadrant -> positive ry, positive rx (tilting toward pointer)
  card.dispatchEvent(new win.PointerEvent('pointermove', { clientX: 280, clientY: 120, pointerType: 'mouse' }));
  assert.equal(card.getAttribute('data-tc-active'), 'true');
  assert.ok(raf.pendingFrames() > 0, 'active pointer hover schedules spring rAF');

  raf.step(16, 15);
  const rx = parseFloat(card.style.getPropertyValue('--tc-rx'));
  const ry = parseFloat(card.style.getPropertyValue('--tc-ry'));
  const gx = card.style.getPropertyValue('--tc-glare-x');
  assert.ok(rx > 0, `expected positive rx toward top edge, got ${rx}`);
  assert.ok(ry > 0, `expected positive ry toward right edge, got ${ry}`);
  assert.equal(gx, '90.0%');

  // Leave -> enters settling phase, converges cleanly to rest and cancels rAF
  card.dispatchEvent(new win.PointerEvent('pointerleave', { pointerType: 'mouse' }));
  assert.equal(card.getAttribute('data-tc-settling'), 'true');
  raf.step(16, 60);

  assert.equal(card.hasAttribute('data-tc-active'), false);
  assert.equal(card.hasAttribute('data-tc-settling'), false);
  assert.equal(card.style.getPropertyValue('--tc-rx'), '');
  assert.equal(raf.pendingFrames(), 0, 'rAF loop stops once all cards settle');

  win.close();
});

test('reduced-motion and coarse pointers disable tilt and dynamically recover when toggled off; unmount cleans up', () => {
  const win = makeWindow();
  frameFixture(win);
  const media = mediaFixture(win, { reduced: true });
  win.document.body.innerHTML = `<div class="anime-page"><a id="card" class="anime-card"><span class="anime-card-media"></span></a></div>`;
  const card = win.document.getElementById('card');

  win.eval(source);
  const api = win.meTubeTiltedCard;
  assert.equal(api.count(), 0);
  assert.equal(card.hasAttribute('data-tc-live'), false);

  media.toggle('reduced-motion', false);
  assert.equal(api.count(), 1);
  assert.equal(card.getAttribute('data-tc-live'), '1');

  media.toggle('coarse', true);
  assert.equal(api.count(), 0);
  assert.equal(win.document.querySelector('.tilted-card__glare'), null);

  media.toggle('coarse', false);
  assert.equal(api.count(), 1);

  api.unmount();
  assert.equal(api.count(), 0);
  assert.equal(card.classList.contains('tilted-card'), false);
  assert.equal(win.document.querySelector('.tilted-card__glare'), null);

  win.close();
});
