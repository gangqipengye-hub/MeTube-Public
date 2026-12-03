/* React Bits "Glass Icons" adaptation: an icon-only control grows a glass tile and
 * slides its own label in beside the glyph while it is hovered or keyboard-focused.
 * The real <button>, its aria-label and its click handler are never replaced; the
 * visible twin is a plain aria-hidden span, so the accessible name stays single.
 * Idempotent, self-mounting and fully reversible. */
(() => {
  'use strict';
  const global = window;
  const VERSION = '1.0.0';
  const SELECTOR = [
    '.player-toolbar .icon-button',
    '.player-toolbar .player-help-button',
    '.dialog-header .icon-button',
    '.feature-pagination .round-control'
  ].join(', ');
  /* A closed <dialog> is display:none, so its controls only become measurable once the
   * native open attribute lands; class covers the other show/hide idioms. */
  const WATCH = ['aria-label', 'hidden', 'open', 'class'];
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  const decorated = new Set();
  let mounted = false;
  let observer = null;
  let frame = 0;
  let force = false;

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const labelOf = chip => (chip.getAttribute('aria-label') || '').trim();
  /* Our own twin says the label out loud, so its words stay out of the "this control
   * already shows its text" test; counting them would make a decorated chip ineligible
   * and the next scan would strip the twin, only to re-add it the frame after. */
  function ownText(chip) {
    let out = '';
    const kids = chip.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const node = kids[i];
      if (node.nodeType === 1 && node.classList && node.classList.contains('gi-label')) continue;
      out += node.textContent || '';
    }
    return out.trim();
  }
  /* A control that already shows its words ("下一个") needs no twin; a bare glyph or a
   * single "?" does. */
  const eligible = chip => labelOf(chip).length > 1 && ownText(chip).length <= 2;

  /* The marker itself widens the control, so the resting tile is read with the marker
   * and the twin briefly taken back off. */
  function tileWidth(chip) {
    const face = chip.querySelector('.gi-label');
    const live = chip.dataset.giLive === '1';
    const faceDisplay = face ? face.style.display : '';
    if (face) face.style.display = 'none';
    if (live) delete chip.dataset.giLive;
    const width = chip.offsetWidth;
    if (live) chip.dataset.giLive = '1';
    if (face) face.style.display = faceDisplay;
    return width;
  }

  function labelWidth(chip, face) {
    const previous = face.style.width;
    face.style.width = 'auto';
    const width = Math.ceil(face.getBoundingClientRect().width);
    face.style.width = previous;
    return width > 0 ? width : 0;
  }

  function sync(chip) {
    const label = labelOf(chip);
    let face = chip.querySelector('.gi-label');
    if (!face) {
      face = global.document.createElement('span');
      face.className = 'gi-label';
      face.setAttribute('aria-hidden', 'true');
      chip.appendChild(face);
    }
    if (force || face.textContent !== label || !chip.style.getPropertyValue('--gi-label')) {
      face.textContent = label;
      chip.style.setProperty('--gi-label', labelWidth(chip, face) + 'px');
    }
  }

  function decorate(chip) {
    if (!eligible(chip)) return false;
    const fresh = chip.dataset.giLive !== '1';
    if (fresh || force) {
      const tile = tileWidth(chip);
      // Not laid out at all yet: a closed dialog or a collapsed row. The next mutation
      // that reveals it brings it back here.
      if (!tile) return false;
      chip.style.setProperty('--gi-tile', tile + 'px');
      if (fresh) {
        chip.dataset.giLive = '1';
        decorated.add(chip);
      }
    }
    sync(chip);
    return true;
  }

  function undecorate(chip) {
    const face = chip.querySelector('.gi-label');
    if (face) face.remove();
    delete chip.dataset.giLive;
    chip.style.removeProperty('--gi-label');
    chip.style.removeProperty('--gi-tile');
    decorated.delete(chip);
  }

  /* A closed <dialog> is not laid out at all, so its controls have no tile to keep. */
  const shut = chip => {
    const host = chip.closest('dialog');
    return !!host && !host.hasAttribute('open');
  };

  function scan() {
    frame = 0;
    if (!mounted) { force = false; return; }
    decorated.forEach(chip => {
      if (!chip.isConnected || !eligible(chip) || shut(chip) || chip.closest('[hidden]')) undecorate(chip);
    });
    const list = global.document.querySelectorAll(SELECTOR);
    for (let i = 0; i < list.length; i += 1) {
      const chip = list[i];
      if (chip.closest('[hidden]') || shut(chip)) continue;
      if (!decorate(chip)) undecorate(chip);
    }
    force = false;
  }

  function schedule() {
    if (!mounted || frame) return;
    frame = global.requestAnimationFrame(scan);
  }

  function remeasure() {
    if (!mounted) return;
    force = true;
    schedule();
  }

  function mount() {
    if (blocked()) return false;
    mounted = true;
    scan();
    if (!observer && global.MutationObserver) {
      observer = new global.MutationObserver(schedule);
      observer.observe(global.document.body, { childList: true, subtree: true, attributeFilter: WATCH });
    }
    return true;
  }

  function unmount() {
    mounted = false;
    force = false;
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
    global.addEventListener('resize', remeasure, { passive: true });
  }

  global.meTubeGlassIcons = {
    mount,
    unmount,
    refresh: schedule,
    remeasure,
    version: VERSION,
    isMounted: () => mounted
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
