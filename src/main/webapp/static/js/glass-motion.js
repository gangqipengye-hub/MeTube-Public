(function (globalScope) {
  'use strict';

  var LENS_SELECTOR = [
    '.metube-entry .entry-headline',
    '.metube-entry .entry-top-controls',
    '.metube-entry .entry-caption',
    '.metube-entry .entry-strip',
    '.metube-entry .entry-cta',
    '.metube-entry .entry-controls__btn',
    '.metube-entry .entry-controls__count',
    '.metube-entry .entry-icon-btn',
    '.metube-entry .entry-bgm',
    '.home-experience .spotlight-copy',
    '.home-experience .home-section',
    '.home-experience .library-pulse',
    '.home-category-panel.home-category-gallery',
    '.discovery-filters',
    '.category-strip',
    '.watch-info',
    '.watch-related',
    '.watch-description',
    '.profile-hero',
    '.profile-card',
    '.panel',
    '.stat',
    '.admin-panel',
    '.admin-table-toolbar',
    '.screening-hero',
    '.screening-feature',
    '.screening-number',
    '.screen-stat',
    '.player-toolbar',
    '.cloud-player',
    '.cloud-library',
    '.anime-panel',
    '.anime-detail-hero',
    '.anime-rule-item',
    '.anime-source-chip',
    '.anime-road-tab',
    '.empty',
    '.error-panel',
    '.search',
    '.scene-dock',
    '.topbar',
    '.sidebar',
    '[data-glass-motion]:not([data-glass-motion="off"])'
  ].join(', ');

  var AMBIENT_SELECTOR = [
    '.metube-entry .entry-headline',
    '.home-experience .spotlight-copy',
    '.home-experience .home-section:first-of-type',
    '.profile-hero',
    '.cloud-player',
    '.watch-info',
    '.admin-panel:first-of-type',
    '.anime-detail-hero',
    '.screening-hero',
    '[data-glass-motion="ambient"]'
  ].join(', ');

  var VAR_ONLY_SELECTOR = [
    '.metube-entry .entry-panel',
    '.visual-panel',
    '.popover',
    'dialog:not(.artwork-dialog)',
    '.anime-play-side',
    '.scene-picker',
    '.account-menu',
    '.notification-panel'
  ].join(', ');

  var RIPPLE_SELECTOR = [
    '.metube-entry .entry-headline',
    '.metube-entry .entry-cta',
    '.metube-entry .entry-controls__btn',
    '.metube-entry .entry-icon-btn',
    '.metube-entry .entry-bgm',
    '.home-experience .spotlight-copy',
    '.home-experience .library-pulse',
    '.anime-panel',
    '.anime-rule-item',
    '.anime-source-chip',
    '.anime-road-tab',
    '.screening-feature',
    '.search',
    '.scene-dock',
    '.player-toolbar',
    '.cloud-player',
    '.watch-related',
    '.admin-panel'
  ].join(', ');

  var SURFACE_SELECTOR = LENS_SELECTOR + ', ' + VAR_ONLY_SELECTOR;
  var SPRING_SPEED = 14;
  var GLOBAL_SPRING_SPEED = 9;
  var MAX_RIPPLES_PER_SURFACE = 3;
  var RIPPLE_FALLBACK_MS = 580;
  var TIER_PULSE_MS = 680;

  var state = {
    mounted: false,
    blurred: false,
    glassMode: 'full',
    reduced: false,
    coarse: false,
    hosts: new Map(),
    varHosts: new Map(),
    activeSet: new Set(),
    hoveredEl: null,
    pendingPointer: null,
    lastPointerX: null,
    lastPointerY: null,
    global: {
      gx: 50,
      gy: 18,
      gangle: 135,
      gactive: 0,
      targetGx: 50,
      targetGy: 18,
      targetGangle: 135,
      targetGactive: 0,
      active: false,
      settled: true
    },
    rafId: 0,
    lastTs: 0,
    scrollRafId: 0,
    scrollRatio: 0,
    refreshRafId: 0,
    pulseTimerId: 0,
    domObserver: null,
    attrObserver: null,
    reducedMotionMq: null,
    coarsePointerMq: null,
    listeners: []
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

  function startTimer(fn, ms) {
    return (globalScope.setTimeout || setTimeout)(fn, ms);
  }

  function stopTimer(id) {
    if (id) {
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

  function readGlassMode() {
    if (typeof document === 'undefined' || !document.documentElement) return 'full';
    var raw = document.documentElement.getAttribute('data-glass');
    if (raw === 'off' || raw === 'soft') return raw;
    return 'full';
  }

  function computeReduced() {
    var attrReduced = typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-motion') === 'reduced';
    return Boolean(attrReduced || matchesMedia('(prefers-reduced-motion: reduce)', state.reducedMotionMq));
  }

  function computeCoarse() {
    return matchesMedia('(hover: none), (pointer: coarse)', state.coarsePointerMq);
  }

  function isOffOrReduced() {
    return state.glassMode === 'off' || state.reduced;
  }

  function shouldExclude(el) {
    if (!el || el.nodeType !== 1) return true;
    if (el.classList.contains('anime-skeleton')) return true;
    if (el.classList.contains('home-glass-slot')) return true;
    if (el.classList.contains('magic-bento') || el.classList.contains('spotlight-card')) return true;
    if (el.getAttribute('data-glass-motion') === 'off') return true;
    if (el.hasAttribute('data-specular')) return true;
    if (el.hasAttribute('data-magic-bento') || el.hasAttribute('data-spotlight')) return true;
    if (el.closest && el.closest('[data-glass-motion="off"], .home-glass-slot, [data-magic-bento], [data-spotlight]')) {
      return true;
    }
    return false;
  }

  function isVarOnly(el) {
    if (!el || el.nodeType !== 1 || !el.matches) return false;
    try {
      return el.matches(VAR_ONLY_SELECTOR);
    } catch (_err) {
      return false;
    }
  }

  function clearElementVars(el) {
    if (!el || !el.style) return;
    el.style.removeProperty('--gm-px');
    el.style.removeProperty('--gm-py');
    el.style.removeProperty('--gm-angle');
    el.style.removeProperty('--gm-active');
    el.style.removeProperty('--gm-vel');
    el.removeAttribute('data-gm-active');
  }

  function clearGlobalVars() {
    var g = state.global;
    g.gx = 50;
    g.gy = 18;
    g.gangle = 135;
    g.gactive = 0;
    g.targetGx = 50;
    g.targetGy = 18;
    g.targetGangle = 135;
    g.targetGactive = 0;
    g.active = false;
    g.settled = true;
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
      var s = document.documentElement.style;
      s.removeProperty('--gm-gx');
      s.removeProperty('--gm-gy');
      s.removeProperty('--gm-gangle');
      s.removeProperty('--gm-gactive');
    }
  }

  function applyGlobalVars() {
    if (typeof document === 'undefined' || !document.documentElement || !document.documentElement.style) return;
    var g = state.global;
    var s = document.documentElement.style;
    s.setProperty('--gm-gx', g.gx.toFixed(2) + '%');
    s.setProperty('--gm-gy', g.gy.toFixed(2) + '%');
    s.setProperty('--gm-gangle', g.gangle.toFixed(1) + 'deg');
    s.setProperty('--gm-gactive', g.gactive.toFixed(3));
  }

  function clearTierPulse() {
    stopTimer(state.pulseTimerId);
    state.pulseTimerId = 0;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.remove('gm-tier-pulse');
    }
  }

  function triggerTierPulse() {
    if (typeof document === 'undefined' || !document.documentElement || isOffOrReduced()) return;
    clearTierPulse();
    document.documentElement.classList.add('gm-tier-pulse');
    state.pulseTimerId = startTimer(clearTierPulse, TIER_PULSE_MS);
  }

  function clearRipples(rec) {
    if (!rec || !rec.ripples) return;
    while (rec.ripples.length) {
      var item = rec.ripples.pop();
      stopTimer(item.timerId);
      if (item.node && item.node.parentNode) {
        item.node.parentNode.removeChild(item.node);
      }
    }
  }

  function makeRecord(el, lensEl, causticEl, addedRel, isAmbient) {
    return {
      el: el,
      lensEl: lensEl,
      causticEl: causticEl,
      addedRel: Boolean(addedRel),
      isAmbient: Boolean(isAmbient),
      ripples: [],
      hovered: false,
      px: 50,
      py: 0,
      angle: 135,
      active: 0,
      vel: 0,
      targetPx: 50,
      targetPy: 0,
      targetAngle: 135,
      targetActive: 0,
      targetVel: 0
    };
  }

  function ensureStaticRelative(el) {
    if (typeof globalScope.getComputedStyle !== 'function') {
      el.classList.add('gm-rel');
      return true;
    }
    try {
      var pos = globalScope.getComputedStyle(el).position;
      if (!pos || pos === 'static') {
        el.classList.add('gm-rel');
        return true;
      }
    } catch (_err) {
      el.classList.add('gm-rel');
      return true;
    }
    return false;
  }

  function attachLensHost(el) {
    if (shouldExclude(el) || isVarOnly(el)) return;
    var existing = state.hosts.get(el);
    var wantAmbient = false;
    try {
      wantAmbient = el.matches(AMBIENT_SELECTOR);
    } catch (_err) {
      wantAmbient = false;
    }

    if (existing) {
      if (existing.addedRel && !el.classList.contains('gm-rel')) {
        el.classList.add('gm-rel');
      }
      if (!existing.lensEl || existing.lensEl.parentNode !== el) {
        var found = null;
        for (var i = 0; i < el.children.length; i += 1) {
          if (el.children[i].classList && el.children[i].classList.contains('gm-lens')) {
            found = el.children[i];
            break;
          }
        }
        if (!found) {
          found = document.createElement('span');
          found.className = 'gm-lens';
          found.setAttribute('aria-hidden', 'true');
          el.appendChild(found);
        }
        existing.lensEl = found;
      }
      if (wantAmbient && (!existing.causticEl || existing.causticEl.parentNode !== existing.lensEl)) {
        var existingCaustic = existing.lensEl.querySelector('.gm-caustic');
        if (!existingCaustic) {
          existingCaustic = document.createElement('span');
          existingCaustic.className = 'gm-caustic';
          existingCaustic.setAttribute('aria-hidden', 'true');
          existing.lensEl.appendChild(existingCaustic);
        }
        existing.causticEl = existingCaustic;
        existing.isAmbient = true;
        el.setAttribute('data-gm-ambient', 'true');
      }
      return;
    }

    var addedRel = ensureStaticRelative(el);
    el.classList.add('gm-host');
    if (wantAmbient) {
      el.setAttribute('data-gm-ambient', 'true');
    }

    var lens = null;
    for (var j = 0; j < el.children.length; j += 1) {
      if (el.children[j].classList && el.children[j].classList.contains('gm-lens')) {
        lens = el.children[j];
        break;
      }
    }
    if (!lens) {
      lens = document.createElement('span');
      lens.className = 'gm-lens';
      lens.setAttribute('aria-hidden', 'true');
      el.appendChild(lens);
    }

    var caustic = null;
    if (wantAmbient) {
      caustic = lens.querySelector('.gm-caustic');
      if (!caustic) {
        caustic = document.createElement('span');
        caustic.className = 'gm-caustic';
        caustic.setAttribute('aria-hidden', 'true');
        lens.appendChild(caustic);
      }
    }

    state.hosts.set(el, makeRecord(el, lens, caustic, addedRel, wantAmbient));
  }

  function attachVarHost(el) {
    if (shouldExclude(el)) return;
    if (state.varHosts.has(el)) return;
    el.classList.add('gm-var-host');
    state.varHosts.set(el, makeRecord(el, null, null, false, false));
  }

  function detachHost(el) {
    var rec = state.hosts.get(el);
    if (!rec) return;
    state.activeSet.delete(rec);
    if (state.hoveredEl === el) state.hoveredEl = null;
    clearRipples(rec);
    clearElementVars(el);
    el.classList.remove('gm-host');
    el.removeAttribute('data-gm-ambient');
    if (rec.addedRel) el.classList.remove('gm-rel');
    if (rec.lensEl && rec.lensEl.parentNode === el) {
      el.removeChild(rec.lensEl);
    }
    state.hosts.delete(el);
  }

  function detachVarHost(el) {
    var rec = state.varHosts.get(el);
    if (!rec) return;
    state.activeSet.delete(rec);
    if (state.hoveredEl === el) state.hoveredEl = null;
    clearElementVars(el);
    el.classList.remove('gm-var-host');
    state.varHosts.delete(el);
  }

  function pruneDisconnected() {
    state.hosts.forEach(function (rec, el) {
      if (!el.isConnected) {
        clearRipples(rec);
        state.activeSet.delete(rec);
        state.hosts.delete(el);
      }
    });
    state.varHosts.forEach(function (rec, el) {
      if (!el.isConnected) {
        state.activeSet.delete(rec);
        state.varHosts.delete(el);
      }
    });
    if (state.hoveredEl && !state.hoveredEl.isConnected) {
      state.hoveredEl = null;
    }
  }

  function refresh(root) {
    if (!state.mounted) return;
    var scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    pruneDisconnected();

    var varNodes = scope.querySelectorAll(VAR_ONLY_SELECTOR);
    for (var i = 0; i < varNodes.length; i += 1) {
      attachVarHost(varNodes[i]);
    }
    if (scope !== document && scope.matches && scope.matches(VAR_ONLY_SELECTOR)) {
      attachVarHost(scope);
    }

    var lensNodes = scope.querySelectorAll(LENS_SELECTOR);
    for (var j = 0; j < lensNodes.length; j += 1) {
      attachLensHost(lensNodes[j]);
    }
    if (scope !== document && scope.matches && scope.matches(LENS_SELECTOR)) {
      attachLensHost(scope);
    }
  }

  function scheduleRefresh() {
    if (state.refreshRafId || !state.mounted || (document.hidden || state.blurred)) return;
    state.refreshRafId = requestFrame(function () {
      state.refreshRafId = 0;
      refresh(document);
    });
  }

  function applyVars(rec) {
    var s = rec.el.style;
    s.setProperty('--gm-px', rec.px.toFixed(2) + '%');
    s.setProperty('--gm-py', rec.py.toFixed(2) + '%');
    s.setProperty('--gm-angle', rec.angle.toFixed(1) + 'deg');
    s.setProperty('--gm-active', rec.active.toFixed(3));
    s.setProperty('--gm-vel', rec.vel.toFixed(3));
    if (rec.active > 0.05) {
      rec.el.setAttribute('data-gm-active', 'true');
    } else {
      rec.el.removeAttribute('data-gm-active');
    }
  }

  function stopLoop() {
    if (state.rafId) {
      cancelFrame(state.rafId);
      state.rafId = 0;
    }
    state.lastTs = 0;
  }

  function hasPendingWork() {
    return state.pendingPointer !== null || state.activeSet.size > 0 || !state.global.settled;
  }

  function scheduleLoop() {
    if (state.rafId || !hasPendingWork() || isOffOrReduced() || state.coarse || (document.hidden || state.blurred)) return;
    state.lastTs = 0;
    state.rafId = requestFrame(tick);
  }

  function angleDelta(fromDeg, toDeg) {
    var d = toDeg - fromDeg;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  }

  function normalizeAngle(deg) {
    var a = deg;
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    return a;
  }

  function stepGlobalSpring(dt) {
    var g = state.global;
    if (g.settled) return;
    var gAlpha = 1 - Math.exp(-GLOBAL_SPRING_SPEED * dt);

    g.gx += (g.targetGx - g.gx) * gAlpha;
    g.gy += (g.targetGy - g.gy) * gAlpha;
    g.gangle = normalizeAngle(g.gangle + angleDelta(g.gangle, g.targetGangle) * gAlpha);
    g.gactive += (g.targetGactive - g.gactive) * gAlpha;

    if (!g.active) {
      if (Math.abs(g.gactive) < 0.002) {
        clearGlobalVars();
      } else {
        applyGlobalVars();
      }
    } else {
      var settledGlobal =
        Math.abs(g.targetGx - g.gx) < 0.04 &&
        Math.abs(g.targetGy - g.gy) < 0.04 &&
        Math.abs(angleDelta(g.gangle, g.targetGangle)) < 0.25 &&
        Math.abs(g.targetGactive - g.gactive) < 0.002;
      if (settledGlobal) {
        g.gx = g.targetGx;
        g.gy = g.targetGy;
        g.gangle = g.targetGangle;
        g.gactive = g.targetGactive;
        g.settled = true;
      }
      applyGlobalVars();
    }
  }

  function tick(ts) {
    state.rafId = 0;
    if (!state.mounted || isOffOrReduced() || state.coarse || (document.hidden || state.blurred)) {
      state.pendingPointer = null;
      state.activeSet.forEach(function (rec) {
        rec.hovered = false;
        rec.active = 0;
        rec.vel = 0;
        clearElementVars(rec.el);
      });
      state.activeSet.clear();
      clearGlobalVars();
      state.lastTs = 0;
      return;
    }

    // Pointer events may arrive at 1000 Hz. Read geometry at most once per paint,
    // then advance the existing time-based spring in that same frame.
    var pointer = state.pendingPointer;
    state.pendingPointer = null;
    if (pointer) processPointerMove(pointer);

    var now = typeof ts === 'number' && ts > 0 ? ts : Date.now();
    var dt = state.lastTs ? (now - state.lastTs) / 1000 : 1 / 60;
    if (dt < 0.004) dt = 0.004;
    if (dt > 0.05) dt = 0.05;
    state.lastTs = now;

    var alpha = 1 - Math.exp(-SPRING_SPEED * dt);

    stepGlobalSpring(dt);

    state.activeSet.forEach(function (rec) {
      if (!rec.el || !rec.el.isConnected) {
        state.activeSet.delete(rec);
        return;
      }

      rec.targetVel *= Math.pow(0.84, dt * 60);
      if (rec.targetVel < 0.005) rec.targetVel = 0;

      rec.px += (rec.targetPx - rec.px) * alpha;
      rec.py += (rec.targetPy - rec.py) * alpha;
      var da = angleDelta(rec.angle, rec.targetAngle);
      rec.angle = normalizeAngle(rec.angle + da * alpha);
      rec.active += (rec.targetActive - rec.active) * alpha;
      rec.vel += (rec.targetVel - rec.vel) * alpha;

      applyVars(rec);

      if (!rec.hovered) {
        if (Math.abs(rec.active) < 0.002 && Math.abs(rec.vel) < 0.002) {
          rec.active = 0;
          rec.vel = 0;
          clearElementVars(rec.el);
          state.activeSet.delete(rec);
        }
      } else {
        var settledHovered =
          Math.abs(rec.targetPx - rec.px) < 0.02 &&
          Math.abs(rec.targetPy - rec.py) < 0.02 &&
          Math.abs(angleDelta(rec.angle, rec.targetAngle)) < 0.15 &&
          Math.abs(1 - rec.active) < 0.002 &&
          Math.abs(rec.vel) < 0.002;
        if (settledHovered) {
          rec.px = rec.targetPx;
          rec.py = rec.targetPy;
          rec.angle = rec.targetAngle;
          rec.active = 1;
          rec.vel = 0;
          applyVars(rec);
          state.activeSet.delete(rec);
        }
      }
    });

    if (hasPendingWork()) {
      state.rafId = requestFrame(tick);
    } else {
      state.lastTs = 0;
    }
  }

  function resetHovered() {
    state.pendingPointer = null;
    if (state.hoveredEl) {
      var prev = state.hosts.get(state.hoveredEl) || state.varHosts.get(state.hoveredEl);
      if (prev) {
        prev.hovered = false;
        prev.targetActive = 0;
        prev.targetVel = 0;
        state.activeSet.add(prev);
      }
      state.hoveredEl = null;
    }
    if (state.global.active || state.global.gactive > 0) {
      state.global.active = false;
      state.global.targetGactive = 0;
      state.global.settled = false;
    }
    state.lastPointerX = null;
    state.lastPointerY = null;
    scheduleLoop();
  }

  function snapAllToRest() {
    state.pendingPointer = null;
    stopLoop();
    clearTierPulse();
    state.hoveredEl = null;
    state.lastPointerX = null;
    state.lastPointerY = null;
    state.activeSet.clear();
    clearGlobalVars();
    state.hosts.forEach(function (rec) {
      rec.hovered = false;
      rec.active = 0;
      rec.vel = 0;
      rec.targetActive = 0;
      rec.targetVel = 0;
      clearRipples(rec);
      clearElementVars(rec.el);
    });
    state.varHosts.forEach(function (rec) {
      rec.hovered = false;
      rec.active = 0;
      rec.vel = 0;
      rec.targetActive = 0;
      rec.targetVel = 0;
      clearElementVars(rec.el);
    });
  }

  function lookupOrAttach(el) {
    if (!el || shouldExclude(el)) return null;
    if (isVarOnly(el)) {
      if (!state.varHosts.has(el)) attachVarHost(el);
      return state.varHosts.get(el) || null;
    }
    if (!state.hosts.has(el)) attachLensHost(el);
    return state.hosts.get(el) || null;
  }

  function findSurfaceFromEvent(event) {
    if (!event || !event.target || typeof event.target.closest !== 'function') return null;
    var candidate = event.target.closest(SURFACE_SELECTOR);
    if (!candidate || shouldExclude(candidate)) return null;
    return candidate;
  }

  function updateGlobalLightTarget(event) {
    var vw = Math.max(1, globalScope.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 1280);
    var vh = Math.max(1, globalScope.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 800);
    var nx = Math.max(0, Math.min(1, event.clientX / vw));
    var ny = Math.max(0, Math.min(1, event.clientY / vh));
    var gx = nx * 100;
    var gy = ny * 100;
    var angle = normalizeAngle((Math.atan2(ny - 0.5, nx - 0.5) * 180) / Math.PI + 90);
    var g = state.global;
    if (!g.active && g.gactive < 0.01) {
      g.gx = gx;
      g.gy = gy;
      g.gangle = angle;
    }
    g.active = true;
    g.settled = false;
    g.targetGx = gx;
    g.targetGy = gy;
    g.targetGangle = angle;
    g.targetGactive = 1;
  }

  function onPointerMove(event) {
    if (!state.mounted || isOffOrReduced() || state.coarse || (document.hidden || state.blurred) || event.pointerType === 'touch') {
      resetHovered();
      return;
    }
    state.pendingPointer = { target: event.target, clientX: event.clientX, clientY: event.clientY };
    scheduleLoop();
  }

  function processPointerMove(event) {
    if (!event.target || event.target.isConnected === false) return;
    updateGlobalLightTarget(event);

    var surface = findSurfaceFromEvent(event);
    if (surface !== state.hoveredEl) {
      if (state.hoveredEl) {
        var prev = state.hosts.get(state.hoveredEl) || state.varHosts.get(state.hoveredEl);
        if (prev) {
          prev.hovered = false;
          prev.targetActive = 0;
          prev.targetVel = 0;
          state.activeSet.add(prev);
        }
      }
      state.hoveredEl = surface;
    }

    if (!surface) {
      state.lastPointerX = event.clientX;
      state.lastPointerY = event.clientY;
      return;
    }

    var rec = lookupOrAttach(surface);
    if (!rec) {
      return;
    }

    var rect = typeof surface.getBoundingClientRect === 'function' ? surface.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return;
    }

    var nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    var ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    var px = nx * 100;
    var py = ny * 100;
    var dx = event.clientX - (rect.left + rect.width / 2);
    var dy = event.clientY - (rect.top + rect.height / 2);
    var angle = normalizeAngle((Math.atan2(dy, dx) * 180) / Math.PI + 90);

    var dist = 0;
    if (state.lastPointerX !== null && state.lastPointerY !== null) {
      var mx = event.clientX - state.lastPointerX;
      var my = event.clientY - state.lastPointerY;
      dist = Math.sqrt(mx * mx + my * my);
    }
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    var vel = Math.min(1, dist / 48);

    if (!rec.hovered && rec.active < 0.01) {
      rec.px = px;
      rec.py = py;
      rec.angle = angle;
    }

    rec.hovered = true;
    rec.targetPx = px;
    rec.targetPy = py;
    rec.targetAngle = angle;
    rec.targetActive = 1;
    rec.targetVel = Math.max(rec.targetVel, vel);

    state.activeSet.add(rec);
  }

  function onPointerDown(event) {
    if (!state.mounted || isOffOrReduced() || (document.hidden || state.blurred) || event.button !== 0) return;
    if (!event.target || typeof event.target.closest !== 'function') return;

    var surface = event.target.closest(RIPPLE_SELECTOR);
    if (!surface || shouldExclude(surface) || surface.disabled) return;
    if (surface.getAttribute('aria-disabled') === 'true') return;

    var rec = state.hosts.get(surface);
    if (!rec) {
      attachLensHost(surface);
      rec = state.hosts.get(surface);
    }
    if (!rec || !rec.lensEl) return;

    var rect = typeof surface.getBoundingClientRect === 'function' ? surface.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    var x = event.clientX - rect.left;
    var y = event.clientY - rect.top;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      x = rect.width / 2;
      y = rect.height / 2;
    }
    var size = Math.max(80, Math.min(380, Math.max(rect.width, rect.height) * 0.9));

    while (rec.ripples.length >= MAX_RIPPLES_PER_SURFACE) {
      var oldest = rec.ripples.shift();
      stopTimer(oldest.timerId);
      if (oldest.node && oldest.node.parentNode) {
        oldest.node.parentNode.removeChild(oldest.node);
      }
    }

    var ripple = document.createElement('span');
    ripple.className = 'gm-ripple';
    ripple.setAttribute('aria-hidden', 'true');
    ripple.style.left = x.toFixed(1) + 'px';
    ripple.style.top = y.toFixed(1) + 'px';
    ripple.style.setProperty('--gm-r-size', size.toFixed(0) + 'px');
    rec.lensEl.appendChild(ripple);

    var entry = { node: ripple, timerId: 0 };
    var cleanup = function () {
      stopTimer(entry.timerId);
      entry.timerId = 0;
      if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
      var idx = rec.ripples.indexOf(entry);
      if (idx !== -1) rec.ripples.splice(idx, 1);
    };

    ripple.addEventListener('animationend', cleanup, { once: true });
    entry.timerId = startTimer(cleanup, RIPPLE_FALLBACK_MS);
    rec.ripples.push(entry);
  }

  function readScrollY() {
    var winY = typeof globalScope.scrollY === 'number' ? globalScope.scrollY : 0;
    var docY = document.documentElement ? document.documentElement.scrollTop : 0;
    var ws = document.querySelector('.workspace');
    var wsY = ws ? ws.scrollTop : 0;
    return Math.max(winY, docY, wsY, 0);
  }

  function resetScrollState() {
    state.scrollRatio = 0;
    if (document.documentElement) {
      document.documentElement.style.removeProperty('--gm-scroll');
      document.documentElement.classList.remove('gm-scrolled');
    }
  }

  function syncScrollDepth() {
    if (!state.mounted || isOffOrReduced()) {
      resetScrollState();
      return;
    }
    var y = readScrollY();
    var ratio = Math.min(1, Math.max(0, y / 180));
    if (Math.abs(ratio - state.scrollRatio) >= 0.005 || (ratio === 0 && state.scrollRatio !== 0)) {
      state.scrollRatio = ratio;
      document.documentElement.style.setProperty('--gm-scroll', ratio.toFixed(3));
    }
    document.documentElement.classList.toggle('gm-scrolled', y > 12);
  }

  function onScroll() {
    if (!state.mounted || isOffOrReduced() || (document.hidden || state.blurred) || state.scrollRafId) return;
    state.scrollRafId = requestFrame(function () {
      state.scrollRafId = 0;
      syncScrollDepth();
    });
  }

  function updateEnvironmentState() {
    var prevGlass = state.glassMode;
    state.glassMode = readGlassMode();
    state.reduced = computeReduced();
    state.coarse = computeCoarse();

    if (isOffOrReduced()) {
      snapAllToRest();
      resetScrollState();
    } else {
      refresh(document);
      syncScrollDepth();
      if (prevGlass !== 'full' && state.glassMode === 'full') {
        triggerTierPulse();
      }
    }
  }

  function bindMedia(mq, fn) {
    if (!mq) return;
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', fn);
      state.listeners.push(function () {
        mq.removeEventListener('change', fn);
      });
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(fn);
      state.listeners.push(function () {
        mq.removeListener(fn);
      });
    }
  }

  function listen(target, type, fn, opts) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, opts);
    state.listeners.push(function () {
      target.removeEventListener(type, fn, opts);
    });
  }

  function isOwnMutationRecord(record) {
    var t = record.target;
    if (t && t.classList && (t.classList.contains('gm-lens') || t.classList.contains('gm-caustic') || t.classList.contains('gm-ripple'))) {
      return true;
    }
    if (record.addedNodes && record.addedNodes.length === 1 && (!record.removedNodes || record.removedNodes.length === 0)) {
      var n = record.addedNodes[0];
      if (n && n.nodeType === 1 && n.classList &&
        (n.classList.contains('gm-lens') || n.classList.contains('gm-caustic') || n.classList.contains('gm-ripple'))) {
        return true;
      }
    }
    if (record.removedNodes && record.removedNodes.length === 1 && (!record.addedNodes || record.addedNodes.length === 0)) {
      var r = record.removedNodes[0];
      if (r && r.nodeType === 1 && r.classList &&
        (r.classList.contains('gm-lens') || r.classList.contains('gm-caustic') || r.classList.contains('gm-ripple'))) {
        return true;
      }
    }
    return false;
  }

  function bindEvents() {
    if (typeof globalScope.matchMedia === 'function') {
      try {
        state.reducedMotionMq = globalScope.matchMedia('(prefers-reduced-motion: reduce)');
        state.coarsePointerMq = globalScope.matchMedia('(hover: none), (pointer: coarse)');
        bindMedia(state.reducedMotionMq, updateEnvironmentState);
        bindMedia(state.coarsePointerMq, updateEnvironmentState);
      } catch (_err) {
        // ignore matchMedia failures
      }
    }

    listen(document, 'pointermove', onPointerMove, { passive: true });
    listen(document, 'pointerleave', resetHovered, { passive: true });
    listen(document, 'pointerdown', onPointerDown, { passive: true });
    function suspend() {
      snapAllToRest();
      cancelFrame(state.refreshRafId);
      cancelFrame(state.scrollRafId);
      state.refreshRafId = state.scrollRafId = 0;
    }
    listen(globalScope, 'blur', function () { state.blurred = true; suspend(); }, false);
    listen(globalScope, 'focus', function () { state.blurred = false; scheduleRefresh(); onScroll(); }, false);
    listen(document, 'visibilitychange', function () {
      if (document.hidden || state.blurred) suspend();
      else { scheduleRefresh(); onScroll(); }
    }, false);
    listen(globalScope, 'scroll', onScroll, { passive: true });
    listen(document, 'scroll', onScroll, { passive: true, capture: true });

    if (typeof globalScope.MutationObserver === 'function') {
      if (document.documentElement) {
        state.attrObserver = new globalScope.MutationObserver(updateEnvironmentState);
        state.attrObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-glass', 'data-motion']
        });
      }
      if (document.body) {
        state.domObserver = new globalScope.MutationObserver(function (records) {
          for (var i = 0; i < records.length; i += 1) {
            var record = records[i];
            // Text clocks, LRC lyrics and playback progress do not add/remove glass hosts.
            var structural = Array.from(record.addedNodes || []).some(function (node) { return node.nodeType === 1; }) ||
              Array.from(record.removedNodes || []).some(function (node) { return node.nodeType === 1; });
            if (structural && !isOwnMutationRecord(record)) {
              scheduleRefresh();
              break;
            }
          }
        });
        state.domObserver.observe(document.body, {
          childList: true,
          subtree: true
        });
      }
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
    if (state.domObserver) {
      state.domObserver.disconnect();
      state.domObserver = null;
    }
    if (state.attrObserver) {
      state.attrObserver.disconnect();
      state.attrObserver = null;
    }
    state.reducedMotionMq = null;
    state.coarsePointerMq = null;
  }

  function mount(root) {
    if (state.mounted) {
      updateEnvironmentState();
      refresh(root || document);
      return api;
    }
    state.mounted = true;
    state.blurred = false;
    state.glassMode = readGlassMode();
    bindEvents();
    updateEnvironmentState();
    refresh(root || document);
    return api;
  }

  function unmount() {
    state.pendingPointer = null;
    stopLoop();
    clearTierPulse();
    if (state.scrollRafId) {
      cancelFrame(state.scrollRafId);
      state.scrollRafId = 0;
    }
    if (state.refreshRafId) {
      cancelFrame(state.refreshRafId);
      state.refreshRafId = 0;
    }
    Array.from(state.hosts.keys()).forEach(detachHost);
    Array.from(state.varHosts.keys()).forEach(detachVarHost);
    state.activeSet.clear();
    state.hoveredEl = null;
    state.lastPointerX = null;
    state.lastPointerY = null;
    clearGlobalVars();
    resetScrollState();
    unbindEvents();
    state.mounted = false;
  }

  function getState() {
    return {
      mounted: state.mounted,
      glassMode: state.glassMode,
      reduced: state.reduced,
      coarse: state.coarse,
      hosts: state.hosts.size,
      varHosts: state.varHosts.size,
      activeCount: state.activeSet.size,
      globalLightActive: state.global.gactive > 0,
      scrollRatio: state.scrollRatio,
      rafRunning: state.rafId !== 0
    };
  }

  var api = {
    mount: mount,
    unmount: unmount,
    getState: getState,
    version: '1.1.0'
  };

  globalScope.meTubeGlassMotion = api;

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
