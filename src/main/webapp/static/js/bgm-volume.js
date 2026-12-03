/* Compact BGM volume panel. Native range semantics are preserved; the elastic
   response is a visual layer only. Concept adapted from React Bits Elastic
   Slider. Volume state and per-account persistence live in music.js. */
(() => {
  'use strict';
  if (window.meTubeBgmVolume) return;
  const music = window.meTubeMusic;
  const toggle = document.getElementById('site-bgm-toggle');
  if (!music || !toggle || !toggle.parentElement) return;

  const wrap = document.createElement('div');
  wrap.className = 'bgm-volume';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'bgm-volume-toggle';
  button.className = 'icon-button topbar-icon bgm-volume__toggle';
  button.setAttribute('aria-label', '调节背景音乐音量');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'bgm-volume-panel');
  button.title = '背景音乐音量';
  button.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z"/><path d="M16 9.5a3.5 3.5 0 0 1 0 5"/><path d="M18.5 7a7 7 0 0 1 0 10"/></svg><span class="bgm-volume__badge" aria-hidden="true">22</span>';

  const panel = document.createElement('div');
  panel.className = 'bgm-volume__panel';
  panel.id = 'bgm-volume-panel';
  panel.hidden = true;
  panel.innerHTML = '<div class="bgm-volume__head"><span>背景音乐</span><output class="bgm-volume__output" for="bgm-volume-range">22%</output></div><div class="bgm-volume__slider"><div class="bgm-volume__track" aria-hidden="true"><span class="bgm-volume__fill"></span><span class="bgm-volume__thumb"></span><span class="bgm-volume__glow"></span></div><input id="bgm-volume-range" type="range" min="0" max="100" step="1" value="22" aria-label="背景音乐音量" aria-valuetext="22%"></div><p class="bgm-volume__hint">拖动调整 · ↑↓ / Home / End</p>';

  toggle.before(wrap);
  wrap.append(toggle, button, panel);
  const range = panel.querySelector('#bgm-volume-range');
  const output = panel.querySelector('.bgm-volume__output');
  const track = panel.querySelector('.bgm-volume__track');
  const badge = button.querySelector('.bgm-volume__badge');
  let open = false, dragging = false;

  function paint(value, source = 'api') {
    const percent = Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100);
    if (source !== 'input') range.value = String(percent);
    range.setAttribute('aria-valuetext', `${percent}%`);
    output.textContent = `${percent}%`;
    badge.textContent = String(percent);
    track.style.setProperty('--value', String(percent));
    button.setAttribute('aria-label', `调节背景音乐音量，当前 ${percent}%`);
    button.title = `背景音乐音量 ${percent}%`;
  }

  function place() {
    const rect = button.getBoundingClientRect();
    panel.style.top = `${Math.round(rect.bottom + 8)}px`;
    panel.style.right = `${Math.max(12, Math.round(innerWidth - rect.right))}px`;
  }

  function setOpen(next, focusSlider = false) {
    open = next;
    panel.hidden = !next;
    button.setAttribute('aria-expanded', String(next));
    if (next) {
      place();
      if (focusSlider) range.focus({ preventScroll: true });
    }
  }

  button.addEventListener('click', event => {
    const next = !open;
    setOpen(next, event.detail === 0);
    if (next && event.detail !== 0) place();
  });

  range.addEventListener('input', () => {
    music.setVolume(Number(range.value) / 100);
    const value = Number(range.value);
    const edge = Math.max(0, (value - 90) / 10, (10 - value) / 10);
    track.style.setProperty('--elastic', (1 + Math.min(1, edge) * 0.035).toFixed(3));
  });
  range.addEventListener('pointerdown', () => {
    dragging = true;
    track.classList.add('is-dragging');
    place();
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    track.classList.remove('is-dragging');
    track.style.setProperty('--elastic', '1');
  };
  range.addEventListener('pointerup', release);
  range.addEventListener('pointercancel', release);
  range.addEventListener('change', release);
  range.addEventListener('blur', release);

  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.focus({ preventScroll: true });
    }
  });

  const outside = event => {
    if (open && !wrap.contains(event.target)) setOpen(false);
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', event => {
    if (open && !wrap.contains(event.target)) setOpen(false);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setOpen(false); });
  window.addEventListener('resize', () => { if (open) place(); else release(); }, { passive: true });
  window.addEventListener('scroll', () => { if (open) place(); }, { passive: true });
  window.addEventListener('hashchange', () => setOpen(false));

  music.onVolumeChange(value => paint(value));
  paint(music.getVolume());
  window.meTubeBgmVolume = { open: () => setOpen(true, true), close: () => setOpen(false) };
})();
