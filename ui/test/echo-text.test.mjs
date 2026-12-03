// Contract and runtime tests for the echo headings (React Bits EchoText adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/echo-text.css'), read('js/echo-text.js')
]);

/* happy-dom lays nothing out, and the room is a long scroll, so every heading reports the
 * box the real page gives it — in viewport space, which is what the pointer is judged
 * against. One heading is deliberately laid out as nothing, one sits in a folded section,
 * and two are headings this module must not touch because they are not in the room. */
const BOX = {
  'head-people': [48, 520, 320, 44],
  'head-now': [48, 900, 288, 44],
  'head-things': [48, 1280, 240, 44],
  'head-zero': [48, 1600, 0, 0],
  'head-hidden': [48, 1900, 200, 40],
  'head-cta': [96, 2100, 420, 52],
  'head-home': [48, 100, 300, 40],
  'head-watch': [1100, 120, 240, 40]
};

const TITLE = {
  'head-people': '与你重逢的人们',
  'head-now': '此刻的放映室',
  'head-things': '这里能做的事',
  'head-zero': '没有铺开的标题',
  'head-hidden': '收起来的标题',
  'head-cta': '还有一段故事，等你放进来。',
  'head-home': '最近入库',
  'head-watch': '接下来播放'
};

const MARKUP = `<div id="main">
  <div class="screening-page">
    <section class="home-section screening-section"><div class="section-heading"><div><h2 id="head-people">与你重逢的人们</h2><p>在这条樱花盛开的路上。</p></div><span class="screening-stamp">30 张画面</span></div><div class="screening-posters"></div></section>
    <section class="home-section screening-section"><div class="section-heading"><div><h2 id="head-now">此刻的放映室</h2><p>最近放进媒体库的视频。</p></div><a class="section-link" href="#library">查看全部</a></div><div class="video-grid"></div></section>
    <section class="home-section screening-section"><div class="section-heading"><div><h2 id="head-things">这里能做的事</h2><p>不依赖外部服务。</p></div></div><div class="screening-features"></div></section>
    <section class="home-section screening-section"><div class="section-heading"><div><h2 id="head-zero">没有铺开的标题</h2></div></div></section>
    <section class="home-section screening-section" hidden><div class="section-heading"><div><h2 id="head-hidden">收起来的标题</h2></div></div></section>
    <section class="screening-cta"><div><span class="screening-cta-eyebrow">下一场放映</span><h2 id="head-cta">还有一段故事，等你放进来。</h2><p>上传本地视频。</p></div><div class="screening-cta-actions"><button type="button" id="cta-button">上传视频</button></div></section>
  </div>
  <section class="home-section media-section"><div class="section-heading"><div><h2 id="head-home">最近入库</h2></div></div><a class="section-link" id="home-link" href="#library">查看全部</a><div class="video-grid"></div></section>
</div>
<aside class="watch-related"><div class="section-heading"><div><h2 id="head-watch">接下来播放</h2></div></div><a class="section-link" href="#playlist/1">查看清单</a></aside>`;

/* The stylesheet is what hands the module its numbers, and in a browser getComputedStyle
 * is where they come from. happy-dom cascades no custom properties, so the sheet is
 * replayed as a table keyed by host id. A heading with no row is the interesting case:
 * the script has to fall back to its own defaults. */
const ROOM = {
  '--et-echoes': '5',
  '--et-offset': '26px',
  '--et-rest-x': '1.5px',
  '--et-rest-y': '2.5px',
  '--et-lag': '0.2',
  '--et-radius': '240px',
  '--et-scale': '0.985',
  '--et-kick': '42px'
};
/* head-things has no row on purpose: a heading the sheet never named has to fall back. */
const PLAIN_SHEET = {
  'head-people': { ...ROOM },
  'head-now': { ...ROOM },
  'head-things': undefined,
  'head-zero': { ...ROOM },
  'head-cta': { ...ROOM, '--et-echoes': '4' }
};

/* The seat a copy is built in — the rest lean the sheet describes, in copy order. The
 * loop only ever eases toward what gather() asks for, so every test that expects a stack
 * to be doing nothing expects exactly these numbers. */
const restX = parseFloat(ROOM['--et-rest-x']);
const restY = parseFloat(ROOM['--et-rest-y']);
const restScale = parseFloat(ROOM['--et-scale']);
const seated = index => ({ x: restX * (index + 1), y: restY * (index + 1), scale: restScale });
const seatsFor = count => Array.from({ length: count }, (unused, index) => seated(index));
/* The same seat with the script's own fallbacks, for a heading the sheet never named. */
const defaultSeats = count => Array.from({ length: count }, (unused, index) => ({
  x: 1.5 * (index + 1), y: 2.5 * (index + 1), scale: 1
}));

function sheetFixture(window, table) {
  window.getComputedStyle = element => ({
    getPropertyValue: name => {
      const row = table[element.id];
      return row && row[name] !== undefined ? row[name] : '';
    }
  });
}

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
    /* The clock moves by the gap the test asked for and the callback is handed the same
     * instant, so a stalled tab can be simulated honestly. */
    step(gap = 16) {
      clock.set(clock.value + gap);
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(clock.value);
      return pending.length;
    },
    run(count, gap = 16) {
      for (let i = 0; i < count; i += 1) this.step(gap);
      return count;
    }
  };
}

/* Boxes are viewport space, so scrolling lifts every heading without the layout changing.
 * The module caches them, which is only honest if a scroll refreshes them. */
function layoutFixture(window, box, scroll) {
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const size = box[this.id];
    if (!size) {
      return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    }
    const [left, top, width, height] = size;
    const y = top - scroll.y;
    return {
      x: left, y, left, top: y, width, height, right: left + width, bottom: y + height
    };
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
  const scroll = { y: 0 };
  /* A test that retunes the sheet has to be able to do it without leaving that new
   * number behind for every fixture after it. */
  const sheet = Object.fromEntries(Object.entries(options.sheet || PLAIN_SHEET)
    .map(([id, row]) => [id, row && { ...row }]));
  const clock = clockFixture(window);
  const media = mediaFixture(window, options);
  const frames = frameFixture(window, clock);
  layoutFixture(window, box, scroll);
  sheetFixture(window, sheet);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 1 });
  let hidden = false;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
  window.document.body.innerHTML = MARKUP;
  const pristine = {};
  for (const id of Object.keys(BOX)) {
    const node = window.document.getElementById(id);
    if (node) pristine[id] = node.innerHTML;
  }
  window.eval(source);
  /* Adopting a stack is itself a DOM mutation, so the first sweep is already queued when
   * the file boots. Drain it before a test reads the queue. */
  frames.step();
  const module = window.meTubeEchoText;
  const host = id => window.document.getElementById(id);
  const copies = id => [...host(id).querySelectorAll('.et-echo')];
  const move = (x, y) => window.document.dispatchEvent(
    new window.MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
  const down = (x, y) => window.document.dispatchEvent(
    new window.MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
  const leave = related => window.document.dispatchEvent(
    new window.MouseEvent('pointerout', { bubbles: true, relatedTarget: related || null }));
  const focus = node => node.dispatchEvent(new window.Event('focusin', { bubbles: true }));
  const centre = id => {
    const [left, top, width, height] = box[id];
    return [left + width / 2, top - scroll.y + height / 2];
  };
  /* translate3d(x,y,0) scale(s) is the only thing the loop writes, so it is the only
   * thing worth reading back off a copy. */
  const placed = id => copies(id).map(copy => {
    const hit = /translate3d\(([-\d.]+)px,([-\d.]+)px,0\) scale\(([-\d.]+)\)/
      .exec(copy.style.transform || '');
    return hit ? { x: Number(hit[1]), y: Number(hit[2]), scale: Number(hit[3]) } : null;
  });
  const xs = id => placed(id).map(spot => (spot ? spot.x : null));
  const ys = id => placed(id).map(spot => (spot ? spot.y : null));
  const one = id => module.state().hosts.find(record => record.id === id);
  return {
    window,
    module,
    media,
    frames,
    sheet,
    box,
    scroll,
    host,
    copies,
    placed,
    xs,
    ys,
    one,
    move,
    down,
    leave,
    focus,
    centre,
    state: () => module.state(),
    /* put the pointer a known distance from a heading, in the room's own coordinates */
    near(id, dx = 0, dy = 0) {
      const [x, y] = centre(id);
      move(x + dx, y + dy);
      return [x + dx, y + dy];
    },
    scrollTo(value) {
      scroll.y = value;
      window.dispatchEvent(new window.Event('scroll'));
    },
    hide(value) {
      hidden = value;
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
    untouched(id) {
      const clone = host(id).cloneNode(true);
      for (const extra of clone.querySelectorAll('.et-echo')) extra.remove();
      return clone.innerHTML === pristine[id];
    },
    /* the same question after a test deliberately renamed the heading */
    bare(id, text) {
      const clone = host(id).cloneNode(true);
      for (const extra of clone.querySelectorAll('.et-echo')) extra.remove();
      return clone.innerHTML === text;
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
/* Two rules can name the same selector — the room's group and the override that follows
 * it — so the interesting one depends on which question a test is asking. */
const bareRuleFor = selector => rules.find(rule => rule.list.some(line => line === selector));
const lastRuleFor = selector => [...rules].reverse()
  .find(rule => rule.list.some(line => line === selector));

test('both files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/echo-text\.css\?v=echo1">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/echo-text\.js\?v=echo1" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('pixel-card.css?v=px5') < indexHtml.indexOf('echo-text.css?v=echo1'),
    'echo-text.css lands after the other React Bits layers');
  assert.ok(indexHtml.indexOf('echo-text.css?v=echo1') < indexHtml.indexOf('<script src="static/js/music.js'),
    'echo-text.css is still inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('pixel-card.js?v=px5') < indexHtml.indexOf('echo-text.js?v=echo1'),
    'echo-text.js sits with the other self-mounting modules');
  assert.ok(indexHtml.indexOf('echo-text.js?v=echo1') < indexHtml.indexOf('app.js?v=interact35'),
    'echo-text.js is loaded before the app so it can observe the first render');
});

test('the tunables live in the stylesheet and only on the room headings', () => {
  const hosts = bareRuleFor('.screening-section .section-heading h2[data-et-live]');
  assert.ok(hosts, 'the room section headings are styled');
  assert.ok(hosts.list.some(line => line === '.screening-cta h2[data-et-live]'),
    'and the closing call to action beside them');
  for (const name of ['--et-echoes', '--et-opacity', '--et-fade', '--et-offset', '--et-rest-x',
    '--et-rest-y', '--et-lag', '--et-radius', '--et-scale', '--et-blur', '--et-kick', '--et-tint']) {
    assert.ok(hosts.body.includes(name), `the script reads ${name} back off the host`);
  }
  assert.match(hosts.body, /position: relative;/, 'the copies need a containing block');
  assert.match(hosts.body, /isolation: isolate;/, 'and a stacking context to hide behind');
  /* Only the marker the script puts there asks for the look, so an unmounted heading is
   * exactly the heading the room already had. */
  assert.ok(hosts.list.every(line => line.includes('[data-et-live]')),
    'no rule reaches a heading that has not been mounted');
  const cta = lastRuleFor('.screening-cta h2[data-et-live]');
  assert.notEqual(cta, hosts, 'the cream card is a second rule, not the group one');
  assert.ok(rules.indexOf(cta) > rules.indexOf(hosts),
    'and it comes later, so the cascade actually gives it the override');
  const roomCount = Number(/--et-echoes:\s*(\d)/.exec(hosts.body)[1]);
  assert.ok(Number(/--et-echoes:\s*(\d)/.exec(cta.body)[1]) < roomCount,
    'the cream card gets the shorter stack');
  assert.match(cta.body, /--et-opacity:\s*0\.3;/, 'and a lower ceiling than dark glass can carry');
  assert.match(cta.body, /--et-tint: #b9536f;/, 'plum ink, because cream cannot take a light ghost');
  assert.ok(!/!important/.test(css), 'nothing here shouts over the room stylesheet');
  /* The prose is allowed to name the neighbours — only the selectors have to stay out of
   * their way, so the check runs on the parsed rules, not on the file. */
  const selectors = rules.flatMap(rule => rule.list).join(', ');
  assert.ok(!/\.page-heading|\.video-card|\.screening-hero|\.spotlight|admin/.test(selectors),
    'headings and cards this module does not own are not styled');
});

test('a copy is paint only: it costs the heading no layout and no click', () => {
  const echo = bareRuleFor('.et-echo');
  assert.match(echo.body, /position: absolute;/, 'out of the flow, so the heading never rewraps');
  assert.match(echo.body, /inset: 0;/, 'and stretched to the heading box, so it wraps exactly like it');
  assert.match(echo.body, /z-index: -1;/, 'behind the glyphs, inside the heading of its own');
  assert.match(echo.body, /pointer-events: none;/, 'the pointer is after the section link, not the ghost');
  assert.match(echo.body, /user-select: none;/, 'a drag over the heading selects one text, not six');
  assert.match(echo.body, /color: color-mix\(/, 'the tint ramp is the sheet\'s business');
  assert.match(echo.body, /opacity: calc\(/, 'the ceiling falls with depth');
  assert.match(echo.body, /filter: blur\(/, 'and the far copies lose their edge');
  assert.match(echo.body, /will-change: transform;/, 'a layer, so the blur is baked once and only the transform moves');
  assert.ok(!/(width|height|top|left|margin|padding|font|line-height):/.test(echo.body),
    'the copy inherits every word-breaking number from the heading');
  assert.match(plain, /@media \(prefers-reduced-motion: reduce\), \(hover: none\), \(pointer: coarse\)[\s\S]*\.et-echo\s*\{\s*display: none;/,
    'a media flip between two frames still cannot leave a ghost on screen');
});

test('mount builds one stack per room heading and leaves everything else alone', () => {
  const pack = fixture();
  assert.equal(pack.module.isMounted(), true);
  assert.equal(pack.state().hosts.length, 5, 'four laid-out headings and the zero-box one, no more');
  assert.equal(pack.copies('head-people').length, 5, 'the sheet says five echoes');
  assert.equal(pack.copies('head-cta').length, 4, 'and four on the cream card');
  assert.equal(pack.copies('head-things').length, 4, 'a heading the sheet forgot keeps the script default');
  assert.deepEqual(pack.placed('head-things'), defaultSeats(4), 'seated with the script default lean');
  for (const [index, copy] of pack.copies('head-people').entries()) {
    assert.equal(copy.getAttribute('aria-hidden'), 'true');
    assert.equal(copy.textContent, TITLE['head-people'], 'a copy of the heading, not a replacement for it');
    assert.equal(copy.style.getPropertyValue('--et-i'), String(index + 1), 'each copy knows its own depth');
    assert.equal(copy.parentElement.id, 'head-people', 'and lives inside the heading');
    assert.equal(copy.style.opacity, '', 'a copy is coloured by the sheet, never by the script');
    assert.equal(copy.style.width, '', 'and stretched by the sheet, never by the script');
  }
  /* The stack is a stack from the first paint, not only after a pointer has visited. */
  assert.deepEqual(pack.placed('head-people'), seatsFor(5), 'every copy joins already leaning');
  assert.deepEqual(pack.placed('head-cta'), seatsFor(4));
  assert.equal(pack.host('head-people').style.getPropertyValue('--et-count'), '5',
    'the sheet needs the total to turn a depth into a picture');
  assert.equal(pack.host('head-people').dataset.etLive, '1');
  assert.equal(pack.untouched('head-people'), true, 'the heading still holds exactly its own words');
  assert.equal(pack.copies('head-hidden').length, 0, 'a heading in a folded section never gets a stack');
  assert.equal(pack.host('head-hidden').dataset.etLive, undefined);
  assert.equal(pack.copies('head-home').length, 0, 'the library rows are not the room');
  assert.equal(pack.copies('head-watch').length, 0, 'nor is the watch page queue');
  assert.equal(pack.state().frame, false, 'a stack nothing is near costs no frames');
  pack.window.happyDOM.close();
});

test('the marker lands before the look is read, or the first heading gets the defaults', () => {
  assert.match(source, /host\.dataset\.etLive = '1';\r?\n\s*const view = look\(host\);/,
    'adopt() tags the heading, then asks the sheet what that tag unlocks');
  const pack = fixture();
  assert.equal(pack.copies('head-people').length, 5, 'the five the sheet asked for, not the four the script falls back to');
  assert.equal(pack.one('head-people').scale, 0.985, 'and the room scale rather than the fallback of 1');
  assert.equal(pack.one('head-cta').copies, 4, 'the CTA override is read on the same pass');
  pack.window.happyDOM.close();
});

test('the pointer drags the stack away from itself and deeper copies go further', () => {
  const pack = fixture();
  pack.near('head-people', 0, 0);
  assert.equal(pack.state().frame, true, 'the move wakes the loop');
  pack.frames.run(60);
  const centred = pack.placed('head-people');
  assert.equal(centred.every(Boolean), true, 'every copy has been painted');
  for (const [index, spot] of centred.entries()) {
    assert.ok(Math.abs(spot.x - restX * (index + 1)) <= 0.3, `copy ${index + 1} parks at its rest x`);
    assert.ok(Math.abs(spot.y - restY * (index + 1)) <= 0.3, `copy ${index + 1} parks at its rest y`);
    assert.equal(spot.scale, 0.985, 'the sheet owns the shrink; the loop never touches it');
  }
  /* Now to the left of the heading: the ghosts lean right, and further right the deeper
   * they are, which is what reads as one headline with a tail. */
  pack.near('head-people', -110, 0);
  pack.frames.run(60);
  const leaned = pack.placed('head-people');
  for (const [index, spot] of leaned.entries()) {
    assert.ok(spot.x > centred[index].x + 0.5, `copy ${index + 1} was pushed away from the pointer`);
    assert.ok(Math.abs(spot.y - restY * (index + 1)) <= 0.3,
      'a pointer dead level with the heading lifts nothing');
  }
  for (let index = 1; index < leaned.length; index += 1) {
    assert.ok(leaned[index].x > leaned[index - 1].x, 'the tail stretches with depth');
  }
  pack.window.happyDOM.close();
});

test('the reach is a ring around the heading box, not a circle around its centre', () => {
  const pack = fixture();
  /* head-people is laid out 320px wide, wider than a pointer can be from its centre and
   * still be called beside it. Measuring from the centre, the leftmost glyph would sit
   * outside the reach of a heading the pointer is standing on. */
  const smooth = t => t * t * (3 - 2 * t);
  const pullAt = gap => smooth(1 - gap / 240);
  const tailAt = gap => 7.5 + 26 * pullAt(gap);
  pack.near('head-people', -156, 0);
  pack.frames.run(60);
  assert.ok(Math.abs(pack.xs('head-people')[4] - tailAt(0)) <= 0.3,
    'the far end of a wide heading pulls as hard as its middle: ' + pack.xs('head-people')[4]);
  pack.near('head-people', -220, 0);
  pack.frames.run(60);
  assert.ok(Math.abs(pack.xs('head-people')[4] - tailAt(60)) <= 0.3,
    'and a pointer 60px clear of its edge still gets most of the pull: ' + pack.xs('head-people')[4]);
  assert.ok(pack.xs('head-people')[4] > tailAt(240) + 15,
    'a centre of 220px away is not 220px from the heading');
  /* The same ring vertically: the heading is 44px tall, so the reach above it is the same
   * 240px it is sideways, measured from the line of the glyphs. */
  pack.near('head-people', 0, -82);
  pack.frames.run(60);
  const above = pack.placed('head-people')[4];
  assert.ok(Math.abs(above.y - (12.5 + 26 * pullAt(60))) <= 0.3, 'the stack drops away from it');
  assert.ok(Math.abs(above.x - 7.5) <= 0.3, 'level with the middle of the heading, nothing leans sideways');
  pack.near('head-people', -400, 0);
  pack.frames.run(60);
  assert.equal(pack.state().frame, false, 'beyond the ring it comes home and stops asking');
  for (const [index, spot] of pack.placed('head-people').entries()) {
    assert.ok(Math.abs(spot.x - restX * (index + 1)) <= 0.3 && Math.abs(spot.y - restY * (index + 1)) <= 0.3,
      `copy ${index + 1} is back in its seat, got ${spot.x},${spot.y}`);
  }
  pack.window.happyDOM.close();
});

test('a parked pointer stops costing frames, and a pointer that leaves brings them back', () => {
  const pack = fixture();
  pack.near('head-people', -110, 0);
  pack.frames.run(60);
  assert.equal(pack.state().frame, false,
    'the stack has leaned as far as it leans, so a resting pointer buys no more painting');
  assert.equal(pack.one('head-people').awake, false);
  assert.equal(pack.frames.size, 0, 'and nobody is queueing work behind it');
  /* Moving again is what restarts it — the pointer never has to leave the page. Both of
   * these points sit inside the heading, so nothing is asked to move: the wake gate is
   * the cheap rectangle test, and the loop stands straight back down. */
  pack.near('head-people', -30, 0);
  assert.equal(pack.state().frame, true, 'a pointer that arrives again asks for a frame');
  pack.frames.run(2);
  assert.equal(pack.state().frame, false, 'and finds nothing to do, so it stops paying for one');
  pack.frames.run(60);
  const held = pack.xs('head-people');
  /* A pointerout that lands on another element is the pointer travelling across the
   * heading, not leaving it. */
  pack.leave(pack.host('head-now'));
  assert.equal(pack.state().pointer.live, true, 'so the lean holds');
  pack.leave(null);
  assert.equal(pack.state().pointer.live, false, 'and only a pointer that really went lets it home');
  pack.frames.run(60);
  const back = pack.xs('head-people');
  for (let index = 0; index < held.length; index += 1) {
    assert.ok(back[index] < held[index] - 0.5, 'the stack slides home when the pointer goes');
  }
  assert.equal(pack.state().frame, false, 'settled, and stopped');
  pack.window.happyDOM.close();
});

test('a pointer outside the room does not wake the headings', () => {
  const pack = fixture();
  pack.move(1400, 40);
  assert.equal(pack.state().frame, false, 'beyond every radius, so nothing is asked to move');
  assert.equal(pack.frames.size, 0);
  pack.frames.run(10);
  assert.deepEqual(pack.placed('head-people'), seatsFor(5), 'and the stack never left its seat');
  pack.window.happyDOM.close();
});

test('the lag the sheet picks decides how fast a copy answers, and is clamped', () => {
  const lag = value => ({
    'head-people': { ...ROOM, '--et-lag': String(value) },
    'head-now': { ...ROOM, '--et-lag': String(value) },
    'head-zero': { ...ROOM, '--et-lag': String(value) },
    'head-cta': { ...ROOM, '--et-echoes': '4', '--et-lag': String(value) }
  });
  const quick = fixture({ sheet: lag(0.6) });
  const slow = fixture({ sheet: lag(0.02) });
  quick.near('head-people', -110, 0);
  slow.near('head-people', -110, 0);
  for (let i = 0; i < 8; i += 1) {
    quick.frames.step();
    slow.frames.step();
  }
  const quickX = quick.xs('head-people');
  const slowX = slow.xs('head-people');
  for (let index = 0; index < quickX.length; index += 1) {
    assert.ok(quickX[index] > slowX[index] + 1,
      `copy ${index + 1} is far on its way with the quick sheet`);
  }
  quick.frames.run(60);
  slow.frames.run(300);
  const quickEnd = quick.xs('head-people');
  const slowEnd = slow.xs('head-people');
  for (let index = 0; index < quickEnd.length; index += 1) {
    assert.ok(Math.abs(quickEnd[index] - slowEnd[index]) <= 0.5,
      'both eventually lean the same distance — only the timing differs');
  }
  const wild = fixture({ sheet: { 'head-people': { ...ROOM, '--et-lag': '99' } } });
  assert.equal(wild.one('head-people').lag, 0.6, 'a runaway sheet number is clamped, not obeyed');
  const stalled = fixture({ sheet: { 'head-people': { ...ROOM, '--et-lag': '0' } } });
  assert.equal(stalled.one('head-people').lag, 0.02, 'and a stalled one is lifted to the floor');
  const greedy = fixture({ sheet: { 'head-people': { ...ROOM, '--et-echoes': '20' } } });
  assert.equal(greedy.copies('head-people').length, 8, 'as many copies as the script is willing to paint');
  assert.deepEqual(greedy.copies('head-people').map(copy => copy.style.getPropertyValue('--et-i')),
    ['1', '2', '3', '4', '5', '6', '7', '8'], 'numbered from one, with no gap');
  for (const pack of [quick, slow, wild, stalled, greedy]) pack.window.happyDOM.close();
});

test('a click gives the stack one hard lean and then it runs out', () => {
  const pack = fixture();
  pack.near('head-people', -60, 0);
  pack.frames.run(60);
  const leaned = pack.xs('head-people');
  const [cx, cy] = pack.centre('head-people');
  pack.down(cx - 60, cy);
  assert.equal(pack.one('head-people').kick, 1, 'the click loads the pulse');
  assert.equal(pack.state().frame, true);
  pack.frames.step();
  const kicked = pack.xs('head-people');
  assert.ok(kicked[4] > leaned[4] + 1, 'the tail snaps further out');
  /* 620ms of pulse, then the stack has to travel all the way back from a 42px lunge. */
  pack.frames.run(140);
  assert.equal(pack.one('head-people').kick, 0, 'the pulse is gone after its own clock');
  assert.ok(Math.abs(pack.xs('head-people')[4] - leaned[4]) <= 0.5,
    'and the stack settles back to the lean the pointer asked for');
  assert.equal(pack.state().frame, false, 'with no pulse left to animate');
  pack.window.happyDOM.close();
});

test('a pulse that spans a stalled tab is still a pulse', () => {
  const pack = fixture();
  pack.near('head-people', -60, 0);
  pack.frames.run(20);
  pack.down(...pack.centre('head-people'));
  assert.equal(pack.one('head-people').kick, 1);
  /* A tab that was in the background for five seconds gets one frame, not the whole
   * decay at once — otherwise the lean vanishes before anyone sees it. */
  pack.frames.step(5000);
  const left = pack.one('head-people').kick;
  assert.ok(left > 0.85 && left < 0.95, `one clamped frame out of a 620ms pulse, got ${left}`);
  pack.window.happyDOM.close();
});

test('a click aimed at the rest of the room leaves the headings alone', () => {
  const pack = fixture();
  pack.near('head-people', -60, 0);
  pack.frames.run(30);
  pack.down(1400, 40);
  assert.equal(pack.state().hosts.every(session => session.kick === 0), true,
    'nothing near the sidebar gets a pulse it did not ask for');
  pack.window.happyDOM.close();
});

test('tabbing into a section pulses its heading, tabbing elsewhere does not', () => {
  const pack = fixture();
  pack.focus(pack.host('cta-button'));
  assert.equal(pack.one('head-cta').kick, 1, 'the closing card answers the keyboard');
  assert.equal(pack.state().frame, true);
  assert.equal(pack.state().pointer.live, false, 'and no pointer ever had to visit');
  pack.frames.run(12);
  const lunged = pack.placed('head-cta');
  assert.equal(lunged.every(Boolean), true);
  assert.ok(lunged[lunged.length - 1].x > restX * lunged.length + 2, 'the tail snapped past its seat');
  assert.ok(lunged[lunged.length - 1].y > restY * lunged.length + 2,
    'and leaned the way the rest stack already leans, not along a pointer nobody moved');
  for (let index = 1; index < lunged.length; index += 1) {
    assert.ok(lunged[index].x > lunged[index - 1].x, 'the tail still stretches with depth');
  }
  /* 620ms of pulse, then the whole way back from a 42px lunge. */
  pack.frames.run(160);
  const stack = pack.placed('head-cta');
  /* SETTLE stops the loop a quarter pixel short of exact, which is the honest answer to
   * "is it home" — so the check is a tolerance, not an equality. */
  for (const [index, spot] of stack.entries()) {
    assert.ok(Math.abs(spot.x - restX * (index + 1)) <= 0.3, `copy ${index + 1} came home on its own`);
    assert.ok(Math.abs(spot.y - restY * (index + 1)) <= 0.3, `copy ${index + 1} came home on its own`);
  }
  assert.equal(pack.state().frame, false, 'the pulse spent itself and stopped');
  pack.focus(pack.host('home-link'));
  assert.equal(pack.state().hosts.every(session => session.kick === 0), true,
    'a link in another section is not this heading\'s business');
  pack.window.happyDOM.close();
});

test('the heading keeps its own words and the copies keep up', () => {
  const pack = fixture();
  const heading = pack.host('head-people');
  assert.equal(pack.copies('head-people')[0].textContent, TITLE['head-people']);
  /* A refresh that re-renders the section changes the words under the stack. */
  heading.firstChild.data = '与你重逢的人们啊';
  pack.module.refresh();
  pack.frames.step();
  for (const extra of pack.copies('head-people')) {
    assert.equal(extra.textContent, '与你重逢的人们啊', 'one rename, one copy — not a copy of a copy');
  }
  const length = pack.copies('head-people').length;
  pack.module.refresh();
  pack.frames.step();
  pack.module.refresh();
  pack.frames.step();
  assert.equal(pack.copies('head-people').length, length, 'sweeping twice changes nothing');
  assert.equal(pack.bare('head-people', '与你重逢的人们啊'), true,
    'and the heading holds one text node, with the words the app gave it');
  assert.equal(pack.copies('head-people')[0].textContent, '与你重逢的人们啊', 'and never grows');
  /* Empty the heading and the stack goes with it. */
  heading.textContent = '';
  pack.module.refresh();
  pack.frames.step();
  assert.equal(pack.copies('head-people').length, 0, 'a heading with no words hosts nothing');
  assert.equal(heading.innerHTML, '', 'and is left as the app emptied it');
  pack.window.happyDOM.close();
});

test('a heading that goes away takes its stack with it', () => {
  const pack = fixture();
  const heading = pack.host('head-now');
  assert.equal(pack.copies('head-now').length, 5);
  heading.remove();
  pack.module.refresh();
  pack.frames.step();
  assert.equal(pack.state().hosts.length, 4, 'the session went with the node');
  assert.equal(heading.querySelectorAll('.et-echo').length, 0, 'and no copy was orphaned in the tree');
  assert.equal(pack.host('head-people').querySelectorAll('.et-echo').length, 5, 'the rest of the room is untouched');
  pack.window.happyDOM.close();
});

test('a heading laid out as nothing is never painted', () => {
  const pack = fixture();
  assert.equal(pack.copies('head-zero').length, 5, 'it is still a heading, so it still has copies');
  assert.deepEqual(pack.placed('head-zero'), seatsFor(5), 'built in its seat like every other stack');
  pack.near('head-zero', 0, 0);
  assert.equal(pack.state().frame, false, 'a box of nothing is not a place the pointer can be near');
  pack.frames.run(20);
  assert.deepEqual(pack.placed('head-zero'), seatsFor(5), 'and no frame ever moved a copy of it');
  assert.equal(pack.one('head-zero').awake, false);
  pack.window.happyDOM.close();
});

test('a scroll refreshes the boxes the pointer is judged against', () => {
  const pack = fixture();
  const before = pack.centre('head-people');
  pack.scrollTo(520);
  const after = pack.centre('head-people');
  assert.equal(after[1], before[1] - 520, 'the heading has slid up the window with the room');
  /* The cached box still says 542, so this pointer looks far away — and the module is
   * right not to bother, until the scroll batch lands. */
  pack.move(after[0], after[1]);
  assert.equal(pack.state().frame, false, 'no frame on a stale box');
  pack.frames.step();
  pack.move(after[0] + 4, after[1]);
  assert.equal(pack.state().frame, true, 'one rAF later the box is the truth and the lean begins');
  pack.frames.run(60);
  assert.equal(pack.placed('head-people').every(Boolean), true, 'computed from the live box');
  pack.window.happyDOM.close();
});

test('resize re-reads the sheet and rebuilds the stack in place', () => {
  const pack = fixture();
  assert.equal(pack.copies('head-people').length, 5);
  pack.sheet['head-people'] = { ...ROOM, '--et-echoes': '2' };
  pack.window.dispatchEvent(new pack.window.Event('resize'));
  assert.equal(pack.copies('head-people').length, 2, 'a narrower heading gets the shorter tail');
  assert.equal(pack.host('head-people').style.getPropertyValue('--et-count'), '2',
    'and the sheet is told the new total');
  assert.deepEqual(pack.copies('head-people').map(copy => copy.style.getPropertyValue('--et-i')),
    ['1', '2'], 'the survivors are renumbered, not left holding stale depths');
  assert.deepEqual(pack.placed('head-people'), seatsFor(2), 'and every copy in the new stack is seated');
  assert.equal(pack.one('head-people').copies, 2);
  assert.equal(pack.untouched('head-people'), true, 'the heading itself never changed');
  pack.sheet['head-people'] = { ...ROOM, '--et-echoes': '6' };
  pack.window.dispatchEvent(new pack.window.Event('resize'));
  assert.equal(pack.copies('head-people').length, 6, 'and a wider heading gets them back');
  assert.equal(pack.copies('head-people')[5].textContent, TITLE['head-people'], 'a fresh copy is a real copy');
  assert.deepEqual(pack.copies('head-people').map(copy => copy.style.getPropertyValue('--et-i')),
    ['1', '2', '3', '4', '5', '6'], 'numbered straight through');
  assert.equal(pack.host('head-people').style.getPropertyValue('--et-count'), '6');
  pack.window.dispatchEvent(new pack.window.Event('resize'));
  assert.equal(pack.copies('head-people').length, 6, 'a resize that changed nothing adds nothing');
  pack.window.happyDOM.close();
});

test('a hidden tab stops painting', () => {
  const pack = fixture();
  pack.near('head-people', -110, 0);
  pack.frames.run(5);
  const before = pack.placed('head-people').map(spot => spot && spot.x).join();
  assert.notEqual(before, pack.placed('head-people').map(() => null).join(),
    'the stack is on its way, and a frame is still queued');
  assert.equal(pack.state().frame, true);
  pack.hide(true);
  pack.frames.step();
  assert.equal(pack.placed('head-people').map(spot => spot && spot.x).join(), before,
    'nothing is painted into a tab nobody is looking at');
  assert.equal(pack.state().frame, false, 'and the loop stands down until something asks for it');
  assert.equal(pack.one('head-people').resting, false,
    'a frozen lean is not a resting stack: it still owes the room a trip home');
  pack.hide(false);
  pack.near('head-people', -110, 0);
  pack.frames.run(60);
  assert.ok(pack.placed('head-people')[4].x > Number(before.split(',')[4]),
    'back in the tab it picks up where the pointer is');
  pack.window.happyDOM.close();
});

test('touch and reduced motion never see a ghost', () => {
  const reduced = fixture({ reduced: true });
  assert.equal(reduced.module.isMounted(), false);
  assert.equal(reduced.module.mount(), false, 'mount is refused, not half-done');
  assert.equal(reduced.copies('head-people').length, 0);
  reduced.move(208, 542);
  assert.equal(reduced.state().hosts.length, 0, 'and the state has nothing to report');
  const coarse = fixture({ coarse: true });
  assert.equal(coarse.module.isMounted(), false);
  assert.equal(coarse.copies('head-people').length, 0);
  /* The media flips are the interesting direction: the room has to clean up after itself
   * and rebuild when a real pointer shows up. */
  coarse.media.toggle('reduced-motion', true);
  assert.equal(coarse.module.isMounted(), false, 'a reduce flip while coarse changes nothing');
  coarse.media.toggle('reduced-motion', false);
  assert.equal(coarse.module.isMounted(), false, 'still coarse, still nothing');
  coarse.media.toggle('pointer', false);
  assert.equal(coarse.module.isMounted(), true, 'a real pointer comes back and rebuilds');
  assert.equal(coarse.copies('head-people').length, 5);
  coarse.media.toggle('pointer', true);
  assert.equal(coarse.module.isMounted(), false, 'and folding the laptop closes the layer again');
  assert.equal(coarse.copies('head-people').length, 0);
  assert.equal(coarse.untouched('head-people'), true, 'with the heading exactly as the room wrote it');
  reduced.window.happyDOM.close();
  coarse.window.happyDOM.close();
});

test('unmount leaves the room exactly as it found it', () => {
  const pack = fixture();
  pack.near('head-people', -110, 0);
  pack.frames.run(30);
  assert.equal(pack.module.unmount(), true);
  assert.equal(pack.module.isMounted(), false);
  assert.equal(pack.state().hosts.length, 0);
  assert.equal(pack.frames.size, 0, 'no frame is still queued behind the unmount');
  for (const id of ['head-people', 'head-now', 'head-things', 'head-zero', 'head-cta']) {
    assert.equal(pack.copies(id).length, 0, `${id} keeps no copy`);
    assert.equal(pack.untouched(id), true, `${id} is byte for byte the heading it was`);
    assert.equal(pack.host(id).dataset.etLive, undefined, 'and the marker that unlocks the look is gone');
    assert.equal(pack.host(id).style.getPropertyValue('--et-count'), '', 'with the total the sheet needed');
    assert.equal(pack.host(id).style.position, '', 'and no containing block left behind');
  }
  pack.move(100, 100);
  pack.down(100, 100);
  pack.leave(null);
  pack.scrollTo(300);
  pack.window.dispatchEvent(new pack.window.Event('resize'));
  assert.equal(pack.state().pointer.live, false, 'the window and document listeners are gone, not idling');
  assert.equal(pack.frames.size, 0, 'and nothing restarts behind them');
  const heading = pack.host('head-now');
  heading.firstChild.data = '换个标题';
  pack.module.refresh();
  pack.frames.step();
  assert.equal(pack.copies('head-now').length, 0, 'a mutation after the unmount rebuilds nothing');
  pack.window.happyDOM.close();
});

test('mounting twice is a no-op and the file guards its own global', () => {
  const pack = fixture();
  const before = pack.copies('head-people').length;
  assert.equal(pack.module.mount(), true);
  assert.equal(pack.module.mount(), true);
  assert.equal(pack.copies('head-people').length, before, 'a second mount adds no stack');
  assert.equal(pack.state().hosts.length, 5);
  assert.match(source, /if \(global\.meTubeEchoText\) return;/, 'a second copy of the file stands down');
  pack.window.happyDOM.close();
});

test('the module never rewrites the heading it sits on', () => {
  assert.ok(!/innerHTML/.test(source), 'no innerHTML, so no heading is rebuilt under the reader');
  assert.ok(!/document\.write|outerHTML|insertAdjacentHTML/.test(source));
  assert.match(source, /const SELECTOR = '\.screening-section \.section-heading h2, \.screening-cta h2';/,
    'the takeover is exactly the two heading groups');
  assert.match(source, /if \(!root\.querySelector\(PAGE\)\) return 0;/,
    'every other page leaves the scan before it walks a subtree');
  const names = [...source.matchAll(/setProperty\('(--et-[a-z-]+)'/g)].map(match => match[1]);
  assert.deepEqual([...new Set(names)].sort(), ['--et-count', '--et-i'],
    'the script writes only the two structural numbers');
  assert.ok(!/\.style\.(width|height|top|left|margin|padding|fontSize)\s*=/.test(source),
    'and never a layout property');
  assert.equal((source.match(/getBoundingClientRect/g) || []).length, 1,
    'one place asks for a box, so the read pass is the only one that can flush layout');
});

test('the loop reads every box before it writes a single transform', () => {
  assert.match(source, /const read = \[\];[\s\S]{0,400}?for \(let i = 0; i < read\.length; i \+= 1\)/,
    'a gather pass, then a paint pass');
  assert.match(source, /read\.push\(\[session, gather\(session\)\]\);/);
  assert.match(source, /session\.copies\[k\]\.style\.transform = 'translate3d\(/,
    'transform is the only thing written');
  assert.match(source, /const step = clock \? Math\.min\(64, Math\.max\(1, now - clock\)\) : 16;/,
    'a stalled tab cannot dump the pulse or starve the ease');
  assert.match(source, /const busy = session\.kick > 0 \|\| moved > SETTLE;/,
    'frames are for motion, not for a pointer that happens to be nearby');
  assert.match(source, /if \(!busy && !session\.awake\) continue;/,
    'and a stack that just stopped pays one final frame to land, then nothing more');
  assert.match(source, /if \(session\.kick > 0 \|\| !session\.resting \|\| near\(session\)\) needed = true;/,
    'wake asks for motion, or an unfinished trip home, or a pointer that might mean both');
});
