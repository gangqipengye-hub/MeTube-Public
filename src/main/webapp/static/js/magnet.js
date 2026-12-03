/* Magnet — a small pointer pull for real call-to-action controls.
 *
 * Concept adapted from React Bits Magnet:
 * https://reactbits.dev/animations/magnet
 * Clean-room implementation; no React Bits source is copied. The element is
 * only translated a few pixels, so its href, submit behaviour, focus ring and
 * keyboard activation stay owned by the original control.
 */
(function (global) {
  'use strict';

  const fine = global.matchMedia ? global.matchMedia('(hover: hover) and (pointer: fine)') : null;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const instances = new WeakMap();
  const bound = new WeakSet();
  const PULL_X = 9;
  const PULL_Y = 7;

  function enabled() {
    return (!fine || fine.matches) && !(reduced && reduced.matches);
  }

  function reset(element) {
    element.classList.remove('is-magnet-active');
    element.style.removeProperty('transform');
  }

  function bind(element) {
    if (bound.has(element)) return null;
    bound.add(element);
    element.classList.add('magnet-surface');

    let frame = 0;
    let point = null;

    const stop = () => {
      if (frame) {
        global.cancelAnimationFrame(frame);
        frame = 0;
      }
      point = null;
      reset(element);
    };

    const apply = () => {
      frame = 0;
      if (!point || !element.isConnected || !enabled()) {
        reset(element);
        return;
      }
      if (element.matches(':disabled,[aria-disabled="true"]')) {
        reset(element);
        return;
      }
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) {
        reset(element);
        return;
      }
      const relativeX = (point.x - box.left - box.width / 2) / (box.width / 2);
      const relativeY = (point.y - box.top - box.height / 2) / (box.height / 2);
      const x = Math.max(-1, Math.min(1, relativeX)) * PULL_X;
      const y = Math.max(-1, Math.min(1, relativeY)) * PULL_Y;
      element.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      element.classList.add('is-magnet-active');
    };

    const move = event => {
      if (event.pointerType === 'touch' || !enabled()) {
        stop();
        return;
      }
      point = { x: event.clientX, y: event.clientY };
      if (!frame) frame = global.requestAnimationFrame(apply);
    };

    const enter = event => {
      if (!enabled() || element.matches(':disabled,[aria-disabled="true"]')) return;
      element.classList.add('is-magnet-active');
      move(event);
    };

    const leave = () => stop();
    const onMotion = () => { if (!enabled()) stop(); };

    element.addEventListener('pointerenter', enter, { passive: true });
    element.addEventListener('pointermove', move, { passive: true });
    element.addEventListener('pointerleave', leave);
    element.addEventListener('pointercancel', leave);
    element.addEventListener('blur', leave);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotion);
    if (fine && fine.addEventListener) fine.addEventListener('change', onMotion);

    return () => {
      stop();
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('pointercancel', leave);
      element.removeEventListener('blur', leave);
      if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotion);
      if (fine && fine.removeEventListener) fine.removeEventListener('change', onMotion);
      element.classList.remove('magnet-surface');
      bound.delete(element);
    };
  }

  function elementsIn(root) {
    if (!root) return [];
    const elements = [];
    if (root.matches && root.matches('[data-magnet]')) elements.push(root);
    if (root.querySelectorAll) root.querySelectorAll('[data-magnet]').forEach(element => elements.push(element));
    return elements;
  }

  function mount(root) {
    if (!root) return 0;
    const elements = elementsIn(root);
    const existing = instances.get(root);
    if (existing && existing.elements.length === elements.length && existing.elements.every((element, index) => element === elements[index])) return elements.length;
    if (existing) {
      existing.cleanups.forEach(cleanup => cleanup());
      instances.delete(root);
    }
    const cleanups = [];
    for (const element of elements) {
      const cleanup = bind(element);
      if (cleanup) cleanups.push(cleanup);
    }
    instances.set(root, { elements, cleanups });
    return elements.length;
  }

  function unmount(root) {
    const record = instances.get(root);
    if (!record) return;
    record.cleanups.forEach(cleanup => cleanup());
    instances.delete(root);
  }

  global.meTubeMagnet = { mount, unmount, version: '1.0.0' };
})(window);
