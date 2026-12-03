(function (globalScope) {
  'use strict';

  var TARGET_SELECTOR = [
    '.anime-grid > .anime-card',
    '.anime-detail-hero',
    '.anime-episode-grid > .anime-episode',
    '.anime-rule-list > .anime-rule-item',
    '.anime-rule-card',
    '[data-animated-content]'
  ].join(', ');

  var STAGGER_STEP_MS = 28;
  var MAX_STAGGER_INDEX = 9;
  var FALLBACK_SETTLE_BASE_MS = 520;

  var state = {
    mounted: false,
    disabled: false,
    items: new Map(),
    io: null,
    observer: null,
    reducedMotionMq: null,
    listeners: []
  };

  function startTimer(fn, ms) {
    return (globalScope.setTimeout || setTimeout)(fn, ms);
  }

  function stopTimer(id) {
    if (id) {
      (globalScope.clearTimeout || clearTimeout)(id);
    }
  }

  function requestFrame(fn) {
    if (typeof globalScope.requestAnimationFrame === 'function') {
      return globalScope.requestAnimationFrame(fn);
    }
    return startTimer(fn, 0);
  }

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

  function hasObserverSupport() {
    return typeof globalScope.IntersectionObserver === 'function';
  }

  function isEligible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.classList.contains('anime-skeleton')) return false;
    if (el.getAttribute('data-animated-content') === 'off') return false;
    if (el.getAttribute('data-ac-settled') === '1') return false;
    if (el.hidden) return false;
    if (el.closest && el.closest('[hidden], dialog:not([open])')) return false;
    return true;
  }

  function settleElement(el, markSettled) {
    var rec = state.items.get(el);
    if (rec) {
      stopTimer(rec.timer);
      rec.timer = 0;
      if (rec.onTransitionEnd) {
        el.removeEventListener('transitionend', rec.onTransitionEnd);
        rec.onTransitionEnd = null;
      }
      state.items.delete(el);
    }
    if (state.io) {
      try {
        state.io.unobserve(el);
      } catch (_err) {
        // ignore unobserve failure
      }
    }
    el.classList.remove('ac-item');
    el.removeAttribute('data-ac-state');
    el.style.removeProperty('--ac-delay');
    if (markSettled) {
      el.setAttribute('data-ac-settled', '1');
    } else {
      el.removeAttribute('data-ac-settled');
    }
  }

  function settleAll(markSettled) {
    var keys = Array.from(state.items.keys());
    for (var i = 0; i < keys.length; i += 1) {
      settleElement(keys[i], markSettled);
    }
    if (markSettled) {
      var remaining = document.querySelectorAll ? document.querySelectorAll('.ac-item, [data-ac-state]') : [];
      for (var j = 0; j < remaining.length; j += 1) {
        settleElement(remaining[j], true);
      }
    }
  }

  function reveal(el) {
    var rec = state.items.get(el);
    if (!rec || rec.revealed) return;
    rec.revealed = true;

    if (state.io) {
      try {
        state.io.unobserve(el);
      } catch (_err) {
        // ignore
      }
    }

    requestFrame(function () {
      if (!el.isConnected) {
        settleElement(el, false);
        return;
      }
      if (state.disabled) {
        settleElement(el, true);
        return;
      }

      try {
        void el.offsetHeight;
      } catch (_err) {
        // ignore in synthetic DOM
      }
      el.setAttribute('data-ac-state', 'entering');

      var onTransitionEnd = function (event) {
        if (!event || event.target === el) {
          settleElement(el, true);
        }
      };
      rec.onTransitionEnd = onTransitionEnd;
      el.addEventListener('transitionend', onTransitionEnd);

      rec.timer = startTimer(function () {
        settleElement(el, true);
      }, rec.delayMs + FALLBACK_SETTLE_BASE_MS);
    });
  }

  function createIntersectionObserver() {
    if (!hasObserverSupport()) return null;
    if (state.io) return state.io;
    state.io = new globalScope.IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i += 1) {
        if (entries[i].isIntersecting) {
          reveal(entries[i].target);
        }
      }
    }, { threshold: 0.01, rootMargin: '0px 0px -2% 0px' });
    return state.io;
  }

  function refresh(root) {
    if (!state.mounted) return;
    if (state.disabled || !hasObserverSupport()) {
      settleAll(true);
      return;
    }

    state.items.forEach(function (_rec, el) {
      if (!el.isConnected) {
        settleElement(el, false);
      }
    });

    var scope = root && root.querySelectorAll ? root : document;
    var found = scope.querySelectorAll ? scope.querySelectorAll(TARGET_SELECTOR) : [];
    var newBatch = [];
    for (var i = 0; i < found.length; i += 1) {
      var el = found[i];
      if (!state.items.has(el) && isEligible(el)) {
        newBatch.push(el);
      }
    }
    if (!newBatch.length) return;

    var io = createIntersectionObserver();
    if (!io) return;

    for (var j = 0; j < newBatch.length; j += 1) {
      var item = newBatch[j];
      var delayMs = Math.min(j, MAX_STAGGER_INDEX) * STAGGER_STEP_MS;
      item.classList.add('ac-item');
      item.setAttribute('data-ac-state', 'pending');
      item.style.setProperty('--ac-delay', delayMs + 'ms');

      state.items.set(item, {
        el: item,
        delayMs: delayMs,
        revealed: false,
        timer: 0,
        onTransitionEnd: null
      });

      io.observe(item);
    }
  }

  function updateMediaState() {
    var nextDisabled = matchesReducedMotion();
    if (nextDisabled === state.disabled) return;
    state.disabled = nextDisabled;
    if (state.disabled) {
      settleAll(true);
    }
  }

  function bindEvents() {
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
        // ignore matchMedia errors
      }
    }

    if (typeof globalScope.MutationObserver === 'function' && document.body) {
      state.observer = new globalScope.MutationObserver(function (records) {
        var relevant = false;
        for (var i = 0; i < records.length; i += 1) {
          var r = records[i];
          if (r.type === 'attributes') {
            if (r.attributeName === 'data-ac-state' || r.attributeName === 'data-ac-settled') {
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
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'open', 'data-animated-content']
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
    if (state.io) {
      state.io.disconnect();
      state.io = null;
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
    var allTracked = document.querySelectorAll ? document.querySelectorAll('[data-ac-settled="1"], .ac-item') : [];
    for (var i = 0; i < allTracked.length; i += 1) {
      settleElement(allTracked[i], false);
    }
    settleAll(false);
    unbindEvents();
    state.mounted = false;
    state.disabled = false;
  }

  var api = {
    mount: mount,
    unmount: unmount,
    reveal: reveal,
    refresh: refresh,
    version: '1.0.0'
  };

  globalScope.meTubeAnimatedContent = api;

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
