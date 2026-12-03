// Contract and runtime tests for the rack-focus paragraphs (React Bits TrueFocus adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/focus-rack.css'), read('js/focus-rack.js')
]);

/* happy-dom lays nothing out, and this module is built entirely on top of where the browser
 * put each clause, so the rig answers the one question layout really has to answer: given a
 * paragraph of `columns` characters per line, where does each character sit. The table is
 * the room's own numbers (15.5px serif on a 30px line). */
const LAYOUT = {
  'hero-lead': { left: 280, top: 300, advance: 15.5, lineHeight: 30, columns: 21 },
  'reel-copy': { left: 300, top: 900, advance: 16, lineHeight: 32, columns: 22 },
  'latin-copy': { left: 100, top: 800, advance: 12, lineHeight: 24, columns: 12 },
  'one-clause': { left: 100, top: 900, advance: 12, lineHeight: 24, columns: 40 },
  'many-clauses': { left: 100, top: 950, advance: 12, lineHeight: 24, columns: 40 },
  'markup-copy': { left: 100, top: 1000, advance: 12, lineHeight: 24, columns: 40 },
  'hidden-copy': { left: 100, top: 1050, advance: 12, lineHeight: 24, columns: 20 },
  'other-copy': { left: 40, top: 40, advance: 12, lineHeight: 24, columns: 20 }
};

const MARKUP = `<div id="main">
  <div class="screening-page">
    <section class="screening-hero" aria-labelledby="hero-title"><div class="screening-hero-copy"><h1 id="hero-title">把喜欢的故事，留给下一次重逢。</h1><p class="screening-lead" id="hero-lead">这里没有推荐算法，只有你亲手放进媒体库的片段。挑一段，坐下来，让熟悉的画面再亮一次。</p><a class="screening-button primary" id="hero-link" href="#watch/1">开始放映</a></div></section>
    <section class="screening-reel"><div class="screening-reel__stage"><div class="screening-reel__overlay"><span class="screening-reel__eyebrow">放映室 · 中场</span><h2 id="reel-title">有些画面，值得再亮一次。</h2><p id="reel-copy">从一张剧照开始，让它慢慢铺满整块屏幕。那些留在记忆里的画面，总会在安静的时候重新亮起来。</p><button type="button" id="reel-button">看这张画面</button></div></div></section>
    <section class="screening-section"><p id="latin-copy" class="screening-lead">True focus, one clause at a time.</p><p id="one-clause" class="screening-lead">只有一句。</p><p id="many-clauses" class="screening-lead">一，二，三，四，五，六，七，八，九，十，十一，十二，十三。</p><p id="markup-copy" class="screening-lead">带着<strong>标记</strong>的一段话。</p></section>
    <section class="screening-section" hidden><p id="hidden-copy" class="screening-lead">收起来的一段话，收起来的一段话。</p></section>
  </div>
  <section class="home-section"><div class="page-heading"><p id="other-copy" class="elsewhere">房间之外的段落</p></div></section>
</div>`;

/* The sheet is where the numbers live and getComputedStyle is where a browser hands them
 * over; happy-dom cascades no custom properties, so the sheet is replayed as a table keyed
 * by host id. A paragraph with no row is the interesting case: the script must fall back.
 * The room's real beats are 1650ms and 950ms — one case below runs those — and here every
 * paragraph but the hero is armed so far out that it cannot come due by accident, which is
 * what makes "the intro racked exactly one paragraph" a checkable claim rather than a race. */
const WAIT = '99999';
const ROOM = {
  '--fr-blur': '2.4px',
  '--fr-dim': '.34',
  '--fr-hold': '210',
  '--fr-travel': '300',
  '--fr-delay': WAIT,
  '--fr-corner': '13px',
  '--fr-arm': '5px',
  '--fr-order': 'sequential'
};
const PLAIN_SHEET = {
  'hero-lead': { ...ROOM, '--fr-delay': '0' },
  'reel-copy': { ...ROOM, '--fr-hold': '170', '--fr-blur': '2px' },
  'latin-copy': { ...ROOM },
  'one-clause': { ...ROOM },
  'many-clauses': { ...ROOM },
  'markup-copy': { ...ROOM },
  'hidden-copy': { ...ROOM },
  'other-copy': undefined
};

/* PLAIN_SHEET with one host's beat brought forward. The sight tests have to know when a
 * paragraph that armed late is due, and arming it at 0 would make "it armed only when the
 * reader arrived" impossible to tell from "it armed at boot". */
const sheetWith = over => Object.fromEntries(Object.entries(PLAIN_SHEET)
  .map(([id, row]) => [id, row && { ...row, ...(over[id] || {}) }]));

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

/* The intro waits on a timer rather than on frames — a paragraph must not cost the page a
 * thousand idle frames just to start 1.6 seconds late — so the rig owns that clock too. */
function timerFixture(window, clock) {
  const queue = new Map();
  let id = 0;
  window.setTimeout = (fn, ms) => {
    const key = ++id;
    queue.set(key, { fn, at: clock.value + (Number(ms) || 0) });
    return key;
  };
  window.clearTimeout = key => { queue.delete(key); };
  return {
    get size() { return queue.size; },
    due() {
      const ready = [...queue.entries()].filter(([, job]) => job.at <= clock.value)
        .sort((a, b) => a[1].at - b[1].at);
      for (const [key, job] of ready) { queue.delete(key); job.fn(); }
      return ready.length;
    },
    /* advance the shared clock without draining animation frames, then fire what is due */
    wait(ms) {
      clock.set(clock.value + ms);
      return this.due();
    }
  };
}

/* One shape for every box the rig hands over, because the module reads a DOMRect
 * (`left`/`top`/`width`/`height`) while the tests read an ink box (`x`/`y`/`w`/`h`) — and
 * both have to be the same rectangle. */
const rect = list => {
  if (!list.length) return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, w: 0, h: 0 };
  const x = Math.min(...list.map(item => item.x));
  const y = Math.min(...list.map(item => item.y));
  const right = Math.max(...list.map(item => item.x + item.w));
  const bottom = Math.max(...list.map(item => item.y + item.h));
  return {
    x, y, left: x, top: y, width: right - x, height: bottom - y,
    right, bottom, w: right - x, h: bottom - y
  };
};
const byLine = list => {
  const lines = new Map();
  for (const item of list) {
    if (!lines.has(item.y)) lines.set(item.y, []);
    lines.get(item.y).push(item);
  }
  return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, items]) => rect(items));
};

/* The part happy-dom cannot do: put characters on lines. Every character of a paragraph is
 * placed by its position in the paragraph's own text, in order, whether that text still
 * lives in one node or has been borrowed into clause wrappers — which is exactly the
 * property the tests below lean on. */
function layoutFixture(window, box, scroll) {
  const hostOf = node => {
    let parent = node;
    while (parent && parent.nodeType === 1) {
      if (box[parent.id]) return parent;
      parent = parent.parentNode;
    }
    return null;
  };
  const walk = (node, emit) => {
    for (const child of node.childNodes || []) {
      if (child.nodeType === 3) emit(child, child.data || '');
      else if (child.nodeType === 1 && !(child.classList && child.classList.contains('fr-frame'))) walk(child, emit);
    }
  };
  const characters = host => {
    const size = box[host.id];
    if (!size) return [];
    const out = [];
    let index = 0;
    walk(host, (child, raw) => {
      for (let i = 0; i < raw.length; i += 1, index += 1) {
        out.push({
          node: child, offset: i, ch: raw.charAt(i), index,
          x: size.left + (index % size.columns) * size.advance,
          y: size.top - scroll.y + Math.floor(index / size.columns) * size.lineHeight,
          w: size.advance, h: size.lineHeight
        });
      }
    });
    return out;
  };
  /* The characters a node owns, with the positions the host's layout gave them — so the
   * same glyph reads the same coordinate wrapped or unwrapped. */
  const inside = (host, element) => {
    const all = characters(host);
    if (element === host) return all;
    const owned = [];
    walk(element, (child, raw) => {
      for (let i = 0; i < raw.length; i += 1) {
        const hit = all.find(item => item.node === child && item.offset === i);
        if (hit) owned.push(hit);
      }
    });
    return owned;
  };
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const host = hostOf(this);
    if (!host) return rect([]);
    return rect(inside(host, this));
  };
  window.Element.prototype.getClientRects = function getClientRects() {
    const host = hostOf(this);
    if (!host) return [];
    return byLine(inside(host, this));
  };
  return { characters, inside, hostOf };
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
  const box = Object.fromEntries(Object.entries(LAYOUT).map(([id, row]) => [id, { ...row }]));
  const scroll = { y: 0 };
  const sheet = Object.fromEntries(Object.entries(options.sheet || PLAIN_SHEET)
    .map(([id, row]) => [id, row && { ...row }]));
  const clock = clockFixture(window);
  const media = mediaFixture(window, options);
  const frames = frameFixture(window, clock);
  const timers = timerFixture(window, clock);
  const layout = layoutFixture(window, box, scroll);
  sheetFixture(window, sheet);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 1 });
  /* A viewport tall enough that every paragraph in the fixture is in it: which host the
   * intro is allowed to arm is its own question, tested on its own below. */
  Object.defineProperty(window, 'innerHeight', {
    configurable: true, get: () => (options.viewport === undefined ? 2000 : options.viewport)
  });
  let hidden = false;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
  window.document.body.innerHTML = MARKUP;
  const pristine = {};
  for (const id of Object.keys(LAYOUT)) {
    const node = window.document.getElementById(id);
    if (node) pristine[id] = { html: node.innerHTML, text: node.textContent };
  }
  window.eval(source);
  /* Nothing racks before a timer is due: boot adopts, and the intro only sets waits. */
  const module = window.meTubeFocusRack;
  const host = id => window.document.getElementById(id);
  const segs = id => [...host(id).querySelectorAll('.fr-seg')];
  const arms = id => [...host(id).querySelectorAll('.fr-arm')];
  const bracket = id => host(id).querySelector(':scope > .fr-frame');
  /* What the rig thinks each wrapper's characters cost, and what the module wrote for the
   * bracket to sit on — the two have to agree or the effect is lying about its own words.
   * `best` is the biggest line fragment, which is the box a viewfinder has to land on;
   * `all` is the union, which is only ever good for "is this still inside the paragraph". */
  const clauseBoxes = id => segs(id).map(node => {
    const list = layout.inside(host(id), node);
    const lines = byLine(list);
    const best = lines.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a), lines[0]);
    return { text: node.textContent, lines, best, all: rect(list) };
  });
  /* Reading the arm back is also the check that the transform is one a browser accepts:
   * translate3d with four components is invalid and silently never moves. */
  const armSpots = id => arms(id).map(node => {
    const raw = node.style.transform || '';
    const hit = /^translate3d\(([^)]*)\)$/.exec(raw);
    assert.ok(hit, `an arm carries a translate3d, saw ${JSON.stringify(raw)}`);
    const parts = hit[1].split(',');
    assert.equal(parts.length, 3, `translate3d wants three components, saw ${JSON.stringify(raw)}`);
    const number = which => {
      const match = /^([-\d.]+)px$/.exec(parts[which].trim());
      assert.ok(match, `component ${which} of ${JSON.stringify(raw)} is a px length`);
      return Number(match[1]);
    };
    return { x: number(0), y: number(1) };
  });
  const one = id => module.state().detail.find(record => record.id === id);
  const blurOf = node => {
    const hit = /blur\(([-\d.]+)px\)/.exec(node.style.filter || '');
    return hit ? Number(hit[1]) : 0;
  };
  const round = value => Math.round(value * 100) / 100;
  return {
    window, module, media, frames, timers, sheet, box, scroll, clock, layout,
    host, segs, arms, bracket, armSpots, clauseBoxes, blurOf, one, round, rect,
    state: () => module.state(),
    /* boot queued the scan and the intro; drain the frame and hand back the state. */
    start() {
      frames.step();
      return module.state();
    },
    /* the public way a single paragraph is asked to rack again: it is a pointer in, and it
     * is the only path a test needs when it wants exactly one rack running. */
    rack(id) {
      host(id).dispatchEvent(new window.Event('pointerenter'));
      return module.state();
    },
    /* frames until the lens has stopped down and the paragraph is its own again. A five
     * clause rack at 210+300ms per clause plus the stop-down is just over 300 frames. */
    settle(count = 500, gap = 16) {
      for (let i = 0; i < count; i += 1) {
        if (!module.state().frame) break;
        frames.step(gap);
      }
      return module.state();
    },
    pristine,
    hidden(value) { hidden = value; },
    characters: id => layout.characters(host(id)),
    glyphs: (id, node) => layout.inside(host(id), node)
  };
}

/* ---- 1. the wiring the page depends on ----------------------------------------- */

test('both files are hooked in once and in a safe order', () => {
  const cssLink = indexHtml.match(/<link[^>]+focus-rack\.css\?v=rack2"/g) || [];
  const jsTag = indexHtml.match(/<script[^>]+focus-rack\.js\?v=rack2"[^>]*><\/script>/g) || [];
  assert.equal(cssLink.length, 1, 'the sheet is linked exactly once');
  assert.equal(jsTag.length, 1, 'the script is tagged exactly once');
  assert.match(jsTag[0], /defer/, 'and deferred');
  assert.ok(indexHtml.indexOf('focus-rack.css') > indexHtml.indexOf('split-flap.css'),
    'after the effect whose headings it waits for');
  assert.ok(indexHtml.indexOf('focus-rack.js') > indexHtml.indexOf('split-flap.js'),
    'after the board it must not race');
  assert.ok(indexHtml.indexOf('focus-rack.js') < indexHtml.indexOf('app.js?v=interact35'),
    'and before the app that renders the room');
});

test('the tunables live in the stylesheet and only on the two room paragraphs', () => {
  const block = css.match(/\.screening-lead\[data-fr-live\][^{]*\{([^}]+)\}/)[1];
  const names = [...block.matchAll(/(--fr-[a-z]+):/g)].map(m => m[1]);
  for (const name of ['--fr-blur', '--fr-dim', '--fr-hold', '--fr-travel', '--fr-delay',
    '--fr-corner', '--fr-arm', '--fr-border', '--fr-ink', '--fr-glow', '--fr-order']) {
    assert.ok(names.includes(name), `${name} is declared`);
  }
  assert.equal([...css.matchAll(/--fr-blur:/g)].length, 2, 'once for the room, once overridden');
  assert.ok(/\.screening-reel__overlay p\[data-fr-live\]/.test(css), 'the overlay copy has its own row');
  assert.ok(!/^\.screening-lead\s*\{/m.test(css), 'and nothing is declared on an unmarked paragraph');
  assert.match(block, /--fr-delay: 1650/, 'and the room waits for the heading to finish decoding');
});

test('the paragraph gains a containing block and nothing else while a rack plays', () => {
  const playing = css.match(/\.screening-lead\[data-fr-playing\][^{]*\{([^}]+)\}/)[1];
  assert.match(playing, /position:\s*relative/);
  assert.doesNotMatch(playing, /color|font|margin|padding|height|display/);
  assert.ok(!/\[data-fr-playing\][^{]*\{[^}]*opacity/.test(css),
    'the paragraph itself never fades — only the clauses out of focus do');
});

test('the bracket is decoration to the screen reader and to nobody else', () => {
  const frame = css.match(/\.fr-frame\s*\{([^}]+)\}/)[1];
  assert.match(frame, /position:\s*absolute/);
  assert.match(frame, /inset:\s*0/);
  assert.match(frame, /pointer-events:\s*none/, 'it never eats a click meant for a link');
  const arm = css.match(/\.fr-arm\s*\{([^}]+)\}/)[1];
  assert.match(arm, /transform|will-change:\s*transform/);
  assert.ok(/aria-hidden/.test(source), 'and the module marks it hidden where it builds it');
});

test('the fallback takes the blur off the wrappers instead of hiding the words', () => {
  const media = css.match(/@media \(prefers-reduced-motion: reduce\), \(hover: none\), \(pointer: coarse\) \{([\s\S]*?)\n\}/);
  assert.ok(media, 'the fallback rule exists');
  const body = media[1];
  assert.match(body, /\.fr-seg\s*\{[^}]*filter:\s*none !important/);
  assert.match(body, /\.fr-seg\s*\{[^}]*opacity:\s*1 !important/);
  assert.match(body, /\.fr-frame\s*\{\s*display:\s*none/);
  assert.doesNotMatch(body, /\.fr-seg[^}]*display:\s*none/,
    'hiding a wrapper would delete the sentence, since the words live inside it');
});

/* ---- 2. adoption ------------------------------------------------------------------ */

test('mount adopts exactly the room paragraphs and touches nothing yet', () => {
  const room = fixture();
  const state = room.start();
  assert.equal(state.mounted, true);
  assert.equal(state.hosts, 6, 'every prose paragraph in the room, and the one outside it is not');
  assert.equal(state.segments, 0, 'no wrapper exists before a rack runs');
  assert.equal(state.brackets, 0);
  assert.equal(state.frame, false, 'and no frames are owed while nothing is racking');
  assert.equal(room.timers.size, 6, 'each host has one beat waiting');
  assert.equal(room.host('hero-lead').children.length, 0, 'the paragraph is still just its text');
  assert.equal(room.host('hero-lead').dataset.frLive, '1');
});

test('a paragraph behind a hidden section is never adopted', () => {
  const room = fixture();
  room.start();
  assert.equal(room.one('hidden-copy'), undefined);
  assert.equal(room.host('hidden-copy').dataset.frLive, undefined);
});

test('the marker lands before the look is read, or the first rack gets the defaults', () => {
  const marked = source.indexOf("host.dataset.frLive = '1'");
  const read = source.indexOf('view: look(host)');
  assert.ok(marked >= 0 && read >= 0);
  assert.ok(marked < read, 'the attribute is what hands the numbers over');
  const room = fixture({ sheet: { ...PLAIN_SHEET, 'hero-lead': { '--fr-delay': '950' } } });
  room.start();
  room.timers.wait(0);
  assert.equal(room.state().playing, 0, 'a paragraph the sheet only half answered is not racked yet');
  room.rack('hero-lead');
  const lead = room.one('hero-lead');
  assert.equal(lead.blur, 2.4, 'and each number falls back on its own');
  assert.equal(lead.hold, 200);
  assert.equal(lead.travel, 300);
  assert.equal(lead.delay, 950);
  assert.equal(lead.order, 'sequential');
  assert.equal(lead.playing, true);
  room.settle();
});

test('the first rack waits for the heading above it, then goes', () => {
  const room = fixture({ sheet: { ...PLAIN_SHEET, 'hero-lead': { ...ROOM, '--fr-delay': '1650' } } });
  room.start();
  room.timers.wait(1649);
  assert.equal(room.state().playing, 0, 'not one frame of the room spent before the beat');
  assert.equal(room.host('hero-lead').children.length, 0, 'and no wrapper borrowed yet');
  room.timers.wait(1);
  assert.equal(room.one('hero-lead').playing, true);
  assert.equal(room.segs('hero-lead').length, 5);
  room.settle();
});

test('clauses break on CJK punctuation and on spaces, and the punctuation stays', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  const text = room.host('hero-lead').textContent;
  assert.deepEqual(room.segs('hero-lead').map(node => node.textContent), [
    '这里没有推荐算法，', '只有你亲手放进媒体库的片段。', '挑一段，', '坐下来，', '让熟悉的画面再亮一次。'
  ]);
  assert.equal(room.segs('hero-lead').length, 5);
  assert.equal(text, '这里没有推荐算法，只有你亲手放进媒体库的片段。挑一段，坐下来，让熟悉的画面再亮一次。',
    'the paragraph reads exactly as it did before a single span was made');
});

test('a Latin paragraph racks word by word', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.rack('latin-copy');
  assert.deepEqual(room.segs('latin-copy').map(node => node.textContent),
    ['True', 'focus,', 'one', 'clause', 'at', 'a', 'time.']);
  assert.equal(room.host('latin-copy').textContent, 'True focus, one clause at a time.',
    'the spaces are still there, between the wrappers');
  room.settle();
});

/* ---- 3. geometry ------------------------------------------------------------------ */

test('every clause box is where the same characters sit unwrapped', () => {
  const room = fixture();
  const before = room.characters('hero-lead').map(item => `${item.ch}@${item.x},${item.y}`);
  room.start();
  room.timers.wait(0);
  const wrapped = room.segs('hero-lead').flatMap(node =>
    room.glyphs('hero-lead', node).map(item => `${item.ch}@${item.x},${item.y}`));
  assert.deepEqual(wrapped, before, 'wrapping moved not one character');
  const host = room.host('hero-lead').getBoundingClientRect();
  room.clauseBoxes('hero-lead').forEach(clause => {
    assert.ok(clause.all.left >= host.left - 0.01 && clause.all.right <= host.right + 0.01,
      `${clause.text} stays inside the paragraph`);
    assert.ok(clause.all.top >= host.top - 0.01 && clause.all.bottom <= host.bottom + 0.01);
  });
  room.settle();
});

test('a clause that straddles a line takes the bigger fragment', () => {
  const room = fixture();
  /* Seven characters to a line is the narrowest layout where the opening clause breaks,
   * and `start()` parks the bracket exactly on the box it measured — before the servo has
   * had a frame to blur the answer. */
  room.box['hero-lead'].columns = 7;
  room.start();
  room.timers.wait(0);
  const clause = room.clauseBoxes('hero-lead')[0];
  assert.equal(clause.lines.length, 2, 'the rig really does put the first clause across a break');
  assert.ok(clause.best.width > clause.lines[1].width, 'and the rig says which fragment is bigger');
  assert.ok(clause.best.height < clause.all.height, 'a fragment is one line tall, the union is two');
  const host = room.host('hero-lead').getBoundingClientRect();
  const bracket = room.one('hero-lead').bracket;
  assert.ok(Math.abs(bracket.h - clause.best.height) < 0.01,
    `the viewfinder is ${clause.best.height}px tall, saw ${bracket.h}`);
  assert.ok(bracket.h < clause.all.height, 'it does not span both lines of the clause');
  assert.ok(Math.abs(bracket.w - clause.best.width) < 0.01);
  assert.ok(Math.abs(bracket.x - room.round(clause.best.x - host.left)) < 0.01);
  assert.ok(Math.abs(bracket.y - room.round(clause.best.y - host.top)) < 0.01);
  const state = room.one('hero-lead');
  assert.equal(state.live, 5);
  assert.equal(state.segs, 5);
  room.settle();
});

test('the bracket sits on the clause it is looking at, armed outside it', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.step();
  const clauses = room.clauseBoxes('hero-lead');
  const spots = room.armSpots('hero-lead');
  assert.equal(spots.length, 4, 'four arms, one per corner');
  const target = clauses[0].best;
  const host = room.host('hero-lead').getBoundingClientRect();
  const x = room.round(target.x - host.left);
  const y = room.round(target.y - host.top);
  /* --fr-corner 13px, --fr-arm 5px: the box the viewfinder frames is the clause grown by
   * 5px on every side, and each arm is a 13px corner of that box. */
  const box = { x: x - 5, y: y - 5, w: target.width + 10, h: target.height + 10 };
  assert.deepEqual(spots.map(spot => [room.round(spot.x), room.round(spot.y)]), [
    [box.x, box.y],
    [room.round(box.x + box.w - 13), box.y],
    [box.x, room.round(box.y + box.h - 13)],
    [room.round(box.x + box.w - 13), room.round(box.y + box.h - 13)]
  ]);
  const bracket = room.one('hero-lead').bracket;
  assert.equal(bracket.x, x, 'the state and the arms agree');
  assert.equal(bracket.w, target.width);
  room.settle();
});

test('the bracket is armed on the frame it appears, not one frame later', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  /* No frame has been stepped since the bracket was appended: this is the one instant where
   * an unwritten transform would leave all four arms stacked at the host's corner and an
   * unset opacity would show them at full strength before the lens has begun to travel. */
  const bracket = room.bracket('hero-lead');
  assert.ok(bracket, 'the bracket is on the page');
  assert.equal(bracket.style.opacity, '0', 'and invisible until the lens starts to travel');
  const clauses = room.clauseBoxes('hero-lead');
  const host = room.host('hero-lead').getBoundingClientRect();
  const spots = room.armSpots('hero-lead');
  assert.equal(spots.filter(spot => spot.x === 0 && spot.y === 0).length, 0,
    'not one arm is left stacked at the corner');
  assert.equal(spots[0].x, room.round(clauses[0].best.x - host.left) - 5);
  assert.equal(spots[0].y, room.round(clauses[0].best.y - host.top) - 5);
  room.settle();
});

test('the rack walks every clause exactly once and the bracket follows', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  const seen = new Set();
  let last = -1;
  for (let i = 0; i < 500 && room.state().playing; i += 1) {
    room.frames.step();
    const step = room.one('hero-lead').step;
    if (step !== last) { seen.add(step); last = step; }
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
  assert.equal(room.state().playing, 0);
  assert.equal(room.state().brackets, 0);
});

test('the bracket is a servo: it closes on the clause it is shown and never crosses it', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  const clauses = room.clauseBoxes('hero-lead');
  const host = room.host('hero-lead').getBoundingClientRect();
  const between = (value, from, to) => (to >= from
    ? value <= to + 0.6 && value >= from - 0.6
    : value >= to - 0.6 && value <= from + 0.6);
  let previous = room.one('hero-lead').bracket;
  let steps = 0;
  /* 126 frames at 16ms is just short of the fourth clause's slot, so the rack is still
   * walking — a stop-down would move the bracket to a clause nobody asked for. */
  for (let i = 0; i < 126; i += 1) {
    const before = room.one('hero-lead').step;
    room.frames.step();
    const state = room.one('hero-lead');
    if (!state.bracket) break;
    const target = clauses[state.step].best;
    const want = {
      x: room.round(target.x - host.left),
      y: room.round(target.y - host.top)
    };
    assert.ok(between(state.bracket.x, previous.x, want.x),
      `frame ${i}: x ${state.bracket.x} must stay between ${previous.x} and ${want.x}`);
    assert.ok(between(state.bracket.y, previous.y, want.y),
      `frame ${i}: y ${state.bracket.y} must stay between ${previous.y} and ${want.y}`);
    if (state.step === before) {
      const was = Math.hypot(want.x - previous.x, want.y - previous.y);
      const next = Math.hypot(want.x - state.bracket.x, want.y - state.bracket.y);
      assert.ok(next <= was + 0.01, `frame ${i}: the bracket drifted away from the clause`);
      steps += 1;
    }
    previous = state.bracket;
  }
  assert.equal(steps, 123, 'the servo keeps closing on every frame but the three it swaps clause on');
  assert.ok(room.one('hero-lead').step >= 3, 'and it got all the way to the fourth clause');
  room.settle();
});

test('only the clause in focus is crisp, and the rest carry the blur and the dim', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(40);
  const state = room.one('hero-lead');
  const nodes = room.segs('hero-lead');
  const blurs = nodes.map(room.blurOf);
  const crisp = blurs.filter(value => value === 0).length;
  assert.ok(state.step >= 1, `the rack has moved on by now, saw step ${state.step}`);
  assert.ok(crisp <= 2, `at most the clause in focus is sharp, saw ${crisp}`);
  assert.ok(blurs.some(value => value > 1), 'and the others are genuinely soft');
  assert.ok(nodes.some(node => Number(node.style.opacity) < 1), 'soft clauses are also dimmed');
  assert.ok(Math.max(...blurs) <= 2.4 + 0.01, 'never softer than the sheet asked for');
  room.settle();
});

test('a clause in focus carries no blur and no dim at all', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  for (let i = 0; i < 500 && room.state().playing; i += 1) {
    room.frames.step();
    const node = room.segs('hero-lead').find(seg => seg.dataset.frB === '0.00');
    if (node) {
      assert.equal(node.style.filter, '', 'the property is removed, not set to zero');
      assert.equal(node.dataset.frO, '1.00');
      assert.equal(node.style.opacity, '', 'and so is the dim');
      return;
    }
  }
  assert.fail('no clause ever reached full focus');
});

test('stopping down brings every clause to full focus before anything is removed', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  let sawAll = false;
  let fading = null;
  for (let i = 0; i < 500 && room.state().playing; i += 1) {
    room.frames.step();
    const state = room.one('hero-lead');
    if (state.settling && state.bracket) {
      if (state.focus.every(value => value === 1)) sawAll = true;
      if (fading !== null) {
        assert.ok(state.bracket.opacity <= fading, 'the bracket only fades out from here');
      }
      fading = state.bracket.opacity;
    }
  }
  assert.ok(sawAll, 'there is a frame where the whole paragraph is sharp');
  assert.equal(room.state().playing, 0);
});

test('the bracket fades in rather than popping onto the page', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  const first = room.one('hero-lead').bracket.opacity;
  room.frames.step();
  const second = room.one('hero-lead').bracket.opacity;
  room.frames.step();
  const third = room.one('hero-lead').bracket.opacity;
  assert.equal(first, 0, 'the frame it lands on is invisible');
  assert.ok(second > first && third > second, 'and it climbs');
  assert.ok(third < 0.5, 'slowly enough to read as a lens, not a blink');
  room.settle();
});

/* ---- 4. landing is the reversal --------------------------------------------------- */

test('landing hands the paragraph back its own text nodes, the same objects', () => {
  const room = fixture();
  const node = room.host('hero-lead').firstChild;
  assert.equal(node.nodeType, 3);
  room.start();
  room.timers.wait(0);
  assert.notEqual(room.host('hero-lead').firstChild, node, 'while it racks, the words are borrowed');
  room.settle();
  assert.equal(room.host('hero-lead').firstChild, node, 'and they come back, not a copy');
  assert.equal(room.host('hero-lead').innerHTML, room.pristine['hero-lead'].html);
  assert.equal(room.host('hero-lead').textContent, room.pristine['hero-lead'].text);
});

test('landing leaves no bracket, no wrapper and no play attribute anywhere', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.settle();
  const state = room.state();
  assert.equal(state.brackets, 0);
  assert.equal(state.segments, 0);
  assert.equal(state.frame, false, 'and it stops asking for frames');
  for (const id of ['hero-lead', 'reel-copy', 'latin-copy']) {
    const host = room.host(id);
    assert.equal(host.querySelector('.fr-frame'), null);
    assert.equal(host.querySelector('.fr-seg'), null);
    assert.equal(host.hasAttribute('data-fr-playing'), false);
    assert.equal(host.dataset.frLive, '1', 'the host keeps its marker: it is still a host');
  }
});

test('a hover racks a paragraph that has already settled', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.settle();
  assert.equal(room.state().playing, 0);
  room.rack('hero-lead');
  const state = room.one('hero-lead');
  assert.equal(state.playing, true);
  assert.equal(room.segs('hero-lead').length, 5);
  assert.equal(state.step, 0, 'from the top of the sentence');
  room.settle();
  assert.equal(room.host('hero-lead').children.length, 0);
});

test('a click racks too, and a rack mid-flight restarts instead of stacking', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(40);
  assert.equal(room.one('hero-lead').step, 1, 'the rack is part way along the sentence');
  room.host('hero-lead').dispatchEvent(new room.window.Event('click'));
  const state = room.state();
  assert.equal(state.brackets, 1, 'one bracket, not two');
  assert.equal(state.segments, 5, 'one set of clauses, not two');
  assert.equal(state.playing, 1);
  assert.equal(room.one('hero-lead').step, 0, 'and the rack is back at the first clause');
  assert.equal(room.arms('hero-lead').length, 4, 'on the same four arms or a new set, never eight');
  room.settle();
});

test('the rack is once per paragraph on the way in, so a re-render cannot keep re-announcing', () => {
  const room = fixture();
  const before = room.start();
  assert.equal(before.playing, 0, 'boot sets waits; it does not rack on the spot');
  room.timers.wait(0);
  assert.equal(room.state().playing, 1, 'and only the paragraph whose beat was due goes');
  room.settle();
  room.module.refresh();
  room.frames.step();
  room.timers.due();
  room.frames.step();
  assert.equal(room.state().playing, 0, 'a later sweep does not start a second show');
  assert.equal(room.state().brackets, 0);
});

test('tabbing into the section racks its paragraph, tabbing elsewhere does not', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.settle();
  room.host('hero-link').dispatchEvent(new room.window.Event('focusin', { bubbles: true }));
  assert.equal(room.one('hero-lead').playing, true, 'the link is in the same section');
  assert.equal(room.one('reel-copy').playing, false, 'the overlay paragraph is not');
  assert.equal(room.state().brackets, 1);
  room.settle();
});

/* ---- 5. the paragraph the room rewrote -------------------------------------------- */

test('a paragraph the room rewrote is racked against the new words, never the old', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(6);
  const host = room.host('hero-lead');
  host.textContent = '换了一句，完全不同的话。';
  assert.equal(host.querySelector('.fr-seg'), null, 'the room wiped the wrappers with it');
  room.rack('hero-lead');
  assert.deepEqual(room.segs('hero-lead').map(node => node.textContent), ['换了一句，', '完全不同的话。']);
  room.settle();
  assert.equal(host.textContent, '换了一句，完全不同的话。', 'the old sentence does not come back');
  assert.equal(host.children.length, 0);
});

test('a paragraph with one clause is left alone and never re-tried', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.rack('one-clause');
  assert.equal(room.host('one-clause').children.length, 0);
  for (let i = 0; i < 6; i += 1) {
    room.frames.step();
    room.timers.due();
    room.rack('one-clause');
  }
  assert.equal(room.host('one-clause').children.length, 0);
  assert.equal(room.host('one-clause').dataset.frLive, '1');
  assert.equal(room.one('one-clause').playing, false);
  assert.equal(room.state().brackets, 1, 'only the hero is still racking');
  room.settle();
});

test('a paragraph longer than the clause cap is left alone', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.rack('many-clauses');
  assert.equal(room.host('many-clauses').children.length, 0, 'not half racked');
  assert.equal(room.host('many-clauses').textContent,
    '一，二，三，四，五，六，七，八，九，十，十一，十二，十三。', 'and nothing was eaten');
  room.settle();
});

test('a paragraph with markup in it is left alone', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.rack('markup-copy');
  const host = room.host('markup-copy');
  assert.equal(host.innerHTML, '带着<strong>标记</strong>的一段话。',
    'the module only borrows paragraphs that are nothing but text');
  assert.equal(host.querySelector('.fr-seg'), null);
  room.settle();
});

/* ---- 6. the rest of the life support ---------------------------------------------- */

test('a resize lands a running rack and the next one measures the new lines', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(5);
  room.window.dispatchEvent(new room.window.Event('resize'));
  assert.equal(room.state().playing, 0);
  assert.equal(room.host('hero-lead').children.length, 0);
  room.box['hero-lead'].columns = 14;
  room.rack('hero-lead');
  const clauses = room.clauseBoxes('hero-lead');
  assert.ok(clauses.some(clause => clause.lines.length > 1), 'the new wrapping is what gets measured');
  assert.equal(clauses[0].lines.length, 1, 'and the first clause still sits on one line');
  room.settle();
});

test('scrolling costs nothing: the boxes are re-read from the page, not cached from boot', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.settle();
  room.scroll.y = 400;
  room.rack('hero-lead');
  room.frames.step();
  const bracket = room.one('hero-lead').bracket;
  const clauses = room.clauseBoxes('hero-lead');
  const host = room.host('hero-lead').getBoundingClientRect();
  assert.equal(host.top, 300 - 400, 'the rig really did move the paragraph up the page');
  assert.ok(Math.abs(bracket.x - (clauses[0].best.x - host.left)) < 1,
    'the bracket is measured against the paragraph, wherever it has scrolled to');
  assert.ok(Math.abs(bracket.y - (clauses[0].best.y - host.top)) < 1);
  room.settle();
});

test('a paragraph the reader has not reached keeps its lens until they arrive', () => {
  /* 768px of viewport: the hero's two lines sit in it, everything below y=676 does not. */
  const room = fixture({
    viewport: 768,
    sheet: sheetWith({ 'reel-copy': { '--fr-delay': '600' } })
  });
  room.start();
  assert.equal(room.timers.size, 1, 'only the paragraph on screen is given a wait');
  assert.equal(room.one('hero-lead').sight, true);
  assert.equal(room.one('hero-lead').armed, true);
  assert.equal(room.one('reel-copy').sight, false, 'the reel copy is still below the fold');
  assert.equal(room.one('reel-copy').armed, false);
  room.timers.wait(0);
  assert.equal(room.state().playing, 1);
  room.settle();

  room.scroll.y = 800;
  room.window.dispatchEvent(new room.window.Event('scroll'));
  room.frames.step();
  assert.equal(room.one('reel-copy').sight, true, 'scrolling brought it under the reader');
  assert.equal(room.one('reel-copy').armed, true, 'and only now does it get its beat');
  assert.equal(room.state().playing, 0, 'the arrival itself racks nothing');
  room.timers.wait(600);
  const state = room.state();
  assert.equal(state.playing, 1, 'one rack: the paragraph that just came into sight');
  assert.equal(room.segs('reel-copy').length, 4);
  assert.ok(room.bracket('reel-copy'), 'with a viewfinder of its own');
  room.settle();
  assert.equal(room.one('hero-lead').seen, true);
  assert.equal(room.one('reel-copy').seen, true);
  room.scroll.y = 0;
  room.window.dispatchEvent(new room.window.Event('scroll'));
  room.frames.step();
  assert.equal(room.one('latin-copy').seen, false, 'a paragraph still below the fold has not spent its show');
});

test('the scroll watcher retires once every paragraph in the room has had its show', () => {
  const room = fixture({
    sheet: sheetWith(Object.fromEntries(Object.keys(PLAIN_SHEET).map(id => [id, { '--fr-delay': '0' }])))
  });
  room.start();
  room.timers.wait(0);
  room.settle();
  assert.equal(room.timers.size, 0);
  assert.equal(room.state().playing, 0, 'seen, or refused: no paragraph still owes the page a lens');
  room.window.dispatchEvent(new room.window.Event('scroll'));
  assert.equal(room.frames.size, 0, 'so a scroll now costs not one frame');
});

test('a paragraph behind an inert overlay is not racked for a reader who has not opened it', () => {
  const room = fixture({ sheet: sheetWith({ 'reel-copy': { '--fr-delay': '600' } }) });
  const overlay = room.host('reel-copy').parentNode;
  overlay.setAttribute('inert', '');
  room.start();
  assert.equal(room.timers.size, 5, 'the five the reader can see wait; the unreachable one does not');
  assert.equal(room.one('reel-copy').sight, false, 'inert is not a paragraph anybody is reading');
  assert.equal(room.one('reel-copy').armed, false);
  assert.equal(room.one('reel-copy').seen, false);
  overlay.removeAttribute('inert');
  room.window.dispatchEvent(new room.window.Event('scroll'));
  room.frames.step();
  assert.equal(room.one('reel-copy').armed, true, 'opening it gives the paragraph its show back');
  room.timers.wait(600);
  assert.equal(room.one('reel-copy').playing, true);
  room.settle();
});

test('a hidden tab lets the rack land instead of owing frames to a picture nobody sees', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(4);
  room.hidden(true);
  room.frames.step();
  assert.equal(room.state().playing, 0);
  assert.equal(room.state().brackets, 0);
  assert.equal(room.host('hero-lead').children.length, 0, 'the words came back on their own');
  room.hidden(false);
  room.frames.step();
  assert.equal(room.state().frame, false);
});

test('a rack that starts while the tab is hidden waits instead of wrapping and freezing', () => {
  const room = fixture();
  room.hidden(true);
  room.start();
  assert.equal(room.timers.size, 0, 'and the intro schedules nothing while nobody can see it');
  room.timers.wait(0);
  assert.equal(room.state().playing, 0);
  assert.equal(room.host('hero-lead').children.length, 0);
  room.hidden(false);
  room.rack('hero-lead');
  assert.equal(room.one('hero-lead').playing, true);
  room.settle();
});

test('the sweep that a wrap itself causes cannot start a second rack', async () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(5);
  /* the module's own DOM change is what a MutationObserver is watching; let the callback
   * land on a microtask and drain the sweep it schedules. */
  await Promise.resolve();
  room.frames.step();
  await Promise.resolve();
  room.frames.step();
  const state = room.state();
  assert.equal(state.playing, 1, 'one rack, the one already running');
  assert.equal(state.brackets, 1);
  assert.equal(state.segments, 5, 'and the sweep did not re-clone the clauses');
  assert.equal(room.timers.size, 5, 'the five paragraphs that have not been shown yet still wait');
  room.settle();
});

test('touch, coarse pointers and reduced motion never see a wrapper', () => {
  for (const options of [{ reduced: true }, { coarse: true }]) {
    const room = fixture(options);
    const state = room.start();
    assert.equal(state.mounted, false);
    assert.equal(room.module.isMounted(), false);
    assert.equal(state.hosts, 0);
    assert.equal(state.frame, false);
    assert.equal(room.timers.size, 0);
    assert.equal(room.host('hero-lead').children.length, 0);
    assert.equal(room.host('hero-lead').dataset.frLive, undefined);
    assert.equal(room.host('hero-lead').innerHTML, room.pristine['hero-lead'].html);
  }
});

test('turning reduced motion on mid-session takes the brackets down and off again puts them back', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.frames.run(5);
  assert.equal(room.state().brackets, 1);
  room.media.toggle('reduced-motion', true);
  assert.equal(room.state().brackets, 0);
  assert.equal(room.host('hero-lead').children.length, 0);
  assert.equal(room.module.isMounted(), false);
  room.media.toggle('reduced-motion', false);
  assert.equal(room.module.isMounted(), true);
  assert.equal(room.state().hosts, 6);
  assert.equal(room.host('hero-lead').dataset.frLive, '1');
});

test('unmount leaves the room exactly as it found it', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.rack('latin-copy');
  room.frames.run(5);
  room.module.unmount();
  for (const id of Object.keys(LAYOUT)) {
    const host = room.host(id);
    if (!host || !room.pristine[id]) continue;
    assert.equal(host.innerHTML, room.pristine[id].html, `${id} is byte for byte what it was`);
    assert.equal(host.dataset.frLive, undefined);
    assert.equal(host.hasAttribute('data-fr-playing'), false);
  }
  assert.equal(room.state().mounted, false);
  assert.equal(room.state().frame, false);
  assert.equal(room.timers.size, 0, 'and no pending intro is left behind');
});

test('mounting twice is a no-op and the file guards its own global', () => {
  const room = fixture();
  room.start();
  const before = room.state();
  assert.equal(room.module.mount(room.window.document), true);
  assert.deepEqual(room.state(), before);
  assert.equal(room.timers.size, 6, 'and no second wait was armed for a host already held');
  room.window.eval(source);
  assert.equal(room.window.meTubeFocusRack.state().hosts, before.hosts, 'one module, not two');
});

test('the module never loses a character from the paragraph it works on', () => {
  const room = fixture();
  room.start();
  for (const id of ['hero-lead', 'reel-copy', 'latin-copy']) {
    room.rack(id);
    const text = room.host(id).textContent;
    room.frames.step();
    assert.equal(room.host(id).textContent, text, 'the same words while it racks');
    room.settle();
    assert.equal(room.host(id).textContent, text);
    assert.equal(room.host(id).innerHTML, room.pristine[id].html);
  }
});

test('nothing is stored, and nothing reaches outside the room', () => {
  const room = fixture();
  room.start();
  room.timers.wait(0);
  room.settle();
  assert.equal(room.window.localStorage.length, 0);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(source));
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket/.test(source));
  assert.equal(room.host('other-copy').dataset.frLive, undefined, 'a paragraph outside the room is not a host');
  assert.ok(!source.includes('app.js'), 'and the module does not know about the app');
});
