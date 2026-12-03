(function (globalScope) {
  'use strict';

  var TARGET_SELECTOR = [
    '.anime-side-list',
    '#scene-picker-list',
    '#playlist-picker-list',
    '[data-gradual-blur]'
  ].join(', ');

  var DEFAULT_LAYERS = 5;
  var DEFAULT_MAX_BLUR = 12;
  var DEFAULT_HEIGHT = 36;
  var FADE_RANGE_PX = 28;
  var OVERFLOW_TOLERANCE_PX = 2;

  var state = {
    mounted: false,
    disabled: false,
    instances: new Map(),
    observer: null,
    resizeObserver: null,
    reducedMotionMq: null,
    listeners: [],
    rafPending: false
  };

  function matchesReducedMotion() {
    if (state.reducedMotionMq && typeof state.reducedMotionMq.matches === 'boolean') {
      return Boolean(state.reducedMotionMq.matches);
    }
    if (typeof globalScope.matchMedia !== 'function') return false;
    try {
      return Boolean(globalScope.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_err) {
      return false;
    }
  }

  function buildStack(options) {
    var opts = options || {};
    var edge = opts.edge === 'top' ? 'top' : 'bottom';
    var layerCount = Math.max(1, Math.round(Number(opts.layerCount) || DEFAULT_LAYERS));
    var maxBlur = Math.max(1, Number(opts.maxBlur) || DEFAULT_MAX_BLUR);
    var direction = edge === 'top' ? 'to top' : 'to bottom';
    var increment = 100 / layerCount;
    var layers = [];

    for (var i = 1; i <= layerCount; i += 1) {
      var progress = i / layerCount;
      // Exponential stepped progression matches React Bits GradualBlur curve.
      var factor = (Math.pow(2, progress * 3) - 1) / 7;
      var blurPx = Number((maxBlur * factor).toFixed(2));
      var p1 = Number((increment * (i - 1)).toFixed(1));
      var p2 = Number((increment * i).toFixed(1));
      var p3 = Number(Math.min(100, increment * (i + 1)).toFixed(1));

      var mask;
      if (p3 > p2 && p2 < 100) {
        mask = 'linear-gradient(' + direction + ', transparent ' + p1 + '%, black ' + p2 + '%, black ' + p3 + '%, transparent 100%)';
      } else {
        mask = 'linear-gradient(' + direction + ', transparent ' + p1 + '%, black ' + p2 + '%, black 100%)';
      }

      layers.push({
        index: i,
        blurPx: blurPx,
        startPct: p1,
        endPct: p2,
        mask: mask
      });
    }

    return layers;
  }

  function createEdgeOverlay(edge, stack, blurHeight) {
    var root = document.createElement('div');
    root.className = 'gradual-blur gradual-blur--' + edge;
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('data-edge', edge);
    root.style.setProperty('--gb-height', blurHeight + 'px');
    root.style.setProperty('--gradual-blur-reveal', '0');

    var inner = document.createElement('div');
    inner.className = 'gradual-blur-inner';

    for (var i = 0; i < stack.length; i += 1) {
      var spec = stack[i];
      var layer = document.createElement('div');
      layer.className = 'gradual-blur-layer';
      layer.style.setProperty('backdrop-filter', 'blur(' + spec.blurPx + 'px)');
      layer.style.setProperty('-webkit-backdrop-filter', 'blur(' + spec.blurPx + 'px)');
      layer.style.setProperty('mask-image', spec.mask);
      layer.style.setProperty('-webkit-mask-image', spec.mask);
      inner.appendChild(layer);
    }

    root.appendChild(inner);
    return root;
  }

  function computeReveal(scroller) {
    var scrollHeight = Number(scroller.scrollHeight) || 0;
    var clientHeight = Number(scroller.clientHeight) || 0;
    var scrollTop = Number(scroller.scrollTop) || 0;
    var maxScroll = Math.max(0, scrollHeight - clientHeight);

    if (maxScroll <= OVERFLOW_TOLERANCE_PX) {
      return { top: 0, bottom: 0 };
    }

    var top = Math.min(1, Math.max(0, scrollTop / FADE_RANGE_PX));
    var remaining = Math.max(0, maxScroll - scrollTop);
    var bottom = Math.min(1, Math.max(0, remaining / FADE_RANGE_PX));

    return {
      top: Number(top.toFixed(3)),
      bottom: Number(bottom.toFixed(3))
    };
  }

  function updateGeometry(record) {
    var scroller = record.scroller;
    var host = record.host;
    if (!scroller || !host || !scroller.isConnected || !host.isConnected) return;

    var blurHeight = record.blurHeight;
    var sr = typeof scroller.getBoundingClientRect === 'function' ? scroller.getBoundingClientRect() : null;
    var hr = typeof host.getBoundingClientRect === 'function' ? host.getBoundingClientRect() : null;

    if (sr && hr && sr.width > 0 && sr.height > 0 && hr.width > 0 && hr.height > 0) {
      var left = Math.max(0, Math.round(sr.left - hr.left));
      var width = Math.max(0, Math.round(scroller.clientWidth || sr.width));
      var top = Math.max(0, Math.round(sr.top - hr.top));
      var bottomTop = Math.max(top, Math.round(sr.bottom - hr.top - blurHeight));

      record.topEl.setAttribute('data-has-rect', 'true');
      record.bottomEl.setAttribute('data-has-rect', 'true');
      record.topEl.style.setProperty('--gb-left', left + 'px');
      record.topEl.style.setProperty('--gb-width', width + 'px');
      record.topEl.style.setProperty('--gb-top', top + 'px');
      record.bottomEl.style.setProperty('--gb-left', left + 'px');
      record.bottomEl.style.setProperty('--gb-width', width + 'px');
      record.bottomEl.style.setProperty('--gb-bottom-top', bottomTop + 'px');
    } else {
      record.topEl.removeAttribute('data-has-rect');
      record.bottomEl.removeAttribute('data-has-rect');
      record.topEl.style.removeProperty('--gb-left');
      record.topEl.style.removeProperty('--gb-width');
      record.topEl.style.removeProperty('--gb-top');
      record.bottomEl.style.removeProperty('--gb-left');
      record.bottomEl.style.removeProperty('--gb-width');
      record.bottomEl.style.removeProperty('--gb-bottom-top');
    }

    var reveal = computeReveal(scroller);
    record.topEl.style.setProperty('--gradual-blur-reveal', String(reveal.top));
    record.bottomEl.style.setProperty('--gradual-blur-reveal', String(reveal.bottom));
    record.topEl.setAttribute('data-visible', reveal.top > 0.02 ? 'true' : 'false');
    record.bottomEl.setAttribute('data-visible', reveal.bottom > 0.02 ? 'true' : 'false');
  }

  function attachScroller(scroller) {
    if (!scroller || state.instances.has(scroller) || state.disabled) return;
    var host = scroller.parentElement;
    if (!host) return;

    var addedPositionClass = false;
    try {
      var cs = globalScope.getComputedStyle ? globalScope.getComputedStyle(host) : null;
      if (!cs || !cs.position || cs.position === 'static') {
        host.classList.add('gb-host--positioned');
        addedPositionClass = true;
      }
    } catch (_err) {
      host.classList.add('gb-host--positioned');
      addedPositionClass = true;
    }

    host.classList.add('gb-host');
    scroller.setAttribute('data-gb-bound', '1');

    var blurHeight = Math.max(16, Math.round(Number(scroller.getAttribute('data-gb-height')) || DEFAULT_HEIGHT));
    var topEl = createEdgeOverlay('top', buildStack({ edge: 'top', layerCount: DEFAULT_LAYERS, maxBlur: DEFAULT_MAX_BLUR }), blurHeight);
    var bottomEl = createEdgeOverlay('bottom', buildStack({ edge: 'bottom', layerCount: DEFAULT_LAYERS, maxBlur: DEFAULT_MAX_BLUR }), blurHeight);

    host.appendChild(topEl);
    host.appendChild(bottomEl);

    var record = {
      scroller: scroller,
      host: host,
      topEl: topEl,
      bottomEl: bottomEl,
      blurHeight: blurHeight,
      addedPositionClass: addedPositionClass,
      onScroll: null
    };

    record.onScroll = function () {
      updateGeometry(record);
    };
    scroller.addEventListener('scroll', record.onScroll, { passive: true });

    if (state.resizeObserver) {
      try {
        state.resizeObserver.observe(scroller);
        state.resizeObserver.observe(host);
      } catch (_err) {
        // ignore observer errors in mocked DOMs
      }
    }

    state.instances.set(scroller, record);
    updateGeometry(record);
  }

  function detachScroller(scroller) {
    var record = state.instances.get(scroller);
    if (!record) return;
    state.instances.delete(scroller);

    try {
      scroller.removeEventListener('scroll', record.onScroll, { passive: true });
    } catch (_err) {
      scroller.removeEventListener('scroll', record.onScroll);
    }
    scroller.removeAttribute('data-gb-bound');

    if (state.resizeObserver) {
      try {
        state.resizeObserver.unobserve(scroller);
        state.resizeObserver.unobserve(record.host);
      } catch (_err) {
        // ignore unobserve failure
      }
    }

    if (record.topEl && record.topEl.parentNode) {
      record.topEl.parentNode.removeChild(record.topEl);
    }
    if (record.bottomEl && record.bottomEl.parentNode) {
      record.bottomEl.parentNode.removeChild(record.bottomEl);
    }

    var hostStillUsed = false;
    state.instances.forEach(function (other) {
      if (other.host === record.host) hostStillUsed = true;
    });
    if (!hostStillUsed && record.host) {
      record.host.classList.remove('gb-host');
      if (record.addedPositionClass) {
        record.host.classList.remove('gb-host--positioned');
      }
    }
  }

  function detachAll() {
    var keys = Array.from(state.instances.keys());
    for (var i = 0; i < keys.length; i += 1) {
      detachScroller(keys[i]);
    }
  }

  function refresh(root) {
    if (!state.mounted) return;
    if (state.disabled) {
      detachAll();
      return;
    }

    // Prune disconnected scrollers first
    state.instances.forEach(function (record, scroller) {
      if (!scroller.isConnected || !record.host.isConnected) {
        detachScroller(scroller);
      }
    });

    var scope = root && root.querySelectorAll ? root : document;
    var found = scope.querySelectorAll ? scope.querySelectorAll(TARGET_SELECTOR) : [];
    for (var i = 0; i < found.length; i += 1) {
      var el = found[i];
      if (!state.instances.has(el)) {
        attachScroller(el);
      }
    }

    state.instances.forEach(function (record) {
      updateGeometry(record);
    });
  }

  function scheduleRefresh() {
    if (!state.mounted || state.rafPending) return;
    state.rafPending = true;
    var run = function () {
      state.rafPending = false;
      refresh(document);
    };
    if (typeof globalScope.requestAnimationFrame === 'function') {
      globalScope.requestAnimationFrame(run);
    } else {
      setTimeout(run, 0);
    }
  }

  function updateMediaState() {
    var nextDisabled = matchesReducedMotion();
    if (nextDisabled === state.disabled) return;
    state.disabled = nextDisabled;
    if (state.disabled) {
      detachAll();
    } else {
      refresh(document);
    }
  }

  function bindEvents() {
    if (typeof globalScope.ResizeObserver === 'function') {
      state.resizeObserver = new globalScope.ResizeObserver(function () {
        state.instances.forEach(function (record) {
          updateGeometry(record);
        });
      });
    }

    if (typeof globalScope.MutationObserver === 'function' && document.body) {
      state.observer = new globalScope.MutationObserver(function () {
        refresh(document);
      });
      state.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'open', 'class', 'data-gradual-blur']
      });
    }

    var onResize = function () {
      scheduleRefresh();
    };
    globalScope.addEventListener('resize', onResize, { passive: true });
    state.listeners.push(function () {
      globalScope.removeEventListener('resize', onResize);
    });

    if (typeof globalScope.matchMedia === 'function') {
      try {
        var mq = globalScope.matchMedia('(prefers-reduced-motion: reduce)');
        state.reducedMotionMq = mq;
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', updateMediaState);
          state.listeners.push(function () { mq.removeEventListener('change', updateMediaState); });
        } else if (typeof mq.addListener === 'function') {
          mq.addListener(updateMediaState);
          state.listeners.push(function () { mq.removeListener(updateMediaState); });
        }
      } catch (_err) {
        // ignore environments where matchMedia fails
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
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    if (state.resizeObserver) {
      state.resizeObserver.disconnect();
      state.resizeObserver = null;
    }
    state.reducedMotionMq = null;
  }

  function mount(root) {
    if (state.mounted) {
      updateMediaState();
      refresh(root || document);
      return api;
    }
    state.mounted = true;
    bindEvents();
    state.disabled = matchesReducedMotion();
    refresh(root || document);
    return api;
  }

  function unmount() {
    detachAll();
    unbindEvents();
    state.mounted = false;
    state.disabled = false;
  }

  var api = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    buildStack: buildStack,
    version: '1.0.0'
  };

  globalScope.meTubeGradualBlur = api;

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
