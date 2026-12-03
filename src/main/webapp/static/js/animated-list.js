/* Animated List — staggered entries and a pointer-following sheen for real
 * lists (notification panel and the playlist picker).
 *
 * Concept adapted from React Bits Animated List:
 * https://reactbits.dev/components/animated-list
 * Clean-room implementation; no React Bits source is copied. Existing click
 * handlers, roles and focus order are preserved; arrow keys only move focus.
 */
(function (global) {
  'use strict';

  const instances = new WeakMap();
  const GLOW = 'animated-list__glow';

  function belongsTo(item, root) {
    return !!item && item.closest('[data-animated-list]') === root;
  }

  function itemsOf(root) {
    return Array.from(root.querySelectorAll('[data-animated-item]')).filter(item => belongsTo(item, root));
  }

  function ensureGlow(item) {
    const direct = Array.from(item.children).some(child => child.classList.contains(GLOW));
    if (direct) return;
    const glow = item.ownerDocument.createElement('span');
    glow.className = GLOW;
    glow.setAttribute('aria-hidden', 'true');
    item.insertBefore(glow, item.firstChild);
  }

  function mount(root) {
    if (!root) return null;
    if (instances.has(root)) return instances.get(root);
    const instance = { root, raf: 0, hover: null };
    root.classList.add('animated-list');
    instances.set(root, instance);

    const refresh = () => {
      const items = itemsOf(root);
      items.forEach((item, index) => {
        item.classList.add('animated-list__item');
        ensureGlow(item);
        item.style.setProperty('--al-i', String(index));
      });
      root.style.setProperty('--al-count', String(items.length));
      return items;
    };

    const enter = () => {
      const current = instances.get(root);
      if (current !== instance) return;
      if (instance.raf) global.cancelAnimationFrame(instance.raf);
      root.classList.remove('is-in');
      void root.offsetWidth;
      instance.raf = global.requestAnimationFrame(() => {
        instance.raf = 0;
        if (instances.get(root) === instance) root.classList.add('is-in');
      });
    };

    const onPointerMove = event => {
      const item = event.target && event.target.closest ? event.target.closest('[data-animated-item]') : null;
      if (!belongsTo(item, root)) {
        if (instance.hover) instance.hover.classList.remove('is-hover');
        instance.hover = null;
        return;
      }
      if (instance.hover && instance.hover !== item) instance.hover.classList.remove('is-hover');
      instance.hover = item;
      item.classList.add('is-hover');
      const rect = item.getBoundingClientRect();
      item.style.setProperty('--al-x', `${rect.width ? (((event.clientX - rect.left) / rect.width) * 100).toFixed(2) : 50}%`);
      item.style.setProperty('--al-y', `${rect.height ? (((event.clientY - rect.top) / rect.height) * 100).toFixed(2) : 50}%`);
    };

    const onPointerLeave = () => {
      if (instance.hover) instance.hover.classList.remove('is-hover');
      instance.hover = null;
    };

    const onFocusIn = event => {
      const item = event.target && event.target.closest ? event.target.closest('[data-animated-item]') : null;
      if (!belongsTo(item, root)) return;
      item.classList.add('is-focus');
      item.style.setProperty('--al-x', '50%');
      item.style.setProperty('--al-y', '50%');
    };

    const onFocusOut = event => {
      const item = event.target && event.target.closest ? event.target.closest('[data-animated-item]') : null;
      if (!belongsTo(item, root)) return;
      if (event.relatedTarget && item.contains(event.relatedTarget)) return;
      item.classList.remove('is-focus');
    };

    const onKeyDown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      const items = itemsOf(root).filter(item => !item.disabled && !item.hidden && item.tabIndex >= 0);
      if (!items.length) return;
      const active = event.target && event.target.closest ? event.target.closest('[data-animated-item]') : null;
      const index = items.indexOf(active);
      if (index < 0) return;
      let next = index;
      if (event.key === 'ArrowDown') next = (index + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else next = items.length - 1;
      event.preventDefault();
      items[next].focus();
    };

    root.addEventListener('pointermove', onPointerMove, { passive: true });
    root.addEventListener('pointerleave', onPointerLeave);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('keydown', onKeyDown);
    refresh();
    enter();

    instance.refresh = refresh;
    instance.enter = enter;
    instance.destroy = () => {
      if (instances.get(root) !== instance) return;
      if (instance.raf) global.cancelAnimationFrame(instance.raf);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('keydown', onKeyDown);
      root.classList.remove('animated-list', 'is-in');
      root.style.removeProperty('--al-count');
      for (const item of itemsOf(root)) {
        item.classList.remove('animated-list__item', 'is-hover', 'is-focus');
        item.style.removeProperty('--al-i');
        item.style.removeProperty('--al-x');
        item.style.removeProperty('--al-y');
        item.querySelector(':scope > .' + GLOW)?.remove();
      }
      instances.delete(root);
    };
    return instance;
  }

  function refresh(root) {
    return instances.get(root)?.refresh() || null;
  }

  function enter(root) {
    instances.get(root)?.enter();
  }

  function unmount(root) {
    instances.get(root)?.destroy();
  }

  function autoMount() {
    document.querySelectorAll('[data-animated-list]').forEach(root => mount(root));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, { once: true });
  else autoMount();

  global.meTubeAnimatedList = { mount, mountAll: autoMount, refresh, enter, unmount, version: '1.0.0' };
})(window);
