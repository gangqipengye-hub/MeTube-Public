(function (globalScope) {
  'use strict';

  var TARGET_SELECTOR = [
    '.anime-search-form select[name="ruleId"]',
    '.speed-option select',
    'select[data-glide-select]'
  ].join(', ');

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var OPTION_FALLBACK_HEIGHT = 34;
  var TYPEAHEAD_RESET_MS = 600;

  var state = {
    mounted: false,
    instances: new Map(),
    activeRecord: null,
    observer: null,
    listeners: [],
    idSeq: 0
  };

  function matchesTarget(select) {
    if (!select || select.tagName !== 'SELECT') return false;
    if (select.multiple) return false;
    if (select.getAttribute('data-glide-select') === 'off') return false;
    if (select.id === 'upload-category' || select.id === 'creator-select') return false;
    try {
      return Boolean(select.matches && select.matches(TARGET_SELECTOR));
    } catch (_err) {
      return false;
    }
  }

  function createSvg(paths) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < paths.length; i += 1) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      p.setAttribute('stroke', 'currentColor');
      p.setAttribute('stroke-width', '1.6');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
    }
    return svg;
  }

  function getOptionRecords(select) {
    var out = [];
    var opts = select.options || select.querySelectorAll('option');
    for (var i = 0; i < opts.length; i += 1) {
      var opt = opts[i];
      out.push({
        index: i,
        value: String(opt.value),
        label: String(opt.textContent || opt.label || opt.value || ''),
        disabled: Boolean(opt.disabled),
        selected: Boolean(opt.selected || i === select.selectedIndex)
      });
    }
    return out;
  }

  function findSelectedIndex(select, options) {
    if (!options.length) return -1;
    var val = select.value;
    if (select.selectedIndex >= 0 && select.selectedIndex < options.length) {
      var direct = options[select.selectedIndex];
      if (!val || direct.value === String(val)) return select.selectedIndex;
    }
    for (var i = 0; i < options.length; i += 1) {
      if (options[i].value === String(val)) return i;
    }
    for (var j = 0; j < options.length; j += 1) {
      if (options[j].selected) return j;
    }
    return 0;
  }

  function nextEnabledIndex(options, start, step) {
    if (!options.length) return -1;
    var len = options.length;
    var idx = start;
    for (var n = 0; n < len; n += 1) {
      idx = (idx + step + len) % len;
      if (!options[idx].disabled) return idx;
    }
    return -1;
  }

  function firstEnabledIndex(options) {
    for (var i = 0; i < options.length; i += 1) {
      if (!options[i].disabled) return i;
    }
    return -1;
  }

  function lastEnabledIndex(options) {
    for (var i = options.length - 1; i >= 0; i -= 1) {
      if (!options[i].disabled) return i;
    }
    return -1;
  }

  function positionMenu(record) {
    var trigger = record.trigger;
    var menu = record.menu;
    var rect = typeof trigger.getBoundingClientRect === 'function'
      ? trigger.getBoundingClientRect()
      : { left: 16, top: 16, right: 140, bottom: 58, width: 124, height: 42 };
    if (!rect || (!rect.width && !rect.height && !rect.left && !rect.top)) {
      rect = { left: 16, top: 16, right: 140, bottom: 58, width: 124, height: 42 };
    }

    var vw = globalScope.innerWidth || document.documentElement.clientWidth || 1280;
    var vh = globalScope.innerHeight || document.documentElement.clientHeight || 800;
    var width = Math.max(112, Math.round(rect.width || 124));
    var estH = Math.min(260, Math.max(48, record.options.length * OPTION_FALLBACK_HEIGHT + 12));
    var actualH = menu.offsetHeight || estH;

    var side = 'bottom';
    var top = Math.round(rect.bottom + 6);
    if (top + actualH > vh - 8 && rect.top - actualH - 6 > 8) {
      side = 'top';
      top = Math.round(rect.top - actualH - 6);
    }

    var left = Math.round(rect.left);
    var menuW = Math.max(width, menu.offsetWidth || width);
    left = Math.max(8, Math.min(vw - menuW - 8, left));
    top = Math.max(8, Math.min(vh - actualH - 8, top));

    menu.setAttribute('data-side', side);
    menu.style.setProperty('--gs-x', left + 'px');
    menu.style.setProperty('--gs-y', top + 'px');
    menu.style.setProperty('--gs-w', width + 'px');
  }

  function movePill(record, index) {
    var list = record.list;
    if (!list) return;
    if (index < 0 || index >= record.optionButtons.length) {
      list.setAttribute('data-pill-visible', 'false');
      return;
    }

    var btn = record.optionButtons[index];
    var y = btn.offsetTop;
    var h = btn.offsetHeight;
    if (!h) {
      h = OPTION_FALLBACK_HEIGHT;
      y = index * (OPTION_FALLBACK_HEIGHT + 2);
    }

    record.activeIndex = index;
    for (var i = 0; i < record.optionButtons.length; i += 1) {
      record.optionButtons[i].setAttribute('data-highlighted', i === index ? 'true' : 'false');
    }

    list.setAttribute('data-pill-visible', 'true');
    list.style.setProperty('--gs-pill-y', y + 'px');
    list.style.setProperty('--gs-pill-h', h + 'px');
    record.trigger.setAttribute('aria-activedescendant', btn.id);

    if (typeof btn.scrollIntoView === 'function' && record.open) {
      try {
        btn.scrollIntoView({ block: 'nearest' });
      } catch (_err) {
        // ignore in synthetic DOMs
      }
    }
  }

  function optionsSignature(options) {
    var parts = [];
    for (var i = 0; i < options.length; i += 1) {
      var o = options[i];
      parts.push(o.value + '\u0000' + o.label + '\u0000' + (o.disabled ? '1' : '0'));
    }
    return parts.join('\u0001');
  }

  function syncFromNative(record) {
    var select = record.select;
    var options = getOptionRecords(select);
    var nextSig = optionsSignature(options);
    var listChanged = nextSig !== record.optionsSignature;
    record.options = options;
    record.optionsSignature = nextSig;

    var selectedIdx = findSelectedIndex(select, options);
    record.selectedIndex = selectedIdx;

    var selected = selectedIdx >= 0 ? options[selectedIdx] : null;
    record.valueEl.textContent = selected ? selected.label : '';
    record.trigger.disabled = Boolean(select.disabled);
    if (select.disabled && record.open) {
      closeMenu(record, false);
    }

    if (listChanged) {
      rebuildOptions(record);
    } else {
      for (var j = 0; j < record.optionButtons.length; j += 1) {
        var isSel = j === selectedIdx;
        record.optionButtons[j].setAttribute('aria-selected', isSel ? 'true' : 'false');
        record.optionButtons[j].setAttribute('data-selected', isSel ? 'true' : 'false');
      }
      var pillIndex = selectedIdx >= 0 ? selectedIdx : firstEnabledIndex(options);
      if (pillIndex >= 0 && !record.open) {
        movePill(record, pillIndex);
      }
    }
  }

  function rebuildOptions(record) {
    var list = record.list;
    var existing = list.querySelectorAll('.glide-select__option');
    for (var i = 0; i < existing.length; i += 1) {
      existing[i].parentNode.removeChild(existing[i]);
    }
    record.optionButtons = [];

    for (var j = 0; j < record.options.length; j += 1) {
      var item = record.options[j];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = record.idPrefix + '-opt-' + j;
      btn.className = 'glide-select__option';
      btn.setAttribute('role', 'option');
      btn.setAttribute('data-index', String(j));
      btn.setAttribute('data-value', item.value);
      btn.setAttribute('aria-selected', j === record.selectedIndex ? 'true' : 'false');
      btn.setAttribute('data-selected', j === record.selectedIndex ? 'true' : 'false');
      if (item.disabled) {
        btn.setAttribute('aria-disabled', 'true');
      }

      var labelSpan = document.createElement('span');
      labelSpan.className = 'glide-select__option-label';
      labelSpan.textContent = item.label;

      var check = createSvg(['M3.5 8.5L6.5 11.5L12.5 5']);
      check.setAttribute('class', 'glide-select__check');

      btn.appendChild(labelSpan);
      btn.appendChild(check);
      list.appendChild(btn);
      record.optionButtons.push(btn);
    }

    var pillIndex = record.selectedIndex >= 0 ? record.selectedIndex : firstEnabledIndex(record.options);
    if (pillIndex >= 0) {
      movePill(record, pillIndex);
    } else {
      list.setAttribute('data-pill-visible', 'false');
    }
  }

  function commitSelection(record, index) {
    if (index < 0 || index >= record.options.length) return false;
    var opt = record.options[index];
    if (!opt || opt.disabled) return false;

    var select = record.select;
    var changed = select.selectedIndex !== index || String(select.value) !== opt.value;

    select.selectedIndex = index;
    select.value = opt.value;
    var nativeOpts = select.options || select.querySelectorAll('option');
    for (var i = 0; i < nativeOpts.length; i += 1) {
      nativeOpts[i].selected = i === index;
    }

    record.selectedIndex = index;
    record.valueEl.textContent = opt.label;
    for (var j = 0; j < record.optionButtons.length; j += 1) {
      var isSel = j === index;
      record.optionButtons[j].setAttribute('aria-selected', isSel ? 'true' : 'false');
      record.optionButtons[j].setAttribute('data-selected', isSel ? 'true' : 'false');
    }
    movePill(record, index);

    if (changed) {
      var ChangeEvent = globalScope.Event || Event;
      select.dispatchEvent(new ChangeEvent('change', { bubbles: true }));
    }
    return true;
  }

  function openMenu(record, focusHighlightIndex) {
    if (!state.mounted || record.select.disabled) return;
    if (state.activeRecord && state.activeRecord !== record) {
      closeMenu(state.activeRecord, false);
    }

    ensureMenuPortalHost(record);
    syncFromNative(record);
    positionMenu(record);

    var reducedMotion = false;
    if (typeof globalScope.matchMedia === 'function') {
      try {
        reducedMotion = Boolean(globalScope.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_err) {
        reducedMotion = false;
      }
    }
    record.menu.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');

    record.open = true;
    state.activeRecord = record;
    record.wrap.classList.add('glide-select--open');
    record.trigger.setAttribute('aria-expanded', 'true');
    record.menu.setAttribute('data-open', 'true');
    record.menu.setAttribute('aria-hidden', 'false');

    var targetIdx = typeof focusHighlightIndex === 'number'
      ? focusHighlightIndex
      : (record.selectedIndex >= 0 ? record.selectedIndex : firstEnabledIndex(record.options));
    if (targetIdx >= 0) {
      movePill(record, targetIdx);
    }
  }

  function closeMenu(record, returnFocus) {
    if (!record) return;
    record.open = false;
    record.dragging = false;
    record.dragMoved = false;
    record.wrap.classList.remove('glide-select--open');
    record.trigger.setAttribute('aria-expanded', 'false');
    record.menu.setAttribute('data-open', 'false');
    record.menu.setAttribute('aria-hidden', 'true');
    if (state.activeRecord === record) {
      state.activeRecord = null;
    }
    if (returnFocus && record.trigger && typeof record.trigger.focus === 'function') {
      try {
        record.trigger.focus({ preventScroll: true });
      } catch (_err) {
        record.trigger.focus();
      }
    }
  }

  function ensureMenuPortalHost(record) {
    var desiredHost = (record.trigger.closest && record.trigger.closest('dialog')) || document.body;
    if (desiredHost && record.menu.parentNode !== desiredHost) {
      desiredHost.appendChild(record.menu);
    }
  }

  function findOptionIndexAtPoint(record, clientX, clientY) {
    if (typeof document.elementFromPoint === 'function') {
      try {
        var hit = document.elementFromPoint(clientX, clientY);
        var btn = hit && hit.closest ? hit.closest('.glide-select__option') : null;
        if (btn && record.list.contains(btn)) {
          return Number(btn.getAttribute('data-index'));
        }
      } catch (_err) {
        // ignore if unsupported in happy-dom
      }
    }
    for (var i = 0; i < record.optionButtons.length; i += 1) {
      var candidate = record.optionButtons[i];
      if (typeof candidate.getBoundingClientRect !== 'function') continue;
      var r = candidate.getBoundingClientRect();
      if (r && r.height > 0 && clientY >= r.top && clientY <= r.bottom) {
        return i;
      }
    }
    return -1;
  }

  function handleTypeahead(record, char) {
    if (!char || char.length !== 1) return false;
    var now = Date.now();
    if (now - record.typeaheadAt > TYPEAHEAD_RESET_MS) {
      record.typeaheadBuf = '';
    }
    record.typeaheadAt = now;
    record.typeaheadBuf += char.toLowerCase();

    var start = record.open ? (record.activeIndex + 1) : (record.selectedIndex + 1);
    var len = record.options.length;
    for (var n = 0; n < len; n += 1) {
      var idx = (start + n) % len;
      var opt = record.options[idx];
      if (!opt || opt.disabled) continue;
      if (opt.label.trim().toLowerCase().indexOf(record.typeaheadBuf) === 0) {
        if (record.open) {
          movePill(record, idx);
        } else {
          commitSelection(record, idx);
        }
        return true;
      }
    }
    return false;
  }

  function bindRecordEvents(record) {
    var trigger = record.trigger;
    var list = record.list;
    var select = record.select;

    var onTriggerClick = function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (record.suppressNextClick) {
        record.suppressNextClick = false;
        return;
      }
      if (record.open) {
        closeMenu(record, false);
      } else {
        openMenu(record);
      }
    };

    var onTriggerKeyDown = function (event) {
      var key = event && typeof event.key === 'string' ? event.key : '';
      if (!key) return;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        if (!record.open) {
          openMenu(record);
          return;
        }
        var step = key === 'ArrowDown' ? 1 : -1;
        var base = record.activeIndex >= 0 ? record.activeIndex : record.selectedIndex;
        var next = nextEnabledIndex(record.options, base, step);
        if (next >= 0) movePill(record, next);
        return;
      }
      if (key === 'Home') {
        if (record.open) {
          event.preventDefault();
          var first = firstEnabledIndex(record.options);
          if (first >= 0) movePill(record, first);
        }
        return;
      }
      if (key === 'End') {
        if (record.open) {
          event.preventDefault();
          var last = lastEnabledIndex(record.options);
          if (last >= 0) movePill(record, last);
        }
        return;
      }
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        if (!record.open) {
          openMenu(record);
        } else {
          if (record.activeIndex >= 0) {
            commitSelection(record, record.activeIndex);
          }
          closeMenu(record, true);
        }
        return;
      }
      if (key === 'Escape') {
        if (record.open) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu(record, true);
        }
        return;
      }
      if (key === 'Tab') {
        if (record.open) closeMenu(record, false);
        return;
      }
      if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        handleTypeahead(record, key);
      }
    };

    var onListPointerOver = function (event) {
      if (!record.open) return;
      var btn = event.target && event.target.closest ? event.target.closest('.glide-select__option') : null;
      if (!btn || !list.contains(btn)) return;
      var idx = Number(btn.getAttribute('data-index'));
      if (!Number.isNaN(idx) && record.options[idx] && !record.options[idx].disabled) {
        movePill(record, idx);
      }
    };

    var onListClick = function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('.glide-select__option') : null;
      if (!btn || !list.contains(btn)) return;
      event.preventDefault();
      var idx = Number(btn.getAttribute('data-index'));
      if (commitSelection(record, idx)) {
        closeMenu(record, true);
      }
    };

    var onListPointerDown = function (event) {
      if (!record.open) return;
      if (event.button != null && event.button !== 0) return;
      record.dragging = true;
      record.dragMoved = false;
      record.dragStartY = Number(event.clientY) || 0;
      if (typeof list.setPointerCapture === 'function' && event.pointerId != null) {
        try {
          list.setPointerCapture(event.pointerId);
        } catch (_err) {
          // ignore if synthetic event id not active
        }
      }
      var idx = findOptionIndexAtPoint(record, event.clientX, event.clientY);
      if (idx >= 0 && record.options[idx] && !record.options[idx].disabled) {
        movePill(record, idx);
      }
    };

    var onListPointerMove = function (event) {
      if (!record.open || !record.dragging) return;
      if (Math.abs((Number(event.clientY) || 0) - record.dragStartY) >= 4) {
        record.dragMoved = true;
      }
      var idx = findOptionIndexAtPoint(record, event.clientX, event.clientY);
      if (idx >= 0 && record.options[idx] && !record.options[idx].disabled) {
        movePill(record, idx);
      }
    };

    var onListPointerUp = function (event) {
      if (!record.dragging) return;
      var wasDrag = record.dragMoved;
      record.dragging = false;
      record.dragMoved = false;
      if (typeof list.releasePointerCapture === 'function' && event.pointerId != null) {
        try {
          list.releasePointerCapture(event.pointerId);
        } catch (_err) {
          // ignore
        }
      }
      if (!wasDrag) return;
      var idx = findOptionIndexAtPoint(record, event.clientX, event.clientY);
      if (idx < 0) idx = record.activeIndex;
      if (idx >= 0 && commitSelection(record, idx)) {
        closeMenu(record, true);
      }
    };

    var onNativeChange = function () {
      syncFromNative(record);
    };

    var onMenuKeyDown = function (event) {
      onTriggerKeyDown(event);
    };

    trigger.addEventListener('click', onTriggerClick);
    trigger.addEventListener('keydown', onTriggerKeyDown);
    list.addEventListener('pointerover', onListPointerOver);
    list.addEventListener('mouseover', onListPointerOver);
    list.addEventListener('click', onListClick);
    list.addEventListener('pointerdown', onListPointerDown);
    list.addEventListener('pointermove', onListPointerMove);
    list.addEventListener('pointerup', onListPointerUp);
    record.menu.addEventListener('keydown', onMenuKeyDown);
    select.addEventListener('change', onNativeChange);

    if (typeof globalScope.MutationObserver === 'function') {
      record.selectObserver = new globalScope.MutationObserver(function () {
        syncFromNative(record);
      });
      record.selectObserver.observe(select, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled', 'value', 'selected']
      });
    }

    record.unbind = function () {
      trigger.removeEventListener('click', onTriggerClick);
      trigger.removeEventListener('keydown', onTriggerKeyDown);
      list.removeEventListener('pointerover', onListPointerOver);
      list.removeEventListener('mouseover', onListPointerOver);
      list.removeEventListener('click', onListClick);
      list.removeEventListener('pointerdown', onListPointerDown);
      list.removeEventListener('pointermove', onListPointerMove);
      list.removeEventListener('pointerup', onListPointerUp);
      record.menu.removeEventListener('keydown', onMenuKeyDown);
      select.removeEventListener('change', onNativeChange);
      if (record.selectObserver) {
        record.selectObserver.disconnect();
        record.selectObserver = null;
      }
    };
  }

  function enhanceSelect(select) {
    if (!matchesTarget(select) || state.instances.has(select)) return null;
    var parent = select.parentNode;
    if (!parent) return null;

    state.idSeq += 1;
    var idPrefix = 'gs-' + state.idSeq;

    var wrap = document.createElement('span');
    wrap.className = 'glide-select';
    wrap.setAttribute('data-gs-id', idPrefix);

    parent.insertBefore(wrap, select);

    if (select.hasAttribute('tabindex')) {
      select.setAttribute('data-gs-prev-tabindex', select.getAttribute('tabindex'));
    }
    if (select.hasAttribute('aria-hidden')) {
      select.setAttribute('data-gs-prev-aria-hidden', select.getAttribute('aria-hidden'));
    }
    select.classList.add('gs-native-select');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.setAttribute('data-gs-enhanced', '1');

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'glide-select__trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', idPrefix + '-menu');
    if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    } else if (select.name === 'ruleId') {
      trigger.setAttribute('aria-label', '选择片源');
    } else if (select.id === 'playback-rate' || select.getAttribute('data-anime') === 'rate') {
      trigger.setAttribute('aria-label', '选择倍速');
    }

    var valueEl = document.createElement('span');
    valueEl.className = 'glide-select__value';
    var chevron = createSvg(['M4 6L8 10L12 6']);
    chevron.setAttribute('class', 'glide-select__chevron');

    trigger.appendChild(valueEl);
    trigger.appendChild(chevron);
    wrap.appendChild(trigger);
    wrap.appendChild(select);

    var menu = document.createElement('div');
    menu.id = idPrefix + '-menu';
    menu.className = 'glide-select__menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-hidden', 'true');
    menu.setAttribute('data-open', 'false');
    menu.setAttribute('data-side', 'bottom');

    var list = document.createElement('div');
    list.className = 'glide-select__list';
    list.setAttribute('data-pill-visible', 'false');

    var pill = document.createElement('div');
    pill.className = 'glide-select__pill';
    pill.setAttribute('aria-hidden', 'true');
    list.appendChild(pill);
    menu.appendChild(list);

    var host = (wrap.closest && wrap.closest('dialog')) || document.body;
    if (host) {
      host.appendChild(menu);
    }

    var record = {
      idPrefix: idPrefix,
      select: select,
      wrap: wrap,
      trigger: trigger,
      valueEl: valueEl,
      menu: menu,
      list: list,
      pill: pill,
      options: [],
      optionsSignature: '',
      optionButtons: [],
      selectedIndex: -1,
      activeIndex: -1,
      open: false,
      dragging: false,
      dragMoved: false,
      dragStartY: 0,
      suppressNextClick: false,
      typeaheadBuf: '',
      typeaheadAt: 0,
      selectObserver: null,
      unbind: null
    };

    syncFromNative(record);
    bindRecordEvents(record);
    state.instances.set(select, record);
    return record;
  }

  function teardownSelect(select) {
    var record = state.instances.get(select);
    if (!record) return;
    if (record.open) {
      closeMenu(record, false);
    }
    state.instances.delete(select);
    if (record.unbind) {
      record.unbind();
    }
    if (record.menu && record.menu.parentNode) {
      record.menu.parentNode.removeChild(record.menu);
    }
    select.classList.remove('gs-native-select');
    select.removeAttribute('data-gs-enhanced');
    if (select.hasAttribute('data-gs-prev-tabindex')) {
      select.setAttribute('tabindex', select.getAttribute('data-gs-prev-tabindex'));
      select.removeAttribute('data-gs-prev-tabindex');
    } else {
      select.removeAttribute('tabindex');
    }
    if (select.hasAttribute('data-gs-prev-aria-hidden')) {
      select.setAttribute('aria-hidden', select.getAttribute('data-gs-prev-aria-hidden'));
      select.removeAttribute('data-gs-prev-aria-hidden');
    } else {
      select.removeAttribute('aria-hidden');
    }
    var wrap = record.wrap;
    if (wrap && wrap.parentNode) {
      if (select.parentNode === wrap) {
        wrap.parentNode.insertBefore(select, wrap);
      }
      wrap.parentNode.removeChild(wrap);
    }
  }

  function refresh(root) {
    if (!state.mounted) return;
    state.instances.forEach(function (_record, select) {
      if (!select.isConnected || !matchesTarget(select)) {
        teardownSelect(select);
      }
    });

    var scope = root && root.querySelectorAll ? root : document;
    var selects = scope.querySelectorAll ? scope.querySelectorAll(TARGET_SELECTOR) : [];
    for (var i = 0; i < selects.length; i += 1) {
      var select = selects[i];
      if (!state.instances.has(select)) {
        enhanceSelect(select);
      } else {
        syncFromNative(state.instances.get(select));
      }
    }
  }

  function onGlobalPointerDown(event) {
    var rec = state.activeRecord;
    if (!rec || !rec.open) return;
    var target = event.target;
    if (rec.trigger.contains(target) || rec.menu.contains(target)) return;
    closeMenu(rec, false);
  }

  function onGlobalKeyDown(event) {
    if (event.key !== 'Escape') return;
    var rec = state.activeRecord;
    if (!rec || !rec.open) return;
    event.preventDefault();
    closeMenu(rec, true);
  }

  function onGlobalScroll(event) {
    var rec = state.activeRecord;
    if (!rec || !rec.open) return;
    if (event.target && rec.menu.contains(event.target)) return;
    closeMenu(rec, false);
  }

  function onGlobalResize() {
    var rec = state.activeRecord;
    if (!rec || !rec.open) return;
    closeMenu(rec, false);
  }

  function listen(target, type, fn, opts) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, opts);
    state.listeners.push(function () {
      target.removeEventListener(type, fn, opts);
    });
  }

  function bindGlobalEvents() {
    listen(document, 'pointerdown', onGlobalPointerDown, true);
    listen(document, 'keydown', onGlobalKeyDown, true);
    listen(document, 'scroll', onGlobalScroll, true);
    listen(globalScope, 'resize', onGlobalResize, { passive: true });

    if (typeof globalScope.MutationObserver === 'function' && document.body) {
      state.observer = new globalScope.MutationObserver(function (records) {
        var relevant = false;
        for (var i = 0; i < records.length; i += 1) {
          var target = records[i].target;
          if (target && target.closest && (target.closest('.glide-select__menu') || target.closest('.glide-select'))) {
            continue;
          }
          relevant = true;
          break;
        }
        if (relevant) {
          refresh(document);
        }
      });
      state.observer.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }

  function unbindGlobalEvents() {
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
  }

  function mount(root) {
    if (state.mounted) {
      refresh(root || document);
      return api;
    }
    state.mounted = true;
    bindGlobalEvents();
    refresh(root || document);
    return api;
  }

  function unmount() {
    var keys = Array.from(state.instances.keys());
    for (var i = 0; i < keys.length; i += 1) {
      teardownSelect(keys[i]);
    }
    unbindGlobalEvents();
    state.activeRecord = null;
    state.mounted = false;
  }

  var api = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    version: '1.0.0'
  };

  globalScope.meTubeGlideSelect = api;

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
