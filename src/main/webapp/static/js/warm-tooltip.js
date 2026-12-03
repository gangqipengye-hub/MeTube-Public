(function (globalScope) {
  'use strict';

  var COLD_DELAY_MS = 320;
  var LEAVE_GRACE_MS = 80;
  var WARM_MEMORY_MS = 480;
  var SWAP_SHIFT_PX = 8;
  var VIEWPORT_PAD_PX = 8;
  var OFFSET_PX = 10;

  var TRIGGER_SELECTOR = [
    '.topbar button',
    '.topbar a',
    '.scene-dock .scene-dock-button',
    'body.sidebar-collapsed .sidebar nav > a',
    '.anime-danmaku-bar .icon-button',
    '.anime-rule-del',
    '.card-quick-action',
    '[data-warm-tooltip]'
  ].join(', ');

  var state = {
    mounted: false,
    disabled: false,
    warm: false,
    status: 'idle', // idle | pending | open | closing
    activeEl: null,
    focusMode: false,
    keyboardInput: false,
    lastCenterX: 0,
    lastCenterY: 0,
    coldTimer: 0,
    leaveTimer: 0,
    warmTimer: 0,
    closeTimer: 0,
    portal: null,
    box: null,
    layer: null,
    textEl: null,
    kbdEl: null,
    arrowEl: null,
    observer: null,
    reducedMotionMq: null,
    coarsePointerMq: null,
    listeners: []
  };

  function isExcluded(el) {
    if (!el || el.nodeType !== 1) return true;
    if (el.hasAttribute('data-gi-live') || (el.closest && el.closest('[data-gi-live]'))) {
      return true;
    }
    return false;
  }

  function findTrigger(node) {
    if (!node || !node.closest) return null;
    var el = node.closest(TRIGGER_SELECTOR);
    if (!el || isExcluded(el)) return null;
    if (!readLabel(el)) return null;
    return el;
  }

  function readLabel(el) {
    if (!el) return '';
    var text =
      el.getAttribute('data-warm-tooltip') ||
      el.getAttribute('data-wt-title') ||
      el.getAttribute('title') ||
      '';
    return String(text).trim();
  }

  function readKbd(el) {
    if (!el) return '';
    return String(el.getAttribute('data-wt-kbd') || el.getAttribute('data-warm-kbd') || '').trim();
  }

  function suppressTitle(el) {
    if (!el || !el.hasAttribute || !el.hasAttribute('title')) return;
    var raw = el.getAttribute('title');
    if (raw != null && raw !== '' && !el.hasAttribute('data-wt-title')) {
      el.setAttribute('data-wt-title', raw);
    }
    el.removeAttribute('title');
  }

  function restoreTitle(el) {
    if (!el || !el.hasAttribute || !el.hasAttribute('data-wt-title')) return;
    var saved = el.getAttribute('data-wt-title');
    el.removeAttribute('data-wt-title');
    if (saved && !el.hasAttribute('title')) {
      el.setAttribute('title', saved);
    }
  }

  function restoreAllTitles(root) {
    var scope = root || document;
    if (!scope || !scope.querySelectorAll) return;
    var list = scope.querySelectorAll('[data-wt-title]');
    for (var i = 0; i < list.length; i += 1) {
      restoreTitle(list[i]);
    }
  }

  function clearTimer(key) {
    if (state[key]) {
      (globalScope.clearTimeout || clearTimeout)(state[key]);
      state[key] = 0;
    }
  }

  function startTimer(fn, ms) {
    return (globalScope.setTimeout || setTimeout)(fn, ms);
  }

  function clearAllTimers() {
    clearTimer('coldTimer');
    clearTimer('leaveTimer');
    clearTimer('warmTimer');
    clearTimer('closeTimer');
  }

  function matchesMedia(query, cachedMq) {
    if (cachedMq && typeof cachedMq.matches === 'boolean') {
      return Boolean(cachedMq.matches);
    }
    if (typeof globalScope.matchMedia !== 'function') return false;
    try {
      return Boolean(globalScope.matchMedia(query).matches);
    } catch (_err) {
      return false;
    }
  }

  function computeDisabled() {
    return (
      matchesMedia('(prefers-reduced-motion: reduce)', state.reducedMotionMq) ||
      matchesMedia('(hover: none), (pointer: coarse)', state.coarsePointerMq)
    );
  }

  function ensurePortal() {
    if (state.portal && state.portal.isConnected) return state.portal;
    var existing = document.getElementById('warm-tooltip-portal');
    if (existing) {
      state.portal = existing;
      state.box = existing.querySelector('.warm-tooltip__box');
      state.layer = existing.querySelector('.warm-tooltip__layer');
      state.textEl = existing.querySelector('.warm-tooltip__text');
      state.kbdEl = existing.querySelector('.warm-tooltip__kbd');
      state.arrowEl = existing.querySelector('.warm-tooltip__arrow');
      return existing;
    }

    var portal = document.createElement('div');
    portal.id = 'warm-tooltip-portal';
    portal.className = 'warm-tooltip';
    portal.setAttribute('role', 'tooltip');
    portal.setAttribute('aria-hidden', 'true');
    portal.setAttribute('data-state', 'idle');
    portal.setAttribute('data-warm', 'false');
    portal.setAttribute('data-placement', 'bottom');

    var box = document.createElement('div');
    box.className = 'warm-tooltip__box';

    var layer = document.createElement('div');
    layer.className = 'warm-tooltip__layer';

    var textEl = document.createElement('span');
    textEl.className = 'warm-tooltip__text';

    var kbdEl = document.createElement('kbd');
    kbdEl.className = 'warm-tooltip__kbd';
    kbdEl.hidden = true;

    var fuse = document.createElement('span');
    fuse.className = 'warm-tooltip__fuse';
    fuse.setAttribute('aria-hidden', 'true');

    var arrowEl = document.createElement('span');
    arrowEl.className = 'warm-tooltip__arrow';
    arrowEl.setAttribute('aria-hidden', 'true');

    layer.appendChild(textEl);
    layer.appendChild(kbdEl);
    box.appendChild(layer);
    box.appendChild(fuse);
    portal.appendChild(box);
    portal.appendChild(arrowEl);

    if (document.body) {
      document.body.appendChild(portal);
    }

    state.portal = portal;
    state.box = box;
    state.layer = layer;
    state.textEl = textEl;
    state.kbdEl = kbdEl;
    state.arrowEl = arrowEl;
    return portal;
  }

  function removePortal() {
    if (state.portal && state.portal.parentNode) {
      state.portal.parentNode.removeChild(state.portal);
    }
    state.portal = null;
    state.box = null;
    state.layer = null;
    state.textEl = null;
    state.kbdEl = null;
    state.arrowEl = null;
  }

  function getTriggerRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') {
      return { left: 16, top: 16, right: 48, bottom: 48, width: 32, height: 32 };
    }
    var r = el.getBoundingClientRect();
    if (!r || (!r.width && !r.height && !r.left && !r.top)) {
      return { left: 16, top: 16, right: 48, bottom: 48, width: 32, height: 32 };
    }
    return r;
  }

  function getPreferredPlacement(el, rect, tipW, tipH) {
    var explicit = el.getAttribute('data-wt-placement');
    if (explicit === 'top' || explicit === 'bottom' || explicit === 'left' || explicit === 'right') {
      return explicit;
    }
    if (el.closest && el.closest('.sidebar')) {
      return 'right';
    }
    var vh = globalScope.innerHeight || document.documentElement.clientHeight || 900;
    if (rect.bottom + tipH + OFFSET_PX + VIEWPORT_PAD_PX > vh && rect.top - tipH - OFFSET_PX > 0) {
      return 'top';
    }
    if (rect.bottom <= 0 && rect.top < 0) return 'bottom';
    void tipW;
    return 'bottom';
  }

  function positionPortal(el) {
    var portal = ensurePortal();
    var rect = getTriggerRect(el);
    var labelLen = (state.textEl ? state.textEl.textContent.length : 8) || 8;
    var tipW = (state.box && state.box.offsetWidth) || Math.min(280, Math.max(64, labelLen * 11 + 24));
    var tipH = (state.box && state.box.offsetHeight) || 30;
    var vw = globalScope.innerWidth || document.documentElement.clientWidth || 1280;
    var vh = globalScope.innerHeight || document.documentElement.clientHeight || 800;

    var placement = getPreferredPlacement(el, rect, tipW, tipH);
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var x = cx - tipW / 2;
    var y = rect.bottom + OFFSET_PX;

    if (placement === 'top') {
      y = rect.top - tipH - OFFSET_PX;
    } else if (placement === 'right') {
      x = rect.right + OFFSET_PX;
      y = cy - tipH / 2;
    } else if (placement === 'left') {
      x = rect.left - tipW - OFFSET_PX;
      y = cy - tipH / 2;
    }

    x = Math.max(VIEWPORT_PAD_PX, Math.min(vw - tipW - VIEWPORT_PAD_PX, Math.round(x)));
    y = Math.max(VIEWPORT_PAD_PX, Math.min(vh - tipH - VIEWPORT_PAD_PX, Math.round(y)));

    portal.setAttribute('data-placement', placement);
    portal.style.setProperty('--wt-x', x + 'px');
    portal.style.setProperty('--wt-y', y + 'px');

    if (placement === 'top' || placement === 'bottom') {
      var arrowX = Math.max(12, Math.min(tipW - 12, Math.round(cx - x)));
      portal.style.setProperty('--wt-arrow-x', arrowX + 'px');
      portal.style.removeProperty('--wt-arrow-y');
    } else {
      var arrowY = Math.max(10, Math.min(tipH - 10, Math.round(cy - y)));
      portal.style.setProperty('--wt-arrow-y', arrowY + 'px');
      portal.style.removeProperty('--wt-arrow-x');
    }

    return { cx: cx, cy: cy };
  }

  function showForTrigger(el, wasWarmSwitch) {
    if (!state.mounted || state.disabled || !el) return;
    if (!el.isConnected) return;

    var text = readLabel(el);
    if (!text) return;
    var kbd = readKbd(el);

    suppressTitle(el);
    var portal = ensurePortal();
    var moving = Boolean(wasWarmSwitch && state.warm);

    if (state.textEl) state.textEl.textContent = text;
    if (state.kbdEl) {
      state.kbdEl.textContent = kbd;
      state.kbdEl.hidden = !kbd;
    }

    portal.setAttribute('data-warm', moving ? 'true' : 'false');
    var center = positionPortal(el);

    if (moving) {
      var dx = center.cx - state.lastCenterX;
      var dy = center.cy - state.lastCenterY;
      var shiftX = dx === 0 ? 0 : Math.max(-SWAP_SHIFT_PX, Math.min(SWAP_SHIFT_PX, Math.round(dx * 0.15)));
      var shiftY = dy === 0 ? 0 : Math.max(-SWAP_SHIFT_PX, Math.min(SWAP_SHIFT_PX, Math.round(dy * 0.15)));
      portal.style.setProperty('--wt-swap-x', shiftX + 'px');
      portal.style.setProperty('--wt-swap-y', shiftY + 'px');
      portal.setAttribute('data-state', 'moving');
      requestAnimationFrameCompat(function () {
        if (!state.portal || state.activeEl !== el) return;
        state.portal.style.setProperty('--wt-swap-x', '0px');
        state.portal.style.setProperty('--wt-swap-y', '0px');
        state.portal.setAttribute('data-state', 'open');
      });
    } else {
      portal.style.setProperty('--wt-swap-x', '0px');
      portal.style.setProperty('--wt-swap-y', '0px');
      portal.setAttribute('data-state', 'open');
    }

    portal.setAttribute('aria-hidden', 'false');
    state.lastCenterX = center.cx;
    state.lastCenterY = center.cy;
    state.warm = true;
    state.status = 'open';
    clearTimer('warmTimer');
  }

  function requestAnimationFrameCompat(fn) {
    if (typeof globalScope.requestAnimationFrame === 'function') {
      return globalScope.requestAnimationFrame(fn);
    }
    return startTimer(fn, 0);
  }

  function hideNow(resetWarm) {
    clearTimer('coldTimer');
    clearTimer('leaveTimer');
    clearTimer('closeTimer');

    var prev = state.activeEl;
    state.activeEl = null;
    state.focusMode = false;
    state.status = 'idle';

    if (prev) {
      restoreTitle(prev);
    }

    if (state.portal) {
      state.portal.setAttribute('data-state', 'idle');
      state.portal.setAttribute('aria-hidden', 'true');
      state.portal.setAttribute('data-warm', resetWarm ? 'false' : (state.warm ? 'true' : 'false'));
    }

    if (resetWarm) {
      clearTimer('warmTimer');
      state.warm = false;
    } else if (state.warm) {
      clearTimer('warmTimer');
      state.warmTimer = startTimer(function () {
        state.warm = false;
        state.warmTimer = 0;
        if (state.portal) {
          state.portal.setAttribute('data-warm', 'false');
        }
      }, WARM_MEMORY_MS);
    }
  }

  function reset() {
    clearAllTimers();
    if (state.activeEl) {
      restoreTitle(state.activeEl);
    }
    state.activeEl = null;
    state.focusMode = false;
    state.warm = false;
    state.status = 'idle';
    if (state.portal) {
      state.portal.setAttribute('data-state', 'idle');
      state.portal.setAttribute('data-warm', 'false');
      state.portal.setAttribute('aria-hidden', 'true');
    }
  }

  function activateTrigger(el, instant) {
    if (!state.mounted || state.disabled || !el) return;
    clearTimer('leaveTimer');
    clearTimer('closeTimer');
    clearTimer('warmTimer');

    if (state.activeEl && state.activeEl !== el) {
      restoreTitle(state.activeEl);
    }

    var wasOpenOrWarm = state.warm || state.status === 'open';
    state.activeEl = el;
    suppressTitle(el);

    if (instant || wasOpenOrWarm) {
      clearTimer('coldTimer');
      showForTrigger(el, wasOpenOrWarm);
      return;
    }

    clearTimer('coldTimer');
    state.status = 'pending';
    state.coldTimer = startTimer(function () {
      state.coldTimer = 0;
      if (state.mounted && !state.disabled && state.activeEl === el) {
        showForTrigger(el, false);
      }
    }, COLD_DELAY_MS);
  }

  function scheduleLeave(el) {
    if (!el || state.activeEl !== el) return;
    if (state.status === 'pending') {
      clearTimer('coldTimer');
      restoreTitle(el);
      state.activeEl = null;
      state.status = 'idle';
      return;
    }
    clearTimer('leaveTimer');
    state.status = 'closing';
    state.leaveTimer = startTimer(function () {
      state.leaveTimer = 0;
      if (state.activeEl === el) {
        hideNow(false);
      }
    }, LEAVE_GRACE_MS);
  }

  function isFocusVisible(el) {
    if (!el) return false;
    try {
      if (el.matches && el.matches(':focus-visible')) return true;
    } catch (_err) {
      // ignore selector engines without :focus-visible
    }
    return state.keyboardInput;
  }

  function onPointerOrMouseEnter(event) {
    if (!state.mounted || state.disabled) return;
    if (event.type === 'pointerenter' || event.type === 'pointerover') {
      if (event.pointerType === 'touch') return;
    }
    var trigger = findTrigger(event.target);
    if (!trigger) return;
    if (trigger === state.activeEl && (state.status === 'open' || state.status === 'pending')) {
      clearTimer('leaveTimer');
      if (state.status === 'closing') state.status = 'open';
      return;
    }
    if (trigger === state.activeEl && state.status === 'closing') {
      clearTimer('leaveTimer');
      state.status = 'open';
      return;
    }
    state.focusMode = false;
    activateTrigger(trigger, false);
  }

  function onPointerOrMouseLeave(event) {
    if (!state.mounted || !state.activeEl) return;
    var trigger = findTrigger(event.target);
    if (!trigger || trigger !== state.activeEl) return;
    if (event.type === 'mouseout' || event.type === 'pointerout') {
      var related = event.relatedTarget;
      if (related && trigger.contains && trigger.contains(related)) return;
      var nextTrigger = related ? findTrigger(related) : null;
      if (nextTrigger && nextTrigger !== trigger) {
        state.focusMode = false;
        activateTrigger(nextTrigger, true);
        return;
      }
    }
    if (state.focusMode && document.activeElement === trigger) return;
    scheduleLeave(trigger);
  }

  function onFocusIn(event) {
    if (!state.mounted || state.disabled) return;
    var trigger = findTrigger(event.target);
    if (!trigger) return;
    if (!isFocusVisible(trigger)) return;
    state.focusMode = true;
    activateTrigger(trigger, true);
  }

  function onFocusOut(event) {
    if (!state.activeEl) return;
    var trigger = findTrigger(event.target);
    if (!trigger || trigger !== state.activeEl) return;
    if (!state.focusMode) return;
    hideNow(false);
  }

  function onKeyDown(event) {
    var key = event && typeof event.key === 'string' ? event.key : '';
    if (!key) return;
    if (key === 'Escape') {
      if (state.activeEl || state.status !== 'idle' || state.warm) {
        reset();
      }
      return;
    }
    if (key === 'Tab' || key.indexOf('Arrow') === 0) {
      state.keyboardInput = true;
    }
  }

  function onPointerDown() {
    state.keyboardInput = false;
    if (state.activeEl || state.status !== 'idle') {
      hideNow(false);
    }
  }

  function onScrollOrBlur() {
    if (state.activeEl || state.status !== 'idle') {
      hideNow(true);
    }
  }

  function onVisibilityChange() {
    if (document.hidden) {
      reset();
    }
  }

  function updateMediaState() {
    var nextDisabled = computeDisabled();
    if (nextDisabled === state.disabled) return;
    state.disabled = nextDisabled;
    if (state.disabled) {
      reset();
      restoreAllTitles(document);
    }
  }

  function bindMedia(mq, fn) {
    if (!mq) return;
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', fn);
      state.listeners.push(function () { mq.removeEventListener('change', fn); });
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(fn);
      state.listeners.push(function () { mq.removeListener(fn); });
    }
  }

  function listen(target, type, fn, opts) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, opts);
    state.listeners.push(function () {
      target.removeEventListener(type, fn, opts);
    });
  }

  function bindEvents() {
    listen(document, 'pointerover', onPointerOrMouseEnter, true);
    listen(document, 'mouseover', onPointerOrMouseEnter, true);
    listen(document, 'pointerenter', onPointerOrMouseEnter, true);
    listen(document, 'mouseenter', onPointerOrMouseEnter, true);
    listen(document, 'pointerout', onPointerOrMouseLeave, true);
    listen(document, 'mouseout', onPointerOrMouseLeave, true);
    listen(document, 'pointerleave', onPointerOrMouseLeave, true);
    listen(document, 'mouseleave', onPointerOrMouseLeave, true);
    listen(document, 'focusin', onFocusIn, true);
    listen(document, 'focusout', onFocusOut, true);
    listen(document, 'keydown', onKeyDown, true);
    listen(document, 'pointerdown', onPointerDown, true);
    listen(document, 'scroll', onScrollOrBlur, true);
    listen(document, 'visibilitychange', onVisibilityChange, false);
    listen(globalScope, 'blur', onScrollOrBlur, false);
    listen(globalScope, 'resize', onScrollOrBlur, false);

    if (typeof globalScope.matchMedia === 'function') {
      try {
        state.reducedMotionMq = globalScope.matchMedia('(prefers-reduced-motion: reduce)');
        state.coarsePointerMq = globalScope.matchMedia('(hover: none), (pointer: coarse)');
        bindMedia(state.reducedMotionMq, updateMediaState);
        bindMedia(state.coarsePointerMq, updateMediaState);
      } catch (_err) {
        // ignore environments where matchMedia throws
      }
    }

    if (typeof globalScope.MutationObserver === 'function' && document.body) {
      state.observer = new globalScope.MutationObserver(function () {
        if (state.activeEl && !state.activeEl.isConnected) {
          hideNow(true);
        }
      });
      state.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function unbindEvents() {
    while (state.listeners.length) {
      var off = state.listeners.pop();
      try {
        off();
      } catch (_err) {
        // ignore cleanup failure
      }
    }
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    state.reducedMotionMq = null;
    state.coarsePointerMq = null;
  }

  function mount(_root) {
    if (state.mounted) {
      updateMediaState();
      return api;
    }
    state.mounted = true;
    bindEvents();
    state.disabled = computeDisabled();
    ensurePortal();
    return api;
  }

  function unmount() {
    if (!state.mounted) {
      restoreAllTitles(document);
      removePortal();
      return;
    }
    reset();
    unbindEvents();
    restoreAllTitles(document);
    removePortal();
    state.mounted = false;
    state.disabled = false;
  }

  function isWarm() {
    return Boolean(state.warm);
  }

  function activeTrigger() {
    return state.activeEl;
  }

  var api = {
    mount: mount,
    unmount: unmount,
    isWarm: isWarm,
    reset: reset,
    activeTrigger: activeTrigger,
    version: '1.0.0'
  };

  globalScope.meTubeWarmTooltip = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        mount(document);
      }, { once: true });
    } else {
      mount(document);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
