(function (globalScope) {
  'use strict';

  var TARGET_SELECTOR = [
    '.notification-trigger',
    '.follow-button[data-action="follow"]',
    '[data-bell-toggle]'
  ].join(', ');

  var HOVER_COOLDOWN_MS = 700;
  var RING_DURATION_MS = 640;
  var BURST_DURATION_MS = 640;
  var UNFOLLOW_DURATION_MS = 300;

  var state = {
    mounted: false,
    disabled: false,
    items: new Map(),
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

  function readUnreadCount(el) {
    var attrVal = el.getAttribute('data-unread');
    if (attrVal != null && attrVal !== '') {
      var parsedAttr = Number(attrVal);
      if (!Number.isNaN(parsedAttr)) return parsedAttr;
    }
    var badge = el.querySelector('.badge, .notification-badge, [data-unread], [data-count]');
    if (!badge) return 0;
    var textVal = Number(String(badge.textContent || '').trim());
    return Number.isNaN(textVal) ? 1 : textVal;
  }

  function isFollowPressed(el) {
    if (!el) return false;
    return el.getAttribute('aria-pressed') === 'true' || el.classList.contains('is-following');
  }

  function ensureWaves(el, rec) {
    var inner = el.querySelector('.bell-toggle__wave--inner');
    var outer = el.querySelector('.bell-toggle__wave--outer');
    if (!inner) {
      inner = document.createElement('span');
      inner.className = 'bell-toggle__wave bell-toggle__wave--inner';
      inner.setAttribute('aria-hidden', 'true');
      el.appendChild(inner);
      rec.createdWaves.push(inner);
    }
    if (!outer) {
      outer = document.createElement('span');
      outer.className = 'bell-toggle__wave bell-toggle__wave--outer';
      outer.setAttribute('aria-hidden', 'true');
      el.appendChild(outer);
      rec.createdWaves.push(outer);
    }
  }

  function clearAnimAttrs(rec) {
    stopTimer(rec.timer);
    rec.timer = 0;
    rec.el.removeAttribute('data-bt-ringing');
    rec.el.removeAttribute('data-bt-burst');
    rec.el.removeAttribute('data-bt-unfollow');
  }

  function triggerBellRing(rec, kind) {
    if (!state.mounted || state.disabled || !rec || !rec.el.isConnected) return false;
    var now = Date.now();
    if (kind === 'hover' && now - rec.lastRingAt < HOVER_COOLDOWN_MS) {
      return false;
    }
    rec.lastRingAt = now;
    clearAnimAttrs(rec);
    try {
      void rec.el.offsetWidth;
    } catch (_err) {
      // ignore layout errors
    }
    rec.el.setAttribute('data-bt-ringing', 'true');
    rec.timer = startTimer(function () {
      rec.timer = 0;
      rec.el.removeAttribute('data-bt-ringing');
    }, RING_DURATION_MS);
    return true;
  }

  function triggerFollowFeedback(rec, followed) {
    if (!state.mounted || state.disabled || !rec || !rec.el.isConnected) return false;
    clearAnimAttrs(rec);
    try {
      void rec.el.offsetWidth;
    } catch (_err) {
      // ignore
    }
    var attr = followed ? 'data-bt-burst' : 'data-bt-unfollow';
    var ms = followed ? BURST_DURATION_MS : UNFOLLOW_DURATION_MS;
    rec.el.setAttribute(attr, 'true');
    rec.timer = startTimer(function () {
      rec.timer = 0;
      rec.el.removeAttribute(attr);
    }, ms);
    return true;
  }

  function ring(target, kind) {
    if (!target || !state.mounted || state.disabled) return false;
    if (!state.items.has(target)) {
      attachTarget(target);
    }
    var rec = state.items.get(target);
    if (!rec) return false;
    return triggerBellRing(rec, kind || 'manual');
  }

  function attachTarget(el) {
    if (!el || el.nodeType !== 1 || state.items.has(el) || state.disabled) return;

    var isFollow = el.classList.contains('follow-button');
    el.classList.add('bell-toggle');
    el.setAttribute('data-bt-live', '1');

    var rec = {
      el: el,
      isFollow: isFollow,
      pressed: isFollow ? isFollowPressed(el) : false,
      unread: isFollow ? 0 : readUnreadCount(el),
      lastRingAt: 0,
      timer: 0,
      createdWaves: [],
      selfObserver: null,
      unbind: null
    };

    ensureWaves(el, rec);

    var onPointerEnter = function (event) {
      if (isFollow) return;
      if (event && event.pointerType === 'touch') return;
      triggerBellRing(rec, 'hover');
    };

    var onClick = function () {
      if (!isFollow) {
        triggerBellRing(rec, 'click');
      }
    };

    el.addEventListener('pointerenter', onPointerEnter, { passive: true });
    el.addEventListener('click', onClick);

    if (typeof globalScope.MutationObserver === 'function') {
      rec.selfObserver = new globalScope.MutationObserver(function (mutations) {
        var relevant = false;
        for (var i = 0; i < mutations.length; i += 1) {
          var m = mutations[i];
          if (m.type === 'attributes' && m.attributeName && m.attributeName.indexOf('data-bt-') === 0) {
            continue;
          }
          if (m.addedNodes && m.addedNodes.length) {
            var allWaves = true;
            for (var k = 0; k < m.addedNodes.length; k += 1) {
              var n = m.addedNodes[k];
              if (!(n && n.nodeType === 1 && n.classList && n.classList.contains('bell-toggle__wave'))) {
                allWaves = false;
                break;
              }
            }
            if (allWaves) continue;
          }
          relevant = true;
          break;
        }
        if (!relevant) return;

        if (isFollow) {
          var nextPressed = isFollowPressed(el);
          if (nextPressed !== rec.pressed) {
            rec.pressed = nextPressed;
            triggerFollowFeedback(rec, nextPressed);
          }
        } else {
          var nextUnread = readUnreadCount(el);
          if (nextUnread > rec.unread) {
            rec.unread = nextUnread;
            triggerBellRing(rec, 'unread');
          } else {
            rec.unread = nextUnread;
          }
        }
      });
      rec.selfObserver.observe(el, {
        attributes: true,
        attributeFilter: ['aria-pressed', 'class', 'data-unread', 'data-count'],
        childList: true,
        subtree: true,
        characterData: true
      });
    }

    rec.unbind = function () {
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('click', onClick);
      if (rec.selfObserver) {
        rec.selfObserver.disconnect();
        rec.selfObserver = null;
      }
    };

    state.items.set(el, rec);
  }

  function detachTarget(el) {
    var rec = state.items.get(el);
    if (!rec) return;
    state.items.delete(el);
    clearAnimAttrs(rec);
    if (rec.unbind) rec.unbind();
    while (rec.createdWaves.length) {
      var w = rec.createdWaves.pop();
      if (w && w.parentNode) w.parentNode.removeChild(w);
    }
    el.classList.remove('bell-toggle');
    el.removeAttribute('data-bt-live');
  }

  function detachAll() {
    var keys = Array.from(state.items.keys());
    for (var i = 0; i < keys.length; i += 1) {
      detachTarget(keys[i]);
    }
  }

  function refresh(root) {
    if (!state.mounted) return;
    if (state.disabled) {
      detachAll();
      return;
    }

    state.items.forEach(function (_rec, el) {
      if (!el.isConnected) detachTarget(el);
    });

    var scope = root && root.querySelectorAll ? root : document;
    var found = scope.querySelectorAll ? scope.querySelectorAll(TARGET_SELECTOR) : [];
    for (var i = 0; i < found.length; i += 1) {
      var el = found[i];
      if (!state.items.has(el)) {
        attachTarget(el);
      }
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
          if (r.addedNodes && r.addedNodes.length === 1) {
            var n = r.addedNodes[0];
            if (n && n.nodeType === 1 && n.classList && n.classList.contains('bell-toggle__wave')) {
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
    ring: ring,
    refresh: refresh,
    version: '1.0.0'
  };

  globalScope.meTubeBellToggle = api;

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
