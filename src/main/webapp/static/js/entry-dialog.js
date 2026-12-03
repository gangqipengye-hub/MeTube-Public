/* The native auth form owns authentication; this module only owns its drawer. */
(function (global) {
  'use strict';
  let timer = null;
  let trigger = null;
  let closing = false;
  const background = new Map();
  const panel = () => document.getElementById('entry-panel');
  const scrim = () => document.getElementById('entry-panel-scrim');
  const clearTimer = () => { global.clearTimeout(timer); timer = null; };

  function isolate() {
    for (const selector of ['#entry-stage', '.entry-top', '#entry-fallback']) {
      const node = document.querySelector(selector);
      if (!node) continue;
      if (!background.has(node)) background.set(node, Boolean(node.inert));
      node.inert = true;
    }
  }

  function release() {
    background.forEach((value, node) => { node.inert = value; });
    background.clear();
  }

  function controls() {
    return [...(panel()?.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href],[tabindex="0"]') || [])]
      .filter(node => !node.closest('[hidden]') && !node.inert);
  }

  function open() {
    const drawer = panel(), veil = scrim();
    if (!drawer || !veil) return false;
    if (drawer.hidden || closing) trigger = document.activeElement;
    clearTimer();
    closing = false;
    drawer.hidden = false;
    drawer.inert = false;
    veil.hidden = false;
    isolate();
    global.meTubeEntry?.setFormOpen(true);
    // Flush the initial transform once; no delayed RAF can reopen a closed drawer.
    void drawer.offsetWidth;
    drawer.classList.add('is-open');
    veil.classList.add('is-open');
    drawer.querySelector('input[name="username"]')?.focus();
    return true;
  }

  function close({ immediate = false, restoreFocus = true } = {}) {
    const drawer = panel(), veil = scrim();
    if (!drawer || !veil) return;
    clearTimer();
    closing = true;
    drawer.classList.remove('is-open');
    veil.classList.remove('is-open');
    drawer.inert = true;
    release();
    global.meTubeEntry?.setFormOpen(false);
    if (restoreFocus && !drawer.hidden) {
      const destination = trigger?.isConnected && !trigger.closest('[hidden]')
        ? trigger : document.querySelector('#entry-stage .entry-cta--primary');
      destination?.focus();
    }
    const finish = () => {
      drawer.hidden = true;
      veil.hidden = true;
      closing = false;
      timer = null;
    };
    const reduced = document.getElementById('auth-page')?.dataset.reducedMotion === 'true'
      || global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (immediate || reduced || drawer.hidden) finish();
    else timer = global.setTimeout(finish, 240);
  }

  document.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || !panel() || panel().hidden || closing) return;
    const items = controls(), first = items[0], last = items.at(-1);
    if (!first) return;
    if (event.shiftKey && (document.activeElement === first || !panel().contains(document.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !panel().contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  });
  document.addEventListener('focusin', event => {
    if (panel() && !panel().hidden && !closing && !panel().contains(event.target)) controls()[0]?.focus();
  });

  global.meTubeEntryDialog = {
    open, close,
    reset() { close({ immediate: true, restoreFocus: false }); trigger = null; }
  };
})(window);
