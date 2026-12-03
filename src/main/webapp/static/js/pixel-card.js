/* React Bits "PixelCard" adaptation: hovering or keyboard-focusing an artwork surface
 * sweeps a field of twinkling pixels across it, outwards from the pointer or from the
 * centre. The real link, its image, its duration chip and its click are untouched; the
 * field is one canvas that exists only while something is lighting it up, so a wall of
 * forty covers costs the same as one. Idempotent, self-mounting and fully reversible. */
(() => {
  'use strict';
  const global = window;
  if (global.meTubePixelCard) return;
  const VERSION = '1.0.0';
  /* The rows the pointer actually lands on: the orbit slide that is in front, and the
   * plain covers of the watch sidebar and the artwork rail. Every other video row on the
   * site is cloned into the orbit and its source is taken out of the layout, so a card
   * that measures nothing never gets a field. */
  const SELECTOR = '.video-card .cover, .artwork-card .artwork-thumb, .depth-carousel__card';
  const MARKER = 'pc-field';
  const EXPAND = 330;
  const COLLAPSE = 240;
  const SPREAD = 0.26;
  const MAX_CELLS = 900;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  let mounted = false;
  let observer = null;
  let sweep = 0;
  let record = null;

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const num = (style, name, fallback) => {
    const raw = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(raw) && raw > 0 ? raw : fallback;
  };
  const word = (style, name, fallback) => {
    const raw = (style.getPropertyValue(name) || '').trim();
    return raw || fallback;
  };
  function palette(style) {
    const raw = (style.getPropertyValue('--pc-colors') || '').trim();
    const out = [];
    raw.split(',').forEach(part => {
      const hex = part.trim();
      const hit = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
      if (hit) out.push([parseInt(hit[1], 16), parseInt(hit[2], 16), parseInt(hit[3], 16)]);
    });
    return out.length ? out : [[142, 233, 242], [106, 219, 176], [255, 255, 255]];
  }
  /* One stable pseudo-random per cell: the pattern must not crawl between frames or the
   * field looks like television noise instead of pixels popping in. */
  const noise = (i, j) => {
    let h = (i * 73856093) ^ (j * 19349663);
    h = (h ^ (h >> 13)) * 1274126177;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295;
  };
  const ease = t => 1 - Math.pow(1 - t, 3);

  /* A screen-blended field turns glitter on a dark cover into fog on a pale one: bright
   * pixels have nowhere brighter to go. So the picture decides which way its pixels move.
   * Its mean luminance is sampled once per image from the copy already on screen — the
   * same trick the lightbox dissolve uses — and the host is tagged so the stylesheet can
   * flip the palette and the blend together. */
  const TONES = new Map();
  const TONE_CACHE = 240;
  let probe = null;
  function lumaOf(img) {
    const key = img.currentSrc || img.src || '';
    if (!key) return null;
    if (TONES.has(key)) return TONES.get(key);
    if (!img.complete || !img.naturalWidth) return null;
    let tone = null;
    try {
      if (!probe) {
        probe = global.document.createElement('canvas');
        probe.width = 12;
        probe.height = 8;
      }
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        /* The probe is reused, and drawImage composites rather than replaces: without the
         * clear, a picture with soft edges would be measured against the last one. */
        ctx.clearRect(0, 0, probe.width, probe.height);
        ctx.drawImage(img, 0, 0, probe.width, probe.height);
        const data = ctx.getImageData(0, 0, probe.width, probe.height).data;
        let sum = 0;
        let seen = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 24) continue;
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          seen += 1;
        }
        if (seen) tone = sum / seen / 255 > 0.6 ? 'light' : 'dark';
      }
    } catch {
      /* A picture the canvas is not allowed to read leaves the host untagged, which is the
       * behaviour from before the probe existed rather than a wrong guess. */
      return null;
    }
    if (tone) {
      if (TONES.size > TONE_CACHE) TONES.clear();
      TONES.set(key, tone);
    }
    return tone;
  }
  function tagTone(host) {
    const img = host.querySelector ? host.querySelector('img') : null;
    const tone = img ? lumaOf(img) : null;
    if (tone) host.dataset.pcTone = tone;
    else delete host.dataset.pcTone;
    return tone;
  }

  function geometry(host, canvas) {
    const box = host.getBoundingClientRect();
    if (box.width < 24 || box.height < 18) return null;
    /* Before the style is read: the tag is what makes the palette below the right one. */
    tagTone(host);
    const style = global.getComputedStyle(host);
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    let cell = num(style, '--pc-cell', 9);
    const gap = num(style, '--pc-gap', 2);
    const cells = (size) => Math.max(1, Math.floor((box.height - gap) / (size + gap)))
      * Math.max(1, Math.floor((box.width - gap) / (size + gap)));
    if (cells(cell) > MAX_CELLS) cell = Math.max(3, Math.sqrt(box.width * box.height / MAX_CELLS) - gap);
    const cols = Math.max(1, Math.floor((box.width - gap) / (cell + gap)));
    const rows = Math.max(1, Math.floor((box.height - gap) / (cell + gap)));
    /* Only the backing store is sized here. The stylesheet stretches the canvas to the
     * host, which is what keeps the field whole on an orbit slide that is mid-slide: an
     * inline pixel width would freeze the box the moment the card started moving. */
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return {
      ctx,
      width: box.width,
      height: box.height,
      step: cell + gap,
      size: cell,
      cols,
      rows,
      colors: palette(style),
      speed: num(style, '--pc-speed', 1),
      opacity: Math.min(1, num(style, '--pc-opacity', 0.5)),
      shape: word(style, '--pc-shape', 'square'),
      glow: word(style, '--pc-glow', '0') === '1',
      follow: word(style, '--pc-origin', 'pointer') === 'pointer'
    };
  }

  function originOf(session, event) {
    const box = session.host.getBoundingClientRect();
    if (!event || !session.view.follow) {
      return { x: box.width / 2, y: box.height / 2, reach: halfDiagonal(box.width, box.height) / 2 };
    }
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    return { x, y, reach: reachFrom(x, y, box.width, box.height) };
  }
  const halfDiagonal = (w, h) => Math.sqrt(w * w + h * h);
  const reachFrom = (x, y, w, h) => Math.max(
    Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));

  function cellPath(view, x, y, s) {
    const { ctx, shape } = view;
    if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    if (shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(x + s / 2, y);
      ctx.lineTo(x + s, y + s / 2);
      ctx.lineTo(x + s / 2, y + s);
      ctx.lineTo(x, y + s / 2);
      ctx.closePath();
      ctx.fill();
      return;
    }
    ctx.fillRect(x, y, s, s);
  }

  function paint(session, elapsed, fill) {
    const view = session.view;
    const ctx = view.ctx;
    ctx.clearRect(0, 0, view.width, view.height);
    if (fill <= 0) return;
    const ox = session.origin.x;
    const oy = session.origin.y;
    const scale = 1 / (session.origin.reach || Math.hypot(view.width, view.height));
    const lit = [];
    for (let row = 0; row < view.rows; row += 1) {
      for (let col = 0; col < view.cols; col += 1) {
        const h = noise(col, row);
        const x = col * view.step;
        const y = row * view.step;
        const d = Math.hypot(x + view.size / 2 - ox, y + view.size / 2 - oy) * scale;
        const edge = (fill - d) / SPREAD;
        if (edge <= 0) continue;
        const threshold = 0.12 + h * 0.78;
        if (Math.min(1, edge) < threshold * 0.55) continue;
        const twinkle = 0.34 + 0.66 * Math.abs(Math.sin(
          elapsed * 0.0038 * view.speed * (0.6 + h * 0.8) + h * 6.283));
        const alpha = Math.min(1, edge / threshold) * twinkle * view.opacity;
        if (alpha < 0.03) continue;
        const pick = Math.min(view.colors.length - 1, (h * view.colors.length) | 0);
        lit.push([x, y, alpha, view.colors[pick]]);
      }
    }
    for (let i = 0; i < lit.length; i += 1) {
      const [x, y, alpha, color] = lit[i];
      const ink = 'rgba(' + color[0] + ',' + color[1] + ',' + color[2] + ',';
      if (view.glow) {
        ctx.fillStyle = ink + (alpha * 0.3).toFixed(3) + ')';
        cellPath(view, x - view.size * 0.45, y - view.size * 0.45, view.size * 1.9);
      }
      ctx.fillStyle = ink + alpha.toFixed(3) + ')';
      cellPath(view, x, y, view.size);
    }
  }

  function tick(session, now) {
    session.frame = global.requestAnimationFrame(t => tick(session, t));
    const elapsed = now - session.start;
    let fill;
    if (session.closing) {
      fill = 1 - ease(Math.min(1, elapsed / COLLAPSE));
      if (fill <= 0.001) {
        drop(session);
        return;
      }
    } else {
      fill = ease(Math.min(1, elapsed / EXPAND));
      if (session.pointer && session.view.follow) {
        const next = originOf(session, session.pointer);
        session.origin.x += (next.x - session.origin.x) * 0.35;
        session.origin.y += (next.y - session.origin.y) * 0.35;
        session.origin.reach = next.reach;
      }
    }
    if (global.document.hidden) return;
    paint(session, elapsed, fill);
  }

  /* An orbit slide behind the front one is still on screen but is not the picture the
   * pointer came for, and the preview rail already refuses it; the field agrees. */
  function hostOf(target) {
    const host = target && target.closest ? target.closest(SELECTOR) : null;
    if (host && host.matches('.depth-carousel__card') && host.getAttribute('aria-hidden') !== 'false') return null;
    return host;
  }

  function activate(host, trigger, event) {
    if (!mounted || !host || host.closest('[hidden]')) return null;
    if (record && record.host === host) {
      // Re-entered while the sweep was still collapsing: restart the fill instead of
      // fighting the fade-out for the same canvas.
      if (record.closing) {
        record.closing = false;
        record.trigger = trigger;
        record.start = global.performance.now();
        host.dataset.pcLive = trigger;
      }
      if (event && record.view.follow) record.pointer = event;
      return record;
    }
    if (record) drop(record);
    const canvas = global.document.createElement('canvas');
    canvas.className = MARKER;
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    const view = geometry(host, canvas);
    if (!view) {
      canvas.remove();
      return null;
    }
    record = {
      host,
      canvas,
      view,
      trigger,
      closing: false,
      start: global.performance.now(),
      frame: 0,
      pointer: event && view.follow ? event : null,
      origin: null
    };
    record.origin = originOf(record, view.follow ? event : null);
    host.dataset.pcLive = trigger;
    record.frame = global.requestAnimationFrame(t => tick(record, t));
    return record;
  }

  /* Take the canvas off the page straight away: two twinkling fields at once would read
   * as a glitch, and the sweep only ever follows the pointer. */
  function drop(session) {
    if (!session) return;
    if (session.frame) global.cancelAnimationFrame(session.frame);
    if (session.canvas) session.canvas.remove();
    delete session.host.dataset.pcLive;
    if (record === session) record = null;
  }

  function release(session = record) {
    if (!session || session.closing) return;
    session.closing = true;
    session.start = global.performance.now();
    session.trigger = null;
    delete session.host.dataset.pcLive;
  }

  function onOver(event) {
    const host = hostOf(event.target);
    if (!host) return;
    if (record && record.host === host && !record.closing) {
      if (record.view.follow) record.pointer = event;
      return;
    }
    activate(host, 'hover', event);
  }

  function onOut(event) {
    const host = hostOf(event.target);
    if (!host || !record || record.host !== host || record.closing) return;
    if (host.contains(event.relatedTarget)) return;
    release(record);
  }

  function onMove(event) {
    if (!record || record.closing || !record.view.follow) return;
    record.pointer = event;
  }

  function onFocusIn(event) {
    const host = hostOf(event.target);
    if (!host || (record && record.host === host && !record.closing)) return;
    activate(host, 'focus', null);
  }

  function onFocusOut(event) {
    const host = hostOf(event.target);
    if (host && record && record.host === host && record.trigger === 'focus') release(record);
  }

  /* The hover preview is a later child of the same cover and carries the same z-index,
   * and a tie goes to DOM order: without the hoist the video fades in over the field and
   * the pixels vanish exactly when the preview starts. Appending keeps the canvas on top
   * of the artwork it brightens while the badges, which out-rank it, stay above. */
  function hoist(session) {
    const host = session.host;
    if (host.lastElementChild !== session.canvas) host.appendChild(session.canvas);
  }

  function sweepDom() {
    sweep = 0;
    if (!mounted || !record) return;
    if (!record.host.isConnected || record.host.offsetWidth === 0) drop(record);
    else hoist(record);
  }

  function schedule() {
    if (!mounted || sweep || !record) return;
    sweep = global.requestAnimationFrame(sweepDom);
  }

  function remeasure() {
    if (!mounted || !record || record.closing) return;
    const view = geometry(record.host, record.canvas);
    if (!view) {
      drop(record);
      return;
    }
    record.view = view;
    record.origin = originOf(record, record.pointer && view.follow ? record.pointer : null);
  }

  function onVisibility() {
    if (global.document.hidden && record && !record.closing) release(record);
  }

  function mount() {
    if (blocked() || mounted) return mounted;
    mounted = true;
    const doc = global.document;
    doc.addEventListener('pointerover', onOver, { passive: true });
    doc.addEventListener('pointerout', onOut, { passive: true });
    doc.addEventListener('pointermove', onMove, { passive: true });
    doc.addEventListener('focusin', onFocusIn, { passive: true });
    doc.addEventListener('focusout', onFocusOut, { passive: true });
    doc.addEventListener('visibilitychange', onVisibility);
    global.addEventListener('resize', remeasure, { passive: true });
    if (!observer && global.MutationObserver) {
      observer = new global.MutationObserver(schedule);
      observer.observe(doc.body, { childList: true, subtree: true });
    }
    return true;
  }

  function unmount() {
    drop(record);
    mounted = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (sweep) {
      global.cancelAnimationFrame(sweep);
      sweep = 0;
    }
    const doc = global.document;
    doc.removeEventListener('pointerover', onOver);
    doc.removeEventListener('pointerout', onOut);
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.removeEventListener('visibilitychange', onVisibility);
    global.removeEventListener('resize', remeasure);
    const leftovers = doc.querySelectorAll('.' + MARKER);
    for (let i = 0; i < leftovers.length; i += 1) leftovers[i].remove();
    const tagged = doc.querySelectorAll('[data-pc-tone]');
    for (let i = 0; i < tagged.length; i += 1) delete tagged[i].dataset.pcTone;
  }

  function onMedia() {
    if (blocked()) unmount();
    else mount();
  }

  function boot() {
    mount();
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
  }

  global.meTubePixelCard = {
    mount,
    unmount,
    refresh: schedule,
    remeasure,
    version: VERSION,
    isMounted: () => mounted,
    activeHost: () => (record && !record.closing ? record.host : null)
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
