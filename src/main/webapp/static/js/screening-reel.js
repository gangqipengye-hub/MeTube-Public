/* Screening Reel — a scroll-linked media frame that opens to full bleed.
 *
 * Progress comes from cached document geometry, so scrolling never reads
 * layout. One loop eases the value and writes clip-path, scale and caption
 * opacity only while it is still moving. Coarse pointers, narrow screens and
 * reduced motion get the fully opened frame as a static banner.
 */
(function (global) {
  'use strict';
  if (global.meTubeScreeningReel) return;

  const SELECTOR = '[data-screening-reel]';
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const compact = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse), (max-width: 760px)') : null;
  const START_W = 44;
  const START_H = 62;
  const START_R = 24;
  const ZOOM = 1.35;
  const DISTANCE = 1.2;
  const HOLD = 0.35;
  const SMOOTH_MS = 110;
  const SNAP = 0.0006;
  let record = null;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const scrollY = () => global.scrollY || global.pageYOffset || 0;
  const smoothstep = (edge0, edge1, value) => {
    const t = clamp((value - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function reducedMotion() {
    return !!(reduced && reduced.matches);
  }

  function staticMode() {
    return reducedMotion() || !!(compact && compact.matches);
  }

  function offsetChain(element, property) {
    let value = 0;
    let node = element;
    while (node) {
      value += node[property] || 0;
      node = node.offsetParent;
    }
    return value;
  }

  function stickyOffset(stage) {
    try {
      const top = parseFloat(global.getComputedStyle(stage).top);
      return Number.isFinite(top) ? top : 72;
    } catch (error) {
      return 72;
    }
  }

  function read(host) {
    const find = selector => host.querySelector(selector);
    return {
      host,
      track: find('[data-reel-track]'),
      stage: find('[data-reel-stage]'),
      frame: find('[data-reel-frame]'),
      media: find('[data-reel-media]'),
      scrim: find('[data-reel-scrim]'),
      title: find('[data-reel-title]'),
      hint: find('[data-reel-hint]'),
      overlay: find('[data-reel-overlay]'),
      top: 0,
      stageH: 0,
      sticky: 72,
      span: 1,
      target: 0,
      current: 0,
      mode: '',
      signature: '',
      open: null
    };
  }

  function measure(entry) {
    if (!entry.track || !entry.stage) return;
    entry.stageH = entry.stage.offsetHeight || 0;
    entry.top = offsetChain(entry.track, 'offsetTop');
    entry.sticky = stickyOffset(entry.stage);
    entry.span = Math.max(1, entry.stageH * DISTANCE);
    entry.track.style.height = `${Math.round(entry.stageH * (1 + DISTANCE + HOLD))}px`;
  }

  function progressOf(entry) {
    if (!entry.stageH) return 0;
    return clamp((scrollY() + entry.sticky - entry.top) / entry.span, 0, 1);
  }

  function write(entry, value, force) {
    if (!entry.frame || !entry.media) return;
    const p = clamp(Number.isFinite(value) ? value : 0, 0, 1);
    const e = smoothstep(0, 1, p);
    const width = START_W + (100 - START_W) * e;
    const height = START_H + (100 - START_H) * e;
    const ix = Math.max(0, (100 - width) / 2);
    const iy = Math.max(0, (100 - height) / 2);
    const radius = START_R * (1 - e);
    const out = smoothstep(0.4, 0.88, p);
    const inn = smoothstep(0.68, 1, p);
    const signature = [
      ix.toFixed(2), iy.toFixed(2), radius.toFixed(1), e.toFixed(3),
      out.toFixed(3), inn.toFixed(3)
    ].join('|');
    if (!force && signature === entry.signature) return;
    entry.signature = signature;

    entry.frame.style.clipPath = `inset(${iy.toFixed(2)}% ${ix.toFixed(2)}% ${iy.toFixed(2)}% ${ix.toFixed(2)}% round ${radius.toFixed(1)}px)`;
    entry.media.style.transform = `scale(${(ZOOM + (1 - ZOOM) * e).toFixed(3)})`;
    if (entry.scrim) entry.scrim.style.opacity = (0.72 * e).toFixed(3);
    if (entry.title) {
      entry.title.style.opacity = (1 - out).toFixed(3);
      entry.title.style.transform = `translate3d(0, ${(-28 * out).toFixed(1)}px, 0) scale(${(1 + 0.06 * out).toFixed(3)})`;
    }
    if (entry.hint) {
      const gone = smoothstep(0, 0.12, p);
      entry.hint.style.opacity = (1 - gone).toFixed(3);
      entry.hint.style.transform = `translate3d(0, ${(8 * gone).toFixed(1)}px, 0)`;
    }
    if (entry.overlay) {
      entry.overlay.style.opacity = inn.toFixed(3);
      entry.overlay.style.transform = `translate3d(0, ${(18 * (1 - inn)).toFixed(1)}px, 0)`;
      const open = inn > 0.55;
      if (open !== entry.open) {
        entry.open = open;
        entry.overlay.classList.toggle('is-open', open);
        entry.overlay.toggleAttribute('inert', !open);
      }
    }
    entry.host.classList.toggle('is-expanded', p > 0.995);
  }

  function tick(flow, timestamp) {
    if (record !== flow) return;
    flow.frame = 0;
    if (staticMode()) return;
    const dt = flow.last ? clamp(timestamp - flow.last, 4, 48) : 16.67;
    flow.last = timestamp;
    const k = 1 - Math.exp(-dt / SMOOTH_MS);
    let busy = false;
    for (const entry of flow.entries) {
      if (entry.mode !== 'scroll') continue;
      entry.current += (entry.target - entry.current) * k;
      if (Math.abs(entry.target - entry.current) < SNAP) entry.current = entry.target;
      else busy = true;
      write(entry, entry.current, false);
    }
    if (busy) flow.frame = global.requestAnimationFrame(next => tick(flow, next));
    else flow.last = 0;
  }

  function wake(flow) {
    if (!record || record !== flow || flow.frame || staticMode()) return;
    flow.frame = global.requestAnimationFrame(next => tick(flow, next));
  }

  function syncMode(flow) {
    const isStatic = staticMode();
    if (isStatic && flow.frame) {
      global.cancelAnimationFrame(flow.frame);
      flow.frame = 0;
      flow.last = 0;
    }
    for (const entry of flow.entries) {
      const mode = isStatic ? 'static' : 'scroll';
      if (entry.mode === mode) continue;
      entry.mode = mode;
      entry.host.classList.toggle('is-static', isStatic);
      entry.host.classList.toggle('is-scroll', !isStatic);
      if (isStatic) {
        entry.track?.style.removeProperty('height');
        entry.target = 1;
        entry.current = 1;
        write(entry, 1, true);
      } else {
        measure(entry);
        entry.target = progressOf(entry);
        entry.current = entry.target;
        write(entry, entry.current, true);
      }
    }
    if (!isStatic) wake(flow);
  }

  function remeasure(flow) {
    if (staticMode()) return;
    for (const entry of flow.entries) {
      if (entry.mode !== 'scroll') continue;
      measure(entry);
      entry.target = progressOf(entry);
      entry.current = entry.target;
      write(entry, entry.current, true);
    }
  }

  function mount(root) {
    unmount();
    if (!root || !root.querySelectorAll) return 0;
    const hosts = [...root.querySelectorAll(SELECTOR)];
    if (!hosts.length) return 0;
    const flow = { root, entries: [], frame: 0, last: 0, cleanups: [] };

    for (const host of hosts) {
      const entry = read(host);
      if (!entry.track || !entry.stage || !entry.frame || !entry.media) continue;
      host.classList.add('is-reel-ready');
      flow.entries.push(entry);
    }
    if (!flow.entries.length) return 0;

    const onScroll = () => {
      if (staticMode() || !record || record !== flow) return;
      let changed = false;
      for (const entry of flow.entries) {
        const target = progressOf(entry);
        if (Math.abs(target - entry.target) < 0.00001) continue;
        entry.target = target;
        changed = true;
      }
      if (changed) wake(flow);
    };
    const onResize = () => {
      if (record === flow) remeasure(flow);
    };
    const onContent = () => {
      if (record === flow) remeasure(flow);
    };
    const onMode = () => {
      if (record === flow) syncMode(flow);
    };
    const onFonts = () => {
      if (record !== flow) return;
      remeasure(flow);
      onScroll();
    };

    global.addEventListener('scroll', onScroll, { passive: true });
    global.addEventListener('resize', onResize, { passive: true });
    root.addEventListener('load', onContent, true);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMode);
    if (compact && compact.addEventListener) compact.addEventListener('change', onMode);
    if (global.document && global.document.fonts && global.document.fonts.ready) {
      global.document.fonts.ready.then(onFonts).catch(() => {});
    }
    let observer = null;
    if (typeof global.ResizeObserver === 'function') {
      observer = new global.ResizeObserver(() => {
        if (record === flow) remeasure(flow);
      });
      observer.observe(root);
    }
    flow.cleanups.push(
      () => global.removeEventListener('scroll', onScroll),
      () => global.removeEventListener('resize', onResize),
      () => root.removeEventListener('load', onContent, true),
      () => observer?.disconnect(),
      () => {
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMode);
        if (compact && compact.removeEventListener) compact.removeEventListener('change', onMode);
      }
    );

    record = flow;
    for (const entry of flow.entries) {
      entry.host.classList.add('is-reel-ready');
      entry.mode = '';
    }
    syncMode(flow);
    return flow.entries.length;
  }

  function unmount(root) {
    if (!record) return;
    if (root && record.root !== root) return;
    const flow = record;
    record = null;
    if (flow.frame) {
      global.cancelAnimationFrame(flow.frame);
      flow.frame = 0;
    }
    flow.cleanups.forEach(cleanup => cleanup());
    for (const entry of flow.entries) {
      entry.host.classList.remove('is-reel-ready', 'is-scroll', 'is-static', 'is-expanded');
      entry.track?.style.removeProperty('height');
      entry.frame?.style.removeProperty('clip-path');
      entry.media?.style.removeProperty('transform');
      entry.scrim?.style.removeProperty('opacity');
      entry.title?.style.removeProperty('opacity');
      entry.title?.style.removeProperty('transform');
      entry.hint?.style.removeProperty('opacity');
      entry.hint?.style.removeProperty('transform');
      entry.overlay?.style.removeProperty('opacity');
      entry.overlay?.style.removeProperty('transform');
      entry.overlay?.classList.remove('is-open');
      entry.overlay?.setAttribute('inert', '');
    }
  }

  global.meTubeScreeningReel = { mount, unmount, version: '1.1.0' };
})(window);
