/* Local, decorative pointer highlights for the home hero controls.
 * Uses delegation because carousel slides replace their buttons. No events
 * are cancelled and the existing Magnet/cover interactions retain transforms.
 */
(function (global) {
  'use strict';
  const targetSelector = '.home-experience .spotlight-actions a, .home-experience .spotlight-actions button, .home-experience .feature-pagination button, .home-experience .depth-open-video, .home-experience .depth-view-toggle button, .home-experience .depth-autoplay, .home-experience .depth-carousel__arrow';
  const roots = new WeakMap();
  const fine = global.matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = global.matchMedia('(prefers-reduced-motion: reduce)');
  const enabled = () => fine.matches && !reduced.matches;

  function mount(root) {
    if (!root || roots.has(root)) return;
    const active = new Map();
    let frame = 0, pending = null;
    const targetOf = node => {
      const host = node?.closest?.(targetSelector);
      return host && root.contains(host) && !host.disabled ? host : null;
    };
    const destroy = host => {
      const layer = active.get(host);
      if (!layer) return;
      layer.remove();
      host.classList.remove('mti-target', 'mti-lit');
      host.style.removeProperty('--mti-x');
      host.style.removeProperty('--mti-y');
      active.delete(host);
    };
    const sweep = () => {
      for (const host of active.keys()) if (!root.contains(host)) destroy(host);
    };
    const show = host => {
      if (!host || !enabled()) return;
      sweep();
      if (!active.has(host)) {
        const layer = host.ownerDocument.createElement('span');
        layer.className = 'mti-sheen';
        layer.setAttribute('aria-hidden', 'true');
        host.appendChild(layer);
        active.set(host, layer);
        host.classList.add('mti-target');
      }
      host.classList.add('mti-lit');
    };
    const paint = () => {
      frame = 0;
      if (!pending) return;
      const { host, x, y } = pending;
      pending = null;
      if (!root.contains(host) || !active.has(host)) return;
      const rect = host.getBoundingClientRect();
      const px = rect.width ? Math.max(0, Math.min(100, (x - rect.left) / rect.width * 100)) : 50;
      const py = rect.height ? Math.max(0, Math.min(100, (y - rect.top) / rect.height * 100)) : 50;
      host.style.setProperty('--mti-x', `${px.toFixed(1)}%`);
      host.style.setProperty('--mti-y', `${py.toFixed(1)}%`);
    };
    const over = event => {
      if (event.pointerType === 'touch') return;
      const host = targetOf(event.target);
      if (!host || host.contains(event.relatedTarget)) return;
      show(host);
    };
    const move = event => {
      if (!enabled() || event.pointerType === 'touch') return;
      const host = targetOf(event.target);
      if (!host) return;
      show(host);
      pending = { host, x: event.clientX, y: event.clientY };
      if (!frame) frame = global.requestAnimationFrame(paint);
    };
    const out = event => {
      const host = targetOf(event.target);
      if (!host || host.contains(event.relatedTarget)) return;
      if (host !== host.ownerDocument.activeElement) host.classList.remove('mti-lit');
    };
    const focusIn = event => {
      const host = targetOf(event.target);
      show(host);
      if (host && active.has(host)) {
        host.style.setProperty('--mti-x', '50%');
        host.style.setProperty('--mti-y', '50%');
      }
    };
    const focusOut = event => {
      const host = targetOf(event.target);
      if (host && !host.contains(event.relatedTarget)) host.classList.remove('mti-lit');
    };
    const onPreference = () => {
      if (!enabled()) for (const host of [...active.keys()]) destroy(host);
    };
    root.addEventListener('pointerover', over);
    root.addEventListener('pointermove', move, { passive: true });
    root.addEventListener('pointerout', out);
    root.addEventListener('focusin', focusIn);
    root.addEventListener('focusout', focusOut);
    fine.addEventListener?.('change', onPreference);
    reduced.addEventListener?.('change', onPreference);
    roots.set(root, () => {
      root.removeEventListener('pointerover', over);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerout', out);
      root.removeEventListener('focusin', focusIn);
      root.removeEventListener('focusout', focusOut);
      fine.removeEventListener?.('change', onPreference);
      reduced.removeEventListener?.('change', onPreference);
      if (frame) global.cancelAnimationFrame(frame);
      for (const host of [...active.keys()]) destroy(host);
    });
  }
  function unmount(root) {
    const dispose = roots.get(root);
    if (!dispose) return;
    roots.delete(root);
    dispose();
  }
  global.meTubeHomeInteraction = { mount, unmount };
})(window);
