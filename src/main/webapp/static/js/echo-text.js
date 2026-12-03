/* React Bits "EchoText" adaptation: a few stacked copies of a room heading lean away
 * from the pointer while it is near, and settle back into a quiet depth stack when it
 * is not. The heading keeps its own text, size, wrapping and semantics — every copy is
 * an aria-hidden span painted behind the glyphs — and the whole layer lives only on the
 * screens that ask for it. Frames stop the moment nothing is moving. */
(() => {
  'use strict';
  const global = window;
  if (global.meTubeEchoText) return;
  const VERSION = '1.0.0';
  const SELECTOR = '.screening-section .section-heading h2, .screening-cta h2';
  const PAGE = '.screening-page';
  const MARKER = 'et-echo';
  const MAX_ECHOES = 8;
  const SETTLE = 0.25;
  const KICK_MS = 620;

  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  let mounted = false;
  let observer = null;
  let frame = 0;
  let sweep = 0;
  let boxes = 0;
  let clock = 0;
  const hosts = new Map();
  const pointer = { x: 0, y: 0, live: false };

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const num = (style, name, fallback) => {
    const raw = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
  };
  const whole = (style, name, fallback, max) => {
    const raw = Math.round(parseFloat(style.getPropertyValue(name)));
    return Number.isFinite(raw) && raw > 0 ? Math.min(max, raw) : fallback;
  };
  const smooth = t => t * t * (3 - 2 * t);

  function look(host) {
    const style = global.getComputedStyle(host);
    return {
      count: whole(style, '--et-echoes', 4, MAX_ECHOES),
      offset: num(style, '--et-offset', 26),
      restX: num(style, '--et-rest-x', 1.5),
      restY: num(style, '--et-rest-y', 2.5),
      lag: Math.min(0.6, Math.max(0.02, num(style, '--et-lag', 0.2))),
      radius: num(style, '--et-radius', 240),
      scale: num(style, '--et-scale', 1) || 1,
      reach: num(style, '--et-kick', 42)
    };
  }

  function restTargets(view) {
    const out = [];
    for (let k = 1; k <= view.count; k += 1) out.push([view.restX * k, view.restY * k]);
    return out;
  }

  function makeCopy(text, index) {
    const copy = global.document.createElement('span');
    copy.className = MARKER;
    copy.setAttribute('aria-hidden', 'true');
    copy.style.setProperty('--et-i', String(index));
    copy.textContent = text;
    return copy;
  }

  /* The copies live inside the heading, so textContent would read the heading plus every
   * copy of it — and each sweep would grow the text again. Only the heading's own words
   * count. */
  function ownText(host) {
    let out = '';
    const nodes = host.childNodes || [];
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (node.nodeType === 3) out += node.data || '';
      else if (node.nodeType === 1 && !(node.classList && node.classList.contains(MARKER))) {
        out += node.textContent || '';
      }
    }
    return out.trim();
  }

  function copyText(session, text) {
    for (let i = 0; i < session.copies.length; i += 1) session.copies[i].textContent = text;
  }

  function measure(session) {
    const box = session.host.getBoundingClientRect();
    session.box = { x: box.left, y: box.top, w: box.width, h: box.height };
    return box;
  }

  function near(session) {
    if (!pointer.live || !session.box.w) return false;
    const pad = session.view.radius;
    return pointer.x > session.box.x - pad && pointer.x < session.box.x + session.box.w + pad
      && pointer.y > session.box.y - pad && pointer.y < session.box.y + session.box.h + pad;
  }

  function paint(session, k) {
    session.copies[k].style.transform = 'translate3d('
      + session.cur[k][0].toFixed(2) + 'px,' + session.cur[k][1].toFixed(2) + 'px,0) scale('
      + session.view.scale + ')';
  }

  /* A copy joins the stack already leaning, so a heading is a depth stack from the first
   * frame the room paints it — not only once a pointer has come and gone. */
  function seat(session, k) {
    session.cur[k] = [session.rest[k][0], session.rest[k][1]];
    paint(session, k);
  }

  function adopt(host) {
    if (!host || (host.closest && host.closest('[hidden]'))) return null;
    const text = ownText(host);
    if (!text) return null;
    /* The marker is what makes the stylesheet hand over the tunables, so it has to land
     * before the first read — otherwise the very first heading is built from the
     * fallbacks and only a resize would ever give it the room's own numbers. */
    host.dataset.etLive = '1';
    const view = look(host);
    const copies = [];
    host.style.setProperty('--et-count', String(view.count));
    for (let k = 1; k <= view.count; k += 1) {
      const copy = makeCopy(text, k);
      host.appendChild(copy);
      copies.push(copy);
    }
    const session = {
      host,
      view,
      copies,
      text,
      box: { x: 0, y: 0, w: 0, h: 0 },
      cur: copies.map(() => null),
      rest: restTargets(view),
      kick: 0,
      resting: true,
      awake: false
    };
    measure(session);
    for (let k = 0; k < copies.length; k += 1) seat(session, k);
    hosts.set(host, session);
    return session;
  }

  function drop(session) {
    if (!session) return;
    if (hosts.get(session.host) === session) hosts.delete(session.host);
    for (let i = 0; i < session.copies.length; i += 1) session.copies[i].remove();
    delete session.host.dataset.etLive;
    session.host.style.removeProperty('--et-count');
    session.copies.length = 0;
  }

  /* Read the boxes first, then write: the loop never asks for a rectangle after it has
   * already touched styles. */
  function gather(session) {
    const box = measure(session);
    if (box.width < 8 || box.height < 8) return null;
    const view = session.view;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    let ux = 0;
    let uy = 0;
    let pull = 0;
    if (pointer.live) {
      const dx = pointer.x - cx;
      const dy = pointer.y - cy;
      const dist = Math.hypot(dx, dy);
      /* Which way is only ever unknown at the exact centre, where the lean is nil anyway.
       * How hard it pulls is measured from the edge of the heading, not its centre: the
       * reach is a ring drawn around the box, so a title wider than the radius leans as
       * soon as the pointer is beside it instead of only once it is on top of the glyphs. */
      if (dist) {
        ux = dx / dist;
        uy = dy / dist;
      }
      const gap = Math.hypot(
        Math.max(Math.abs(dx) - box.width / 2, 0),
        Math.max(Math.abs(dy) - box.height / 2, 0)
      );
      if (gap < view.radius) pull = smooth(1 - gap / view.radius);
    }
    const out = [];
    /* A pulse needs a direction even when there is no pointer to lean away from — arriving
     * by Tab is the whole point of it — so it lunges along the rest lean instead. */
    let kx = -ux;
    let ky = -uy;
    if (!kx && !ky) {
      const len = Math.hypot(view.restX, view.restY) || 1;
      kx = view.restX / len;
      ky = view.restY / len;
    }
    for (let k = 0; k < session.copies.length; k += 1) {
      const depth = (k + 1) / view.count;
      out.push([
        session.rest[k][0] - ux * view.offset * depth * pull + kx * view.reach * depth * session.kick,
        session.rest[k][1] - uy * view.offset * depth * pull + ky * view.reach * depth * session.kick
      ]);
    }
    return { targets: out, pull };
  }

  function tick(now) {
    frame = 0;
    const step = clock ? Math.min(64, Math.max(1, now - clock)) : 16;
    clock = now;
    const hidden = global.document.hidden;
    const read = [];
    hosts.forEach(session => {
      if (!session.host.isConnected || !session.copies.length) { drop(session); return; }
      read.push([session, gather(session)]);
    });
    let alive = 0;
    for (let i = 0; i < read.length; i += 1) {
      const session = read[i][0];
      const gathered = read[i][1];
      if (!gathered) { session.awake = false; continue; }
      const view = session.view;
      if (session.kick > 0) session.kick = Math.max(0, session.kick - step / KICK_MS);
      if (hidden) {
        /* A tab nobody is looking at neither moves nor paints a stack, and refuses to
         * claim it is resting — the lean it froze on the way out is still on screen and
         * has to be taken home when somebody comes back. */
        session.resting = false;
        continue;
      }
      /* Whether the stack sits where it rests with nothing pulling on it. Recorded here
       * because it is the answer to the much cheaper question every later pointer move
       * asks: is there anything in this room that still has to be moved? */
      session.resting = gathered.pull === 0 && session.kick === 0;
      let moved = 0;
      for (let k = 0; k < session.copies.length; k += 1) {
        const depth = (k + 1) / view.count;
        /* Deeper copies answer later, which is what makes the stack read as a trail
         * rather than as one block sliding around. */
        const ease = view.lag * (1 - depth * 0.35);
        const dx = gathered.targets[k][0] - session.cur[k][0];
        const dy = gathered.targets[k][1] - session.cur[k][1];
        session.cur[k][0] += dx * ease;
        session.cur[k][1] += dy * ease;
        moved = Math.max(moved, Math.abs(dx), Math.abs(dy));
      }
      /* Being near is not a reason to keep painting: a pointer parked beside a heading
       * has already pulled the stack to where it leans. Frames are for motion, so the
       * loop only stays awake while a copy is still more than a quarter pixel from the
       * place the pointer asked for — and while a click pulse is running out. */
      const busy = session.kick > 0 || moved > SETTLE;
      if (!busy && !session.awake) continue;
      session.awake = busy;
      if (busy) alive += 1;
      for (let k = 0; k < session.copies.length; k += 1) paint(session, k);
    }
    if (alive) frame = global.requestAnimationFrame(tick);
    else clock = 0;
  }

  function wake() {
    if (!mounted || frame || global.document.hidden || !hosts.size) return;
    let needed = false;
    hosts.forEach(session => {
      /* A stack that is not resting has work left even once the pointer has gone away —
       * and with no pointer nearby, nothing else would ever take it home. */
      if (session.kick > 0 || !session.resting || near(session)) needed = true;
    });
    if (!needed) return;
    clock = 0;
    frame = global.requestAnimationFrame(tick);
  }

  function kick(session) {
    session.kick = 1;
    wake();
  }

  function onMove(event) {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.live = true;
    wake();
  }

  function onDown(event) {
    if (!hosts.size) return;
    const x = event.clientX;
    const y = event.clientY;
    hosts.forEach(session => {
      const view = session.view;
      const box = session.box;
      if (x < box.x - view.reach || x > box.x + box.w + view.reach) return;
      if (y < box.y - view.reach || y > box.y + box.h + view.reach) return;
      kick(session);
    });
  }

  function onLeave(event) {
    if (event && event.relatedTarget) return;
    pointer.live = false;
    wake();
  }

  /* Keyboard parity without a focusable heading: arriving in the section by Tab gives the
   * same pulse a click does. */
  function onFocusIn(event) {
    if (!hosts.size) return;
    const node = event.target;
    if (!node || !node.closest) return;
    hosts.forEach(session => {
      const section = session.host.closest('section') || session.host;
      if (section.contains(node)) kick(session);
    });
  }

  function onVisibility() {
    /* Hidden work stops by itself: a frame that finds the tab hidden paints nothing and
     * asks for no more. Coming back is what has to be noticed, because the pointer is
     * gone, the stack is leaning wherever the last frozen frame left it, and `resting`
     * has been refusing to say yes the whole time. */
    if (global.document.hidden) pointer.live = false;
    wake();
  }

  function remeasure() {
    if (!mounted) return;
    hosts.forEach(session => {
      const before = session.view.count;
      session.view = look(session.host);
      session.rest = restTargets(session.view);
      session.host.style.setProperty('--et-count', String(session.view.count));
      while (session.copies.length > session.view.count) {
        session.copies.pop().remove();
        session.cur.pop();
      }
      while (session.copies.length < session.view.count) {
        session.copies.push(makeCopy(session.text, session.copies.length + 1));
        session.host.appendChild(session.copies[session.copies.length - 1]);
        session.cur.push(null);
      }
      for (let k = 0; k < session.copies.length; k += 1) {
        session.copies[k].style.setProperty('--et-i', String(k + 1));
        /* A copy that has just joined the stack joins it leaning, the same way a copy
         * adopted with the heading does. */
        if (!session.cur[k]) seat(session, k);
      }
      if (before !== session.view.count) wake();
      measure(session);
    });
  }

  /* The cached box is viewport space, so a scroll makes every one of them a lie. An
   * animating heading re-measures itself each frame; this is what keeps the cheaper
   * question — is the pointer close enough to bother at all — honest while the room
   * is being scrolled. */
  function recache() {
    boxes = 0;
    hosts.forEach(session => measure(session));
    wake();
  }

  function onScroll() {
    if (!mounted || boxes || !hosts.size) return;
    boxes = global.requestAnimationFrame(recache);
  }

  function sync(session) {
    const text = ownText(session.host);
    if (text === session.text) return true;
    if (!text) { drop(session); return false; }
    session.text = text;
    copyText(session, text);
    return true;
  }

  function scan(root) {
    if (!mounted || !root || !root.querySelector) return 0;
    /* The headings only exist in the room; everywhere else this leaves the subtree alone. */
    if (!root.querySelector(PAGE)) return 0;
    const found = root.querySelectorAll(SELECTOR);
    let added = 0;
    for (let i = 0; i < found.length; i += 1) {
      if (hosts.has(found[i])) continue;
      if (adopt(found[i])) added += 1;
    }
    return added;
  }

  function sweepDom() {
    sweep = 0;
    if (!mounted) return;
    const gone = [];
    hosts.forEach((session, host) => {
      if (!host.isConnected || !session.copies.length) gone.push(session);
      else if (!sync(session)) gone.push(session);
    });
    for (let i = 0; i < gone.length; i += 1) drop(gone[i]);
    scan(global.document.getElementById('main') || global.document.body);
    if (hosts.size) wake();
  }

  function schedule() {
    if (!mounted || sweep) return;
    sweep = global.requestAnimationFrame(sweepDom);
  }

  function mount(root) {
    if (blocked()) return false;
    if (!mounted) {
      mounted = true;
      const doc = global.document;
      doc.addEventListener('pointermove', onMove, { passive: true });
      doc.addEventListener('pointerdown', onDown, { passive: true });
      doc.addEventListener('pointerout', onLeave, { passive: true });
      doc.addEventListener('focusin', onFocusIn, { passive: true });
      doc.addEventListener('visibilitychange', onVisibility);
      global.addEventListener('resize', remeasure, { passive: true });
      global.addEventListener('scroll', onScroll, { passive: true, capture: true });
      if (!observer && global.MutationObserver) {
        observer = new global.MutationObserver(schedule);
        observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      }
    }
    const scope = root && root.querySelector ? root : global.document;
    const added = scan(scope);
    if (added) wake();
    return true;
  }

  function unmount() {
    const all = [];
    hosts.forEach(session => all.push(session));
    for (let i = 0; i < all.length; i += 1) drop(all[i]);
    hosts.clear();
    mounted = false;
    pointer.live = false;
    if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
    if (sweep) { global.cancelAnimationFrame(sweep); sweep = 0; }
    if (boxes) { global.cancelAnimationFrame(boxes); boxes = 0; }
    if (observer) { observer.disconnect(); observer = null; }
    const doc = global.document;
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('pointerdown', onDown);
    doc.removeEventListener('pointerout', onLeave);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('visibilitychange', onVisibility);
    global.removeEventListener('resize', remeasure);
    global.removeEventListener('scroll', onScroll, true);
    const leftovers = doc.querySelectorAll('.' + MARKER);
    for (let i = 0; i < leftovers.length; i += 1) leftovers[i].remove();
    const marked = doc.querySelectorAll('[data-et-live]');
    for (let i = 0; i < marked.length; i += 1) {
      delete marked[i].dataset.etLive;
      marked[i].style.removeProperty('--et-count');
    }
    return true;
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

  global.meTubeEchoText = {
    mount,
    unmount,
    refresh: schedule,
    remeasure,
    version: VERSION,
    isMounted: () => mounted,
    size: () => hosts.size,
    /* For the acceptance harness: whether frames are still being asked for, and where a
     * copy actually ended up. */
    state: () => ({
      frame: !!frame,
      pointer: { x: pointer.x, y: pointer.y, live: pointer.live },
      hosts: Array.from(hosts.values()).map(session => ({
        id: session.host.id || '',
        text: session.text.slice(0, 24),
        copies: session.copies.length,
        awake: session.awake,
        resting: session.resting,
        kick: session.kick,
        radius: session.view.radius,
        lag: session.view.lag,
        scale: session.view.scale,
        offsets: session.copies.map(copy => copy.style.transform || 'none')
      }))
    })
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
