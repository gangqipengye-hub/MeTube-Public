// Contract and runtime tests for the pixel card field (React Bits PixelCard adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/pixel-card.css'), read('js/pixel-card.js')
]);

/* happy-dom lays nothing out, so every host reports the box the real grids give it:
 * a cover in a video row is 320x180, a compact list cover 132x74, an artwork thumb
 * 250x140, the orbit slide in front 480x270 and the one behind it 377x247, and one
 * host is deliberately laid out as nothing. */
const BOX = {
  'cover-one': [320, 180],
  'cover-two': [320, 180],
  'cover-compact': [132, 74],
  'cover-hidden': [320, 180],
  'cover-zero': [0, 0],
  'thumb-one': [250, 140],
  'thumb-orphan': [250, 140],
  'slide-front': [480, 270],
  'slide-back': [377, 247]
};

const MARKUP = `<div class="video-grid">
  <article class="video-card"><a id="cover-one" class="cover" data-preview-src="/api/videos/1/stream" href="#watch/1" aria-label="播放 第一个视频"><img src="/i/1.jpg" alt=""><span class="play">播放</span><span class="cover-duration">12:04</span><progress class="cover-progress" value="30" max="100"></progress></a><div class="video-copy"><h3>第一个视频</h3></div></article>
  <article class="video-card"><a id="cover-two" class="cover" href="#watch/2" aria-label="播放 第二个视频"><img src="/i/2.jpg" alt=""><span class="play">播放</span><span class="cover-duration">03:41</span></a><div class="video-copy"><h3>第二个视频</h3></div></article>
  <article class="video-card compact-card"><a id="cover-compact" class="cover" href="#watch/3" aria-label="播放 第三个视频"><img src="/i/3.jpg" alt=""><span class="cover-duration">22:00</span></a></article>
  <article class="video-card" hidden><a id="cover-hidden" class="cover" href="#watch/4" aria-label="播放 第四个视频"><img src="/i/4.jpg" alt=""></a></article>
  <article class="video-card"><a id="cover-zero" class="cover" href="#watch/5" aria-label="播放 第五个视频"><img src="/i/5.jpg" alt=""></a></article>
</div>
<div class="artwork-grid">
  <button class="artwork-card" data-action="artwork" data-index="0"><span id="thumb-one" class="artwork-thumb"><img src="/i/a.jpg" alt=""><span class="artwork-open">展开</span></span><span class="artwork-card-copy"><strong>画面一</strong></span></button>
</div>
<span id="thumb-orphan" class="artwork-thumb"><img src="/i/b.jpg" alt=""></span>
<div class="depth-browser"><div id="slide-front" class="depth-carousel__card" aria-hidden="false" data-preview-src="/api/videos/6/stream"><img src="/i/6.jpg" alt=""><span class="depth-carousel__tint"></span></div><div id="slide-back" class="depth-carousel__card" aria-hidden="true"><img src="/i/7.jpg" alt=""></div></div>`;

function mediaFixture(window, { reduced = false, coarse = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : coarse,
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

function clockFixture(window) {
  let now = 1000;
  window.performance = { now: () => now };
  return { set(value) { now = value; }, get value() { return now; } };
}

function frameFixture(window, clock) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    /* One frame at the requested moment. The sweep reads its own clock out of
     * performance.now(), so the clock and the timestamp have to move together. */
    step(now) {
      clock.set(now);
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
      return pending.length;
    }
  };
}

function layoutFixture(window, box) {
  const measured = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const size = box[this.id];
    if (!size) {
      return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    }
    return {
      ...measured.call(this),
      x: 0, y: 0, left: 0, top: 0, width: size[0], height: size[1],
      right: size[0], bottom: size[1]
    };
  };
  Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { return box[this.id] ? box[this.id][0] : 0; }
  });
}

/* A 2d context is not part of happy-dom, so the field is recorded instead of painted.
 * paint() opens every frame with clearRect, which is where the log is cut: one canvas,
 * one frame, one list of lit cells. The same stub answers the luminance probe, which
 * reads a buffer the test decides rather than a decoded picture — so "no verdict", the
 * cross-origin case in the browser, is just an empty buffer here. */
function canvasFixture(window) {
  const probe = { pixels: null, reads: 0 };
  window.HTMLCanvasElement.prototype.getContext = function getContext(kind) {
    if (kind !== '2d') return null;
    const rec = {
      canvas: this,
      ops: [],
      frames: 0,
      transform: null,
      _style: '',
      get fillStyle() { return this._style; },
      set fillStyle(value) { this._style = value; },
      clearRect() { this.frames += 1; this.ops = []; },
      setTransform(...args) { this.transform = args; },
      fillRect(x, y, w, h) { this.ops.push({ op: 'rect', x, y, w, h, style: this._style }); },
      beginPath() { this.ops.push({ op: 'begin' }); },
      arc(x, y, r) { this.ops.push({ op: 'arc', x, y, r, style: this._style }); },
      moveTo(x, y) { this.ops.push({ op: 'moveTo', x, y }); },
      lineTo(x, y) { this.ops.push({ op: 'lineTo', x, y }); },
      closePath() { this.ops.push({ op: 'close' }); },
      fill() { this.ops.push({ op: 'fill', style: this._style }); },
      drawImage() {},
      getImageData(_x, _y, width, height) {
        probe.reads += 1;
        const data = new Uint8ClampedArray(width * height * 4);
        const rows = probe.pixels || [];
        for (let i = 0; i < width * height; i += 1) {
          const pixel = rows[i % (rows.length || 1)] || [0, 0, 0, 0];
          data[i * 4] = pixel[0];
          data[i * 4 + 1] = pixel[1];
          data[i * 4 + 2] = pixel[2];
          data[i * 4 + 3] = pixel.length > 3 ? pixel[3] : 255;
        }
        return { data, width, height };
      }
    };
    this.__rec = rec;
    return rec;
  };
  return {
    /* The cells actually drawn this frame: rects and circles carry coordinates, the
     * path bookkeeping around them does not. */
    lit(rec) { return rec ? rec.ops.filter(op => op.op === 'rect' || op.op === 'arc') : []; },
    alpha(op) {
      const hit = /,\s*([\d.]+)\)$/.exec(op.style || '');
      return hit ? Number(hit[1]) : 0;
    },
    probe
  };
}

function fixture(options = {}) {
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
  const box = { ...BOX };
  const clock = clockFixture(window);
  const media = mediaFixture(window, options);
  const frames = frameFixture(window, clock);
  const canvas = canvasFixture(window);
  layoutFixture(window, box);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 2 });
  let hidden = false;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
  window.document.body.innerHTML = MARKUP;
  const pristine = {};
  for (const id of Object.keys(box)) pristine[id] = window.document.getElementById(id).innerHTML;
  window.eval(source);
  const module = window.meTubePixelCard;
  const host = id => window.document.getElementById(id);
  const fields = () => [...window.document.querySelectorAll('.pc-field')];
  const recOf = id => {
    const canvas = host(id).querySelector('.pc-field');
    return canvas ? canvas.__rec || null : null;
  };
  const point = (id, type, x, y, related) => host(id).dispatchEvent(
    new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, relatedTarget: related }));
  const at = (id, x, y) => point(id, 'pointerover', x, y);
  const leave = (id, x, y) => point(id, 'pointerout', x, y, window.document.body);
  const focus = id => host(id).dispatchEvent(new window.Event('focusin', { bubbles: true }));
  const blur = id => host(id).dispatchEvent(new window.Event('focusout', { bubbles: true }));
  return {
    window,
    module,
    media,
    frames,
    canvas,
    clock,
    box,
    host,
    fields,
    recOf,
    at,
    leave,
    point,
    focus,
    blur,
    hide(value) {
      hidden = value;
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
    /* The probe measures a picture that is already decoded and on screen, so a test that
     * wants a verdict has to say the cover finished loading first. */
    show(id) {
      const img = host(id).querySelector('img');
      if (!img) return null;
      for (const [name, value] of [['complete', true], ['naturalWidth', 640], ['naturalHeight', 360]]) {
        Object.defineProperty(img, name, { configurable: true, get: () => value });
      }
      return img;
    },
    untouched(id) {
      const clone = host(id).cloneNode(true);
      for (const extra of clone.querySelectorAll('canvas')) extra.remove();
      return clone.innerHTML === pristine[id];
    }
  };
}

/* The stylesheet is read as text, so the prose comments come off first. */
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(match => ({
    list: match[1].split(',').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean),
    body: match[2]
  }));
const ruleFor = needle => rules.find(rule => rule.list.join(',').includes(needle));
/* The tone rules below also mention .pc-field, so the plain one is picked by exact selector. */
const bareRuleFor = selector => rules.find(rule => rule.list.some(line => line === selector));

test('both files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/pixel-card\.css\?v=px5">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/pixel-card\.js\?v=px5" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('glass-icons.css?v=gi2') < indexHtml.indexOf('pixel-card.css?v=px5'),
    'pixel-card.css lands after the other React Bits layers');
  assert.ok(indexHtml.indexOf('pixel-card.css?v=px5') < indexHtml.indexOf('<script src="static/js/music.js'),
    'pixel-card.css is still inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('glass-icons.js?v=gi2') < indexHtml.indexOf('pixel-card.js?v=px5'),
    'pixel-card.js sits with the other self-mounting modules');
  assert.ok(indexHtml.indexOf('pixel-card.js?v=px5') < indexHtml.indexOf('app.js?v=interact35'),
    'pixel-card.js is loaded before the app so it can observe the first render');
});

test('the tunables live in the stylesheet and only on the artwork surfaces', () => {
  const hosts = bareRuleFor('.video-card .cover');
  assert.ok(hosts, 'the video cover group is styled');
  assert.ok(hosts.list.some(line => line === '.artwork-card .artwork-thumb'), 'and the artwork thumb beside it');
  assert.ok(hosts.list.some(line => line === '.depth-carousel__card'), 'and the orbit slide the rows become');
  for (const name of ['--pc-cell', '--pc-gap', '--pc-speed', '--pc-opacity', '--pc-shape',
    '--pc-origin', '--pc-glow', '--pc-colors']) {
    assert.ok(hosts.body.includes(name), `the script reads ${name} back off the host`);
  }
  assert.match(hosts.body, /isolation: isolate;/, 'the field blends with the artwork, not the page behind it');
  const field = bareRuleFor('.pc-field');
  assert.match(field.body, /pointer-events: none;/, 'the canvas never eats the click the card is for');
  assert.match(field.body, /z-index: 1;/, 'one step above the image, below the play badge and the duration');
  assert.match(field.body, /mix-blend-mode: screen;/, 'pixels only ever lighten the artwork');
  assert.match(field.body, /border-radius: inherit;/, 'and stay inside the rounded cover');
  const badge = ruleFor('.artwork-card .artwork-thumb .artwork-open');
  assert.match(badge.body, /z-index: 2;/, 'the expand badge keeps its own layer above the field');
  assert.match(plain, /@media \(prefers-reduced-motion: reduce\), \(hover: none\), \(pointer: coarse\)[\s\S]*\.pc-field\s*\{\s*display: none;/,
    'a media flip between two frames still cannot leave a field on screen');
  assert.ok(!/!important/.test(css), 'nothing here shouts over the theme files');
  assert.ok(!/\.spotlight|player-toolbar|sidebar|\.chip\b|admin|dialog-header/.test(css),
    'controls the module does not own are not styled');
});

test('hover lays one field on the cover it came for and leaves the link alone', () => {
  const pack = fixture();
  assert.equal(pack.module.isMounted(), true);
  pack.at('cover-one', 160, 90);
  assert.equal(pack.fields().length, 1, 'exactly one canvas exists');
  assert.equal(pack.host('cover-one').dataset.pcLive, 'hover');
  const canvas = pack.host('cover-one').querySelector('.pc-field');
  assert.equal(canvas.parentElement.id, 'cover-one');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  pack.frames.step(1040);
  assert.deepEqual(pack.recOf('cover-one').transform, [2, 0, 0, 2, 0, 0], 'scaled for the device pixel ratio');
  assert.equal(canvas.width, 640);
  assert.equal(canvas.style.width, '', 'the stylesheet stretches it, so a moving card is never under-sized');
  pack.frames.step(1500);
  assert.equal(pack.untouched('cover-one'), true, 'the image, the play badge, the duration and the progress bar survive');
  assert.equal(pack.host('cover-one').getAttribute('href'), '#watch/1');
  assert.equal(pack.host('cover-one').getAttribute('aria-label'), '播放 第一个视频');
  pack.window.happyDOM.close();
});

test('only one cover is ever alight, and the sweep grows before it holds', () => {
  const pack = fixture();
  pack.at('cover-one', 40, 40);
  const first = pack.recOf('cover-one');
  pack.frames.step(1040);
  const early = pack.canvas.lit(first).length;
  assert.ok(early > 0, `a corner lit up at once, saw ${early}`);
  pack.frames.step(1160);
  const middle = pack.canvas.lit(first).length;
  assert.ok(middle > early, `the field spread outward, ${early} then ${middle}`);
  pack.at('cover-two', 300, 170);
  const second = pack.recOf('cover-two');
  assert.equal(pack.fields().length, 1, 'the previous cover gave its canvas back');
  assert.equal(pack.host('cover-one').dataset.pcLive, undefined, 'and lost its marker');
  pack.frames.step(1560);
  const late = pack.canvas.lit(first).length;
  assert.ok(late >= middle, `the held field never empties out, ${middle} then ${late}`);
  const ops = pack.canvas.lit(second);
  assert.ok(ops.length > 0);
  for (const op of ops) {
    const alpha = pack.canvas.alpha(op);
    assert.ok(alpha > 0 && alpha <= 0.5, `alpha stays under the ceiling, saw ${alpha}`);
    assert.match(op.style, /^rgba\((142,233,242|106,219,176|255,255,255),/,
      'the palette is the site blue-green field');
  }
  pack.window.happyDOM.close();
});

test('the grid is regular and the twinkle changes without the cells crawling', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1900);
  const rec = pack.recOf('cover-one');
  const lit = pack.canvas.lit(rec);
  for (const op of lit) {
    assert.equal(op.x % 11, 0, `columns sit on the grid, saw x=${op.x}`);
    assert.equal(op.y % 11, 0, `rows sit on the grid, saw y=${op.y}`);
    assert.equal(op.w, 9, 'the cell is the gap-adjusted square it was told to be');
  }
  const seen = new Set(lit.map(op => `${op.x}:${op.y}`));
  assert.equal(seen.size, lit.length, 'each cell is drawn at most once per frame');
  const before = lit.map(op => `${op.x}:${op.y}`).join(',');
  const inks = lit.map(op => op.style).join('|');
  pack.frames.step(2400);
  const after = pack.canvas.lit(rec);
  assert.equal(after.map(op => `${op.x}:${op.y}`).join(','), before, 'the same cells are the candidates');
  assert.notEqual(after.map(op => op.style).join('|'), inks, 'but their brightness moves, so the field twinkles');
  pack.window.happyDOM.close();
});

test('leaving collapses the field and takes the canvas back', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1500);
  pack.leave('cover-one', 160, 90);
  assert.equal(pack.host('cover-one').dataset.pcLive, undefined, 'the marker is off before the fade ends');
  pack.frames.step(1620);
  assert.equal(pack.fields().length, 1, 'the canvas is still finishing its collapse');
  assert.ok(pack.canvas.lit(pack.recOf('cover-one')).length > 0, 'and it is still drawing while it fades');
  pack.frames.step(1800);
  assert.equal(pack.fields().length, 0, 'gone once the sweep has run out');
  assert.equal(pack.frames.size, 0, 'and no frame is left queued behind it');
  assert.equal(pack.untouched('cover-one'), true);
  pack.window.happyDOM.close();
});

test('a pointer that comes back mid-collapse reuses the same canvas', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  const rec = pack.recOf('cover-one');
  pack.frames.step(1400);
  pack.leave('cover-one', 160, 90);
  pack.frames.step(1500);
  pack.at('cover-one', 80, 30);
  assert.equal(pack.fields().length, 1, 'no second canvas for the same cover');
  assert.equal(pack.recOf('cover-one'), rec, 'the same canvas is painted again');
  assert.equal(pack.host('cover-one').dataset.pcLive, 'hover', 'and the marker came back with the pointer');
  pack.frames.step(1600);
  assert.ok(pack.canvas.lit(rec).length > 0, 'and it lights up again from the new entry point');
  pack.frames.step(2200);
  assert.equal(pack.fields().length, 1, 'the revived field stays until the pointer leaves for good');
  pack.window.happyDOM.close();
});

test('the keyboard gets the same field, from the middle', () => {
  const pack = fixture();
  pack.focus('cover-one');
  assert.equal(pack.fields().length, 1);
  assert.equal(pack.host('cover-one').dataset.pcLive, 'focus');
  pack.frames.step(1030);
  const early = pack.canvas.lit(pack.recOf('cover-one'));
  assert.ok(early.length > 0);
  for (const op of early) {
    assert.ok(Math.hypot(op.x - 160, op.y - 90) < 60,
      `the first cells are around the middle, saw one ${Math.hypot(op.x - 160, op.y - 90).toFixed(1)}px away`);
  }
  pack.frames.step(1900);
  const wide = pack.canvas.lit(pack.recOf('cover-one'));
  assert.ok(wide.length > early.length, 'then it reaches the corners as well');
  assert.ok(wide.some(op => op.x > 280 && op.y > 140), 'including the far corner cells');
  pack.blur('cover-one');
  pack.frames.step(2000);
  pack.frames.step(2400);
  assert.equal(pack.fields().length, 0, 'blur takes it away the way pointer-out does');
  pack.window.happyDOM.close();
});

test('touch and reduced motion never see a field at all', () => {
  for (const options of [{ coarse: true }, { reduced: true }]) {
    const pack = fixture(options);
    assert.equal(pack.module.isMounted(), false, `mounted under ${JSON.stringify(options)}`);
    pack.at('cover-one', 160, 90);
    pack.focus('cover-two');
    assert.equal(pack.fields().length, 0, 'no canvas for anyone');
    assert.equal(pack.recOf('cover-one'), null, 'not even a context was asked for');
    assert.equal(pack.module.mount(), false, 'and a manual mount is refused too');
    pack.window.happyDOM.close();
  }
});

test('flipping the media query cleans the page and flipping back remounts', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1300);
  assert.equal(pack.fields().length, 1);
  pack.media.toggle('coarse', true);
  assert.equal(pack.fields().length, 0, 'the field left with the listener');
  assert.equal(pack.frames.size, 0, 'nothing is still ticking');
  assert.equal(pack.host('cover-one').dataset.pcLive, undefined);
  pack.media.toggle('coarse', false);
  assert.equal(pack.module.isMounted(), true, 'and the module came back');
  pack.at('cover-two', 30, 30);
  assert.equal(pack.fields().length, 1);
  pack.window.happyDOM.close();
});

test('unmount is total and mounting twice is not two modules', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1200);
  pack.module.unmount();
  assert.equal(pack.fields().length, 0);
  assert.equal(pack.frames.size, 0);
  assert.equal(pack.host('cover-one').dataset.pcLive, undefined);
  pack.at('cover-two', 160, 90);
  assert.equal(pack.fields().length, 0, 'a detached module ignores the pointer');
  assert.equal(pack.module.mount(), true);
  pack.at('cover-two', 160, 90);
  assert.equal(pack.fields().length, 1, 'and mounting again works without a re-scan');
  pack.window.eval(source);
  assert.equal(pack.window.meTubePixelCard.version, '1.0.0');
  assert.equal(pack.module.isMounted(), true, 'the second copy of the file stands down');
  pack.window.happyDOM.close();
});

test('a host that cannot be painted gets no canvas', () => {
  const pack = fixture();
  pack.at('cover-hidden', 160, 90);
  assert.equal(pack.fields().length, 0, 'a cover inside a hidden row stays plain');
  pack.at('cover-zero', 10, 10);
  assert.equal(pack.fields().length, 0, 'a cover with no layout bails');
  assert.equal(pack.recOf('cover-zero'), null, 'and the throwaway canvas is taken back out');
  pack.point('thumb-orphan', 'pointerover', 10, 10);
  assert.equal(pack.fields().length, 0, 'a thumb outside an artwork card is not a host either');
  pack.at('slide-back', 10, 10);
  assert.equal(pack.fields().length, 0, 'an orbit slide behind the front one stays plain');
  assert.equal(pack.host('slide-back').dataset.pcLive, undefined);
  pack.at('cover-compact', 66, 37);
  assert.equal(pack.fields().length, 1, 'a compact cover is small but still a host');
  assert.equal(pack.host('cover-compact').dataset.pcLive, 'hover');
  pack.window.happyDOM.close();
});

test('the cell count is capped whatever the cover size, so the loop stays cheap', () => {
  const pack = fixture();
  pack.box.huge = [1280, 720];
  const extra = pack.window.document.createElement('article');
  extra.className = 'video-card';
  extra.innerHTML = '<a id="huge" class="cover" href="#watch/9"><img src="/i/9.jpg" alt=""></a>';
  pack.window.document.querySelector('.video-grid').append(extra);
  pack.at('huge', 640, 360);
  pack.frames.step(1900);
  const lit = pack.canvas.lit(pack.recOf('huge'));
  assert.ok(lit.length <= 900, `at most 900 cells per frame, saw ${lit.length}`);
  assert.ok(lit.length > 200, 'still a dense enough field to read as pixels');
  assert.ok(Math.max(...lit.map(op => op.w)) > 20,
    'the cell grew to hold the cap instead of the loop getting long');
  pack.window.happyDOM.close();
});

test('shape, glow and origin are read off the host, not hard-coded', () => {
  const pack = fixture();
  const thumb = pack.host('thumb-one');
  thumb.style.setProperty('--pc-shape', 'circle');
  pack.at('thumb-one', 120, 70);
  pack.frames.step(1900);
  const round = pack.canvas.lit(pack.recOf('thumb-one'));
  assert.ok(round.length > 0 && round.every(op => op.op === 'arc'), 'circles when the sheet asks for circles');
  const one = pack.host('cover-one');
  one.style.setProperty('--pc-shape', 'diamond');
  one.style.setProperty('--pc-glow', '1');
  pack.at('cover-one', 300, 170);
  pack.frames.step(2900);
  const fills = pack.recOf('cover-one').ops.filter(op => op.op === 'fill');
  assert.ok(fills.length > 0, 'a diamond is a path, not a rect');
  assert.equal(fills.length % 2, 0, 'and the glow doubles every cell it lights');
  pack.leave('cover-one', 300, 170);
  pack.frames.step(3100);
  pack.frames.step(3300);
  assert.equal(pack.fields().length, 0, 'the collapsed cover took its canvas back with it');
  one.style.setProperty('--pc-shape', 'square');
  one.style.setProperty('--pc-origin', 'center');
  one.style.setProperty('--pc-glow', '0');
  pack.at('cover-one', 310, 5);
  pack.frames.step(3340);
  const early = pack.canvas.lit(pack.recOf('cover-one'));
  assert.ok(early.length > 0);
  assert.ok(early.every(op => Math.hypot(op.x - 160, op.y - 90) < 70),
    'a center-origin host starts from the middle even when the pointer enters in a corner');
  pack.window.happyDOM.close();
});

test('a hidden tab stops painting and a detached host is dropped', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1500);
  const rec = pack.recOf('cover-one');
  const before = rec.ops.length;
  pack.hide(true);
  assert.equal(pack.host('cover-one').dataset.pcLive, undefined, 'the field lets go as the page goes');
  pack.frames.step(1560);
  assert.equal(rec.ops.length, before, 'nothing is drawn for a page nobody can see');
  pack.frames.step(1600);
  pack.frames.step(2000);
  assert.equal(pack.fields().length, 0, 'and it finished collapsing out of sight');
  pack.hide(false);
  pack.at('cover-two', 160, 90);
  pack.frames.step(2500);
  const node = pack.host('cover-two');
  node.remove();
  pack.window.document.body.append(pack.window.document.createElement('p'));
  pack.module.refresh();
  pack.frames.step(2600);
  assert.equal(pack.fields().length, 0, 'the sweep reaps a host the router took away');
  assert.equal(pack.frames.size, 0, 'with its frame cancelled as well');
  assert.equal(node.querySelectorAll('canvas').length, 0, 'and the canvas went with it');
  pack.window.happyDOM.close();
});

test('a resize re-measures the live field instead of stacking a second canvas', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1500);
  pack.box['cover-one'] = [600, 338];
  pack.window.dispatchEvent(new pack.window.Event('resize'));
  assert.equal(pack.fields().length, 1, 'still one canvas');
  pack.frames.step(1700);
  const wide = pack.canvas.lit(pack.recOf('cover-one'));
  assert.ok(wide.some(op => op.x > 320), 'the grid now reaches the new right edge');
  assert.equal(pack.host('cover-one').querySelector('.pc-field').style.width, '',
    'the box stays the stylesheet\'s, so a card that resizes mid-slide is never under-sized');
  assert.equal(pack.host('cover-one').querySelector('.pc-field').width, 1200, 'and the backing store grew with it');
  pack.window.happyDOM.close();
});

test('a preview video arriving later cannot bury the field', () => {
  const pack = fixture();
  pack.at('cover-one', 160, 90);
  pack.frames.step(1500);
  const field = pack.host('cover-one').querySelector('.pc-field');
  const rec = field.__rec;
  const frames = rec.frames;
  /* hover-preview.js appends its video, and then a label, into the same cover: both
   * carry the z-index the field already has, so the tie is broken by DOM order. */
  const video = pack.window.document.createElement('video');
  video.className = 'hover-preview-video';
  const label = pack.window.document.createElement('span');
  label.className = 'hover-preview-label';
  pack.host('cover-one').append(video, label);
  pack.module.refresh();
  pack.frames.step(1520);
  assert.equal(pack.host('cover-one').lastElementChild, field, 'the canvas keeps the top layer');
  assert.equal(field.__rec, rec, 'the same canvas, moved rather than rebuilt');
  pack.frames.step(1560);
  assert.ok(rec.frames > frames, 'and it is still painting');
  /* The hoist is itself a mutation, so the second pass has to settle instead of
   * handing the observer a new reason to fire every frame. */
  pack.module.refresh();
  pack.frames.step(1600);
  assert.equal(pack.host('cover-one').lastElementChild, field);
  assert.equal(pack.fields().length, 1);
  pack.window.happyDOM.close();
});

test('the orbit slide in front is a host and the ones behind it are not', () => {
  const pack = fixture();
  pack.at('slide-back', 120, 90);
  assert.equal(pack.fields().length, 0, 'a slide still easing into place is not the picture the pointer came for');
  pack.at('slide-front', 120, 90);
  const front = pack.host('slide-front');
  assert.equal(pack.fields().length, 1, 'the front slide takes the field');
  assert.equal(front.dataset.pcLive, 'hover');
  const canvas = front.querySelector('.pc-field');
  assert.equal(canvas.parentElement, front, 'it hangs off the slide, not off the card inside it');
  assert.equal(canvas.width, 960, 'the backing store follows the wide slide');
  assert.equal(canvas.style.width, '', 'and the box stays the stylesheet\'s while the carousel moves');
  pack.frames.step(1900);
  const lit = pack.canvas.lit(pack.recOf('slide-front'));
  assert.ok(lit.length > 0, 'a 480x270 slide lights up');
  assert.ok(lit.length <= 900, 'without breaching the cell cap');
  assert.ok(lit.every(op => op.w === 10), 'the cap coarsens the 9px grid to 10, it never drops cells');
  pack.at('cover-one', 160, 90);
  assert.equal(pack.fields().length, 1, 'the rail swap keeps exactly one field on the page');
  assert.equal(pack.module.activeHost().id, 'cover-one');
  pack.leave('cover-one', 160, 90);
  pack.frames.step(2300);
  pack.frames.step(2600);
  assert.equal(pack.fields().length, 0, 'and the slide gives its canvas back');
  assert.equal(pack.untouched('slide-front'), true, 'the slide, its image and its tint survive');
  pack.window.happyDOM.close();
});

/* A screen-blended field is glitter on a dark cover and fog on a pale one, so the picture
 * is measured and the host tagged; the stylesheet does the rest off that tag. */
test('a pale cover is measured once and tagged for the sheet to flip', () => {
  const pack = fixture();
  pack.canvas.probe.pixels = [[236, 232, 226, 255]];
  pack.show('cover-one');
  pack.at('cover-one', 160, 90);
  assert.equal(pack.host('cover-one').dataset.pcTone, 'light', 'near-white art is tagged light');
  assert.equal(pack.canvas.probe.reads, 1, 'the picture is sampled once, not once a frame');
  pack.frames.step(1200);
  pack.frames.step(1400);
  pack.leave('cover-one', 160, 90);
  pack.frames.step(1900);
  pack.at('cover-one', 160, 90);
  assert.equal(pack.canvas.probe.reads, 1, 'neither a repaint, a collapse nor a second hover re-decodes it');
  pack.show('cover-two');
  pack.at('cover-two', 160, 90);
  assert.equal(pack.host('cover-two').dataset.pcTone, 'light', 'a second picture gets its own verdict');
  assert.equal(pack.canvas.probe.reads, 2, 'and only the new image is read');
  pack.module.unmount();
  assert.equal(pack.fields().length, 0);
  assert.equal(pack.host('cover-one').dataset.pcTone, undefined, 'unmounting takes the tags back too');
  assert.equal(pack.host('cover-two').dataset.pcTone, undefined);
  pack.window.happyDOM.close();
});

test('a dark cover keeps the glow, and a picture that cannot be read is left alone', () => {
  const pack = fixture();
  pack.canvas.probe.pixels = [[18, 26, 34, 255]];
  pack.show('slide-front');
  pack.at('slide-front', 240, 130);
  assert.equal(pack.host('slide-front').dataset.pcTone, 'dark', 'a night sky is not washed out');
  /* Undecoded, and unreadable-by-policy, both mean the same thing to the module. */
  pack.canvas.probe.pixels = [[240, 240, 240, 0]];
  pack.show('cover-one');
  pack.at('cover-one', 160, 90);
  assert.equal(pack.host('cover-one').dataset.pcTone, undefined,
    'a picture with nothing in it gets no guess');
  pack.canvas.probe.pixels = [[236, 232, 226, 255]];
  pack.show('cover-compact');
  pack.at('cover-compact', 66, 37);
  assert.equal(pack.host('cover-compact').dataset.pcTone, 'light',
    'and the same cover still lights once its pixels arrive');
  assert.equal(pack.fields().length, 1, 'whatever the verdict, one field is on the page at a time');
  assert.equal(pack.module.activeHost().id, 'cover-compact');
  pack.window.happyDOM.close();
});

test('a cover that has not loaded yet is painted untagged and measured on the next hover', () => {
  const pack = fixture();
  pack.canvas.probe.pixels = [[236, 232, 226, 255]];
  pack.at('cover-one', 160, 90);
  assert.equal(pack.fields().length, 1, 'the field does not wait for the measurement');
  assert.equal(pack.host('cover-one').dataset.pcTone, undefined, 'but nothing is claimed about it');
  assert.equal(pack.canvas.probe.reads, 0, 'an undecoded image is never drawn to the probe');
  pack.show('cover-one');
  pack.leave('cover-one', 160, 90);
  pack.frames.step(1900);
  pack.at('cover-one', 160, 90);
  assert.equal(pack.host('cover-one').dataset.pcTone, 'light', 'the next hover catches up');
  pack.window.happyDOM.close();
});

test('the tag is set before the look is read, and the sheet answers it', () => {
  assert.match(source, /tagTone\(host\);[\s\S]{0,160}?getComputedStyle\(host\)/,
    'the palette is read after the tag lands, or the flip would lag a hover behind');
  const tone = rules.filter(rule => rule.list.join(',').includes('data-pc-tone'));
  const ink = tone.find(rule => rule.body.includes('--pc-colors'));
  assert.ok(ink, 'the light tag owns a palette of its own');
  for (const host of ['.video-card .cover', '.artwork-card .artwork-thumb', '.depth-carousel__card']) {
    assert.ok(ink.list.some(line => line.startsWith(host) && line.includes('[data-pc-tone')),
      `${host} is tagged at a specificity that beats the base group`);
  }
  const hexes = ink.body.match(/#[\da-f]{6}/gi) || [];
  assert.equal(hexes.length, 3, 'as many inks as the glow palette it replaces');
  for (const hex of hexes) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    assert.ok((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.34, `${hex} is dark enough to read on pale art`);
  }
  const blend = tone.find(rule => rule.list.some(line => line.includes('.pc-field')));
  assert.ok(blend && /mix-blend-mode:\s*multiply/.test(blend.body), 'the blend flips with the palette');
  const field = bareRuleFor('.pc-field');
  assert.ok(/mix-blend-mode:\s*screen/.test(field.body), 'and only for the tagged host, not by default');
});

test('the module never rewrites the card it sits on', () => {
  assert.ok(!/innerHTML/.test(source), 'no innerHTML, so no card is rebuilt under the pointer');
  assert.ok(!/document\.write|outerHTML|insertAdjacentHTML/.test(source));
  assert.match(source, /if \(global\.meTubePixelCard\) return;/, 'a second copy of the file stands down');
  assert.match(source, /const SELECTOR = '\.video-card \.cover, \.artwork-card \.artwork-thumb, \.depth-carousel__card';/,
    'the three surfaces are spelled out, not guessed from a wild card');
  for (const api of ['mount', 'unmount', 'refresh', 'remeasure', 'version', 'isMounted', 'activeHost']) {
    assert.ok(source.includes(api), `the module exports ${api}`);
  }
  assert.ok(!/localStorage|fetch\(|XMLHttpRequest/.test(source), 'it reads nothing and asks for nothing');
  assert.ok(!/style\.display|opacity: 0/.test(source), 'the field is added and removed, never left in the tree invisible');
});

test('the sweep follows the pointer across the cover', () => {
  const pack = fixture();
  pack.at('cover-one', 20, 20);
  pack.frames.step(1010);
  const rec = pack.recOf('cover-one');
  const meanX = lit => lit.reduce((sum, op) => sum + op.x, 0) / lit.length;
  const first = pack.canvas.lit(rec);
  assert.ok(first.length > 0 && meanX(first) < 80,
    `the field opens under the pointer, mean x ${first.length ? meanX(first).toFixed(1) : 'nothing'}`);
  pack.point('cover-one', 'pointermove', 300, 160);
  for (let t = 1050; t <= 1200; t += 50) pack.frames.step(t);
  const later = pack.canvas.lit(rec);
  assert.ok(later.length > 0, 'and it keeps drawing while the origin travels');
  assert.ok(meanX(later) > meanX(first) + 100,
    `the sweep trails the pointer across the card, ${meanX(first).toFixed(1)} → ${meanX(later).toFixed(1)}`);
  pack.window.happyDOM.close();
});
