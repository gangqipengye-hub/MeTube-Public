/* React Bits "TrueFocus" adaptation: the room's prose is a camera pulling focus.
 * A four-corner viewfinder racks from clause to clause while the clauses outside the
 * focal plane go soft, then the lens stops down — every clause crisp, the bracket
 * faded out — and the paragraph is handed back with its own text nodes in it again.
 * No frames run while nothing is racking. */
(() => {
  'use strict';
  const global = window;
  if (global.meTubeFocusRack) return;
  const VERSION = '1.0.0';
  const SELECTOR = '.screening-lead, .screening-reel__overlay p';
  const PAGE = '.screening-page';
  /* More clauses than this is not "a line the camera walks across" any more, and a half
   * racked paragraph is worse than one that was never touched. */
  const MAX_SEGMENTS = 12;
  /* A clause runs up to and including the punctuation that closes it; whitespace closes it
   * before the space, so Latin prose racks word by word and Chinese by clause. */
  const PUNCT = '，。、；！？：,.!?;:';
  const SPACE = ' \t\n\r\u000b\f\u2003\u3000';
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  let mounted = false;
  let observer = null;
  let frame = 0;
  let sweep = 0;
  let scrollBeat = 0;
  let listening = false;
  const hosts = new Map();

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  /* Sub-pixel arithmetic is where a transform string is written; two decimals is all a
   * compositor needs and it keeps the attribute comparison from thrashing every frame. */
  const place = value => Math.round(value * 100) / 100;
  const num = (style, name, fallback) => {
    const raw = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
  };
  const word = (style, name, fallback) => {
    const raw = (style.getPropertyValue(name) || '').trim();
    return raw || fallback;
  };
  const smooth = t => t * t * (3 - 2 * t);
  const now = () => (global.performance && global.performance.now ? global.performance.now() : Date.now());

  function look(host) {
    const style = global.getComputedStyle(host);
    return {
      blur: clamp(num(style, '--fr-blur', 2.4), 0, 12),
      dim: clamp(num(style, '--fr-dim', 0.34), 0, 0.9),
      hold: clamp(num(style, '--fr-hold', 200), 40, 3000),
      travel: clamp(num(style, '--fr-travel', 300), 60, 1500),
      delay: clamp(num(style, '--fr-delay', 0), 0, 8000),
      corner: clamp(num(style, '--fr-corner', 13), 2, 80),
      arm: clamp(num(style, '--fr-arm', 5), 0, 40),
      order: word(style, '--fr-order', 'sequential')
    };
  }

  /* Clause boundaries, in character offsets, over the paragraph's own text. */
  function clauses(text) {
    const out = [];
    let i = 0;
    while (i < text.length) {
      if (SPACE.indexOf(text.charAt(i)) >= 0) { i += 1; continue; }
      let j = i;
      while (j < text.length) {
        const ch = text.charAt(j);
        if (SPACE.indexOf(ch) >= 0) break;
        j += 1;
        if (PUNCT.indexOf(ch) >= 0) break;
      }
      out.push({ from: i, to: j, text: text.slice(i, j) });
      i = j;
    }
    return out;
  }

  function ownText(host) {
    return (host.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /* Wrapping is the one thing this effect has to do to the host's own content, so it is
   * done to a paragraph that is nothing but text — and undone by putting the original
   * nodes back, the same objects, rather than by rebuilding them. */
  function wrap(session) {
    const doc = global.document;
    const kids = session.host.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      if (kids[i].nodeType !== 3) return false;
    }
    session.original = Array.prototype.slice.call(kids);
    const text = session.original.map(node => node.data || '').join('');
    const list = clauses(text);
    if (!list.length || list.length > MAX_SEGMENTS) { session.original = null; return false; }
    const frag = doc.createDocumentFragment();
    session.segs = [];
    let cursor = 0;
    for (let i = 0; i < list.length; i += 1) {
      const clause = list[i];
      if (clause.from > cursor) frag.appendChild(doc.createTextNode(text.slice(cursor, clause.from)));
      const span = doc.createElement('span');
      span.className = 'fr-seg';
      span.textContent = clause.text;
      frag.appendChild(span);
      session.segs.push({ node: span, focus: 0, live: true, rect: null });
      cursor = clause.to;
    }
    if (cursor < text.length) frag.appendChild(doc.createTextNode(text.slice(cursor)));
    for (let i = 0; i < session.original.length; i += 1) session.host.removeChild(session.original[i]);
    session.host.appendChild(frag);
    return true;
  }

  /* Restoring is only ours to do while the wrappers are still on the page. If the room
   * replaced the paragraph from outside, its words are already gone and putting the
   * borrowed nodes back would hand the old sentence over the new one. */
  function unwrap(session) {
    if (!session.original) return;
    const original = session.original;
    const stillOurs = session.segs.length > 0 && session.host.contains(session.segs[0].node);
    session.original = null;
    session.segs = [];
    if (!stillOurs) return;
    while (session.host.firstChild) session.host.removeChild(session.host.firstChild);
    for (let i = 0; i < original.length; i += 1) session.host.appendChild(original[i]);
  }

  /* A clause that straddles a line break is two fragments; the viewfinder takes the
   * bigger one, because a box that spans both lines stops reading as "this clause". */
  function measure(session) {
    const box = session.host.getBoundingClientRect();
    for (let i = 0; i < session.segs.length; i += 1) {
      const seg = session.segs[i];
      const list = seg.node.getClientRects();
      let best = null;
      let area = 0;
      for (let k = 0; k < list.length; k += 1) {
        const r = list[k];
        if (r.width < 2 || r.height < 2) continue;
        if (r.width * r.height > area) { area = r.width * r.height; best = r; }
      }
      seg.live = !!best;
      seg.rect = best
        ? { x: best.left - box.left, y: best.top - box.top, w: best.width, h: best.height }
        : null;
    }
    return session.segs.filter(seg => seg.live).length;
  }

  function build(doc) {
    const frameEl = doc.createElement('span');
    frameEl.className = 'fr-frame';
    frameEl.setAttribute('aria-hidden', 'true');
    const arms = [];
    ['tl', 'tr', 'bl', 'br'].forEach(corner => {
      const arm = doc.createElement('i');
      arm.className = 'fr-arm fr-' + corner;
      frameEl.appendChild(arm);
      arms.push(arm);
    });
    return { frameEl, arms };
  }

  function orderIndex(i, count, order, shuffle) {
    if (order === 'reverse') return count - 1 - i;
    if (order === 'random') return shuffle[i];
    return i;
  }

  function start(session, at) {
    const view = session.view;
    const live = session.segs.filter(seg => seg.live);
    if (live.length < 2 || global.document.hidden) return false;
    const shuffle = live.map((_, i) => i);
    if (view.order === 'random') {
      for (let i = shuffle.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const keep = shuffle[i];
        shuffle[i] = shuffle[j];
        shuffle[j] = keep;
      }
    }
    /* The visit order is the position in the rack, so seg.step is when this clause gets
     * its turn and the servo knows where it has to be by then. */
    for (let i = 0; i < session.segs.length; i += 1) {
      const seg = session.segs[i];
      seg.step = seg.live ? orderIndex(live.indexOf(seg), live.length, view.order, shuffle) : -1;
      seg.focus = 0;
    }
    if (!session.frameEl) {
      const made = build(global.document);
      session.frameEl = made.frameEl;
      session.arms = made.arms;
      session.host.appendChild(made.frameEl);
    }
    const first = live[holderOf(session, live, 0)];
    session.fx = first.rect.x;
    session.fy = first.rect.y;
    session.fw = first.rect.w;
    session.fh = first.rect.h;
    session.fade = 0;
    /* Placed and dimmed here rather than left to the first paint: a bracket appended with no
     * transform shows all four arms stacked at the host's corner for a frame, and one with no
     * opacity shows them at full strength before the lens has even started to travel. */
    session.frameEl.style.opacity = '0';
    setArms(session, view);
    session.count = live.length;
    session.slot = view.hold + view.travel;
    session.span = live.length * session.slot;
    session.start = at;
    session.last = 0;
    session.step = 0;
    session.settling = false;
    session.host.setAttribute('data-fr-playing', '1');
    session.playing = true;
    session.seen = true;
    return true;
  }

  function holderOf(session, live, step) {
    for (let i = 0; i < live.length; i += 1) if (live[i].step === step) return i;
    return 0;
  }

  /* Landing is the reversal: the lens is stopped down, everything is crisp, and the
   * borrowed wrappers, the bracket and both attributes all leave. */
  function land(session) {
    if (session.frameEl) { session.frameEl.remove(); session.frameEl = null; session.arms = null; }
    session.host.removeAttribute('data-fr-playing');
    unwrap(session);
    session.playing = false;
    session.fx = 0;
    session.fy = 0;
    session.fw = 0;
    session.fh = 0;
    session.fade = 0;
  }

  /* The four arms are one rectangle, each one placed outside the box the lens is on. */
  function setArms(session, view) {
    const size = view.corner;
    const gap = view.arm;
    const x = session.fx - gap;
    const y = session.fy - gap;
    const w = session.fw + gap * 2;
    const h = session.fh + gap * 2;
    const spots = [[x, y], [x + w - size, y], [x, y + h - size], [x + w - size, y + h - size]];
    for (let i = 0; i < session.arms.length; i += 1) {
      const arm = session.arms[i];
      /* Three components, exactly: a fourth argument makes the whole declaration invalid
       * and the arm silently stays in the corner. */
      const next = 'translate3d(' + place(spots[i][0]) + 'px,' + place(spots[i][1]) + 'px,0)';
      if (arm.dataset.frT !== next) {
        arm.dataset.frT = next;
        arm.style.transform = next;
      }
    }
  }

  function paint(session, dt) {
    const view = session.view;
    /* A servo, not a tween: the bracket chases the clause it has to land on, so a rack
     * that is interrupted mid-flight never has to be recomputed. */
    const k = 1 - Math.exp(-dt / (view.travel / 2.6));
    const live = session.segs.filter(seg => seg.live);
    let soft = 0;
    for (let i = 0; i < session.segs.length; i += 1) {
      const seg = session.segs[i];
      if (!seg.live) continue;
      const target = session.settling ? 1 : (seg.step === session.step ? 1 : 0);
      seg.focus += (target - seg.focus) * k;
      if (Math.abs(target - seg.focus) < 0.004) seg.focus = target;
      soft = Math.max(soft, 1 - seg.focus);
      const blur = (view.blur * (1 - seg.focus)).toFixed(2);
      const marks = seg.node;
      if (marks.dataset.frB !== blur) {
        marks.dataset.frB = blur;
        marks.style.filter = blur === '0.00' ? '' : 'blur(' + blur + 'px)';
      }
      const shade = (1 - view.dim * (1 - seg.focus)).toFixed(2);
      if (marks.dataset.frO !== shade) {
        marks.dataset.frO = shade;
        marks.style.opacity = shade === '1.00' ? '' : shade;
      }
    }
    const head = live[holderOf(session, live, session.step)] || live[0];
    if (head && head.rect) {
      session.fx += (head.rect.x - session.fx) * k;
      session.fy += (head.rect.y - session.fy) * k;
      session.fw += (head.rect.w - session.fw) * k;
      session.fh += (head.rect.h - session.fh) * k;
    }
    session.fade += ((session.settling ? 0 : 1) - session.fade) * (1 - Math.exp(-dt / (view.travel / 1.8)));
    if (session.settling && session.fade < 0.02) session.fade = 0;
    setArms(session, view);
    session.frameEl.style.opacity = session.fade.toFixed(3);
    return !session.settling || soft > 0.004 || session.fade > 0.004;
  }

  function step(session, at) {
    /* One clock for the whole module: dt is measured, capped, and shared by the servo and
     * the blur, so a stalled tab or a slow frame cannot make the bracket overshoot. */
    const dt = session.last ? clamp(at - session.last, 1, 64) : 16;
    session.last = at;
    if (session.settling) return paint(session, dt);
    const elapsed = at - session.start;
    if (elapsed >= session.span) {
      session.settling = true;
      return paint(session, dt);
    }
    session.step = clamp(Math.floor(elapsed / session.slot), 0, session.count - 1);
    return paint(session, dt);
  }

  function tick(at) {
    frame = 0;
    if (global.document.hidden) {
      /* Nobody is watching a lens rack in a tab that is not on screen, and a rack left
       * half-way would owe the paragraph its own text back to nobody. */
      hosts.forEach(session => { if (session.playing) land(session); });
      return;
    }
    let alive = false;
    hosts.forEach(session => {
      if (!session.playing) return;
      const running = step(session, at);
      if (running) alive = true;
      else land(session);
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

  function play(session, at) {
    const text = ownText(session.host);
    if (!text || text !== session.text) {
      /* The room rewrote this paragraph — the rack would walk across clauses that are no
       * longer on the page. */
      if (session.playing) land(session);
      session.ineligible = false;
      if (!sync(session)) return false;
    }
    if (session.playing) land(session);
    if (session.ineligible) return false;
    if (!wrap(session)) {
      /* Not a paragraph this can work on — an element child, or one clause with nothing to
       * rack between. Said once, never re-tried, so a sweep cannot loop on it. */
      session.ineligible = true;
      unwrap(session);
      return false;
    }
    if (measure(session) < 2) {
      session.ineligible = true;
      unwrap(session);
      return false;
    }
    /* A hidden tab is a reason to wait, not a reason to give up: the clause boxes are put
     * back and the next sweep asks again. */
    if (!start(session, at === undefined ? now() : at)) {
      unwrap(session);
      return false;
    }
    wake();
    return true;
  }

  function replay(host) {
    const session = hosts.get(host);
    if (!session) return false;
    return play(session);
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

  function sync(session) {
    const text = ownText(session.host);
    if (text === session.text && session.segs.length) return true;
    if (!text) { drop(session); return false; }
    session.text = text;
    return true;
  }

  function adopt(host) {
    if (!host || (host.closest && host.closest('[hidden]'))) return null;
    const text = ownText(host);
    if (!text) return null;
    /* The marker is what lets the sheet hand its numbers over, and the numbers decide how
     * the rack is timed — so it has to land before the first read. */
    host.dataset.frLive = '1';
    const session = {
      host,
      view: look(host),
      text,
      segs: [],
      original: null,
      frameEl: null,
      arms: null,
      playing: false,
      seen: false,
      settling: false,
      ineligible: false,
      timer: 0,
      step: 0,
      start: 0,
      last: 0,
      count: 0,
      slot: 1,
      span: 1,
      fx: 0,
      fy: 0,
      fw: 0,
      fh: 0,
      fade: 0
    };
    hosts.set(host, session);
    return session;
  }

  function drop(session) {
    if (!session) return;
    if (hosts.get(session.host) === session) hosts.delete(session.host);
    if (session.timer) { global.clearTimeout(session.timer); session.timer = 0; }
    if (session.playing) land(session);
    if (session.frameEl) { session.frameEl.remove(); session.frameEl = null; }
    unwrap(session);
    delete session.host.dataset.frLive;
    session.host.removeEventListener('pointerenter', onHostEnter);
    session.host.removeEventListener('click', onHostDown);
  }

  /* A paragraph the reader has not reached yet has no lens to pull: the middle of the room
   * opens on scroll and its copy is inert, and invisible until they arrive, so racking it on
   * arrival would spend the one show it gets on nobody. */
  function inSight(host) {
    if (!host.getBoundingClientRect) return true;
    if (host.closest && host.closest('[inert]')) return false;
    const box = host.getBoundingClientRect();
    if (box.height < 8) return false;
    const edge = global.innerHeight || 800;
    return box.bottom >= edge * 0.12 && box.top <= edge * 0.88;
  }

  function arm(session) {
    if (!mounted || session.seen || session.timer || session.ineligible) return false;
    session.timer = global.setTimeout(() => {
      session.timer = 0;
      if (!mounted || !hosts.has(session.host) || session.seen) return;
      play(session, now());
    }, session.view.delay);
    return true;
  }

  /* A paragraph racks once on the way in, after the heading above it has finished
   * decoding; after that it only answers a pointer or a keyboard. The wait is a timer
   * because the delay is a beat in the room's own entrance, not a frame count. */
  function intro() {
    if (!mounted || global.document.hidden) return 0;
    let n = 0;
    hosts.forEach(session => {
      if (inSight(session.host) && arm(session)) n += 1;
    });
    return n;
  }

  /* Scrolling is the only way a paragraph that was out of sight comes into it, and this is
   * the one listener the module keeps: it reads two rectangles and retires as soon as every
   * paragraph has had its show. */
  function onScroll() {
    if (!mounted) { scrollBeat = 0; return; }
    let waiting = false;
    hosts.forEach(session => {
      if (!session.seen && !session.timer && !session.ineligible) waiting = true;
    });
    if (!waiting) {
      global.removeEventListener('scroll', onScroll, { passive: true, capture: true });
      listening = false;
      return;
    }
    if (!scrollBeat) scrollBeat = global.requestAnimationFrame(() => { scrollBeat = 0; intro(); });
  }

  function sweepDom() {
    sweep = 0;
    if (!mounted) return;
    const gone = [];
    hosts.forEach((session, host) => {
      if (!host.isConnected) gone.push(session);
      else if (!session.playing && !host.matches(SELECTOR)) gone.push(session);
      else if (!session.playing && ownText(host) !== session.text) gone.push(session);
    });
    for (let i = 0; i < gone.length; i += 1) drop(gone[i]);
    scan(global.document.getElementById('main') || global.document.body);
    global.requestAnimationFrame(() => intro());
  }

  function schedule() {
    if (!mounted || sweep) return;
    sweep = global.requestAnimationFrame(sweepDom);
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
    if (added) global.requestAnimationFrame(() => intro());
    return added;
  }

  function onVisibility() {
    if (global.document.hidden) {
      hosts.forEach(session => { if (session.playing) land(session); });
      if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
      return;
    }
    /* Coming back is also when an intro that was refused while hidden gets asked again. */
    global.requestAnimationFrame(() => intro());
    wake();
  }

  /* A resize is a re-layout, not an invitation: a rack mid-flight is finished, and the
   * next hover measures the new lines. */
  function onResize() {
    if (!mounted) return;
    hosts.forEach(session => {
      if (session.playing) land(session);
      session.view = look(session.host);
      if (session.segs.length) measure(session);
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
      if (!listening) {
        global.addEventListener('scroll', onScroll, { passive: true, capture: true });
        listening = true;
      }
      if (!observer && global.MutationObserver) {
        observer = new global.MutationObserver(schedule);
        observer.observe(doc.body, { childList: true, subtree: true });
      }
    }
    const scope = root && root.querySelector ? root : global.document;
    scan(scope);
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
    if (scrollBeat) { global.cancelAnimationFrame(scrollBeat); scrollBeat = 0; }
    if (listening) {
      global.removeEventListener('scroll', onScroll, { passive: true, capture: true });
      listening = false;
    }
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
      segs: session.segs.length,
      live: session.segs.filter(seg => seg.live).length,
      focus: session.segs.map(seg => Math.round(seg.focus * 1000) / 1000),
      step: session.step,
      playing: session.playing,
      settling: session.settling,
      seen: session.seen,
      armed: !!session.timer,
      sight: inSight(session.host),
      bracket: session.frameEl ? {
        x: Math.round(session.fx * 100) / 100,
        y: Math.round(session.fy * 100) / 100,
        w: Math.round(session.fw * 100) / 100,
        h: Math.round(session.fh * 100) / 100,
        opacity: Math.round(session.fade * 1000) / 1000
      } : null,
      blur: session.view.blur,
      hold: session.view.hold,
      travel: session.view.travel,
      delay: session.view.delay,
      order: session.view.order
    }));
    return {
      mounted,
      frame: !!frame,
      hosts: list.length,
      playing: list.filter(s => s.playing).length,
      segments: list.reduce((n, s) => n + s.segs, 0),
      brackets: global.document.querySelectorAll('.fr-frame').length,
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

  global.meTubeFocusRack = {
    mount,
    unmount,
    refresh: schedule,
    /* The room asks for the entrance beat again; a paragraph that is already racking is
     * left alone, so this is the intro, not a restart. */
    play: () => intro(),
    remeasure: onResize,
    version: VERSION,
    isMounted: () => mounted,
    size: () => hosts.size,
    /* For the acceptance harness: where the bracket is and how sharp each clause is. */
    state
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
