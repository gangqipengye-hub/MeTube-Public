// Offline contract and behaviour tests for the pointer-pressure headings
// (React Bits TextPressure adaptation). No browser, network or real timers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [source, css, appSource, indexHtml] = await Promise.all([
  read('js/text-pressure.js'),
  read('css/text-pressure.css'),
  read('js/app.js'),
  read('index.html')
]);

const MARKUP = `<main id="main">
  <div class="discover-heading"><h1 id="home-title" aria-label="今天看点什么" data-text-pressure><span class="rb-blur-piece" aria-hidden="true">今天</span><span class="rb-blur-piece rb-title-accent" aria-hidden="true">看点什么</span><span class="rb-blur-piece red-period" aria-hidden="true">.</span></h1></div>
  <section class="cloud-hero"><h1 id="music-title" data-text-pressure>让音轨，<em>在云里流动。</em></h1></section>
  <h1 id="plain-title">不该被动</h1>
</main>`;

const HOME = { left: 40, top: 90, width: 196, height: 40 };
const MUSIC = { left: 40, top: 900, width: 280, height: 60 };

function makeWindow({ reduced = false, fine = true } = {}) {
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
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : fine,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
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
  const observers = [];
  window.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.elements = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(element) { this.elements.push(element); }
    unobserve() {}
    disconnect() { this.disconnected = true; }
  };
  window.getComputedStyle = element => ({
    fontWeight: element.id === 'music-title' ? '700' : '720',
    getPropertyValue: name => name === '--tp-radius'
      ? (element.id === 'music-title' ? '260px' : '200px')
      : ''
  });
  const box = (left, top, width, height) => ({
    x: left, y: top, left, top, width, height, right: left + width, bottom: top + height
  });
  const layout = { homeTop: HOME.top, musicTop: MUSIC.top };
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.id === 'home-title') return box(HOME.left, layout.homeTop, HOME.width, HOME.height);
    if (this.id === 'music-title') return box(MUSIC.left, layout.musicTop, MUSIC.width, MUSIC.height);
    if (this.classList && this.classList.contains('tp-char')) {
      const host = this.closest('[data-text-pressure]');
      const index = Number(this.dataset.tpIndex);
      if (host && host.id === 'home-title') {
        return box(HOME.left + 28 * index, layout.homeTop, 28, HOME.height);
      }
      if (host && host.id === 'music-title') {
        return box(MUSIC.left + 28 * index, layout.musicTop, 28, MUSIC.height);
      }
    }
    return box(0, 0, 0, 0);
  };
  const clock = { value: 1000 };
  window.performance = { now: () => clock.value };
  const frames = new Map();
  let frameId = 0;
  window.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const run = (count = 1, gap = 16) => {
    for (let i = 0; i < count; i += 1) {
      clock.value += gap;
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(clock.value);
    }
    return count;
  };
  window.document.body.innerHTML = MARKUP;
  const pristine = {
    home: window.document.getElementById('home-title').innerHTML,
    music: window.document.getElementById('music-title').innerHTML
  };
  window.eval(source);
  return {
    window,
    document: window.document,
    media: { entries, toggle },
    observers,
    frames,
    clock,
    run,
    pristine,
    api: window.meTubeTextPressure,
    host: id => window.document.getElementById(id),
    chars: id => [...window.document.getElementById(id).querySelectorAll('.tp-char')],
    weight: id => [...window.document.getElementById(id).querySelectorAll('.tp-char')]
      .map(char => char.style.getPropertyValue('--tp-wght')),
    move: (x, y) => window.document.dispatchEvent(new window.MouseEvent('pointermove', {
      bubbles: true, clientX: x, clientY: y
    })),
    down: (x, y) => window.document.dispatchEvent(new window.MouseEvent('pointerdown', {
      bubbles: true, clientX: x, clientY: y
    })),
    leave: () => window.document.dispatchEvent(new window.MouseEvent('pointerout', {
      bubbles: true, relatedTarget: null
    })),
    centre: (id, index) => {
      const rect = id === 'home-title' ? HOME : MUSIC;
      const top = id === 'home-title' ? layout.homeTop : layout.musicTop;
      return [rect.left + 28 * index + 14, top + rect.height / 2];
    },
    shift: (id, top) => {
      if (id === 'home-title') layout.homeTop = top;
      else layout.musicTop = top;
    }
  };
}

test('both files are hooked in once, before the app boots', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/text-pressure\.css\?v=tp2">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/text-pressure\.js\?v=tp2" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('text-pressure.css?v=tp2') < indexHtml.indexOf('<script src="static/js/music.js'),
    'the sheet still sits inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('text-pressure.js?v=tp2') < indexHtml.indexOf('app.js?v=interact35'),
    'the module is loaded before the app so it can see the first render');
  assert.match(indexHtml, /app\.js\?v=interact35[^"]*-tp2/);
  assert.match(appSource, /function mountExtraFx\(root\)[\s\S]*?meTubeTextPressure\?\.mount\(root\)/);
  assert.match(appSource, /function unmountExtraFx\(\)[\s\S]*?meTubeTextPressure\?\.unmount\(\)/);
  assert.match(appSource, /<h1 aria-label="今天看点什么" data-text-pressure>/);
  assert.match(appSource, /<h1 id="cloud-title" data-text-pressure>/);
  assert.match(appSource, /<h2 data-text-pressure>\$\{f\.title\}<\/h2>/,
    'the spotlight carousel title is a pressure surface too');
  assert.match(appSource, /meTubeTextPressure\?\.unmount\(\);content\.innerHTML=featureContent\(featureIndex\);[\s\S]*?meTubeTextPressure\?\.mount\(\$\('#main'\)\)/,
    'a new slide remounts the effect on the freshly rendered heading');
});

test('mount splits the two headings and leaves every other title alone', async () => {
  const f = makeWindow();
  try {
    assert.equal(f.api.mount(f.document.getElementById('main')), true);
    assert.equal(f.api.version, '1.0.0');
    assert.equal(f.api.isMounted(), true);
    assert.equal(f.chars('home-title').length, 7, '今天看点什么 plus the period');
    assert.equal(f.chars('music-title').length, 10, '让音轨，在云里流动。');
    assert.equal(f.chars('plain-title').length, 0, 'only tagged headings are touched');
    assert.equal(f.host('home-title').dataset.tpLive, '1');
    assert.equal(f.host('home-title').classList.contains('is-tp-live'), true);
    assert.equal(f.host('home-title').style.getPropertyValue('--tp-base'), '720');
    assert.equal(f.host('music-title').style.getPropertyValue('--tp-base'), '700');
    assert.equal(f.host('home-title').getAttribute('aria-label'), '今天看点什么',
      'the app label is never overwritten');
    assert.equal(f.host('music-title').getAttribute('aria-label'), '让音轨，在云里流动。',
      'a heading without a label gets one before it is split');
    assert.equal(f.host('music-title').querySelector('em').querySelectorAll('.tp-char').length, 6,
      'the accent em keeps its wrapper');
    assert.equal(f.host('home-title').querySelector('.rb-title-accent').querySelectorAll('.tp-char').length, 4,
      'the gradient blur-piece keeps its wrapper');
    assert.equal(f.weight('home-title').every(value => value === ''), true,
      'nothing is written before the pointer arrives');
    assert.equal(f.frames.size, 0, 'a resting page queues no frames');
    assert.equal(f.observers.length, 1);
    assert.deepEqual(f.observers[0].elements.map(host => host.id), ['home-title', 'music-title']);
    f.api.mount(f.document.getElementById('main'));
    assert.equal(f.chars('home-title').length, 7, 'a second mount adds no characters');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('the pointer thickens nearby glyphs and thins the far ones', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    const [x, y] = f.centre('home-title', 3);
    f.move(x, y);
    assert.ok(f.frames.size > 0, 'a pointer arriving wakes the heading');
    f.run(100);
    const home = f.weight('home-title').map(Number);
    assert.ok(home[3] >= 795, `the glyph under the pointer reaches the peak, got ${home[3]}`);
    assert.ok(home[0] >= 560 && home[0] < 720, `a glyph at the far end thins out, got ${home[0]}`);
    assert.ok(home[0] < home[3] - 40, 'the title leans toward the pointer in weight');
    assert.equal(f.weight('music-title').every(value => value === ''), true,
      'a heading the pointer never visited is untouched');
    assert.equal(f.frames.size, 0, 'the weights settle and the loop stands down');

    f.leave();
    f.run(100);
    assert.equal(f.weight('home-title').every(value => value === ''), true,
      'leaving the window hands the heading its own weight back');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a heading that shifts after mount is measured again before the field lands', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    const [x0, y0] = f.centre('home-title', 3);
    f.move(x0, y0);
    f.run(100);
    assert.ok(f.weight('home-title').map(Number)[3] >= 795, 'the field starts on the heading');

    // Async media above the title settles without a resize or scroll event.
    f.shift('home-title', HOME.top + 300);
    const [x, y] = f.centre('home-title', 3);
    f.move(x, y);
    f.run(100);
    const home = f.weight('home-title').map(Number);
    assert.ok(home[3] >= 795, `the peak follows the heading, got ${home[3]}`);
    assert.ok(home[0] < home[3] - 40, 'the far end still thins out at the new place');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a carousel title rendered after mount is picked up by a remount', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    f.document.getElementById('main').insertAdjacentHTML('beforeend',
      '<div class="spotlight-copy"><h2 id="spotlight-title" data-text-pressure>放学以后</h2></div>');
    f.api.mount(f.document.getElementById('main'));
    assert.equal(f.chars('spotlight-title').length, 4);
    assert.equal(f.host('spotlight-title').dataset.tpLive, '1');
    assert.equal(f.chars('home-title').length, 7, 'the headings already split are left as they are');
    f.api.unmount();
    assert.equal(f.host('spotlight-title').innerHTML, '放学以后');
    assert.equal(f.host('spotlight-title').hasAttribute('data-tp-live'), false);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a click sends one weight ripple through the letters, then it fades', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    const [x, y] = f.centre('home-title', 3);
    f.move(x, y);
    f.run(100);
    const before = f.weight('home-title').map(Number);
    f.down(x, y);
    f.run(4);
    const kicked = f.weight('home-title').map(Number);
    assert.ok(kicked[0] > before[0] + 3, `the thinned tail lifts on a click, ${before[0]} -> ${kicked[0]}`);
    f.run(80);
    const after = f.weight('home-title').map(Number);
    assert.ok(Math.abs(after[0] - before[0]) <= 2, 'the pulse spends itself and the pointer lean returns');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('a folded heading and a hidden tab never paint', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    f.observers[0].callback([{ target: f.host('home-title'), isIntersecting: false }]);
    const [x, y] = f.centre('home-title', 3);
    f.move(x, y);
    f.run(20);
    assert.equal(f.weight('home-title').every(value => value === ''), true,
      'a heading outside the viewport keeps its designed weight');
    assert.equal(f.frames.size, 0);
    f.observers[0].callback([{ target: f.host('home-title'), isIntersecting: true }]);
    f.move(x, y);
    f.run(60);
    assert.ok(f.weight('home-title').some(value => value !== ''), 'coming back in view wakes it again');

    let hidden = false;
    Object.defineProperty(f.document, 'hidden', { configurable: true, get: () => hidden });
    const moving = f.weight('home-title').join();
    hidden = true;
    f.document.dispatchEvent(new f.window.Event('visibilitychange'));
    assert.equal(f.frames.size, 0, 'a hidden tab stops the loop');
    f.run(10);
    assert.equal(f.weight('home-title').join(), moving, 'and paints nothing while nobody is looking');
    hidden = false;
    f.document.dispatchEvent(new f.window.Event('visibilitychange'));
    f.move(x + 30, y);
    f.run(100);
    assert.equal(f.frames.size, 0, 'back in the tab it finishes and stands down again');
  } finally {
    await f.window.happyDOM.close();
  }
});

test('reduced motion and coarse pointers keep the plain heading', async () => {
  const f = makeWindow({ reduced: true });
  try {
    assert.equal(f.api.mount(f.document.getElementById('main')), false);
    assert.equal(f.api.isMounted(), false);
    assert.equal(f.chars('home-title').length, 0);
    f.media.toggle('reduced', false);
    assert.equal(f.api.isMounted(), true, 'turning reduced motion off mounts the saved surface');
    assert.equal(f.chars('home-title').length, 7);
    f.media.toggle('reduced', true);
    assert.equal(f.api.isMounted(), false, 'enabling reduced motion takes the split apart');
    assert.equal(f.host('home-title').innerHTML, f.pristine.home);
    assert.equal(f.host('home-title').getAttribute('aria-label'), '今天看点什么');
    assert.equal(f.host('music-title').getAttribute('aria-label'), null,
      'the label the module added is removed again');
  } finally {
    await f.window.happyDOM.close();
  }
  const coarse = makeWindow({ fine: false });
  try {
    assert.equal(coarse.api.mount(coarse.document.getElementById('main')), false);
    assert.equal(coarse.chars('home-title').length, 0);
    coarse.media.toggle('pointer', true);
    assert.equal(coarse.api.isMounted(), true, 'a real pointer coming back rebuilds the heading');
    coarse.media.toggle('pointer', false);
    assert.equal(coarse.api.isMounted(), false);
    assert.equal(coarse.host('home-title').innerHTML, coarse.pristine.home);
  } finally {
    await coarse.window.happyDOM.close();
  }
});

test('unmount restores both headings exactly and drops every listener', async () => {
  const f = makeWindow();
  try {
    f.api.mount(f.document.getElementById('main'));
    const [x, y] = f.centre('home-title', 3);
    f.move(x, y);
    f.run(30);
    assert.equal(f.api.unmount(), true);
    assert.equal(f.api.isMounted(), false);
    assert.equal(f.host('home-title').innerHTML, f.pristine.home, 'home is byte for byte what it was');
    assert.equal(f.host('music-title').innerHTML, f.pristine.music, 'so is the music title');
    assert.equal(f.host('music-title').getAttribute('aria-label'), null);
    assert.equal(f.host('home-title').hasAttribute('data-tp-live'), false);
    assert.equal(f.host('home-title').hasAttribute('data-tp-prepared'), false);
    assert.equal(f.host('home-title').style.getPropertyValue('--tp-base'), '');
    assert.equal(f.frames.size, 0);
    f.move(x, y);
    f.down(x, y);
    f.leave();
    f.run(30);
    assert.equal(f.weight('home-title').every(value => value === ''), true,
      'an unmounted heading hears no pointer and writes nothing');
    assert.equal(f.frames.size, 0);
    assert.equal(f.observers[0].disconnected, true);
  } finally {
    await f.window.happyDOM.close();
  }
});

test('the loop writes weight and nothing that can move a line', () => {
  assert.match(source, /if \(window\.meTubeTextPressure\) return;/, 'a second copy stands down');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
    'headings are never rebuilt under the reader');
  assert.match(source, /fontWeight/, 'the base weight is read, never assumed');
  assert.match(source, /--tp-radius/, 'the reach is tuned by the heading stylesheet');
  assert.match(source, /setProperty\('--tp-wght'/, 'the pointer only writes the weight custom property');
  assert.doesNotMatch(source, /style\.(transform|width|height|top|left|margin|padding|fontSize|letterSpacing|display)\s*=/,
    'no layout or transform writes');
  assert.doesNotMatch(source, /\.style\.(transform|width|height|margin|padding|fontSize|letterSpacing)\b/);
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /pointer: fine/);
  assert.match(source, /IntersectionObserver/);
  assert.match(source, /visibilitychange/);
  assert.match(source, /pointerout/);
  assert.match(source, /labelAdded/, 'a label the module added is the only one it removes');
  assert.match(source, /function ensureMeasured\(session\)[\s\S]*?getBoundingClientRect\(\)/,
    'a shifted heading is noticed on the next pointer event');
  assert.equal((source.match(/const box = ensureMeasured\(session\);/g) || []).length, 2,
    'both the hover field and the click ripple use the fresh box');

  assert.match(css, /\[data-text-pressure\]\[data-tp-live="1"\] \.tp-char[\s\S]*?font-variation-settings:\s*'wght' var\(--tp-wght, var\(--tp-base, 700\)\)/);
  assert.match(css, /\.discover-heading h1\[data-text-pressure\][\s\S]*?--tp-radius:\s*200px/);
  assert.match(css, /\.cloud-hero h1\[data-text-pressure\][\s\S]*?--tp-radius:\s*260px/);
  assert.match(css, /\.spotlight-copy h2\[data-text-pressure\][\s\S]*?--tp-radius:\s*240px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\), \(hover: none\), \(pointer: coarse\)[\s\S]*?font-variation-settings:\s*normal !important/);
  assert.ok(!/!important/.test(css.replace(/font-variation-settings:\s*normal !important/, '')),
    'nothing else shouts over the headings');
  assert.doesNotMatch(css, /transform|width:|height:|margin|padding/,
    'the stylesheet never takes over layout either');
});
