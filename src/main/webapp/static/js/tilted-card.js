(function (globalScope) {
  'use strict';

  var TARGET_SELECTOR = [
    '.anime-page .anime-card',
    '.anime-page .anime-detail-cover',
    '.watch-related .compact-card',
    '[data-tilted-card]'
  ].join(', ');

  var MAX_GRID_DEG = 6.5;
  var MAX_HERO_DEG = 8.0;
  var SPRING_SPEED = 16;

  var state = {
    mounted: false,
    disabled: false,
    cards: new Map(),
    activeSet: new Set(),
    observer: null,
    reducedMotionMq: null,
    coarsePointerMq: null,
    listeners: [],
    rafId: 0,
    lastTs: 0
  };

  function requestFrame(fn) {
    if (typeof globalScope.requestAnimationFrame === 'function') {
      return globalScope.requestAnimationFrame(fn);
    }
    return (globalScope.setTimeout || setTimeout)(function () {
      fn(Date.now());
    }, 16);
  }

  function cancelFrame(id) {
    if (!id) return;
    if (typeof globalScope.cancelAnimationFrame === 'function') {
      globalScope.cancelAnimationFrame(id);
    } else {
      (globalScope.clearTimeout || clearTimeout)(id);
    }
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

  function isEligible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.classList.contains('anime-skeleton')) return false;
    if (el.getAttribute('data-tilted-card') === 'off') return false;
    if (el.closest && el.closest('[data-holo], .depth-carousel')) return false;
    return true;
  }

  function findGlareHost(el) {
    if (el.classList.contains('anime-card')) {
      return el.querySelector('.anime-card-media') || el;
    }
    if (el.classList.contains('compact-card')) {
      return el.querySelector('.cover') || el;
    }
    return el;
  }

  function clearTiltVars(el) {
    if (!el || !el.style) return;
    el.style.removeProperty('--tc-rx');
    el.style.removeProperty('--tc-ry');
    el.style.removeProperty('--tc-ty');
    el.style.removeProperty('--tc-scale');
    el.style.removeProperty('--tc-glare-x');
    el.style.removeProperty('--tc-glare-y');
    el.style.removeProperty('--tc-glare-o');
  }

  function applyTiltVars(rec) {
    var s = rec.el.style;
    s.setProperty('--tc-rx', rec.rx.toFixed(2) + 'deg');
    s.setProperty('--tc-ry', rec.ry.toFixed(2) + 'deg');
    s.setProperty('--tc-ty', rec.ty.toFixed(2) + 'px');
    s.setProperty('--tc-scale', rec.scale.toFixed(4));
    s.setProperty('--tc-glare-o', rec.glare.toFixed(3));
    if (rec.glareEl && rec.glareEl.style) {
      rec.glareEl.style.setProperty('--tc-glare-x', rec.glareX.toFixed(1) + '%');
      rec.glareEl.style.setProperty('--tc-glare-y', rec.glareY.toFixed(1) + '%');
      rec.glareEl.style.setProperty('--tc-glare-o', rec.glare.toFixed(3));
    }
  }

  function stopLoopIfIdle() {
    if (state.activeSet.size === 0 && state.rafId) {
      cancelFrame(state.rafId);
      state.rafId = 0;
      state.lastTs = 0;
    }
  }

  function scheduleLoop() {
    if (state.rafId || state.activeSet.size === 0 || state.disabled) return;
    state.lastTs = 0;
    state.rafId = requestFrame(tick);
  }

  function settleRecord(rec) {
    rec.active = false;
    rec.settling = false;
    rec.rx = 0;
    rec.ry = 0;
    rec.ty = 0;
    rec.scale = 1;
    rec.glare = 0;
    rec.targetRx = 0;
    rec.targetRy = 0;
    rec.targetTy = 0;
    rec.targetScale = 1;
    rec.targetGlare = 0;
    rec.el.removeAttribute('data-tc-active');
    rec.el.removeAttribute('data-tc-settling');
    clearTiltVars(rec.el);
    if (rec.glareEl && rec.glareEl.style) {
      rec.glareEl.style.setProperty('--tc-glare-o', '0');
    }
    state.activeSet.delete(rec);
  }

  function tick(ts) {
    state.rafId = 0;
    if (!state.mounted || state.disabled) {
      state.activeSet.forEach(function (rec) {
        settleRecord(rec);
      });
      return;
    }

    var now = typeof ts === 'number' && ts > 0 ? ts : Date.now();
    var dt = state.lastTs ? (now - state.lastTs) / 1000 : 1 / 60;
    if (dt < 0.004) dt = 0.004;
    if (dt > 0.05) dt = 0.05;
    state.lastTs = now;

    var alpha = 1 - Math.exp(-SPRING_SPEED * dt);

    state.activeSet.forEach(function (rec) {
      if (!rec.el.isConnected) {
        state.activeSet.delete(rec);
        return;
      }
      rec.rx += (rec.targetRx - rec.rx) * alpha;
      rec.ry += (rec.targetRy - rec.ry) * alpha;
      rec.ty += (rec.targetTy - rec.ty) * alpha;
      rec.scale += (rec.targetScale - rec.scale) * alpha;
      rec.glare += (rec.targetGlare - rec.glare) * alpha;

      applyTiltVars(rec);

      if (!rec.active) {
        var settled =
          Math.abs(rec.rx) < 0.02 &&
          Math.abs(rec.ry) < 0.02 &&
          Math.abs(rec.ty) < 0.05 &&
          Math.abs(rec.scale - 1) < 0.0008 &&
          rec.glare < 0.01;
        if (settled) {
          settleRecord(rec);
        }
      }
    });

    if (state.activeSet.size > 0) {
      state.rafId = requestFrame(tick);
    } else {
      state.lastTs = 0;
    }
  }

  function updateTargetFromPointer(rec, event) {
    var el = rec.el;
    var rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    var nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    var ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    var px = nx * 2 - 1;
    var py = ny * 2 - 1;
    var maxDeg = el.classList.contains('anime-detail-cover') ? MAX_HERO_DEG : MAX_GRID_DEG;

    rec.targetRx = -py * maxDeg;
    rec.targetRy = px * maxDeg;
    rec.targetTy = el.classList.contains('anime-detail-cover') ? 0 : -3;
    rec.targetScale = el.classList.contains('compact-card') ? 1.012 : 1.018;
    rec.targetGlare = 1;
    rec.glareX = nx * 100;
    rec.glareY = ny * 100;
    rec.active = true;
    rec.settling = false;

    el.setAttribute('data-tc-active', 'true');
    el.removeAttribute('data-tc-settling');
    el.style.setProperty('--tc-glare-x', rec.glareX.toFixed(1) + '%');
    el.style.setProperty('--tc-glare-y', rec.glareY.toFixed(1) + '%');

    state.activeSet.add(rec);
    scheduleLoop();
  }

  function beginRelease(rec) {
    if (!rec.active && !rec.settling) return;
    rec.active = false;
    rec.settling = true;
    rec.targetRx = 0;
    rec.targetRy = 0;
    rec.targetTy = 0;
    rec.targetScale = 1;
    rec.targetGlare = 0;
    rec.el.removeAttribute('data-tc-active');
    rec.el.setAttribute('data-tc-settling', 'true');
    state.activeSet.add(rec);
    scheduleLoop();
  }

  function attachCard(el) {
    if (!isEligible(el) || state.cards.has(el) || state.disabled) return;

    var glareHost = findGlareHost(el);
    var addedHostClass = false;
    if (glareHost) {
      try {
        var cs = globalScope.getComputedStyle ? globalScope.getComputedStyle(glareHost) : null;
        if (!cs || !cs.position || cs.position === 'static') {
          glareHost.classList.add('tc-glare-host');
          addedHostClass = true;
        }
      } catch (_err) {
        glareHost.classList.add('tc-glare-host');
        addedHostClass = true;
      }
    }

    var glareEl = glareHost.querySelector('.tilted-card__glare');
    var createdGlare = false;
    if (!glareEl) {
      glareEl = document.createElement('span');
      glareEl.className = 'tilted-card__glare';
      glareEl.setAttribute('aria-hidden', 'true');
      glareHost.appendChild(glareEl);
      createdGlare = true;
    }

    el.classList.add('tilted-card');
    el.setAttribute('data-tc-live', '1');

    var rec = {
      el: el,
      glareHost: glareHost,
      glareEl: glareEl,
      createdGlare: createdGlare,
      addedHostClass: addedHostClass,
      active: false,
      settling: false,
      rx: 0,
      ry: 0,
      ty: 0,
      scale: 1,
      glare: 0,
      glareX: 50,
      glareY: 50,
      targetRx: 0,
      targetRy: 0,
      targetTy: 0,
      targetScale: 1,
      targetGlare: 0,
      unbind: null
    };

    var onPointerEnter = function (event) {
      if (!state.mounted || state.disabled || event.pointerType === 'touch') return;
      updateTargetFromPointer(rec, event);
    };

    var onPointerMove = function (event) {
      if (!state.mounted || state.disabled || event.pointerType === 'touch') return;
      updateTargetFromPointer(rec, event);
    };

    var onPointerLeave = function () {
      beginRelease(rec);
    };

    el.addEventListener('pointerenter', onPointerEnter, { passive: true });
    el.addEventListener('pointermove', onPointerMove, { passive: true });
    el.addEventListener('pointerleave', onPointerLeave, { passive: true });
    el.addEventListener('pointercancel', onPointerLeave, { passive: true });

    rec.unbind = function () {
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('pointercancel', onPointerLeave);
    };

    state.cards.set(el, rec);
  }

  function detachCard(el) {
    var rec = state.cards.get(el);
    if (!rec) return;
    state.cards.delete(el);
    settleRecord(rec);
    if (rec.unbind) rec.unbind();
    if (rec.createdGlare && rec.glareEl && rec.glareEl.parentNode) {
      rec.glareEl.parentNode.removeChild(rec.glareEl);
    }
    if (rec.addedHostClass && rec.glareHost) {
      rec.glareHost.classList.remove('tc-glare-host');
    }
    el.classList.remove('tilted-card');
    el.removeAttribute('data-tc-live');
  }

  function detachAll() {
    var keys = Array.from(state.cards.keys());
    for (var i = 0; i < keys.length; i += 1) {
      detachCard(keys[i]);
    }
    state.activeSet.clear();
    stopLoopIfIdle();
  }

  function refresh(root) {
    if (!state.mounted) return;
    if (state.disabled) {
      detachAll();
      return;
    }

    state.cards.forEach(function (_rec, el) {
      if (!el.isConnected || !isEligible(el)) {
        detachCard(el);
      }
    });

    var scope = root && root.querySelectorAll ? root : document;
    var found = scope.querySelectorAll ? scope.querySelectorAll(TARGET_SELECTOR) : [];
    for (var i = 0; i < found.length; i += 1) {
      var el = found[i];
      if (!state.cards.has(el)) {
        attachCard(el);
      }
    }
  }

  function snapAllToRest() {
    state.activeSet.forEach(function (rec) {
      settleRecord(rec);
    });
    stopLoopIfIdle();
  }

  function updateMediaState() {
    var nextDisabled = computeDisabled();
    if (nextDisabled === state.disabled) return;
    state.disabled = nextDisabled;
    if (state.disabled) {
      detachAll();
    } else {
      refresh(document);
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
    if (typeof globalScope.matchMedia === 'function') {
      try {
        state.reducedMotionMq = globalScope.matchMedia('(prefers-reduced-motion: reduce)');
        state.coarsePointerMq = globalScope.matchMedia('(hover: none), (pointer: coarse)');
        bindMedia(state.reducedMotionMq, updateMediaState);
        bindMedia(state.coarsePointerMq, updateMediaState);
      } catch (_err) {
        // ignore matchMedia failures
      }
    }

    listen(document, 'visibilitychange', function () {
      if (document.hidden) snapAllToRest();
    }, false);
    listen(globalScope, 'blur', snapAllToRest, false);

    if (typeof globalScope.MutationObserver === 'function' && document.body) {
      state.observer = new globalScope.MutationObserver(function (records) {
        var relevant = false;
        for (var i = 0; i < records.length; i += 1) {
          var t = records[i].target;
          if (t && t.classList && t.classList.contains('tilted-card__glare')) continue;
          if (records[i].addedNodes && records[i].addedNodes.length === 1) {
            var n = records[i].addedNodes[0];
            if (n && n.nodeType === 1 && n.classList && n.classList.contains('tilted-card__glare')) {
              continue;
            }
          }
          relevant = true;
          break;
        }
        if (relevant) refresh(document);
      });
      state.observer.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }

  function unbindEvents() {
    while (state.listeners.length) {
      var off = state.listeners.pop();
      try {
        off();
      } catch (_err) {
        // ignore
      }
    }
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    state.reducedMotionMq = null;
    state.coarsePointerMq = null;
  }

  function mount(root) {
    if (state.mounted) {
      updateMediaState();
      refresh(root || document);
      return api;
    }
    state.mounted = true;
    bindEvents();
    state.disabled = computeDisabled();
    refresh(root || document);
    return api;
  }

  function unmount() {
    detachAll();
    unbindEvents();
    state.mounted = false;
    state.disabled = false;
  }

  function count() {
    return state.cards.size;
  }

  var api = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    count: count,
    version: '1.0.0'
  };

  globalScope.meTubeTiltedCard = api;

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
