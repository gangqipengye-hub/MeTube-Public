/* Glare Hover — a soft pointer-following sheen on real dark surfaces.
 *
 * Concept adapted from React Bits Glare Hover:
 * https://reactbits.dev/components/glare-hover
 * Clean-room implementation; no React Bits source is copied. One
 * aria-hidden child layer is inserted; links, forms, covers and player
 * controls keep their own stacking and behaviour.
 */
(function (global) {
  'use strict';

  const LAYER = 'glare-hover__layer';
  const fine = global.matchMedia ? global.matchMedia('(hover: hover) and (pointer: fine)') : null;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const instances = new WeakMap();
  const bound = new WeakSet();

  function enabled() {
    return (!fine || fine.matches) && !(reduced && reduced.matches);
  }

  function layerFor(host) {
    const direct = Array.from(host.children).find(child => child.classList.contains(LAYER));
    if (direct) return direct;
    const layer = host.ownerDocument.createElement('span');
    layer.className = LAYER;
    layer.setAttribute('aria-hidden', 'true');
    host.insertBefore(layer, host.firstChild);
    return layer;
  }

  function pointAt(host, x, y) {
    const box = host.getBoundingClientRect();
    host.style.setProperty('--gh-x', `${box.width ? (((x - box.left) / box.width) * 100).toFixed(2) : 50}%`);
    host.style.setProperty('--gh-y', `${box.height ? (((y - box.top) / box.height) * 100).toFixed(2) : 50}%`);
  }

  function center(host) {
    host.style.setProperty('--gh-x', '50%');
    host.style.setProperty('--gh-y', '50%');
  }

  function bind(host) {
    if (bound.has(host)) return null;
    bound.add(host);
    host.classList.add('glare-host');
    const layer = layerFor(host);

    const enter = event => {
      if (!enabled()) return;
      host.classList.add('is-glaring');
      pointAt(host, event.clientX, event.clientY);
    };
    const move = event => {
      if (!enabled() || event.pointerType === 'touch') return;
      host.classList.add('is-glaring');
      pointAt(host, event.clientX, event.clientY);
    };
    const leave = () => host.classList.remove('is-glaring');
    const focusIn = () => {
      if (!enabled()) return;
      host.classList.add('is-glaring');
      center(host);
    };
    const focusOut = event => {
      if (!event.relatedTarget || !host.contains(event.relatedTarget)) leave();
    };
    const onMotion = () => { if (!enabled()) leave(); };

    host.addEventListener('pointerenter', enter, { passive: true });
    host.addEventListener('pointermove', move, { passive: true });
    host.addEventListener('pointerleave', leave);
    host.addEventListener('pointercancel', leave);
    host.addEventListener('focusin', focusIn);
    host.addEventListener('focusout', focusOut);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMotion);
    if (fine && fine.addEventListener) fine.addEventListener('change', onMotion);

    return () => {
      host.removeEventListener('pointerenter', enter);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('pointercancel', leave);
      host.removeEventListener('focusin', focusIn);
      host.removeEventListener('focusout', focusOut);
      if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onMotion);
      if (fine && fine.removeEventListener) fine.removeEventListener('change', onMotion);
      host.classList.remove('glare-host', 'is-glaring');
      host.style.removeProperty('--gh-x');
      host.style.removeProperty('--gh-y');
      layer.remove();
      bound.delete(host);
    };
  }

  function hostsIn(root) {
    if (!root) return [];
    const hosts = [];
    if (root.matches && root.matches('[data-glare]')) hosts.push(root);
    if (root.querySelectorAll) root.querySelectorAll('[data-glare]').forEach(host => hosts.push(host));
    return hosts;
  }

  function mount(root) {
    if (!root) return 0;
    const hosts = hostsIn(root);
    const existing = instances.get(root);
    if (existing && existing.hosts.length === hosts.length && existing.hosts.every((host, index) => host === hosts[index])) return hosts.length;
    if (existing) {
      existing.cleanups.forEach(cleanup => cleanup());
      instances.delete(root);
    }
    const cleanups = [];
    for (const host of hosts) {
      const cleanup = bind(host);
      if (cleanup) cleanups.push(cleanup);
    }
    instances.set(root, { hosts, cleanups });
    return hosts.length;
  }

  function unmount(root) {
    const record = instances.get(root);
    if (!record) return;
    record.cleanups.forEach(cleanup => cleanup());
    instances.delete(root);
  }

  global.meTubeGlare = { mount, unmount, version: '1.0.0' };
})(window);
