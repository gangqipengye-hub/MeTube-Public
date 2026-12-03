/* Scene Dock — the background switcher magnifies toward the pointer.
 *
 * A single rAF loop eases per-button proximity into CSS variables that scale
 * and lift each control. Button centres are cached when the pointer enters,
 * on resize and when the dock box changes, so pointer moves never read layout.
 * Coarse pointers, narrow layouts and reduced motion keep the static dock.
 */
(function (global) {
  'use strict';
  if (global.meTubeSceneDock) return;

  const SELECTOR = '.scene-dock';
  const ACTIONS = '.scene-dock-actions';
  const BUTTON = '.scene-dock-button';
  const MAX_SCALE = 1.34;
  const RADIUS = 84;
  const LIFT = 6;
  const SMOOTH_MS = 85;
  const SNAP = 0.0015;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  const narrow = global.matchMedia ? global.matchMedia('(max-width: 700px)') : null;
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
    return false;
  }

  function restTarget() {
    return { scale: 1, lift: 0, glow: 0 };
  }

  function setEffect(item, current) {
    const scale = Number(current.scale.toFixed(4));
    const lift = Number(current.lift.toFixed(2));
    const glow = Number(current.glow.toFixed(4));
    const level = Math.round(glow * 20);
    if (scale === item.writtenScale && lift === item.writtenLift && glow === item.writtenGlow && level === item.writtenLevel) return;
    item.writtenScale = scale;
    item.writtenLift = lift;
    item.writtenGlow = glow;
    item.writtenLevel = level;
    item.el.style.setProperty('--dock-scale', scale.toFixed(4));
    item.el.style.setProperty('--dock-lift', `${lift.toFixed(2)}px`);
    item.el.style.setProperty('--dock-glow', glow.toFixed(4));
    if (level > 0) item.el.style.zIndex = String(1 + level);
    else item.el.style.removeProperty('z-index');
  }

  function measure(flow) {
    for (const item of flow.buttons) {
      const rect = item.el.getBoundingClientRect();
      item.visible = !item.el.hidden && rect.width > 0;
      item.x = rect.left + rect.width / 2;
      item.y = rect.top + rect.height / 2;
    }
  }

  function applyTargets(flow) {
    const active = flow.inside && flow.pointer !== null && !blocked();
    let changed = false;
    for (const item of flow.buttons) {
      const target = restTarget();
      if (active && item.visible) {
        const dx = flow.pointer.x - item.x;
        const dy = (flow.pointer.y - item.y) * 0.55;
        const influence = smoothstep(1 - Math.hypot(dx, dy) / RADIUS);
        target.scale = 1 + (MAX_SCALE - 1) * influence;
        target.lift = LIFT * influence;
        target.glow = influence;
      }
      if (target.scale !== item.target.scale || target.lift !== item.target.lift || target.glow !== item.target.glow) {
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
    for (const item of flow.buttons) {
      for (const key of ['scale', 'lift', 'glow']) {
        const delta = item.target[key] - item.current[key];
        if (Math.abs(delta) < SNAP) {
          item.current[key] = item.target[key];
        } else {
          item.current[key] += delta * k;
          if (Math.abs(item.target[key] - item.current[key]) < SNAP) item.current[key] = item.target[key];
          else busy = true;
        }
      }
      setEffect(item, item.current);
    }
    if (busy) {
      flow.frame = global.requestAnimationFrame(next => tick(flow, next));
    } else {
      flow.last = 0;
      flow.actions.classList.remove('is-dock-moving');
    }
  }

  function wake(flow) {
    if (!record || record !== flow || flow.frame) return;
    flow.last = 0;
    flow.actions.classList.add('is-dock-moving');
    flow.frame = global.requestAnimationFrame(next => tick(flow, next));
  }

  function markActive(flow) {
    const active = flow.inside && !blocked();
    if (active) flow.dock.setAttribute('data-dock-active', 'true');
    else flow.dock.removeAttribute('data-dock-active');
  }

  function refresh(flow, immediate) {
    if (record !== flow) return;
    measure(flow);
    markActive(flow);
    const changed = applyTargets(flow);
    if (immediate) {
      if (flow.frame) {
        global.cancelAnimationFrame(flow.frame);
        flow.frame = 0;
      }
      for (const item of flow.buttons) {
        item.current = { ...item.target };
        setEffect(item, item.current);
      }
      flow.last = 0;
      flow.actions.classList.remove('is-dock-moving');
      return;
    }
    if (changed) wake(flow);
  }

  function mount(root) {
    const dock = root && root.matches && root.matches(SELECTOR)
      ? root
      : root && root.querySelector
        ? root.querySelector(SELECTOR)
        : null;
    if (!dock) return 0;
    if (record && record.dock === dock) return record.buttons.length;
    unmount();
    const actions = dock.querySelector(ACTIONS);
    if (!actions) return 0;
    const buttons = [...actions.querySelectorAll(BUTTON)].map(el => ({
      el,
      target: restTarget(),
      current: restTarget(),
      x: 0,
      y: 0,
      visible: false,
      writtenScale: null,
      writtenLift: null,
      writtenGlow: null,
      writtenLevel: null
    }));
    if (!buttons.length) return 0;
    const flow = { dock, actions, buttons, frame: 0, last: 0, pointer: null, inside: false, cleanups: [] };

    const onEnter = event => {
      if (record !== flow) return;
      flow.inside = true;
      measure(flow);
      flow.pointer = { x: event.clientX, y: event.clientY };
      markActive(flow);
      if (applyTargets(flow)) wake(flow);
    };
    const onMove = event => {
      if (record !== flow) return;
      if (!flow.inside) {
        flow.inside = true;
        measure(flow);
      }
      flow.pointer = { x: event.clientX, y: event.clientY };
      markActive(flow);
      if (applyTargets(flow)) wake(flow);
    };
    const onLeave = () => {
      if (record !== flow) return;
      flow.inside = false;
      flow.pointer = null;
      markActive(flow);
      if (applyTargets(flow)) wake(flow);
    };
    const onResize = () => {
      if (record === flow) refresh(flow, false);
    };
    const onMedia = () => {
      if (record === flow) refresh(flow, true);
    };
    const onVisibility = () => {
      if (record === flow && global.document.hidden) onLeave();
    };

    actions.addEventListener('pointerenter', onEnter, { passive: true });
    actions.addEventListener('pointermove', onMove, { passive: true });
    actions.addEventListener('pointerleave', onLeave, { passive: true });
    global.addEventListener('resize', onResize, { passive: true });
    global.addEventListener('blur', onLeave);
    global.document.addEventListener('visibilitychange', onVisibility);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
    if (narrow && narrow.addEventListener) narrow.addEventListener('change', onMedia);

    let observer = null;
    if (typeof global.ResizeObserver === 'function') {
      observer = new global.ResizeObserver(onResize);
      observer.observe(dock);
      observer.observe(actions);
    }

    flow.cleanups.push(
      () => actions.removeEventListener('pointerenter', onEnter),
      () => actions.removeEventListener('pointermove', onMove),
      () => actions.removeEventListener('pointerleave', onLeave),
      () => global.removeEventListener('resize', onResize),
      () => global.removeEventListener('blur', onLeave),
      () => global.document.removeEventListener('visibilitychange', onVisibility),
      () => observer?.disconnect(),
      () => {
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMedia);
        if (coarse && coarse.removeEventListener) coarse.removeEventListener('change', onMedia);
        if (narrow && narrow.removeEventListener) narrow.removeEventListener('change', onMedia);
      }
    );

    record = flow;
    dock.classList.add('is-dock-ready');
    refresh(flow, true);
    return buttons.length;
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
    flow.dock.classList.remove('is-dock-ready');
    flow.dock.removeAttribute('data-dock-active');
    flow.actions.classList.remove('is-dock-moving');
    for (const item of flow.buttons) {
      item.el.style.removeProperty('--dock-scale');
      item.el.style.removeProperty('--dock-lift');
      item.el.style.removeProperty('--dock-glow');
      item.el.style.removeProperty('z-index');
    }
  }

  function boot() {
    mount(global.document);
  }

  global.meTubeSceneDock = { mount, unmount, refresh: () => record && refresh(record, true), version: '1.0.0' };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
