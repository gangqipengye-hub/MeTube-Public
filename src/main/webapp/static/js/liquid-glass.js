/* Liquid glass controller: glass strength, the visual & motion panel, and
   one delegated pointer highlight for glass surfaces. No perpetual rAF loop. */
(() => {
  'use strict';

  const STORE = 'metube-glass';
  const MODES = ['full', 'soft', 'off'];
  const root = document.documentElement;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  const panel = () => document.getElementById('visual-panel');
  const toggle = () => document.getElementById('visual-toggle');

  function storedMode() {
    try {
      const value = localStorage.getItem(STORE);
      return MODES.includes(value) ? value : 'full';
    } catch (_) {
      return 'full';
    }
  }

  function noteFor(mode) {
    if (mode === 'soft') return '降低模糊与流光，保留边缘高光与颗粒。';
    if (mode === 'off') return '关闭折射、模糊与流光，改用实色面板。';
    return '完整折射、边缘高光、颗粒与跟随指针的流光。';
  }

  function syncGlass(mode) {
    const p = panel();
    if (!p) return;
    p.querySelectorAll('[data-glass-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.glassMode === mode));
    });
    const note = p.querySelector('#visual-glass-note');
    if (note) note.textContent = noteFor(mode);
  }

  function setGlass(mode, persist = true) {
    const next = MODES.includes(mode) ? mode : 'full';
    root.dataset.glass = next;
    if (persist) {
      try { localStorage.setItem(STORE, next); } catch (_) { /* storage may be unavailable */ }
    }
    syncGlass(next);
    if (next === 'off') clearHighlight();
  }

  function syncTheme() {
    const p = panel();
    if (!p) return;
    const dark = document.body.classList.contains('theme-dark');
    p.querySelectorAll('[data-visual-theme]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.visualTheme === (dark ? 'dark' : 'light')));
    });
  }

  function syncMotion() {
    const p = panel();
    if (!p) return;
    let mode = 'auto';
    try { mode = localStorage.getItem('metube-motion') || 'auto'; } catch (_) { /* noop */ }
    if (!['auto', 'full', 'reduced'].includes(mode)) mode = 'auto';
    const labels = { auto: '跟随系统', full: '完整动效', reduced: '减弱动效' };
    p.querySelectorAll('[data-action^="motion-"]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.action === `motion-${mode}`));
    });
    const note = p.querySelector('#visual-motion-note');
    if (note) note.textContent = `当前：${labels[mode]}`;
  }

  function syncAll() {
    syncTheme();
    syncMotion();
    syncGlass(storedMode());
  }

  function hideOtherPanels() {
    ['scene-picker', 'account-menu', 'notification-panel'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    document.querySelector('.notification-trigger')?.setAttribute('aria-expanded', 'false');
    document.getElementById('user-button')?.setAttribute('aria-expanded', 'false');
    document.getElementById('scene-picker-toggle')?.setAttribute('aria-expanded', 'false');
  }

  let lastTrigger = null;
  let forwardingTheme = false;

  function openPanel(trigger) {
    const p = panel();
    if (!p) return;
    hideOtherPanels();
    lastTrigger = trigger || document.activeElement;
    syncAll();
    p.style.animation = 'none';
    p.hidden = false;
    toggle()?.setAttribute('aria-expanded', 'true');
    p.querySelector('.visual-panel-close')?.focus({ preventScroll: true });
  }

  function closePanel(restore = true) {
    const p = panel();
    if (!p || p.hidden) return;
    p.hidden = true;
    toggle()?.setAttribute('aria-expanded', 'false');
    if (restore) {
      const target=lastTrigger?.isConnected&&!lastTrigger.closest('[hidden],[inert]')?lastTrigger:toggle();
      if(target?.isConnected&&!target.closest('[hidden],[inert]'))try{target.focus({preventScroll:true});}catch{}
    }
    lastTrigger=null;
  }

  document.querySelectorAll('[data-open-visual]').forEach(button => {
    button.setAttribute('aria-controls', 'visual-panel');
  });

  document.addEventListener('click', event => {
    if (event.target.closest('[data-close-visual]')) {
      closePanel();
      return;
    }

    const opener = event.target.closest('[data-open-visual]');
    if (opener) {
      event.preventDefault();
      if (panel()?.hidden === false) closePanel();
      else openPanel(opener);
      return;
    }

    const glassButton = event.target.closest('[data-glass-mode]');
    if (glassButton) {
      setGlass(glassButton.dataset.glassMode);
      return;
    }

    const themeButton = event.target.closest('[data-visual-theme]');
    if (themeButton) {
      const wantDark = themeButton.dataset.visualTheme === 'dark';
      const isDark = document.body.classList.contains('theme-dark');
      if (wantDark !== isDark) {
        forwardingTheme = true;
        document.getElementById('theme-toggle')?.click();
        forwardingTheme = false;
      }
      syncTheme();
      return;
    }

    const p = panel();
    if (p && !p.hidden && !forwardingTheme && !event.target.closest('#visual-panel') && !event.target.closest('#visual-toggle')) {
      closePanel(false);
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    const p = panel();
    if (!p || p.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    closePanel();
  }, true);

  /* ---------- pointer highlight ---------- */
  const GLASS = [
    '.topbar', '.sidebar', '.home-experience .spotlight-copy', '.home-experience .spotlight-bottom',
    '.popover', '.visual-panel', '.entry-panel', '#entry-fallback', 'dialog:not(.artwork-dialog)',
    '.player-toolbar', '.cloud-player', '.scene-dock'
  ].join(', ');
  let active = null;
  let frame = 0;
  let px = 0;
  let py = 0;

  function clearHighlight() {
    if (!active) return;
    active.style.removeProperty('--lg-px');
    active.style.removeProperty('--lg-py');
    active = null;
  }

  function onMove(event) {
    if (root.dataset.glass === 'off' || root.dataset.motion === 'reduced' || event.pointerType === 'touch' || !finePointer.matches) {
      clearHighlight();
      return;
    }
    const surface = event.target.closest?.(GLASS);
    if (!surface) {
      clearHighlight();
      return;
    }
    if (active !== surface) {
      clearHighlight();
      active = surface;
    }
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    px = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
    py = Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100));
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!active) return;
        active.style.setProperty('--lg-px', `${px.toFixed(2)}%`);
        active.style.setProperty('--lg-py', `${py.toFixed(2)}%`);
      });
    }
  }

  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', clearHighlight, { passive: true });
  window.addEventListener('blur', clearHighlight);
  document.addEventListener('visibilitychange', clearHighlight);

  /* ---------- player feedback ---------- */
  function ensurePlayerStatus() {
    const wrap = document.querySelector('.player-wrap');
    if (!wrap || wrap.dataset.lgStatus) return;
    const video = wrap.querySelector('#player');
    if (!video) return;
    wrap.dataset.lgStatus = '1';
    const chip = document.createElement('span');
    chip.className = 'player-glass-status';
    chip.setAttribute('aria-live', 'polite');
    wrap.append(chip);
    let hideTimer = 0;
    const show = (text, state, sticky) => {
      chip.textContent = text;
      chip.dataset.state = state;
      chip.classList.add('is-visible');
      clearTimeout(hideTimer);
      if (!sticky) hideTimer = setTimeout(() => chip.classList.remove('is-visible'), 1500);
    };
    video.addEventListener('play', () => show('播放中', 'playing'));
    video.addEventListener('playing', () => show('播放中', 'playing'));
    video.addEventListener('pause', () => show(video.ended ? '播放结束' : '已暂停', video.ended ? 'ended' : 'paused', true));
    video.addEventListener('waiting', () => show('缓冲中', 'waiting', true));
    video.addEventListener('seeked', () => show('已定位', 'playing'));
    video.addEventListener('ended', () => show('播放结束', 'ended', true));
    video.addEventListener('error', () => show('视频加载失败', 'error', true));
  }

  const main = document.getElementById('main');
  if (main && 'MutationObserver' in window) {
    let scheduled = 0;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        ensurePlayerStatus();
      });
    }).observe(main, { childList: true, subtree: true });
  }

  /* ---------- lifecycle ---------- */
  function onVisibility() {
    root.classList.toggle('lg-page-hidden', document.hidden);
  }
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility();

  setGlass(storedMode(), false);

  const resetMotionUI = () => {
    if (panel() && !panel().hidden) syncMotion();
  };
  document.addEventListener('click', event => {
    if (event.target.closest('[data-action^="motion-"]')) setTimeout(resetMotionUI, 0);
  });

  window.meTubeGlass = {
    get mode() { return root.dataset.glass || storedMode(); },
    set: mode => setGlass(mode), close: closePanel
  };
})();
