/* Pill Nav — a chip floods from its bottom edge while the label rolls to its ink twin.
 *
 * Ported from React Bits' Pill Nav (pill-nav__fill + pill-nav__face / __face-alt):
 * a circle anchored at the chip's bottom edge scales up behind the label, and the
 * label trades its normal face for an ink face that rolls in from below. The real
 * <a> keeps its href, focus order, selection and accessible name — only a wrapper
 * span and an aria-hidden twin are added, and both are removed again on unmount.
 * Reduced motion, coarse pointers and touch leave the chips exactly as they were.
 */
(function (global) {
  'use strict';
  if (global.meTubePillNav) return;

  const GROUP_SELECTOR = '.chips, .admin-tabs';
  const VERSION = '1.0.0';
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;

  const decorated = new Set();
  let observer = null;
  let frame = 0;
  let mounted = false;

  function blocked() {
    return !global.document.body || (reduced && reduced.matches) || (coarse && coarse.matches);
  }

  function faceOf(chip) {
    return chip.firstElementChild && chip.firstElementChild.classList.contains('pn-face')
      ? chip.firstElementChild
      : null;
  }

  function altOf(chip) {
    let node = chip.lastElementChild;
    return node && node.classList.contains('pn-face-alt') ? node : null;
  }

  function decorate(chip) {
    if (chip.dataset.pnLive === '1') return true;
    const label = (chip.textContent || '').trim();
    if (!label || chip.children.length) return false;
    const face = global.document.createElement('span');
    face.className = 'pn-face';
    while (chip.firstChild) face.appendChild(chip.firstChild);
    const alt = global.document.createElement('span');
    alt.className = 'pn-face-alt';
    alt.setAttribute('aria-hidden', 'true');
    alt.textContent = face.textContent;
    chip.appendChild(face);
    chip.appendChild(alt);
    chip.dataset.pnLive = '1';
    decorated.add(chip);
    return true;
  }

  function undecorate(chip) {
    const face = faceOf(chip);
    const alt = altOf(chip);
    if (face) {
      while (face.firstChild) chip.appendChild(face.firstChild);
      face.remove();
    }
    if (alt) alt.remove();
    delete chip.dataset.pnLive;
    decorated.delete(chip);
  }

  function scan() {
    frame = 0;
    if (!mounted) return;
    decorated.forEach(chip => {
      if (!chip.isConnected) decorated.delete(chip);
    });
    global.document.querySelectorAll(GROUP_SELECTOR).forEach(bar => {
      if (bar.closest('[hidden]')) return;
      Array.prototype.forEach.call(bar.children, chip => {
        if (chip.matches('a.chip')) decorate(chip);
      });
    });
  }

  function schedule() {
    if (frame || !mounted) return;
    frame = global.requestAnimationFrame(scan);
  }

  function mount() {
    if (blocked()) return false;
    mounted = true;
    scan();
    if (!observer && global.MutationObserver) {
      observer = new global.MutationObserver(schedule);
      observer.observe(global.document.body, { childList: true, subtree: true });
    }
    return true;
  }

  function unmount() {
    mounted = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (frame) {
      global.cancelAnimationFrame(frame);
      frame = 0;
    }
    decorated.forEach(undecorate);
    decorated.clear();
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

  global.meTubePillNav = {
    mount,
    unmount,
    refresh: schedule,
    version: VERSION,
    isMounted: () => mounted
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
