/* React Bits "SplitFlapText" adaptation: the room's two big display lines decode
 * themselves on a departure board — every character gets a hinged tile that flips
 * through a few random glyphs and lands on its own letter. Tiles borrow the heading's
 * measured glyph boxes, so the line takes exactly the space it already took; the board
 * is torn down when the last tile lands and the heading's own text — sheen and all —
 * is what is left on the page. No frames run while nothing is flipping. */
(() => {
  'use strict';
  const global = window;
  if (global.meTubeSplitFlap) return;
  const VERSION = '1.0.0';
  const SELECTOR = '.screening-hero h1, .screening-reel__overlay h2';
  const PAGE = '.screening-page';
  const MAX_TILES = 32;
  /* A hair of room left between two rows of tiles once they are trimmed to their lines. */
  const SEAM = 2;
  const POOL = '温馨放映室本地片单故事重逢画面此刻亮起留下喜欢樱花视频收藏春天夏夜冬日温柔片段';

  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  let mounted = false;
  let observer = null;
  let frame = 0;
  let sweep = 0;
  const hosts = new Map();

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const num = (style, name, fallback) => {
    const raw = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
  };
  const word = (style, name, fallback) => {
    const raw = (style.getPropertyValue(name) || '').trim();
    return raw || fallback;
  };
  const smooth = t => t * t * (3 - 2 * t);

  function look(host) {
    const style = global.getComputedStyle(host);
    const leading = parseFloat(style.lineHeight);
    return {
      flip: Math.min(600, Math.max(40, num(style, '--sf-flip', 120))),
      cascade: Math.min(400, Math.max(0, num(style, '--sf-cascade', 55))),
      steps: Math.min(12, Math.max(1, Math.round(num(style, '--sf-steps', 6)))),
      order: word(style, '--sf-order', 'left'),
      insetX: num(style, '--sf-inset-x', 2),
      insetY: num(style, '--sf-inset-y', 3),
      /* `normal` and a missing rule both land on zero, which means "do not trim". */
      line: Number.isFinite(leading) && leading > 0 ? leading : 0
    };
  }

  /* Which tile flips first. The sheet picks the cascade; a random order is drawn once per
   * play so a replay never beats the same rhythm twice. */
  function orderIndex(i, count, order, shuffle) {
    if (order === 'right') return count - 1 - i;
    if (order === 'center') return Math.floor(Math.abs(i - (count - 1) / 2));
    if (order === 'random') return shuffle[i];
    return i;
  }

  function ownText(host) {
    let out = '';
    const nodes = host.childNodes || [];
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (node.nodeType === 3) out += node.data || '';
      else if (node.nodeType === 1 && !(node.classList && node.classList.contains('sf-board'))) {
        out += node.textContent || '';
      }
    }
    return out.trim();
  }

  /* One text node at a time, one character at a time: a Range over a single character is
   * the only thing that reports where the browser actually put that glyph, which is what
   * lets a square tile sit exactly on top of a letter without the heading moving.
   *
   * The grown box is then trimmed to the line-height, because a character rect is the
   * font's own content area and that is taller than the line it was laid out on: two rows
   * of untrimmed tiles run into each other and the board stops reading as a board. The
   * glyph box and the line box share a centre, so the trim is a shrink in place. */
  function slotsOf(host, view) {
    const doc = global.document;
    const out = [];
    if (!doc.createRange || !doc.createTreeWalker) return out;
    const box = host.getBoundingClientRect();
    const cap = view.line ? Math.max(10, view.line - SEAM) : Infinity;
    const range = doc.createRange();
    const walker = doc.createTreeWalker(host, 4, null);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (parent && parent.closest && parent.closest('.sf-board')) { node = walker.nextNode(); continue; }
      const raw = node.data || '';
      for (let i = 0; i < raw.length && out.length < MAX_TILES; i += 1) {
        const ch = raw.charAt(i);
        if (!ch.trim()) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rects = range.getClientRects();
        if (!rects.length) continue;
        const r = rects[0];
        if (r.width < 2 || r.height < 2) continue;
        const grown = r.height + view.insetY * 2;
        const height = Math.min(grown, cap);
        out.push({
          x: r.left - box.left - view.insetX,
          y: r.top - box.top - view.insetY + (grown - height) / 2,
          w: r.width + view.insetX * 2,
          h: height,
          ch
        });
      }
      node = walker.nextNode();
    }
    return out;
  }

  function face(kind, char) {
    const span = global.document.createElement('span');
    span.className = 'sf-face ' + kind;
    const glyph = global.document.createElement('span');
    glyph.className = 'sf-char';
    glyph.textContent = char;
    span.appendChild(glyph);
    return span;
  }

  function build(session, slots) {
    const doc = global.document;
    const board = doc.createElement('span');
    board.className = 'sf-board';
    board.setAttribute('aria-hidden', 'true');
    const tiles = [];
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const root = doc.createElement('span');
      root.className = 'sf-tile';
      root.style.setProperty('--sf-x', slot.x.toFixed(2) + 'px');
      root.style.setProperty('--sf-y', slot.y.toFixed(2) + 'px');
      root.style.setProperty('--sf-w', slot.w.toFixed(2) + 'px');
      root.style.setProperty('--sf-h', slot.h.toFixed(2) + 'px');
      const upper = face('sf-upper', slot.ch);
      const lower = face('sf-lower', slot.ch);
      const front = face('sf-leaf sf-front', slot.ch);
      const back = face('sf-leaf sf-back', slot.ch);
      root.appendChild(upper);
      root.appendChild(lower);
      root.appendChild(front);
      root.appendChild(back);
      board.appendChild(root);
      tiles.push({ root, upper, lower, front, back, slot, delay: 0, seq: [], shown: -1, landed: true });
    }
    return { board, tiles };
  }

  /* The pool is the room's own words, so a flipping tile never shows a letter that could
   * not belong on this page — and a glyph that the local serif cannot draw is impossible. */
  function glyphFor(target) {
    let ch = target;
    for (let guard = 0; guard < 8 && ch === target; guard += 1) {
      ch = POOL.charAt(Math.floor(Math.random() * POOL.length));
    }
    return ch === target ? '·' : ch;
  }

  function start(session, now) {
    const view = session.view;
    const slots = session.slots;
    /* A board left half-flipped in a tab nobody is looking at would hold its heading
     * transparent with nothing to bring it back: no frame ever arrives while hidden. */
    if (!slots.length || global.document.hidden) return false;
    const shuffle = slots.map((_, i) => i);
    if (view.order === 'random') {
      for (let i = shuffle.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const keep = shuffle[i];
        shuffle[i] = shuffle[j];
        shuffle[j] = keep;
      }
    }
    if (!session.tiles.length) {
      const made = build(session, slots);
      session.board = made.board;
      session.tiles = made.tiles;
      session.host.appendChild(made.board);
    }
    for (let i = 0; i < session.tiles.length; i += 1) {
      const tile = session.tiles[i];
      const seq = [];
      for (let k = 0; k < view.steps; k += 1) seq.push(glyphFor(tile.slot.ch));
      seq.push(tile.slot.ch);
      tile.seq = seq;
      tile.delay = orderIndex(i, session.tiles.length, view.order, shuffle) * view.cascade;
      tile.shown = -1;
      tile.landed = false;
      tile.root.classList.add('is-flipping');
    }
    /* Nothing is taken out of the accessibility tree: the heading keeps its own text nodes
     * the whole time and only steps out of the way in colour, so a screen reader reads the
     * same words while a sighted reader is watching tiles. */
    session.host.setAttribute('data-sf-playing', '1');
    session.playing = true;
    session.seen = true;
    session.start = now;
    return true;
  }

  /* Landing is the whole point of the effect, and it is also the reversal: the board and
   * the two attributes all leave, and the heading is the only thing left holding its own
   * words — the sheen on its em included, since that rule is keyed off the attribute. */
  function land(session) {
    if (!session.playing) return;
    for (let i = 0; i < session.tiles.length; i += 1) {
      const tile = session.tiles[i];
      const ch = tile.slot.ch;
      tile.upper.firstChild.textContent = ch;
      tile.lower.firstChild.textContent = ch;
      tile.front.style.transform = '';
      tile.front.style.filter = '';
      tile.back.style.transform = '';
      tile.back.style.filter = '';
      tile.root.classList.remove('is-flipping');
      tile.landed = true;
    }
    session.host.removeAttribute('data-sf-playing');
    if (session.board) { session.board.remove(); session.board = null; }
    session.tiles.length = 0;
    session.playing = false;
  }

  function step(session, now) {
    const flip = session.view.flip;
    let running = false;
    for (let i = 0; i < session.tiles.length; i += 1) {
      const tile = session.tiles[i];
      if (tile.landed) continue;
      const elapsed = now - session.start - tile.delay;
      if (elapsed < 0) { running = true; continue; }
      const index = Math.floor(elapsed / flip);
      const last = tile.seq.length - 1;
      if (index >= last) {
        tile.landed = true;
        tile.root.classList.remove('is-flipping');
        tile.upper.firstChild.textContent = tile.seq[last];
        tile.lower.firstChild.textContent = tile.seq[last];
        continue;
      }
      running = true;
      if (tile.shown !== index) {
        tile.shown = index;
        const current = tile.seq[index];
        const next = tile.seq[index + 1];
        tile.upper.firstChild.textContent = next;
        tile.lower.firstChild.textContent = current;
        tile.front.firstChild.textContent = current;
        tile.back.firstChild.textContent = next;
      }
      const p = (elapsed - index * flip) / flip;
      const falling = p < 0.5 ? smooth(p * 2) : 1;
      const rising = p < 0.5 ? 0 : smooth((p - 0.5) * 2);
      tile.front.style.transform = 'rotateX(' + (-90 * falling).toFixed(2) + 'deg)';
      tile.front.style.filter = 'brightness(' + (1.08 - 0.56 * falling).toFixed(3) + ')';
      tile.back.style.transform = 'rotateX(' + (90 - 90 * rising).toFixed(2) + 'deg)';
      tile.back.style.filter = 'brightness(' + (0.58 + 0.42 * rising).toFixed(3) + ')';
    }
    if (!running) land(session);
    return running;
  }

  function tick(now) {
    frame = 0;
    if (global.document.hidden) {
      /* Nobody is watching a board flip in a tab that is not on screen; let every heading
       * land on its own words instead of owing frames to a picture nobody sees. */
      hosts.forEach(session => { if (session.playing) land(session); });
      return;
    }
    let alive = false;
    hosts.forEach(session => {
      if (!session.playing) return;
      if (step(session, now)) alive = true;
    });
    if (alive) frame = global.requestAnimationFrame(tick);
  }

  function wake() {
    if (frame || !mounted || !hosts.size) return;
    let busy = false;
    hosts.forEach(session => { if (session.playing) busy = true; });
    if (!busy) return;
    frame = global.requestAnimationFrame(tick);
  }

  function play(session, now) {
    const text = ownText(session.host);
    if (!text || text !== session.text) {
      /* The room rewrote this heading — the board would flip into letters that are no
       * longer the ones on the page. */
      if (session.playing) land(session);
      if (!sync(session)) return false;
    }
    if (session.playing) land(session);
    if (!session.slots.length) return false;
    const began = start(session, now === undefined ? performanceNow() : now);
    /* Asking for the frame is part of starting: a board that nobody wakes would freeze
     * half-way through its first flip and stay there. */
    if (began) wake();
    return began;
  }

  function performanceNow() {
    return global.performance && global.performance.now ? global.performance.now() : Date.now();
  }

  function replay(host) {
    const session = hosts.get(host);
    if (!session) return false;
    return play(session);
  }

  function measure(session) {
    session.slots = slotsOf(session.host, session.view);
    return session.slots.length;
  }

  function adopt(host) {
    if (!host || (host.closest && host.closest('[hidden]'))) return null;
    const text = ownText(host);
    if (!text) return null;
    /* The marker is what lets the sheet hand its numbers over, and the numbers decide how
     * the board is cut — so it has to land before the first read. */
    host.dataset.sfLive = '1';
    const view = look(host);
    const session = {
      host,
      view,
      text,
      slots: [],
      board: null,
      tiles: [],
      playing: false,
      seen: false,
      start: 0
    };
    if (!measure(session)) {
      delete host.dataset.sfLive;
      return null;
    }
    hosts.set(host, session);
    return session;
  }

  function drop(session) {
    if (!session) return;
    if (hosts.get(session.host) === session) hosts.delete(session.host);
    if (session.playing) land(session);
    if (session.board) { session.board.remove(); session.board = null; }
    session.tiles.length = 0;
    session.slots.length = 0;
    delete session.host.dataset.sfLive;
    session.host.removeEventListener('pointerenter', onHostEnter);
    session.host.removeEventListener('click', onHostDown);
  }

  function sync(session) {
    const text = ownText(session.host);
    if (text === session.text) return true;
    if (!text) { drop(session); return false; }
    session.text = text;
    measure(session);
    return true;
  }

  function scan(root) {
    if (!mounted || !root || !root.querySelector) return 0;
    if (!root.querySelector(PAGE)) return 0;
    const found = root.querySelectorAll(SELECTOR);
    let added = 0;
    for (let i = 0; i < found.length; i += 1) {
      if (hosts.has(found[i])) continue;
      const session = adopt(found[i]);
      if (!session) continue;
      found[i].addEventListener('pointerenter', onHostEnter, { passive: true });
      found[i].addEventListener('click', onHostDown, { passive: true });
      added += 1;
    }
    return added;
  }

  /* A heading decodes once on the way in. After that the board only answers a pointer or
   * a keyboard, so a route that keeps re-rendering the room does not keep re-announcing it. */
  function intro() {
    if (!mounted) return 0;
    const at = performanceNow();
    let n = 0;
    hosts.forEach(session => {
      if (session.seen) return;
      if (session.slots.length && play(session, at)) n += 1;
    });
    return n;
  }

  function sweepDom() {
    sweep = 0;
    if (!mounted) return;
    const gone = [];
    hosts.forEach((session, host) => {
      if (!host.isConnected) gone.push(session);
      else if (!session.playing && !host.matches(SELECTOR)) gone.push(session);
    });
    for (let i = 0; i < gone.length; i += 1) drop(gone[i]);
    if (scan(global.document.getElementById('main') || global.document.body)) nextIntro();
  }

  /* The decode is scheduled on a frame rather than a timer so the whole module lives on
   * one clock: a heading adopted mid-render gets measured, then flips on the next frame. */
  function nextIntro() {
    global.requestAnimationFrame(() => intro());
  }

  function schedule() {
    if (!mounted || sweep) return;
    sweep = global.requestAnimationFrame(sweepDom);
  }

  function onHostEnter(event) { replay(event.currentTarget); }

  function onHostDown(event) { replay(event.currentTarget); }

  function onFocusIn(event) {
    if (!mounted) return;
    const node = event.target;
    if (!node || !node.closest) return;
    hosts.forEach(session => {
      if (session.host === node || session.host.contains(node)) return;
      const section = session.host.closest('section');
      if (!section || !section.contains(node)) return;
      play(session);
    });
    wake();
  }

  function onVisibility() {
    if (global.document.hidden) {
      hosts.forEach(session => { if (session.playing) land(session); });
      if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
      return;
    }
    wake();
  }

  /* A resize is a re-layout, not an invitation: a board mid-flip is finished, and the next
   * hover reads the new boxes. */
  function onResize() {
    if (!mounted) return;
    hosts.forEach(session => {
      if (session.playing) land(session);
      measure(session);
    });
  }

  function mount(root) {
    if (blocked()) return false;
    if (!mounted) {
      mounted = true;
      const doc = global.document;
      doc.addEventListener('focusin', onFocusIn, { passive: true });
      doc.addEventListener('visibilitychange', onVisibility);
      global.addEventListener('resize', onResize, { passive: true });
      if (!observer && global.MutationObserver) {
        observer = new global.MutationObserver(schedule);
        observer.observe(doc.body, { childList: true, subtree: true });
      }
    }
    const scope = root && root.querySelector ? root : global.document;
    const added = scan(scope);
    if (added) nextIntro();
    return true;
  }

  function unmount() {
    const all = [];
    hosts.forEach(session => all.push(session));
    for (let i = 0; i < all.length; i += 1) drop(all[i]);
    hosts.clear();
    mounted = false;
    if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
    if (sweep) { global.cancelAnimationFrame(sweep); sweep = 0; }
    if (observer) { observer.disconnect(); observer = null; }
    const doc = global.document;
    doc.removeEventListener('focusin', onFocusIn, { passive: true });
    doc.removeEventListener('visibilitychange', onVisibility);
    global.removeEventListener('resize', onResize, { passive: true });
  }

  function state() {
    const list = [];
    hosts.forEach(session => list.push({
      id: session.host.id || '',
      text: session.text.slice(0, 24),
      tiles: session.tiles.length,
      slots: session.slots.length,
      playing: session.playing,
      steps: session.view.steps,
      flip: session.view.flip,
      order: session.view.order
    }));
    return {
      mounted,
      frame: !!frame,
      hosts: list.length,
      playing: list.filter(s => s.playing).length,
      tiles: list.reduce((n, s) => n + s.tiles, 0),
      boards: global.document.querySelectorAll('.sf-board').length,
      detail: list
    };
  }

  function onMedia() {
    if (blocked()) unmount();
    else mount(global.document.getElementById('main') || global.document);
  }

  function boot() {
    mount(global.document.getElementById('main') || global.document);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
  }

  global.meTubeSplitFlap = {
    mount,
    unmount,
    refresh: schedule,
    play: () => intro(),
    remeasure: onResize,
    version: VERSION,
    isMounted: () => mounted,
    size: () => hosts.size,
    /* For the acceptance harness: whether the loop is still owed frames, and how far each
     * board has got. */
    state
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
