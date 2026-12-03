/* Line Sidebar — navigation rows ease toward the pointer.
 *
 * One rAF loop eases a per-link proximity value that CSS uses for a small
 * horizontal shift, an icon scale and a right-edge marker. Geometry is cached
 * on entry, resize and mutation, so pointer moves never read layout. Coarse
 * pointers, narrow layouts, the collapsed rail and reduced motion keep the
 * static active state.
 */
(function (global) {
  'use strict';
  if (global.meTubeLineSidebar) return;

  const SELECTOR = '[data-line-sidebar]';
  const ITEM = 'a[data-nav]';
  const BASE_ACTIVE = 0.35;
  const RADIUS = 120;
  const SMOOTH_MS = 90;
  const SNAP = 0.0015;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  const narrow = global.matchMedia ? global.matchMedia('(max-width: 900px)') : null;
  let record = null;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function smoothstep(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function blocked() {
    if (reduced && reduced.matches) return true;
    if (coarse && coarse.matches) return true;
    if (narrow && narrow.matches) return true;
    return !!(global.document && global.document.body && global.document.body.classList.contains('sidebar-collapsed'));
  }

  function baseFor(item) {
    return item.el.classList.contains('active') ? BASE_ACTIVE : 0;
  }

  function setEffect(item, value) {
    const next = Number(value.toFixed(4));
    if (next === item.written) return;
    item.written = next;
    item.el.style.setProperty('--ls-effect', next.toFixed(4));
  }

  function measure(flow) {
    const navRect = flow.nav.getBoundingClientRect();
    flow.top = navRect.top;
    for (const item of flow.items) {
      const rect = item.el.getBoundingClientRect();
      item.visible = !item.el.hidden && rect.height > 0;
      item.center = rect.top - navRect.top + rect.height / 2;
      item.base = item.visible ? baseFor(item) : 0;
    }
  }

  function applyTargets(flow) {
    const active = flow.inside && flow.pointer !== null && !blocked();
    let changed = false;
    for (const item of flow.items) {
      let target = item.visible ? item.base : 0;
      if (active && item.visible) {
        const distance = Math.abs(flow.pointer - item.center);
        target = Math.max(target, smoothstep(1 - distance / RADIUS));
      }
      if (target !== item.target) {
        item.target = target;
        changed = true;
      }
    }
    return changed;
  }

  function tick(flow, timestamp) {
    if (record !== flow) return;
    flow.frame = 0;
    if (flow.last && timestamp - flow.last > 0 && timestamp - flow.last < 7.5) {
      flow.frame = global.requestAnimationFrame(next => tick(flow, next));
      return;
    }
    const dt = flow.last ? clamp(timestamp - flow.last, 4, 48) : 8.333;
    flow.last = timestamp;
    const k = 1 - Math.exp(-dt / SMOOTH_MS);
    let busy = false;
    for (const item of flow.items) {
      const delta = item.target - item.current;
      if (Math.abs(delta) < SNAP) {
        item.current = item.target;
      } else {
        item.current += delta * k;
        if (Math.abs(item.target - item.current) < SNAP) item.current = item.target;
        else busy = true;
      }
      setEffect(item, item.current);
    }
    if (busy) {
      flow.frame = global.requestAnimationFrame(next => tick(flow, next));
    } else {
      flow.last = 0;
      flow.nav.classList.remove('is-line-moving');
    }
  }

  function wake(flow) {
    if (!record || record !== flow || flow.frame) return;
    flow.last = 0;
    flow.nav.classList.add('is-line-moving');
    flow.frame = global.requestAnimationFrame(next => tick(flow, next));
  }

  function refresh(flow, immediate) {
    if (record !== flow) return;
    measure(flow);
    const changed = applyTargets(flow);
    if (immediate) {
      if (flow.frame) {
        global.cancelAnimationFrame(flow.frame);
        flow.frame = 0;
      }
      for (const item of flow.items) {
        item.current = item.target;
        setEffect(item, item.current);
      }
      flow.last = 0;
      flow.nav.classList.remove('is-line-moving');
      return;
    }
    if (changed) wake(flow);
  }

  function mount(root) {
    const nav = root && root.matches && root.matches(SELECTOR)
      ? root
      : root && root.querySelector
        ? root.querySelector(SELECTOR)
        : null;
    if (!nav) return 0;
    if (record && record.nav === nav) return record.items.length;
    unmount();
    const items = [...nav.children]
      .filter(node => node.matches && node.matches(ITEM))
      .map(el => {
        const marker = nav.ownerDocument.createElement('span');
        marker.className = 'ls-marker';
        marker.setAttribute('aria-hidden', 'true');
        el.appendChild(marker);
        return { el, marker, target: 0, current: 0, base: 0, center: 0, visible: false, written: null };
      });
    if (!items.length) return 0;
    const flow = { nav, items, frame: 0, last: 0, pointer: null, inside: false, top: 0, cleanups: [] };

    const onEnter = event => {
      if (record !== flow) return;
      flow.inside = true;
      measure(flow);
      flow.pointer = event.clientY - flow.top;
      if (applyTargets(flow)) wake(flow);
    };
    const onMove = event => {
      if (record !== flow) return;
      if (!flow.inside) {
        flow.inside = true;
        measure(flow);
      }
      flow.pointer = event.clientY - flow.top;
      if (applyTargets(flow)) wake(flow);
    };
    const onLeave = () => {
      if (record !== flow) return;
      flow.inside = false;
      flow.pointer = null;
      if (applyTargets(flow)) wake(flow);
    };
    const onResize = () => {
      if (record === flow) refresh(flow, false);
    };
    const onMedia = () => {
      if (record === flow) refresh(flow, true);
    };
    const onToggle = event => {
      if (record !== flow || !event.target.closest || !event.target.closest('[data-action="toggle-sidebar"]')) return;
      const run = () => refresh(flow, true);
      if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(run);
      else global.setTimeout(run, 0);
    };
    const onMutation = mutations => {
      if (record !== flow) return;
      if (mutations.every(mutation => mutation.target === flow.nav && mutation.attributeName === 'class')) return;
      refresh(flow, false);
    };

    nav.addEventListener('pointerenter', onEnter, { passive: true });
    nav.addEventListener('pointermove', onMove, { passive: true });
    nav.addEventListener('pointerleave', onLeave, { passive: true });
    global.addEventListener('resize', onResize, { passive: true });
    global.document.addEventListener('click', onToggle);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
    if (narrow && narrow.addEventListener) narrow.addEventListener('change', onMedia);

    let observer = null;
    if (typeof global.ResizeObserver === 'function') {
      observer = new global.ResizeObserver(onResize);
      observer.observe(nav);
    }
    let mutations = null;
    if (typeof global.MutationObserver === 'function') {
      mutations = new global.MutationObserver(onMutation);
      mutations.observe(nav, { attributes: true, subtree: true, attributeFilter: ['class', 'hidden'] });
    }

    flow.cleanups.push(
      () => nav.removeEventListener('pointerenter', onEnter),
      () => nav.removeEventListener('pointermove', onMove),
      () => nav.removeEventListener('pointerleave', onLeave),
      () => global.removeEventListener('resize', onResize),
      () => global.document.removeEventListener('click', onToggle),
      () => observer?.disconnect(),
      () => mutations?.disconnect(),
      () => {
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMedia);
        if (coarse && coarse.removeEventListener) coarse.removeEventListener('change', onMedia);
        if (narrow && narrow.removeEventListener) narrow.removeEventListener('change', onMedia);
      }
    );

    record = flow;
    nav.classList.add('is-line-ready');
    measure(flow);
    for (const item of flow.items) {
      item.target = item.visible ? item.base : 0;
      item.current = item.target;
      setEffect(item, item.current);
    }
    return items.length;
  }

  function unmount() {
    if (!record) return;
    const flow = record;
    record = null;
    if (flow.frame) {
      global.cancelAnimationFrame(flow.frame);
      flow.frame = 0;
    }
    flow.cleanups.forEach(cleanup => cleanup());
    flow.nav.classList.remove('is-line-ready', 'is-line-moving');
    for (const item of flow.items) {
      item.el.style.removeProperty('--ls-effect');
      item.marker.remove();
    }
  }

  global.meTubeLineSidebar = { mount, unmount, version: '1.0.1' };
})(window);
