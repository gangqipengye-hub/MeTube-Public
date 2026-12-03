/* Motion preference override. MeTube follows the system by default; when a machine
   turns animations off in Windows, "full" still plays the effects. Both CSS and
   matchMedia have to be answered, because CSS media queries do not go through
   window.matchMedia. A mode change reloads so every module mounts against one answer. */
(function () {
  'use strict';
  var KEY = 'metube-motion';
  var MODES = ['auto', 'full', 'reduced'];
  var root = document.documentElement;
  var nativeMatchMedia = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
  var systemReduced = false;
  try { systemReduced = !!(nativeMatchMedia && nativeMatchMedia('(prefers-reduced-motion: reduce)').matches); } catch (error) {}
  var mode = readMode();
  var MOTION = /prefers-reduced-motion/i;
  var FEATURE = /(\bnot\s+)?\(\s*prefers-reduced-motion(?:\s*:\s*(reduce|no-preference))?\s*\)/gi;

  function readMode() {
    try {
      var value = localStorage.getItem(KEY);
      return MODES.indexOf(value) >= 0 ? value : 'auto';
    } catch (error) {
      return 'auto';
    }
  }

  function effective() {
    return mode === 'auto' ? (systemReduced ? 'reduced' : 'full') : mode;
  }

  /* Splits a media query list on commas that are not inside parentheses. */
  function splitTop(text) {
    var chunks = [], depth = 0, start = 0;
    for (var i = 0; i < text.length; i++) {
      var character = text.charAt(i);
      if (character === '(') depth++;
      else if (character === ')') depth = Math.max(0, depth - 1);
      else if (character === ',' && depth === 0) {
        chunks.push(text.slice(start, i));
        start = i + 1;
      }
    }
    chunks.push(text.slice(start));
    return chunks;
  }

  function cleanupQuery(text) {
    var value = text.replace(/\s+/g, ' ').trim();
    for (var pass = 0; pass < 3; pass++) {
      value = value
        .replace(/^and\s+/i, '')
        .replace(/\s+and\s*$/i, '')
        .replace(/\(\s*and\s+/gi, '(')
        .replace(/\s+and\s*\)/gi, ')')
        .replace(/\s+and\s+and\s+/gi, ' and ');
    }
    value = value.trim();
    return value === '' || /^and$/i.test(value) ? '' : value;
  }

  /* null means this chunk has no motion condition and stays untouched. */
  function rewriteChunk(chunk, target) {
    var hasReduce = false, hasNoPreference = false;
    var stripped = chunk.replace(FEATURE, function (match, negation, value) {
      var noPreference = (value || '').toLowerCase() === 'no-preference';
      if (negation) noPreference = !noPreference;
      if (noPreference) hasNoPreference = true;
      else hasReduce = true;
      return '';
    });
    if (!hasReduce && !hasNoPreference) return null;
    var rest = cleanupQuery(stripped);
    /* A chunk asking for both ends of one binary preference can never match. */
    if (hasReduce && hasNoPreference) return 'not all';
    if (hasNoPreference) return target === 'full' ? (rest || 'all') : 'not all';
    return target === 'full' ? 'not all' : (rest || 'all');
  }

  function rewriteQuery(text, target) {
    if (typeof text !== 'string' || !MOTION.test(text)) return null;
    var wanted = target === 'reduced' ? 'reduced' : 'full';
    var chunks = splitTop(text), output = [], changed = false;
    for (var i = 0; i < chunks.length; i++) {
      var next = rewriteChunk(chunks[i], wanted);
      if (next === null) {
        output.push(chunks[i].trim());
        continue;
      }
      changed = true;
      if (next !== 'not all') output.push(next);
    }
    if (!changed) return null;
    return output.length ? output.join(', ') : 'not all';
  }

  function rewriteRules(rules, target, owner) {
    for (var i = rules.length - 1; i >= 0; i--) {
      var rule = null;
      try { rule = rules[i]; } catch (error) { continue; }
      if (!rule) continue;
      if (rule.media && typeof rule.media.mediaText === 'string' && MOTION.test(rule.media.mediaText)) {
        var next = rewriteQuery(rule.media.mediaText, target);
        if (next === 'not all') {
          var removed = false;
          if (owner) {
            try { owner.deleteRule(i); removed = true; } catch (error) {}
          }
          /* CSSRuleList has no deleteRule; a media rule parked on "not all" never matches. */
          if (!removed) {
            try { rule.media.mediaText = 'not all'; } catch (error) {}
          } else {
            continue;
          }
        } else if (next) {
          try { rule.media.mediaText = next; } catch (error) {}
        }
      }
      try {
        if (rule.cssRules && rule.cssRules.length) rewriteRules(rule.cssRules, target, rule);
      } catch (error) {}
    }
  }

  function applyStyles() {
    if (mode === 'auto' || !document.styleSheets) return;
    var target = effective();
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i], rules = null;
      try { rules = sheet.cssRules; } catch (error) { continue; }
      if (rules) rewriteRules(rules, target, sheet);
    }
  }

  function syncAttributes() {
    root.setAttribute('data-motion', effective());
    root.setAttribute('data-motion-mode', mode);
    root.setAttribute('data-motion-system', systemReduced ? 'reduced' : 'full');
  }

  if (nativeMatchMedia) {
    var systemQuery = nativeMatchMedia('(prefers-reduced-motion: reduce)');
    var onSystemChange = function (event) {
      systemReduced = !!event.matches;
      syncAttributes();
    };
    if (systemQuery.addEventListener) systemQuery.addEventListener('change', onSystemChange);
    else if (systemQuery.addListener) systemQuery.addListener(onSystemChange);

    var patched = function (query) {
      if (mode !== 'auto' && typeof query === 'string') {
        var next = rewriteQuery(query, mode);
        if (next) return nativeMatchMedia(next);
      }
      return nativeMatchMedia(query);
    };
    try { window.matchMedia = patched; }
    catch (error) {
      try { Object.defineProperty(window, 'matchMedia', { value: patched, configurable: true, writable: true }); }
      catch (refused) {}
    }
  }

  function set(next, options) {
    if (MODES.indexOf(next) < 0) return mode;
    if (next === mode) return mode;
    try { localStorage.setItem(KEY, next); } catch (error) {}
    mode = next;
    if (!options || options.reload !== false) {
      try { location.reload(); } catch (error) {}
      return mode;
    }
    syncAttributes();
    applyStyles();
    try { window.dispatchEvent(new CustomEvent('metube:motionchange', { detail: { mode: mode, effective: effective() } })); } catch (error) {}
    return mode;
  }

  window.meTubeMotion = {
    get mode() { return mode; },
    get systemReduced() { return systemReduced; },
    get effective() { return effective(); },
    set: set,
    toggle: function () { return set(effective() === 'full' ? 'reduced' : 'full'); },
    enable: function () { return set('full'); },
    auto: function () { return set('auto'); },
    reduce: function () { return set('reduced'); },
    rewriteMediaQuery: function (text, target) { return rewriteQuery(text, target || effective()); }
  };

  syncAttributes();
  applyStyles();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyStyles, { once: true });
  window.addEventListener('load', applyStyles, { once: true });
  document.addEventListener('load', function (event) {
    var target = event.target;
    if (target && target.tagName === 'LINK' && target.rel && /stylesheet/i.test(target.rel)) applyStyles();
  }, true);
})();
