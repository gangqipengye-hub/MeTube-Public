/* Persistent music player shared by the signed-in pages. */
(() => {
  const DEFAULT_VOLUME = 0.22;
  const audio = document.createElement('audio');
  audio.id = 'site-bgm';
  audio.loop = true;
  audio.preload = 'none';
  audio.volume = DEFAULT_VOLUME;
  const source = new URL('../audio/tea-party.flac', document.currentScript.src).href;
  document.body.append(audio);
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'site-bgm-toggle';
  button.className = 'icon-button topbar-icon';
  button.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13M9 8l11-2"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
  document.querySelector('#theme-toggle').before(button);
  let active = false, pending = false, blocked = false, failed = false, ready = false, cleanPreview = false;
  let timer;
  let enabled = true;
  try { enabled = localStorage.getItem('metube-site-music') !== 'off'; } catch {}
  let account = null, volume = DEFAULT_VOLUME;
  const volumeListeners = new Set();
  const volumeKey = id => `metube-site-volume:${id}`;
  const readVolume = id => {
    if (id === null) return DEFAULT_VOLUME;
    try {
      const raw = localStorage.getItem(volumeKey(id));
      const value = Number(raw);
      if (raw !== null && Number.isFinite(value) && value >= 0 && value <= 1) return value;
    } catch {}
    return DEFAULT_VOLUME;
  };
  const notifyVolume = () => volumeListeners.forEach(listener => { try { listener(volume, { account, muted: audio.muted }); } catch {} });
  const setVolume = value => {
    const next = Number(value);
    if (!Number.isFinite(next)) return volume;
    volume = Math.max(0, Math.min(1, next));
    try { audio.volume = volume; } catch {}
    if (account !== null) { try { localStorage.setItem(volumeKey(account), String(volume)); } catch {} }
    notifyVolume();
    return volume;
  };
  const videoPlaying = () => [...document.querySelectorAll('video:not([data-hover-preview])')].some(v => !v.paused && !v.ended);
  const cloudPlaying = () => [...document.querySelectorAll('audio[data-cloud-music]')].some(a => !a.paused && !a.ended);
  const allowed = () => !cleanPreview && active && ready && enabled && !videoPlaying() && !cloudPlaying();
  function update() {
    const text = failed ? '音乐加载失败，点击重试' : !enabled || blocked ? '播放背景音乐' : videoPlaying() ? '视频播放中，背景音乐已暂停；点击关闭音乐' : cloudPlaying() ? '云音乐播放中，背景音乐已暂停；点击关闭音乐' : '暂停背景音乐';
    button.title = `${text} · 資料室のお茶会`;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(enabled && !blocked && !failed));
  }
  async function play() {
    if (!allowed() || pending || failed) { update(); return; }
    if (!audio.paused) { update(); return; }
    pending = true;
    if (!audio.src) audio.src = source;
    try {
      await audio.play();
      blocked = false;
      if (!allowed()) audio.pause();
    } catch (error) {
      if (error.name === 'NotAllowedError') blocked = true;
      else if (error.name !== 'AbortError') failed = true;
    } finally { pending = false; update(); }
  }
  button.addEventListener('click', () => {
    if(cleanPreview)return;
    if (failed) { failed = false; audio.load(); enabled = true; }
    else if (blocked) { blocked = false; enabled = true; }
    else enabled = !enabled;
    try { localStorage.setItem('metube-site-music', enabled ? 'on' : 'off'); } catch {}
    if (enabled) void play(); else audio.pause();
    update();
  });
  // Retry browser-blocked playback on the next explicit page interaction.
  for (const event of ['click', 'keydown']) document.addEventListener(event, e => {
    if (!button.contains(e.target) && blocked) void play();
  });
  document.addEventListener('play', e => {
    if (e.target.tagName === 'AUDIO' && e.target.hasAttribute('data-cloud-music')) { audio.pause(); update(); return; }
    if (e.target.tagName === 'VIDEO' && !e.target.hasAttribute('data-hover-preview')) { audio.pause(); update(); }
    if (e.target === audio && !allowed()) audio.pause();
  }, true);
  for (const event of ['pause', 'ended']) document.addEventListener(event, e => {
    if (e.target.tagName === 'AUDIO' && e.target.hasAttribute('data-cloud-music')) { void play(); return; }
    if (e.target.tagName === 'VIDEO' && !e.target.hasAttribute('data-hover-preview')) void play();
  }, true);
  window.meTubeMusic = {
    setCleanPreview(value) { cleanPreview=!!value;button.hidden=cleanPreview;if(cleanPreview){clearTimeout(timer);audio.pause();audio.removeAttribute('src');} },
    getVolume() { return volume; },
    setVolume,
    setAccount(id) {
      const next = id === null || id === undefined ? null : String(id);
      if (next === account) return;
      account = next;
      volume = readVolume(account);
      try { audio.volume = volume; } catch {}
      notifyVolume();
    },
    onVolumeChange(listener) {
      if (typeof listener !== 'function') return () => {};
      volumeListeners.add(listener);
      listener(volume, { account, muted: audio.muted });
      return () => volumeListeners.delete(listener);
    },
    enter() {
      if (active) return;
      active = true;
      if(cleanPreview)return;
      clearTimeout(timer);
      // Let the login music finish its fade before this track starts.
      timer = setTimeout(() => { ready = true; void play(); }, 1000);
      update();
    },
    leave() {
      active = false; ready = false;
      clearTimeout(timer);
      audio.pause();
      if (audio.readyState) audio.currentTime = 0;
      update();
    }
  };
  update();
})();
