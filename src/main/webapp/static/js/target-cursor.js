/* Target Cursor: four corner brackets that snap around real interactive
   targets. Concept adapted from React Bits Target Cursor:
   https://reactbits.dev/animations/target-cursor
   The system cursor, links, forms and native controls keep their behaviour. */
(() => {
  'use strict';
  if (window.meTubeTargetCursor) return;
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const selector = [
    '#shell .sidebar nav > a',
    '#shell #upload-button',
    '#shell #main .button',
    '#shell #main a.cover',
    '#shell #main .artwork-card',
    '#shell #main .playlist-card',
    '#shell #main .depth-carousel__card[aria-hidden="false"]',
    '#shell #main .chips a.chip',
    '#shell .spotlight .round-control',
    '#shell .spotlight .spotlight-preview'
  ].join(',');
  const pad = 4;
  let frame = null, root = null, current = null, last = null, visible = false;

  function eligible(target) {
    if (!target || !target.isConnected) return false;
    if (!target.closest('#shell') || target.closest('#auth-page')) return false;
    if (document.querySelector('dialog[open]')) return false;
    if (target.matches(':disabled,[aria-disabled="true"]')) return false;
    if (target.closest('input,textarea,select,[contenteditable="true"],[inert],[hidden],[aria-hidden="true"]')) return false;
    if (target.closest('.player-wrap')) return false;
    const rect = target.getBoundingClientRect();
    return rect.width > 4 && rect.height > 4;
  }

  function place(rect) {
    if (!frame) return;
    frame.style.width = `${Math.round(rect.width + pad * 2)}px`;
    frame.style.height = `${Math.round(rect.height + pad * 2)}px`;
    frame.style.transform = `translate3d(${Math.round(rect.left - pad)}px, ${Math.round(rect.top - pad)}px, 0)`;
  }

  function show(target) {
    if (!frame || !fine.matches || reduced.matches) return;
    if (!eligible(target)) { hide(); return; }
    current = target;
    place(target.getBoundingClientRect());
    if (!visible) {
      visible = true;
      frame.classList.add('is-visible');
      document.body.classList.add('is-target-locked');
    }
    frame.dataset.target = target.tagName.toLowerCase();
  }

  function hide() {
    current = null;
    last = null;
    if (!visible) return;
    visible = false;
    frame?.classList.remove('is-visible');
    document.body.classList.remove('is-target-locked');
  }

  function reposition() {
    if (!current) return;
    if (!current.isConnected) { hide(); return; }
    if (last && typeof document.elementFromPoint === 'function') {
      const under = document.elementFromPoint(last.x, last.y);
      if (!under || !current.contains(under)) { hide(); return; }
    }
    const rect = current.getBoundingClientRect();
    if (rect.width <= 4 || rect.height <= 4) { hide(); return; }
    place(rect);
  }

  function build() {
    root = document.createElement('div');
    root.className = 'target-cursor';
    root.setAttribute('aria-hidden', 'true');
    frame = document.createElement('div');
    frame.className = 'target-cursor__frame';
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const span = document.createElement('span');
      span.className = `target-cursor__corner target-cursor__corner--${corner}`;
      frame.append(span);
    }
    root.append(frame);
    document.body.append(root);
  }

  function onOver(event) {
    if (!fine.matches || reduced.matches || event.pointerType === 'touch' || event.buttons) return;
    const target = event.target.closest?.(selector);
    if (!target || !eligible(target)) {
      if (!current || !current.contains(event.target) || !eligible(current)) hide();
      return;
    }
    last = { x: event.clientX, y: event.clientY };
    if (target !== current) show(target); else reposition();
  }

  function onMove(event) {
    if (!fine.matches || reduced.matches || event.pointerType === 'touch') return;
    last = { x: event.clientX, y: event.clientY };
    if (!current) return;
    if (!current.contains(event.target)) hide(); else reposition();
  }

  function onOut(event) {
    if (current && (!event.relatedTarget || !current.contains(event.relatedTarget))) hide();
  }

  function onDown() {
    if (current && (current.matches('a.cover') || current.matches('.depth-carousel__card'))) hide();
  }

  function disabled() {
    if (!fine.matches || reduced.matches) { hide(); return true; }
    return false;
  }

  function start() {
    if (document.querySelector('.target-cursor')) return;
    build();
    document.addEventListener('pointerover', onOver, { passive: true });
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onOut, { passive: true });
    document.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', reposition, { passive: true });
    window.addEventListener('blur', hide);
    window.addEventListener('hashchange', hide);
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('toggle', event => { if (event.target.matches?.('dialog')) hide(); }, true);
    const observer = new MutationObserver(() => {
      if (current && !current.isConnected) hide();
      if (document.querySelector('dialog[open]')) hide();
    });
    observer.observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
    reduced.addEventListener('change', () => { hide(); disabled(); });
    fine.addEventListener('change', () => { hide(); disabled(); });
    window.meTubeTargetCursor.destroy = () => {
      hide();
      observer.disconnect();
      root?.remove();
      root = null; frame = null;
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('blur', hide);
      window.removeEventListener('hashchange', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }

  window.meTubeTargetCursor = { refresh: reposition, destroy: () => {} };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
