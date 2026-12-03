// Contract and runtime tests for the flip-board headings (React Bits SplitFlapText adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source] = await Promise.all([
  read('index.html'), read('css/split-flap.css'), read('js/split-flap.js')
]);

/* happy-dom lays nothing out, and this module is built entirely on top of where the browser
 * put each glyph, so the rig has to answer two layout questions the real page answers: the
 * box of a heading, and the box of one character inside it. Both tables are the room's own
 * numbers — the hero really does break after the seventh character of that line. */
const LAYOUT = {
  'hero-title': { left: 320, top: 212, advance: 56, lineHeight: 70, columns: 7 },
  'reel-title': { left: 300, top: 600, advance: 48, lineHeight: 60, columns: 6 },
  'hero-long': { left: 320, top: 900, advance: 40, lineHeight: 52, columns: 8 },
  'hero-zero': { left: 320, top: 1200, advance: 0, lineHeight: 0, columns: 8 },
  'hero-hidden': { left: 320, top: 1500, advance: 40, lineHeight: 52, columns: 8 },
  'other-title': { left: 40, top: 40, advance: 40, lineHeight: 52, columns: 8 }
};

const MARKUP = `<div id="main">
  <div class="screening-page">
    <section class="screening-hero" aria-labelledby="hero-title"><div class="screening-hero-copy"><span class="screening-kicker">温馨放映室</span><h1 id="hero-title">把喜欢的故事，<em>留给下一次重逢。</em></h1><p class="screening-lead">这里没有推荐算法。</p><a class="screening-button primary" id="hero-link" href="#watch/1">开始放映</a></div></section>
    <section class="screening-section"><div class="screening-hero"><h1 id="hero-long">这一行的字数比牌数上限还多所以要截断</h1></div></section>
    <section class="screening-section"><div class="screening-hero"><h1 id="hero-zero">没有铺开的标题</h1></div></section>
    <section class="screening-section" hidden><div class="screening-hero"><h1 id="hero-hidden">收起来的标题</h1></div></section>
    <section class="screening-reel"><div class="screening-reel__stage"><div class="screening-reel__overlay"><span class="screening-reel__eyebrow">放映室 · 中场</span><h2 id="reel-title">有些画面，值得再亮一次。</h2><button type="button" id="reel-button">看这张画面</button></div></div></section>
  </div>
  <section class="home-section"><div class="page-heading"><h1 id="other-title">最近入库</h1></div></section>
</div>`;

/* The sheet is where the numbers live and getComputedStyle is where a browser hands them
 * over; happy-dom cascades no custom properties, so the sheet is replayed as a table keyed
 * by host id. A heading with no row is the interesting case: the script must fall back. */
const ROOM = {
  '--sf-flip': '120',
  '--sf-cascade': '55',
  '--sf-steps': '6',
  '--sf-order': 'left',
  '--sf-inset-x': '2px',
  '--sf-inset-y': '3px'
};
const PLAIN_SHEET = {
  'hero-title': { ...ROOM },
  'reel-title': { ...ROOM, '--sf-order': 'center', '--sf-steps': '5' },
  'hero-long': { ...ROOM },
  'hero-zero': { ...ROOM },
  'hero-hidden': { ...ROOM },
  'other-title': undefined
};

function sheetFixture(window, table, leading) {
  window.getComputedStyle = element => ({
    /* line-height is a real computed property, and the module reads it straight off the
     * style rather than off a custom property of its own. */
    lineHeight: leading[element.id] || 'normal',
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

/* The heading box, in viewport space, exactly as the pointer and the tiles are judged
 * against it. A heading with no row is laid out as nothing. */
function layoutFixture(window, box, scroll) {
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const size = box[this.id];
    if (!size) {
      return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    }
    const { left, top, advance, lineHeight, columns } = size;
    const count = ownCharacters(this).length;
    const lines = Math.max(1, Math.ceil(count / columns));
    const y = top - scroll.y;
    return {
      x: left, y, left, top: y, width: columns * advance, height: lines * lineHeight,
      right: left + columns * advance, bottom: y + lines * lineHeight
    };
  };
}

/* The part happy-dom cannot do: a Range over one character. Every character of a heading
 * gets a box from the same table the heading box comes from, so the module's arithmetic
 * (rect minus host origin, plus the tile inset) is the real arithmetic. */
function ownCharacters(host) {
  const out = [];
  const walk = node => {
    for (const child of node.childNodes || []) {
      if (child.nodeType === 3) {
        const raw = child.data || '';
        for (let i = 0; i < raw.length; i += 1) out.push({ node: child, offset: i, ch: raw.charAt(i) });
      } else if (child.nodeType === 1 && !(child.classList && child.classList.contains('sf-board'))) {
        walk(child);
      }
    }
  };
  walk(host);
  return out;
}

function boardFixture(window, box, scroll) {
  const hostOf = node => {
    let parent = node.parentNode;
    while (parent && parent.nodeType === 1) {
      if (box[parent.id]) return parent;
      parent = parent.parentNode;
    }
    return null;
  };
  window.document.createRange = () => {
    let start = null;
    return {
      setStart(node, offset) { start = { node, offset }; },
      setEnd() {},
      getClientRects() {
        if (!start) return [];
        const host = hostOf(start.node);
        if (!host) return [];
        const size = box[host.id];
        const list = ownCharacters(host);
        const index = list.findIndex(item => item.node === start.node && item.offset === start.offset);
        if (index < 0) return [];
        const x = (index % size.columns) * size.advance;
        const y = Math.floor(index / size.columns) * size.lineHeight;
        const top = size.top - scroll.y + y;
        return [{
          x, y, left: size.left + x, top, width: size.advance, height: size.lineHeight,
          right: size.left + x + size.advance, bottom: top + size.lineHeight
        }];
      }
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
  const box = { ...LAYOUT };
  const scroll = { y: 0 };
  const sheet = Object.fromEntries(Object.entries(options.sheet || PLAIN_SHEET)
    .map(([id, row]) => [id, row && { ...row }]));
  const clock = clockFixture(window);
  const media = mediaFixture(window, options);
  const frames = frameFixture(window, clock);
  layoutFixture(window, box, scroll);
  boardFixture(window, box, scroll);
  /* A heading whose line-height is shorter than the font box is the interesting one, and
   * it is the one the room actually has: 58px serif on line-height 1.2. */
  sheetFixture(window, sheet, options.leading || {});
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 1 });
  let hidden = false;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
  window.document.body.innerHTML = MARKUP;
  const pristine = {};
  for (const id of Object.keys(LAYOUT)) {
    const node = window.document.getElementById(id);
    if (node) pristine[id] = node.innerHTML;
  }
  window.eval(source);
  /* Nothing is painted before a frame is asked for: boot adopts, and the decode waits for
   * the next frame. Tests that want the board running call start(). */
  const module = window.meTubeSplitFlap;
  const host = id => window.document.getElementById(id);
  const board = id => host(id).querySelector(':scope > .sf-board');
  const tiles = id => [...host(id).querySelectorAll('.sf-tile')];
  const faces = tile => ({
    upper: tile.querySelector('.sf-upper .sf-char').textContent,
    lower: tile.querySelector('.sf-lower .sf-char').textContent,
    front: tile.querySelector('.sf-front .sf-char').textContent,
    back: tile.querySelector('.sf-back .sf-char').textContent
  });
  const angle = tile => {
    const read = which => {
      const hit = /rotateX\(([-\d.]+)deg\)/.exec(tile.querySelector(which).style.transform || '');
      return hit ? Number(hit[1]) : null;
    };
    const lit = which => {
      const hit = /brightness\(([-\d.]+)\)/.exec(tile.querySelector(which).style.filter || '');
      return hit ? Number(hit[1]) : null;
    };
    return {
      front: read('.sf-front'), back: read('.sf-back'),
      frontLit: lit('.sf-front'), backLit: lit('.sf-back')
    };
  };
  const boxOf = tile => {
    const value = name => parseFloat(tile.style.getPropertyValue(name));
    return { x: value('--sf-x'), y: value('--sf-y'), w: value('--sf-w'), h: value('--sf-h') };
  };
  const one = id => module.state().detail.find(record => record.id === id);
  return {
    window, module, media, frames, sheet, box, scroll, clock,
    host, board, tiles, faces, angle, boxOf, one,
    state: () => module.state(),
    /* boot queued a re-read of the DOM and the decode; drain them and return the board. */
    start() {
      frames.step();
      return module.state();
    },
    /* run the board to the frame where every tile has settled. 15 tiles at 55ms cascade
     * plus 7 flips at 120ms is the longest chain in the fixture. */
    finish(gap = 40) {
      for (let i = 0; i < 200 && module.state().playing; i += 1) frames.step(gap);
      return module.state();
    },
    hover(id) {
      host(id).dispatchEvent(new window.Event('pointerenter'));
      return module.state();
    },
    click(id) {
      host(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      return module.state();
    },
    focus(id) {
      host(id).dispatchEvent(new window.Event('focusin', { bubbles: true }));
      return module.state();
    },
    rename(id, text) {
      const node = host(id);
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3 || (child.nodeType === 1 && !child.classList.contains('sf-board'))) child.remove();
      }
      node.appendChild(window.document.createTextNode(text));
    },
    remove(id) {
      host(id).remove();
      frames.step();
      return module.state();
    },
    scrollTo(value) {
      scroll.y = value;
      window.dispatchEvent(new window.Event('scroll'));
    },
    resize() {
      window.dispatchEvent(new window.Event('resize'));
    },
    hide(value) {
      hidden = value;
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
    untouched(id) {
      const clone = host(id).cloneNode(true);
      for (const extra of clone.querySelectorAll('.sf-board')) extra.remove();
      return clone.innerHTML === pristine[id];
    },
    /* The heading's own words, with the board's letters taken out — which is the whole
     * point of the module, so nearly every test needs to ask it. */
    words(id) {
      const clone = host(id).cloneNode(true);
      for (const extra of clone.querySelectorAll('.sf-board')) extra.remove();
      return clone.textContent;
    },
    marks() {
      return [...window.document.querySelectorAll('[data-sf-live]')].map(node => node.id);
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
/* Two rules can name the same selector — the room's group and the override that follows it,
 * or the sheet and the media query that hides it — so the answer depends on the question. */
const bareRuleFor = selector => rules.find(rule => rule.list.some(line => line === selector));
const lastRuleFor = selector => [...rules].reverse()
  .find(rule => rule.list.some(line => line === selector));

test('both files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/split-flap\.css\?v=flap2">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/split-flap\.js\?v=flap2" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('echo-text.css?v=echo1') < indexHtml.indexOf('split-flap.css?v=flap2'),
    'split-flap.css lands after the other React Bits layers');
  assert.ok(indexHtml.indexOf('split-flap.css?v=flap2') < indexHtml.indexOf('<script src="static/js/music.js'),
    'split-flap.css is still inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('echo-text.js?v=echo1') < indexHtml.indexOf('split-flap.js?v=flap2'),
    'split-flap.js sits with the other self-mounting modules');
  assert.ok(indexHtml.indexOf('split-flap.js?v=flap2') < indexHtml.indexOf('app.js?v=interact35'),
    'split-flap.js is loaded before the app so it can observe the first render');
});

test('the tunables live in the stylesheet and only on the two room headings', () => {
  const hosts = bareRuleFor('.screening-hero h1[data-sf-live]');
  assert.ok(hosts, 'the hero title is styled');
  assert.ok(hosts.list.some(line => line === '.screening-reel__overlay h2[data-sf-live]'),
    'and the reel headline beside it');
  for (const name of ['--sf-tile', '--sf-glyph', '--sf-radius', '--sf-flip', '--sf-cascade',
    '--sf-steps', '--sf-order', '--sf-inset-x', '--sf-inset-y', '--sf-gap', '--sf-lift']) {
    assert.ok(hosts.body.includes(name), `the script reads ${name} back off the host`);
  }
  /* Only the marker the script puts there asks for the look, so a heading the module never
   * adopted is exactly the heading the room already had. */
  assert.ok(hosts.list.every(line => line.includes('[data-sf-live]')),
    'no rule reaches a heading that has not been mounted');
  const reel = lastRuleFor('.screening-reel__overlay h2[data-sf-live]');
  assert.notEqual(reel, hosts, 'the middle of the room is a second rule, not the group one');
  assert.ok(rules.indexOf(reel) > rules.indexOf(hosts),
    'and it comes later, so the cascade actually gives it the override');
  assert.match(reel.body, /--sf-order: center;/, 'its board reads outward from the centre');
  assert.match(reel.body, /--sf-tile: #2b1620;/, 'and a warmer tile for the picture behind it');
  assert.ok(!/!important/.test(css), 'nothing here shouts over the room stylesheet');
  const selectors = rules.flatMap(rule => rule.list).join(', ');
  assert.ok(!/\.video-card|\.section-heading|\.spotlight|\.page-heading|admin/.test(selectors),
    'headings and cards this module does not own are not styled');
});

test('the heading gains nothing at rest and two things while a board plays', () => {
  const playing = bareRuleFor('.screening-hero h1[data-sf-playing]');
  assert.ok(playing, 'the playing marker is what carries the host changes');
  assert.ok(playing.list.some(line => line === '.screening-reel__overlay h2[data-sf-playing]'),
    'for both headings and for nothing else');
  assert.match(playing.body, /position: relative;/, 'the containing block the tiles are measured against');
  assert.match(playing.body, /color: transparent;/, 'its own glyphs step out of the way in colour only');
  assert.ok(!bareRuleFor('.screening-hero h1[data-sf-live]').body.includes('position'),
    'a heading at rest is not even repositioned');
  /* The room paints these headings with a class and an element, so a bare attribute
   * selector loses and the real glyphs keep showing between the tiles. */
  assert.ok(playing.list.every(line => /\.screening-\S+ h[12]\[data-sf-playing\]$/.test(line)),
    'the rule names the heading as loudly as the room stylesheet does');
  const em = bareRuleFor('.screening-hero h1[data-sf-playing] em');
  assert.ok(em, 'the em sheen is switched off for the length of the flip');
  assert.ok(em.list.every(line => line.endsWith('[data-sf-playing] em')));
  assert.match(em.body, /background: none;/);
  assert.match(em.body, /background-clip: border-box;/,
    'a text-clipped gradient on the ancestor would keep showing through the tiles');
});

test('a tile is paint only: it costs the heading no layout and no click', () => {
  const sheet = bareRuleFor('.sf-board');
  assert.match(sheet.body, /position: absolute;/, 'out of the flow, so the line never rewraps');
  assert.match(sheet.body, /inset: 0;/, 'stretched to the heading box it was measured inside');
  assert.match(sheet.body, /pointer-events: none;/, 'the pointer is after the hero button, not the board');
  assert.match(sheet.body, /user-select: none;/, 'a drag over the heading selects one text, not fifteen');
  const tile = bareRuleFor('.sf-tile');
  for (const name of ['--sf-x', '--sf-y', '--sf-w', '--sf-h']) {
    assert.ok(tile.body.includes(`var(${name})`), `the tile is placed from the measured ${name}`);
  }
  assert.match(tile.body, /overflow: hidden;/, 'the halves clip to the tile');
  assert.match(tile.body, /perspective: /, 'and the flip is in depth, not in scale');
  const face = bareRuleFor('.sf-face');
  assert.match(face.body, /backface-visibility: hidden;/, 'a leaf that has turned past the hinge is not read through');
  assert.match(face.body, /height: calc\(50% - var\(--sf-gap\) \/ 2\)/, 'the gap is what makes the hinge line');
  const leaf = bareRuleFor('.sf-leaf');
  assert.match(leaf.body, /display: none;/, 'a tile at rest shows its two static faces');
  assert.match(lastRuleFor('.sf-leaf').body, /display: none;/);
  const flipping = bareRuleFor('.is-flipping .sf-leaf');
  assert.match(flipping.body, /display: block;/, 'and only the tiles that are moving grow leaves');
  assert.match(bareRuleFor('.sf-front').body, /transform-origin: center bottom;/, 'the front falls away from the hinge');
  assert.match(bareRuleFor('.sf-back').body, /transform-origin: center top;/, 'the back rises to it');
  assert.match(bareRuleFor('.sf-tile::before').body, /top: calc\(50% - \.5px\);/, 'one hairline, exactly on the fold');
});

test('mount adopts exactly the room headings and paints nothing yet', () => {
  const room = fixture();
  assert.deepEqual(room.marks().sort(), ['hero-long', 'hero-title', 'reel-title']);
  assert.equal(room.state().hosts, 3);
  assert.equal(room.state().boards, 0, 'booting is not a flip');
  assert.equal(room.state().playing, 0);
  assert.equal(room.state().frame, false, 'and nothing is owed a frame');
  assert.equal(room.host('other-title').hasAttribute('data-sf-live'), false,
    'a heading outside the room is not a host');
  assert.equal(room.host('hero-hidden').hasAttribute('data-sf-live'), false,
    'nor is one inside a folded section');
  assert.equal(room.host('hero-zero').hasAttribute('data-sf-live'), false,
    'nor is one that lays out as nothing');
  room.module.unmount();
  for (const id of ['hero-title', 'reel-title', 'hero-long', 'hero-zero', 'hero-hidden', 'other-title']) {
    assert.ok(room.untouched(id), `${id} is byte-identical`);
  }
});

test('the marker lands before the look is read, or the first board gets the defaults', () => {
  const room = fixture();
  const hero = room.one('hero-title');
  assert.equal(hero.steps, 6, 'the sheet says six turns per tile');
  assert.equal(hero.flip, 120);
  assert.equal(hero.order, 'left');
  assert.equal(room.one('reel-title').order, 'center', 'and a different rhythm for the middle of the room');
  /* A heading the sheet never named still gets a board, from the script's own numbers. */
  const blind = fixture({ sheet: { 'hero-title': undefined } });
  assert.equal(blind.one('hero-title').steps, 6);
  assert.equal(blind.one('hero-title').flip, 120);
  assert.equal(blind.one('hero-title').order, 'left');
});

test('every tile box is the measured glyph box plus the inset, in host coordinates', () => {
  const room = fixture();
  room.start();
  const tiles = room.tiles('hero-title');
  assert.equal(tiles.length, 15);
  const view = LAYOUT['hero-title'];
  const insetX = parseFloat(ROOM['--sf-inset-x']);
  const insetY = parseFloat(ROOM['--sf-inset-y']);
  tiles.forEach((tile, index) => {
    const spot = room.boxOf(tile);
    const column = index % view.columns;
    const line = Math.floor(index / view.columns);
    assert.equal(spot.x, column * view.advance - insetX, `tile ${index} starts one inset to the left`);
    assert.equal(spot.y, line * view.lineHeight - insetY);
    assert.equal(spot.w, view.advance + insetX * 2, 'and one inset on the other side too');
    assert.equal(spot.h, view.lineHeight + insetY * 2);
  });
  assert.equal(tiles[1].style.getPropertyValue('--sf-x'), `${view.advance - insetX}.00px`,
    'the second character of a line stands one advance to the right of the first');
  assert.equal(tiles[7].style.getPropertyValue('--sf-x'), `${-insetX}.00px`,
    'and the second line starts back at the left edge, not after the first');
  assert.equal(tiles[7].style.getPropertyValue('--sf-y'), `${view.lineHeight - insetY}.00px`);
});

/* The room's hero is 58px serif on line-height 1.2, and a Range over one of those glyphs
 * reports the font box, which is taller than the line the glyphs actually live on. Left
 * alone, the second row of tiles starts inside the first row. The module reads the host's
 * own line-height and trims the tile to it, so a board sits on the lines instead of
 * across them — and a heading whose line-height the browser never resolved
 * (`normal`, or no rule at all) is deliberately left untrimmed. */
test('a tile is trimmed to the line its glyph stands on', () => {
  const room = fixture({ leading: { 'hero-title': '60px' } });
  room.start();
  const view = LAYOUT['hero-title'];
  const insetX = parseFloat(ROOM['--sf-inset-x']);
  const insetY = parseFloat(ROOM['--sf-inset-y']);
  /* 60px of line, less the hair of room the module leaves at the join, and no inset: the
   * line is the ceiling, so the tile cannot grow past it. */
  const trimmed = 58;
  const grown = view.lineHeight + insetY * 2;
  room.tiles('hero-title').forEach((tile, index) => {
    const spot = room.boxOf(tile);
    const line = Math.floor(index / view.columns);
    assert.equal(spot.h, trimmed, `tile ${index} is cut to the line it stands on`);
    assert.equal(spot.y, line * view.lineHeight - insetY + (grown - trimmed) / 2,
      'and is re-centred on the glyph, not pushed to the top of the line');
    assert.equal(spot.w, view.advance + insetX * 2,
      'the trim is vertical only: the glyph still gets its full advance');
    assert.ok(spot.y >= line * view.lineHeight && spot.y + spot.h <= (line + 1) * view.lineHeight,
      `tile ${index} stays inside the band of its own line`);
  });
  const rows = [0, 7].map(index => room.boxOf(room.tiles('hero-title')[index]));
  assert.ok(rows[0].y + rows[0].h <= rows[1].y, 'no row of tiles reaches into the next one');
  assert.ok(rows.every(spot => spot.y >= 0 && spot.y + spot.h <= view.lineHeight * 2),
    'and the whole board stays inside the heading it was measured out of');
});

test('a line-height the browser never resolved means do not trim', () => {
  const room = fixture({ leading: { 'hero-title': 'normal', 'reel-title': '' } });
  room.start();
  const view = LAYOUT['hero-title'];
  const insetY = parseFloat(ROOM['--sf-inset-y']);
  assert.equal(room.boxOf(room.tiles('hero-title')[0]).h, view.lineHeight + insetY * 2,
    'a `normal` line-height is not a number, so the tile is the whole measured box');
  assert.equal(room.boxOf(room.tiles('reel-title')[0]).h, LAYOUT['reel-title'].lineHeight + insetY * 2,
    'and neither is a missing one');
});

test('a line-height that is impossibly short still leaves a readable tile', () => {
  const room = fixture({ leading: { 'hero-title': '4px' } });
  room.start();
  const spot = room.boxOf(room.tiles('hero-title')[0]);
  assert.equal(spot.h, 10, 'the module keeps a floor rather than drawing a hairline');
  assert.ok(spot.y >= 0, 'and keeps it inside the heading it sits on');
});

test('a heading whose words go away is dropped rather than left transparent', () => {
  const room = fixture();
  room.start();
  room.finish();
  room.rename('hero-title', '   ');
  room.hover('hero-title');
  assert.equal(room.one('hero-title'), undefined, 'the session is gone, not parked');
  assert.equal(room.marks().includes('hero-title'), false);
  assert.equal(room.host('hero-title').hasAttribute('data-sf-playing'), false,
    'and it is not sitting there with invisible text and no board');
  assert.equal(room.state().boards, 0);
});

test('the cascade order decides who flips first, in all three modes', () => {
  /* delay is not exposed, but the frame a tile first turns away from its own letter is:
   * that ordering is the whole of what --sf-order is for. */
  const beganIn = order => {
    const sheet = {
      'hero-title': { ...ROOM, '--sf-order': order, '--sf-cascade': '20' },
      'reel-title': { ...ROOM },
      'hero-long': { ...ROOM }
    };
    const room = fixture({ sheet });
    room.start();
    const words = room.words('hero-title');
    const seen = new Array(15).fill(-1);
    for (let frame = 0; frame < 140 && seen.includes(-1); frame += 1) {
      room.frames.step(10);
      room.tiles('hero-title').forEach((tile, index) => {
        if (seen[index] >= 0 || !tile.className.includes('is-flipping')) return;
        if (room.faces(tile).front !== words.charAt(index)) seen[index] = frame;
      });
    }
    assert.equal(seen.includes(-1), false, 'every tile got its turn inside the window');
    room.module.unmount();
    return seen.map((frame, index) => [frame, index])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(pair => pair[1]);
  };
  assert.deepEqual(beganIn('left'), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    'the hero reads left to right');
  assert.deepEqual(beganIn('right'), [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
    'and a sheet that says right goes the other way');
  assert.deepEqual(beganIn('center'), [7, 6, 8, 5, 9, 4, 10, 3, 11, 2, 12, 1, 13, 0, 14],
    'the middle of the room opens from the middle out');
});

test('a flip is a hinge: the falling leaf darkens as the rising one brightens', () => {
  const room = fixture();
  room.start();
  const tile = room.tiles('hero-title')[0];
  const target = '把';
  /* start is the frame the decode ran on, which is the fixture clock plus one step. */
  const base = room.clock.value;
  const at = elapsed => {
    room.frames.step(elapsed - (room.clock.value - base));
    return room.angle(tile);
  };
  assert.deepEqual(at(0), { front: 0, back: 90, frontLit: 1.08, backLit: 0.58 },
    'at the start the front is flat on the tile and the back is folded away');
  assert.equal(at(30).front, -45, 'a quarter in, the front has fallen halfway');
  assert.equal(at(30).back, 90, 'and the back has not moved yet');
  assert.equal(at(60).front, -90, 'at the fold the front is edge on');
  assert.equal(at(90).back, 45, 'in the second half the back comes down');
  assert.equal(at(90).front, -90);
  assert.ok(at(30).frontLit < 1.08 && at(30).frontLit > 0.52, 'the falling leaf loses light as it turns');
  assert.ok(at(90).backLit > 0.58 && at(90).backLit < 1, 'the rising leaf gains it back');
  assert.notEqual(tile.querySelector('.sf-front .sf-char').textContent, target,
    'the first turn is away from the letter the tile is standing on');
  /* six turns at 120ms is the whole sequence for the tile that started immediately */
  at(720);
  assert.equal(tile.className.includes('is-flipping'), false, 'the tile has folded itself away');
  assert.equal(room.faces(tile).upper, target, 'and the two faces it leaves are its own letter');
  assert.equal(room.faces(tile).lower, target);
});

test('the two halves always show the same pair of letters, split at the hinge', () => {
  const room = fixture();
  room.start();
  const words = room.words('hero-title');
  let watched = 0;
  for (const gap of [30, 60, 90, 140, 300, 500]) {
    room.frames.step(gap);
    for (const [index, tile] of room.tiles('hero-title').entries()) {
      /* The cascade is longer than one tile's whole sequence, so at any instant some tiles
       * have not been reached and some have finished. Armed plus driven is the one that the
       * loop is actually turning right now. */
      if (!tile.className.includes('is-flipping')) continue;
      if (!tile.querySelector('.sf-front').style.transform) continue;
      watched += 1;
      const shown = room.faces(tile);
      assert.equal(shown.front, shown.lower, 'the static lower half is the letter the front is carrying');
      assert.equal(shown.back, shown.upper, 'the letter coming up behind the front is the one already printed on top');
      assert.notEqual(shown.front, words.charAt(index), 'and a tile mid-flip is not showing its own letter yet');
    }
  }
  assert.ok(watched > 25, `the frames actually watched ${watched} moving tiles`);
});

test('a tile never shows its own letter before it lands', () => {
  const room = fixture();
  room.start();
  const targets = room.tiles('hero-title').map(tile => room.faces(tile).upper);
  const seen = new Set();
  for (let i = 0; i < 6; i += 1) {
    room.frames.step(119);
    room.tiles('hero-title').forEach((tile, index) => {
      const shown = room.faces(tile);
      if (shown.front !== shown.back) seen.add(shown.front === targets[index]);
    });
  }
  assert.equal(seen.has(true), false, 'no mid-flip face was ever the target');
});

test('landing takes the board away and leaves the heading holding its own words', () => {
  const room = fixture();
  room.start();
  assert.equal(room.state().boards, 3);
  assert.equal(room.host('hero-title').getAttribute('data-sf-playing'), '1');
  room.finish();
  const state = room.state();
  assert.equal(state.boards, 0, 'the board is not parked, it is gone');
  assert.equal(state.tiles, 0);
  assert.equal(state.playing, 0);
  assert.equal(state.frame, false, 'and the loop owes nothing after the last tile');
  assert.equal(room.host('hero-title').hasAttribute('data-sf-playing'), false);
  assert.ok(room.untouched('hero-title'), 'the heading is byte-identical to the room markup');
  assert.ok(room.untouched('reel-title'));
});

test('the last letter of every sequence is the letter the heading already had', () => {
  const room = fixture();
  room.start();
  room.finish();
  assert.equal(room.tiles('hero-title').length, 0, 'landed tiles are removed with the board');
  const words = room.words('hero-title');
  /* Re-arm and read the faces before the first turn: build prints each tile with the
   * character it is standing on, and only the sequence steps over it. */
  room.hover('hero-title');
  const printed = room.tiles('hero-title').map(tile => room.faces(tile).upper).join('');
  assert.equal(printed, words, 'the face under each tile is its own character');
  assert.equal(room.tiles('hero-title').length, 15);
  room.finish();
});

test('a hover replays a heading that has already settled', () => {
  const room = fixture();
  room.start();
  room.finish();
  assert.equal(room.state().boards, 0);
  room.hover('hero-title');
  assert.equal(room.state().boards, 1, 'only the heading under the pointer');
  assert.equal(room.one('hero-title').tiles, 15);
  assert.equal(room.frames.size > 0, true, 'and the loop is awake again');
  room.finish();
  assert.equal(room.state().boards, 0);
});

test('a click replays too, and a replay mid-flip restarts rather than stacking', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  const before = room.state();
  assert.equal(before.boards, 3);
  room.click('hero-title');
  const after = room.state();
  assert.equal(after.boards, 3, 'one board per heading, however many times it is asked');
  assert.equal(after.tiles, before.tiles, 'the tiles are reused, not duplicated');
  assert.equal(after.frame, true, 'and the restart is animated');
  room.finish();
  assert.equal(room.state().boards, 0);
});

test('the decode is once per heading on the way in, so a re-render cannot keep re-announcing it', () => {
  const room = fixture();
  room.start();
  room.finish();
  assert.equal(room.module.play(), 0, 'a second intro call finds nothing unseen');
  room.hover('hero-title');
  assert.equal(room.one('hero-title').tiles, 15, 'but a pointer still gets a board');
  room.finish();
});

test('tabbing into a section flips its heading, tabbing elsewhere does not', () => {
  const room = fixture();
  room.start();
  room.finish();
  room.focus('hero-link');
  assert.equal(room.one('hero-title').tiles, 15, 'the link is inside the hero section');
  assert.equal(room.one('reel-title').tiles, 0, 'the reel heading is in another section');
  room.finish();
  room.focus('reel-button');
  assert.equal(room.one('reel-title').tiles, 12);
  assert.equal(room.one('hero-title').tiles, 0);
  room.finish();
  room.focus('main');
  assert.equal(room.state().tiles, 0, 'a focus outside both sections leaves both alone');
});

test('a heading the room rewrote is landed and re-measured, never flipped into stale letters', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  room.rename('reel-title', '新的画面标题');
  room.hover('reel-title');
  assert.equal(room.one('reel-title').tiles, 6, 'six characters, six tiles');
  assert.equal(room.words('reel-title'), '新的画面标题', 'and the board is flipping into the new words only');
  room.finish();
  assert.equal(room.state().boards, 0);
  assert.ok(room.untouched('hero-title'));
});

test('a heading that grows past the tile cap is cut, not left half-covered', () => {
  const room = fixture();
  room.start();
  room.finish();
  room.rename('hero-title', '把喜欢的故事留给下一次重逢把喜欢的故事留给下一次重逢把喜欢的故事');
  room.hover('hero-title');
  assert.equal(room.one('hero-title').tiles, 32, 'the cap is the cap');
  room.finish();
});

test('a heading that goes away takes its board with it', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  assert.equal(room.state().boards, 3);
  room.remove('hero-title');
  assert.equal(room.state().boards, 2);
  assert.equal(room.marks().includes('hero-title'), false);
  assert.equal(room.state().frame, true, 'the other board is still running');
  room.finish();
  assert.equal(room.state().boards, 0);
});

test('a resize lands a running board and re-reads the boxes for the next one', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  const before = room.boxOf(room.tiles('hero-title')[1]).w;
  room.box['hero-title'] = { ...LAYOUT['hero-title'], advance: 64 };
  room.resize();
  assert.equal(room.state().boards, 0, 'a re-layout is not an invitation to keep flipping');
  assert.equal(room.host('hero-title').hasAttribute('data-sf-playing'), false);
  room.hover('hero-title');
  const after = room.boxOf(room.tiles('hero-title')[0]).w;
  assert.equal(after, 64 + 4, 'the new advance is in the new tile');
  assert.equal(before, 56 + 4, 'where the old one used to be one advance narrower');
  assert.equal(room.boxOf(room.tiles('hero-title')[1]).x, 64 - 2,
    'and the second character has moved with it');
  room.finish();
});

test('a scroll costs nothing: the boxes are re-read from the page, not cached from boot', () => {
  const room = fixture();
  room.start();
  room.finish();
  room.scrollTo(400);
  room.hover('hero-title');
  const spot = room.boxOf(room.tiles('hero-title')[0]);
  assert.equal(spot.x, -2, 'the tile is still measured against the heading, not the viewport');
  assert.equal(spot.y, -3);
  room.finish();
});

test('a hidden tab lets every board land instead of owing frames to a picture nobody sees', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  assert.equal(room.state().playing, 3);
  room.hide(true);
  assert.equal(room.state().boards, 0);
  assert.equal(room.state().frame, false);
  assert.equal(room.host('hero-title').hasAttribute('data-sf-playing'), false,
    'no heading is left transparent with nothing to bring it back');
  assert.ok(room.untouched('hero-title'));
  /* a decode asked for while hidden must not arm a board that could never be finished */
  room.hover('reel-title');
  assert.equal(room.state().boards, 0);
  room.hide(false);
  assert.equal(room.state().frame, false, 'and coming back does not invent a board');
});

test('touch, coarse pointers and reduced motion never see a board', () => {
  for (const options of [{ coarse: true }, { reduced: true }]) {
    const room = fixture(options);
    assert.equal(room.module.isMounted(), false);
    assert.equal(room.marks().length, 0);
    assert.equal(room.state().boards, 0);
    assert.equal(room.frames.size, 0, 'not even a frame is queued');
    assert.ok(room.untouched('hero-title'));
  }
  const sheet = bareRuleFor('.sf-board');
  assert.ok(sheet, 'and the sheet hides a board that somehow exists');
  assert.match(lastRuleFor('.sf-board').body, /display: none;/,
    'the media query is a second net, not the only one');
});

test('turning reduced motion on mid-session takes the boards down and off again puts them back', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  assert.equal(room.state().boards, 3);
  room.media.toggle('reduced-motion', true);
  assert.equal(room.state().boards, 0);
  assert.equal(room.marks().length, 0);
  assert.equal(room.host('hero-title').hasAttribute('data-sf-playing'), false);
  assert.ok(room.untouched('hero-title'), 'the heading is the room markup again');
  room.media.toggle('reduced-motion', false);
  assert.deepEqual(room.marks().sort(), ['hero-long', 'hero-title', 'reel-title']);
  room.frames.step();
  assert.equal(room.state().boards, 3, 'and coming back is a fresh arrival, so it decodes');
  room.finish();
});

test('unmount leaves the room exactly as it found it', () => {
  const room = fixture();
  room.start();
  room.frames.step(40);
  room.module.unmount();
  assert.equal(room.state().hosts, 0);
  assert.equal(room.state().boards, 0);
  assert.equal(room.state().tiles, 0);
  assert.equal(room.marks().length, 0);
  assert.equal(room.state().frame, false, 'no frame is owed after unmount');
  for (const id of Object.keys(LAYOUT)) assert.ok(room.untouched(id), `${id} is byte-identical`);
  room.hover('hero-title');
  room.frames.run(4);
  assert.equal(room.state().boards, 0, 'and a hover after unmount does nothing at all');
});

test('mounting twice is a no-op and the file guards its own global', () => {
  const room = fixture();
  const first = room.window.meTubeSplitFlap;
  room.window.eval(source);
  assert.equal(room.window.meTubeSplitFlap, first, 'the second copy of the file declines');
  assert.equal(first.mount(), true);
  assert.equal(first.size(), 3, 'and a second mount adopts nothing new');
  assert.equal(room.state().boards, 0);
  assert.equal(first.version, '1.0.0');
  assert.equal(typeof first.play, 'function');
  assert.equal(typeof first.remeasure, 'function');
});

test('the module never rewrites the heading it sits on', () => {
  const room = fixture();
  room.start();
  const hero = room.host('hero-title');
  const text = room.words('hero-title');
  const em = hero.querySelector('em');
  assert.ok(em, 'the sheen element is still there mid-flip');
  room.frames.run(12, 25);
  assert.equal(room.words('hero-title'), text, 'the real words are the real text nodes the whole time');
  assert.equal(hero.querySelector('em'), em, 'and assistive technology reads the same line');
  assert.equal(hero.closest('section').getAttribute('aria-labelledby'), 'hero-title',
    'the section still labels itself with this heading');
  room.finish();
  assert.ok(room.untouched('hero-title'));
});

test('nothing is stored, and nothing reaches outside the room', () => {
  const room = fixture();
  room.start();
  room.frames.run(20, 30);
  room.hover('hero-title');
  room.click('reel-title');
  room.finish();
  assert.equal(room.window.localStorage.length, 0);
  assert.equal(room.window.sessionStorage.length, 0);
  assert.equal(room.window.document.cookie, '');
  assert.ok(!/localStorage|sessionStorage|document\.cookie|fetch\(|XMLHttpRequest|import\(/.test(source),
    'the module asks the page for nothing and keeps nothing');
  assert.equal([...room.window.document.querySelectorAll('.sf-board')].length, 0);
});
