/* Fluid cloud music: shared local tracks, one page player and independent upload.
   No inline styles or handlers, so the page keeps working under the CSP. */
(() => {
 'use strict';
 if (window.meTubeCloud) return;
 const base = location.pathname.replace(/(?:static\/index\.html)?\/?$/, '').replace(/\/$/, '');
 const $ = (selector, node = document) => node.querySelector(selector);
 const reduced = matchMedia('(prefers-reduced-motion: reduce)');
 const TAU = Math.PI * 2;
 const feedback = (message, error = false) => window.meTubeFeedback?.show?.(message, error);
 const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
 const timeText = seconds => {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return value >= 3600 ? `${Math.floor(value / 3600)}:${String(Math.floor(value % 3600 / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}` : `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
 };
 const sizeText = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;
 const icons = {
  play: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>',
  trash: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5"/></svg>',
  order: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
  single: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1.5v5"/></svg>',
  shuffle: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>'
 };

 // music.js pauses the site BGM as soon as an audio element with this flag plays.
 const audio = document.createElement('audio');
 audio.preload = 'metadata';
 audio.setAttribute('data-cloud-music', '');
 document.body.append(audio);

 let root = null, refs = null, tracks = [], currentId = null, csrf = '', mounted = false;
 let uploadJob=null;
 let canvasCleanup = null, keyCleanup = null, pointerCleanup = null, pointerSink = null, lyrics = null, libraryLoad = 0, mountEpoch = 0, libraryRequest = null;
 let collectionQueue=null,historyTrack=null,historyResumeCleanup=null;
 let volume = 0.8, playMode = 'order', filterQuery = '', focusTrackId = null;
 let lastWakeValue = null, lastWakeAt = 0, wakeTimer = 0;
 try { const raw = localStorage.getItem('metube-cloud-volume'); const saved = Number(raw); if (raw !== null && raw.trim() !== '' && Number.isFinite(saved) && saved >= 0 && saved <= 1) volume = saved; } catch {}
 try { const savedMode = localStorage.getItem('metube-cloud-mode'); if (['order', 'single', 'shuffle'].includes(savedMode)) playMode = savedMode; } catch {}
 audio.volume = volume;

 const modeMeta = {
  order: { label: '列表循环', icon: icons.order },
  single: { label: '单曲循环', icon: icons.single },
  shuffle: { label: '随机播放', icon: icons.shuffle }
 };

 function syncPlayMode() {
  if (!refs?.mode) return;
  const info = modeMeta[playMode] || modeMeta.order;
  refs.mode.innerHTML = info.icon;
  refs.mode.dataset.cloudMode = playMode;
  refs.mode.setAttribute('aria-label', `播放模式：${info.label}`);
  refs.mode.title = `播放模式：${info.label}`;
 }

 function cyclePlayMode() {
  const order = ['order', 'single', 'shuffle'];
  playMode = order[(order.indexOf(playMode) + 1) % order.length];
  try { localStorage.setItem('metube-cloud-mode', playMode); } catch {}
  syncPlayMode();
  feedback(`已切换为${modeMeta[playMode].label}`);
 }

 const trackIndex = id => tracks.findIndex(track => String(track.id) === String(id));
 const findTrack=id=>tracks.find(track=>String(track.id)===String(id))||collectionQueue?.get(Number(id))||(historyTrack?.id===Number(id)?historyTrack:null)||null;
 const currentTrack=()=>findTrack(currentId);

 function updateMeta() {
  if (!refs) return;
  const total = tracks.reduce((sum, track) => sum + (Number(track.fileSize) || 0), 0);
  refs.count.textContent = tracks.length ? `${tracks.length} 条音轨在云里` : '云里还没有音轨';
  refs.size.textContent = tracks.length ? `共 ${sizeText(total)}` : '上传后会显示容量';
  refs.total.textContent = String(tracks.length);
 }

 function syncActiveRow() {
  if (!refs?.tracks) return;
  refs.tracks.querySelectorAll('[data-track-id]').forEach(row => {
   const active = String(row.dataset.trackId) === String(currentId);
   row.classList.toggle('is-current', active);
   row.classList.toggle('is-playing', active && !audio.paused);
   const button = row.querySelector('[data-cloud-play]');
   if (button) button.setAttribute('aria-label', `${active && !audio.paused ? '暂停' : '播放'} ${row.dataset.trackTitle}`);
  });
 }

 function trackRow(track, index) {
  const identity = track.artist ? `${escapeHtml(track.artist)} · ` : '';
  return `<article class="cloud-track${String(track.id)===String(focusTrackId)?' cloud-search-target':''}" data-track-id="${Number(track.id)}" data-track-title="${escapeHtml(track.title)}"><button type="button" class="cloud-track-play" data-cloud-play aria-label="播放 ${escapeHtml(track.title)}"><span class="cloud-track-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><span class="cloud-track-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="cloud-track-play-icon" aria-hidden="true">${icons.play}</span></button><div class="cloud-track-copy"><strong>${escapeHtml(track.title)}</strong><span>${identity}由 ${escapeHtml(track.username || '本地用户')} 上传${String(track.id)===String(focusTrackId)?' · 搜索定位':''}</span></div><span class="cloud-track-size">${sizeText(Number(track.fileSize) || 0)}</span>${track.mine ? `<button type="button" class="cloud-track-remove" data-cloud-remove="${Number(track.id)}" aria-label="删除 ${escapeHtml(track.title)}" title="删除">${icons.trash}</button>` : ''}</article>`;
 }

 function renderTracks() {
  if (!refs?.tracks) return;
  refs.tracks.removeAttribute('aria-busy');
  const q = filterQuery.trim().toLowerCase();
  const visible = q
   ? tracks.filter(t => `${t.title || ''} ${t.artist || ''} ${t.username || ''}`.toLowerCase().includes(q))
   : tracks;
  if (refs.total) refs.total.textContent = q ? `${visible.length} / ${tracks.length}` : String(tracks.length);
  if (!tracks.length) {
   refs.tracks.innerHTML = '<div class="cloud-empty"><span class="cloud-empty-icon" aria-hidden="true">' + icons.play + '</span><h3>云里还没有音轨</h3><p>上传第一首音乐，让它在这里慢慢散开。</p><button type="button" class="button primary" data-cloud-open-upload>上传音乐</button></div>';
  } else if (!visible.length) {
   refs.tracks.innerHTML = `<div class="cloud-empty"><h3>没有匹配的音轨</h3><p>换个歌名、歌手关键词试试，或清空筛选。</p><button type="button" class="button" data-cloud-clear-search>显示全部 (${tracks.length})</button></div>`;
  } else {
   refs.tracks.innerHTML = visible.map(trackRow).join('');
  }
  syncActiveRow();
 }

 function renderError(message) {
  if (!refs?.tracks) return;
  refs.tracks.removeAttribute('aria-busy');
  refs.tracks.innerHTML = `<div class="cloud-empty"><h3>暂时读不到音轨</h3><p>${escapeHtml(message)}</p><button type="button" class="button" data-cloud-retry>重新读取</button></div>`;
 }

 async function fetchTracks() {
  if(!mounted)return;
  const token=++libraryLoad;
  libraryRequest?.abort();
  const controller=new AbortController();
  libraryRequest=controller;
  try {
   const suffix=focusTrackId==null?'':'?trackId='+encodeURIComponent(focusTrackId);
   const response = await fetch(`${base}/api/music${suffix}`, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: controller.signal });
   const data = await response.json().catch(() => ({ message: '服务器响应异常' }));
   if (!response.ok) throw new Error(data.message || `请求失败 (${response.status})`);
   if(!mounted||token!==libraryLoad)return;
   const previous = currentId;
   tracks = Array.isArray(data) ? data : [];
   currentId = previous != null && findTrack(previous) ? previous : null;
   if (currentId == null && previous != null) {stop();resetPlayer();}
   updateMeta();
   renderTracks();
   window.meTubeMusicCollections?.libraryChanged();
  } catch (error) {
   if(!mounted||token!==libraryLoad||controller.signal.aborted)return;
   stop();currentId=null;tracks=[];collectionQueue?.clear();resetPlayer();window.meTubeMusicCollections?.libraryChanged();
   updateMeta();
   if(refs?.count)refs.count.textContent='音轨暂不可用';
   if(refs?.size)refs.size.textContent='';
   renderError(error.message || '暂时无法读取音轨');
  } finally {if(libraryRequest===controller)libraryRequest=null;}
 }

 function resetPlayer() {
  if (!refs) return;
  refs.title.textContent = '还没有选择音轨';
  refs.artist.textContent = '从下面的曲库挑一首，让云流动起来。';
  refs.seek.value = '0';
  refs.seek.disabled = true;
  refs.seek.style.setProperty('--cloud-fill', '0%');
  refs.current.textContent = '0:00';
  refs.duration.textContent = '0:00';
  refs.player.classList.remove('is-playing');
  refs.toggle.setAttribute('aria-label', '播放');
  refs.toggle.title = '播放 / 暂停';
 }

 function cancelHistoryResume(){historyResumeCleanup?.();historyResumeCleanup=null;}
 function armHistoryResume(ms){
  cancelHistoryResume();if(!Number.isSafeInteger(ms)||ms<0)return;
  const id=currentId,epoch=mountEpoch,source=audio.src;
  const apply=()=>{
   if(!mounted||epoch!==mountEpoch||id!==currentId||source!==audio.src){cancelHistoryResume();return true;}
   if(audio.readyState<1||(audio.currentSrc&&audio.currentSrc!==source))return false;
   cancelHistoryResume();
   if(Number.isFinite(audio.duration)&&audio.duration>0)try{audio.currentTime=Math.max(0,Math.min(audio.duration,ms/1000));}catch{}
   return true;
  };
  if(apply())return;
  audio.addEventListener('loadedmetadata',apply);
  historyResumeCleanup=()=>audio.removeEventListener('loadedmetadata',apply);
 }
 function stop() {
  cancelHistoryResume();historyTrack=null;
  lyrics?.setTrack(null);
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
 }

 const mediaPage=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
 let mediaLoads=0;
 function loadTrackSource(track) {
  cancelHistoryResume();
  audio.src = `${base}/api/music/${Number(track.id)}/stream?playback=${mediaPage}-${(++mediaLoads).toString(36)}`;
  audio.load();
 }
 async function start() {
  const track=currentTrack();
  if (!mounted||!track) return;
  // A failed selection can be retried after the local file is restored.
  // Ordinary pause/resume retains the same buffer and URL.
  if(audio.error||!audio.src)loadTrackSource(track);
  const epoch=mountEpoch,id=currentId;
  try { await audio.play(); }
  catch (error) { if (mounted&&epoch===mountEpoch&&id===currentId&&error.name !== 'AbortError') feedback('音频暂时无法播放，请稍后再试。', true); }
 }

 async function playTrack(id,fromQueue=false,resumeMs=null) {
  const track=findTrack(id);
  if (!track||!mounted) return;
  if(!fromQueue&&collectionQueue?.active()&&!collectionQueue.contains(Number(id)))collectionQueue.clear();
  if (String(track.id) === String(currentId)) {
   if(resumeMs!==null){if(audio.error||!audio.src)loadTrackSource(track);armHistoryResume(resumeMs);await start();}
   else if(fromQueue){audio.currentTime=0;await start();}
   else if (audio.paused) await start(); else audio.pause();
   return;
  }
  currentId = track.id;
  if(historyTrack?.id!==Number(currentId))historyTrack=null;
  lyrics?.setTrack(currentId);
  loadTrackSource(track);
  if(resumeMs!==null)armHistoryResume(resumeMs);
  if (refs) {
   refs.title.textContent = track.title;
   refs.artist.textContent = `${track.artist || '未知歌手'} · 由 ${track.username || '本地用户'} 上传`;
   refs.seek.disabled = false;
   refs.seek.value = '0';
   refs.seek.style.setProperty('--cloud-fill', '0%');
   refs.current.textContent = '0:00';
   refs.duration.textContent = '--:--';
   refs.player.classList.remove('is-playing');
  }
  syncActiveRow();
  await start();
 }

 async function toggle() {
  const order=collectionQueue?.order(tracks)||tracks.map(t=>t.id);
  if (!order.length) return;
  if (currentId == null) { await playTrack(order[0],true); return; }
  if (audio.paused) await start(); else audio.pause();
 }

 async function step(direction) {
  if(collectionQueue){
   if(direction<0&&currentTrack()&&audio.currentTime>3){audio.currentTime=0;return;}
   const nextId=collectionQueue.choose(tracks,Number(currentId),direction,playMode);
   if(nextId!==null)await playTrack(nextId,true);
   return;
  }
  if (!tracks.length) return;
  const index = trackIndex(currentId);
  if (direction < 0 && index >= 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
  let next = index < 0 ? 0 : (index + direction + tracks.length) % tracks.length;
  if (playMode === 'shuffle' && tracks.length > 1) {
   do { next = Math.floor(Math.random() * tracks.length); } while (next === index);
  }
  await playTrack(tracks[next].id);
 }

 async function removeTrack(id) {
  const track = tracks[trackIndex(id)];
  if (!mounted || !track || !track.mine) return;
  const epoch=mountEpoch,token=csrf;
  const confirmed = window.meTubeHoldConfirm
   ? await window.meTubeHoldConfirm.open('删除这首音乐？', '音乐文件会从本机媒体库中删除，不能恢复。')
   : window.confirm('删除这首音乐？');
  if (!confirmed||!mounted||epoch!==mountEpoch||token!==csrf) return;
  try {
   const response = await fetch(`${base}/api/music/${Number(id)}`, { method: 'DELETE', credentials: 'same-origin', headers: { 'X-CSRF-Token': token } });
   const data = await response.json().catch(() => ({ message: '服务器响应异常' }));
   if (!response.ok) throw new Error(data.message || `请求失败 (${response.status})`);
   if(!mounted||epoch!==mountEpoch||token!==csrf)return;
   const wasCurrent = String(currentId) === String(id);
   tracks = tracks.filter(item => String(item.id) !== String(id));
   collectionQueue?.remove(Number(id));
   window.meTubeMusicCollections?.libraryChanged();
   if (wasCurrent) { stop(); currentId = null; resetPlayer(); }
   updateMeta();
   renderTracks();
   feedback('音乐已删除');
  } catch (error) { if(mounted&&epoch===mountEpoch)feedback(error.message, true); }
 }

 audio.addEventListener('play', () => {
  if (!mounted || !refs) return;
  refs.player.classList.add('is-playing');
  refs.toggle.setAttribute('aria-label', '暂停');
  refs.toggle.title = '暂停';
  syncActiveRow();
 });
 audio.addEventListener('pause', () => {
  if (!refs) return;
  refs.player.classList.remove('is-playing');
  refs.toggle.setAttribute('aria-label', '播放');
  refs.toggle.title = '播放 / 暂停';
  syncActiveRow();
 });
 audio.addEventListener('loadedmetadata', () => {
  if (!refs) return;
  refs.duration.textContent = Number.isFinite(audio.duration) ? timeText(audio.duration) : '--:--';
 });
 audio.addEventListener('timeupdate', () => {
  if (!mounted || !refs) return;
  const duration = audio.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const percent = Math.min(100, audio.currentTime / duration * 100);
  refs.current.textContent = timeText(audio.currentTime);
  if (document.activeElement !== refs.seek) {
   refs.seek.value = String(Math.round(percent * 10));
   refs.seek.style.setProperty('--cloud-fill', `${percent.toFixed(1)}%`);
  }
 });
 audio.addEventListener('ended', () => {
  if (!mounted) return;
  if (playMode === 'single' && currentTrack()) {
   audio.currentTime = 0;
   void start();
   return;
  }
  void step(1);
 });
 audio.addEventListener('error', () => { if (mounted && audio.currentSrc && audio.error) feedback('音频加载失败，请确认文件仍在媒体库中，恢复文件后可重新播放。', true); });

 function bindRoot(main) {
  if (main.dataset.cloudBound === 'true') return;
  main.dataset.cloudBound = 'true';
  main.addEventListener('click', event => {
   if(!mounted||root!==main)return;
   const row = event.target.closest('.cloud-track');
   if (event.target.closest('[data-cloud-play]') && row) { void playTrack(Number(row.dataset.trackId)); return; }
   const remove = event.target.closest('[data-cloud-remove]');
   if (remove) { void removeTrack(Number(remove.dataset.cloudRemove)); return; }
   if (event.target.closest('[data-cloud-mode]')) { cyclePlayMode(); return; }
   if (event.target.closest('[data-cloud-clear-search]')) {
    filterQuery = '';
    if (refs?.search) refs.search.value = '';
    renderTracks();
    return;
   }
   if (event.target.closest('[data-cloud-toggle]')) { void toggle(); return; }
   if (event.target.closest('[data-cloud-prev]')) { void step(-1); return; }
   if (event.target.closest('[data-cloud-next]')) { void step(1); return; }
   if (event.target.closest('[data-cloud-open-upload]')) { openUpload(csrf); return; }
   if (event.target.closest('[data-cloud-retry]')) { void fetchTracks(); }
  });
  main.addEventListener('input', event => {
   if(!mounted||root!==main)return;
   const search = event.target.closest('[data-cloud-search]');
   if (search) {
    filterQuery = search.value || '';
    renderTracks();
    return;
   }
   const seek = event.target.closest('[data-cloud-seek]');
   if (seek && refs && Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = Number(seek.value) / 1000 * audio.duration;
    refs.current.textContent = timeText(audio.currentTime);
    seek.style.setProperty('--cloud-fill', `${(Number(seek.value) / 10).toFixed(1)}%`);
    return;
   }
   const range = event.target.closest('[data-cloud-volume]');
   if (range) {
    const nextValue = Number(range.value);
    const now = performance.now();
    const delta = lastWakeValue == null ? 0 : Math.abs(nextValue - lastWakeValue);
    const speed = lastWakeValue == null ? .25 : Math.min(1, delta / 12 + (now - lastWakeAt < 40 ? .15 : 0));
    lastWakeValue = nextValue;
    lastWakeAt = now;
    volume = Math.max(0, Math.min(1, nextValue / 100));
    audio.volume = volume;
    range.style.setProperty('--cloud-fill', `${range.value}%`);
    const wakeHost = range.closest('.cloud-volume');
    if (wakeHost) {
     wakeHost.style.setProperty('--wake-strength', speed.toFixed(2));
     clearTimeout(wakeTimer);
     wakeTimer = setTimeout(() => wakeHost.style.setProperty('--wake-strength', '0'), 420);
    }
    try { localStorage.setItem('metube-cloud-volume', String(volume)); } catch {}
   }
  });
 }

 function bindPointer() {
  const hero=refs?.hero;
  if(!hero)return()=>{};
  let frame=0,pending=null,disposed=false,blurred=false;
  const cancel=()=>{if(frame)cancelAnimationFrame(frame);frame=0;pending=null;};
  const leave=()=>{
   cancel();
   hero.style.setProperty('--cloud-px','0px');
   hero.style.setProperty('--cloud-py','0px');
   pointerSink?.leave();
  };
  const move=event=>{
   if(disposed||blurred||reduced.matches||document.hidden)return;
   pending={x:event.clientX,y:event.clientY};
   if(frame)return;
   frame=requestAnimationFrame(()=>{
    frame=0;const sample=pending;pending=null;
    if(!sample||disposed||blurred||reduced.matches||document.hidden)return;
    const rect=hero.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const x=sample.x-rect.left,y=sample.y-rect.top;
    hero.style.setProperty('--cloud-px',`${((x/rect.width-.5)*26).toFixed(1)}px`);
    hero.style.setProperty('--cloud-py',`${((y/rect.height-.5)*18).toFixed(1)}px`);
    pointerSink?.move(x,y,rect);
   });
  };
  const visibility=()=>{if(document.hidden)leave();};
  const motion=()=>{if(reduced.matches)leave();};
  const onBlur=()=>{blurred=true;leave();};const onFocus=()=>{blurred=false;};
  hero.addEventListener('pointermove',move,{passive:true});
  hero.addEventListener('pointerleave',leave);
  document.addEventListener('visibilitychange',visibility);
  reduced.addEventListener?.('change',motion);
  window.addEventListener?.('blur',onBlur);window.addEventListener?.('focus',onFocus);
  return()=>{
   if(disposed)return;disposed=true;leave();
   hero.removeEventListener('pointermove',move);
   hero.removeEventListener('pointerleave',leave);
   document.removeEventListener('visibilitychange',visibility);
   reduced.removeEventListener?.('change',motion);
   window.removeEventListener?.('blur',onBlur);window.removeEventListener?.('focus',onFocus);
  };
 }

 // React Bits Aurora (reactbits.dev/r/Aurora-JS-CSS), ported to native WebGL2.
 const AURORA_MAX_STOPS = 5;
 const AURORA_MAX_LAYERS = 3;
 const AURORA_INTRO = 2.4;
 const AURORA_VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;
 const AURORA_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uStops[${AURORA_MAX_STOPS}];
uniform int uStopCount;
uniform float uAmplitude;
uniform float uBlend;
uniform float uHeight;
uniform float uScale;
uniform float uGlow;
uniform float uBrightness;
uniform int uLayers;
uniform float uFlip;
uniform vec3 uPointer;
uniform float uReveal;
uniform float uOpacity;
uniform float uLightMode;
out vec4 outColor;

vec3 permute(vec3 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float smootherstep(float edge0, float edge1, float x) {
  float t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

vec3 oklabToLinear(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 ramp(float t) {
  float x = clamp(t, 0.0, 1.0) * float(uStopCount - 1);
  int i = int(min(floor(x), float(uStopCount - 2)));
  float f = x - float(i);
  f = f * f * (3.0 - 2.0 * f);
  vec3 lch = mix(uStops[i], uStops[i + 1], f);
  lch.x = mix(lch.x, min(lch.x, 0.7), uLightMode);
  return toSrgb(oklabToLinear(vec3(lch.x, lch.y * cos(lch.z), lch.y * sin(lch.z))));
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float y = 1.0 - frag.y / uResolution.y;
  y = mix(y, 1.0 - y, uFlip);
  float u = frag.x / uResolution.x;
  float X = (frag.x - uResolution.x * 0.5) / uResolution.y;
  float t = uTime;
  float reach = uPointer.z * exp(-pow((X - uPointer.x) / 0.38, 2.0));

  vec3 glow = vec3(0.0);
  float cover = 0.0;
  for (int k = 0; k < ${AURORA_MAX_LAYERS}; k++) {
    if (k >= uLayers) break;
    float layer = float(k);
    float seed = layer * 13.7;
    float pace = t * (1.0 - layer * 0.18);
    float warp = snoise(vec2(X * 0.45 * uScale + pace * 0.02 + seed, pace * 0.05 + seed));
    float wave = snoise(vec2(X * 0.75 * uScale + warp * 0.35 - pace * 0.03 + seed, pace * 0.07 - seed)) * 0.72
      + snoise(vec2(X * 1.6 * uScale + warp * 0.5 + pace * 0.04 - seed, pace * 0.1 + seed * 0.5)) * 0.28;
    float hem = uHeight + layer * 0.07 + wave * 0.15 * uAmplitude;
    hem += reach * 0.08 * (layer < 0.5 ? 1.0 : 0.4);
    hem = mix(-0.25, hem, uReveal);

    float soft = (0.04 + uBlend * 0.16) * (1.0 + layer * 0.9);
    float rise = hem - y;
    float low = -soft - uGlow * 0.14;
    float high = 0.26 + soft * 0.6;
    float body = pow(smootherstep(low, high, rise), 1.5 + uGlow * 0.6);
    float lobes = 0.86 + 0.14 * snoise(vec2(X * 0.9 * uScale - pace * 0.025 + seed, y * 0.3 + pace * 0.04));
    float alpha = body * lobes * (layer < 0.5 ? 1.0 : 0.32 / layer);
    alpha = clamp(alpha * (1.0 + reach * 0.25 * smootherstep(0.9, 0.0, abs(y - hem))), 0.0, 1.0);

    vec3 tint = ramp(u + 0.05 * sin(pace * 0.08 + layer * 2.3) + layer * 0.1 + max(rise, 0.0) * 0.05);
    glow = 1.0 - (1.0 - glow) * (1.0 - tint * alpha);
    cover = 1.0 - (1.0 - cover) * (1.0 - alpha);
  }

  float fade = smootherstep(0.0, 0.7, uReveal) * uOpacity;
  float strength = clamp(uBrightness, 0.0, 2.0);
  glow *= fade * min(strength, 1.0);
  cover *= fade * min(strength, 1.0);
  glow = 1.0 - pow(1.0 - glow, vec3(max(strength, 1.0)));
  float dither = (hash(frag) - 0.5) / 255.0;

  if (uLightMode > 0.5) {
    vec3 tint = cover > 0.0001 ? glow / cover : vec3(0.0);
    cover *= smootherstep(0.0, 0.25, cover);
    float alpha = cover * 0.7;
    outColor = vec4(tint * alpha + dither, clamp(alpha + dither, 0.0, 1.0));
    return;
  }
  outColor = vec4(glow + dither, clamp(cover + dither, 0.0, 1.0));
}`;

 const auroraClamp = (value, min, max) => Math.min(max, Math.max(min, value));
 const auroraToOklch = rgb => {
  const [r, g, b] = rgb.map(c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lab = [
   0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
   1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
   0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
  return [lab[0], Math.hypot(lab[1], lab[2]), Math.atan2(lab[2], lab[1])];
 };
 const auroraUnwrapHues = stops => {
  const known = stops.findIndex(stop => stop[1] > 0.02);
  const anchor = known === -1 ? 0 : stops[known][2];
  let previous = anchor;
  return stops.map(stop => {
   let hue = stop[1] > 0.02 ? stop[2] : previous;
   while (hue - previous > Math.PI) hue -= Math.PI * 2;
   while (hue - previous < -Math.PI) hue += Math.PI * 2;
   previous = hue;
   return [stop[0], stop[1], hue];
  });
 };
 const auroraCompile = (gl, type, source) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
 };
 const auroraLink = gl => {
  const vertex = auroraCompile(gl, gl.VERTEX_SHADER, AURORA_VERTEX);
  const fragment = auroraCompile(gl, gl.FRAGMENT_SHADER, AURORA_FRAGMENT);
  if (!vertex || !fragment) {if(vertex)gl.deleteShader(vertex);if(fragment)gl.deleteShader(fragment);return null;}
  const program = gl.createProgram();
  if (!program) {gl.deleteShader(vertex);gl.deleteShader(fragment);return null;}
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
   gl.deleteProgram(program);
   return null;
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
   const info = gl.getActiveUniform(program, i);
   if (info) uniforms[info.name.replace('[0]', '')] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
 };

 function startCanvas(previous={}) {
  canvasCleanup?.();
  canvasCleanup = null;
  const canvas = refs?.canvas;
  const hero = refs?.hero;
  if (!canvas || !hero) return;
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) {canvas.dataset.contextState='unavailable';return;}
  const linked = auroraLink(gl);
  if (!linked) {canvas.dataset.contextState='unavailable';return;}
  const { program, uniforms } = linked;

  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  if(!buffer||!vao){if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);gl.deleteProgram(program);canvas.dataset.contextState='unavailable';return;}
  canvas.dataset.contextState='ready';
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const parseColor = value => {
   if (!probe) return [1, 1, 1];
   probe.clearRect(0, 0, 1, 1);
   probe.fillStyle = '#ffffff';
   probe.fillStyle = value;
   probe.fillRect(0, 0, 1, 1);
   const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
   return [r / 255, g / 255, b / 255];
  };
  const stops = ['#0d9488', '#2dd4bf', '#67e8f9', '#e0fbff'];
  const palette = new Float32Array(AURORA_MAX_STOPS * 3);
  auroraUnwrapHues(stops.map(value => auroraToOklch(parseColor(value)))).forEach((stop, index) => palette.set(stop, index * 3));

  const settings = {
   stops,
   amplitude: 1.6,
   blend: 0.5,
   speed: 1.25,
   height: 0.78,
   scale: 1,
   glow: 1.1,
   brightness: 1.45,
   layers: 3,
   flip: 0
  };
  const view = { width: 1, height: 1 };
  const pointer = { x: 0, y: 0, inside: false };
  const state = { clock: 0, px: 0, py: 0.5, reach: 0, reveal: reduced.matches ? 1 : 0 };
  let raf = 0;
  let last = 0;
  let visible = previous.visible??true,blurred=previous.blurred??false,lost=false,disposed=false;
  const canRender=()=>!disposed&&!lost&&!gl.isContextLost()&&mounted&&visible&&!document.hidden&&!blurred;

  const render = () => {
   if(!canRender())return;
   gl.viewport(0, 0, canvas.width, canvas.height);
   gl.clearColor(0, 0, 0, 0);
   gl.clear(gl.COLOR_BUFFER_BIT);
   gl.useProgram(program);
   gl.bindVertexArray(vao);
   gl.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
   gl.uniform1f(uniforms.uTime, state.clock);
   gl.uniform3fv(uniforms.uStops, palette);
   gl.uniform1i(uniforms.uStopCount, settings.stops.length);
   gl.uniform1f(uniforms.uAmplitude, settings.amplitude);
   gl.uniform1f(uniforms.uBlend, settings.blend);
   gl.uniform1f(uniforms.uHeight, settings.height);
   gl.uniform1f(uniforms.uScale, settings.scale);
   gl.uniform1f(uniforms.uGlow, settings.glow);
   gl.uniform1f(uniforms.uBrightness, settings.brightness);
   gl.uniform1i(uniforms.uLayers, settings.layers);
   gl.uniform1f(uniforms.uFlip, settings.flip);
   gl.uniform3f(uniforms.uPointer, state.px, state.py, state.reach);
   gl.uniform1f(uniforms.uReveal, 1 - Math.pow(1 - state.reveal, 3));
   gl.uniform1f(uniforms.uOpacity, 1);
   gl.uniform1f(uniforms.uLightMode, 0);
   gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = now => {
   raf = 0;
   if (!canRender()) return;
   if (last && now - last > 0 && now - last < 7.5) {
    raf = requestAnimationFrame(tick);
    return;
   }
   const calm = reduced.matches;
   const dt = last ? auroraClamp((now - last) / 1000, 0.0005, 0.05) : 1 / 120;
   last = now;
   if (!calm) state.clock += dt * settings.speed;
   const engaged = !calm && pointer.inside;
   const follow = 1 - Math.exp(-dt / 0.6);
   if (engaged) {
    const tx = (pointer.x - view.width / 2) / view.height;
    const ty = pointer.y / view.height;
    state.px += (tx - state.px) * follow;
    state.py += (ty - state.py) * follow;
   }
   state.reach += ((engaged ? 1 : 0) - state.reach) * (1 - Math.exp(-dt / (engaged ? 0.9 : 1.4)));
   state.reveal = calm ? 1 : Math.min(1, state.reveal + dt / AURORA_INTRO);
   render();
   if (!calm) raf = requestAnimationFrame(tick);
  };

  const wake = () => {
   if (!raf && canRender()) raf = requestAnimationFrame(tick);
  };

  const resize = () => {
   if(disposed||lost||gl.isContextLost())return;
   const width = Math.max(1, canvas.clientWidth || hero.clientWidth || 900);
   const height = Math.max(1, canvas.clientHeight || hero.clientHeight || 420);
   const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
   view.width = width;
   view.height = height;
   const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio));
   if(canvas.width!==pixelWidth)canvas.width=pixelWidth;
   if(canvas.height!==pixelHeight)canvas.height=pixelHeight;
   if(visible&&!document.hidden)render();
   wake();
  };

  const onPointerMove = (x,y,rect) => {
   pointer.x = x;
   pointer.y = y;
   const inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= rect.width && pointer.y <= rect.height;
   if (inside && !pointer.inside) {
    state.px = (pointer.x - rect.width / 2) / Math.max(1, rect.height);
    state.py = pointer.y / Math.max(1, rect.height);
   }
   pointer.inside = inside;
   wake();
  };
  const onPointerLeave = () => { pointer.inside = false; };
  const suspend=()=>{cancelAnimationFrame(raf);raf=0;last=0;};
  const onVisibility = () => { suspend();if(!document.hidden)wake(); };
  const onMotion=()=>{suspend();wake();};
  const onBlur=()=>{blurred=true;pointer.inside=false;suspend();};
  const onFocus=()=>{blurred=false;wake();};
  // Prevent default permits browser restoration. The lost frame is never drawn;
  // only the restored event rebuilds the invalid program/buffer/VAO.
  const onLost=event=>{event.preventDefault();lost=true;canvas.dataset.contextState='lost';suspend();};
  const onRestored=()=>{
   if(disposed||!lost||!mounted||refs?.canvas!==canvas)return;
   canvasCleanup?.(false);canvasCleanup=null;startCanvas({visible,blurred});
  };
  pointerSink={move:onPointerMove,leave:onPointerLeave};

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const intersection = new IntersectionObserver(entries => {
   visible = entries.some(entry => entry.isIntersecting);
   suspend();if(visible)wake();
  }, { threshold: 0 });
  intersection.observe(hero);
  document.addEventListener('visibilitychange', onVisibility);
  reduced.addEventListener?.('change',onMotion);
  window.addEventListener?.('blur',onBlur);window.addEventListener?.('focus',onFocus);
  canvas.addEventListener('webglcontextlost',onLost);
  canvas.addEventListener('webglcontextrestored',onRestored);
  resize();

  canvasCleanup = (releaseContext=true) => {
   if(disposed)return;disposed=true;
   cancelAnimationFrame(raf);
   raf = 0;
   resizeObserver.disconnect();
   intersection.disconnect();
   pointerSink=null;
   document.removeEventListener('visibilitychange', onVisibility);
   reduced.removeEventListener?.('change',onMotion);
   window.removeEventListener?.('blur',onBlur);window.removeEventListener?.('focus',onFocus);
   canvas.removeEventListener('webglcontextlost',onLost);
   canvas.removeEventListener('webglcontextrestored',onRestored);
   if(!lost&&!gl.isContextLost()){gl.deleteProgram(program);gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);if(releaseContext)gl.getExtension('WEBGL_lose_context')?.loseContext();}
   canvas.dataset.contextState='disposed';
  };
 }

 const dialog = $('#music-upload-dialog');
 function bindUploader() {
  if (!dialog || dialog.dataset.bound === 'true') return;
  dialog.dataset.bound = 'true';
  const form = $('#music-upload-form'), file = $('#music-file'), label = $('#music-file-label');
  const errorNode = $('#music-upload-error'), progress = $('#music-upload-progress'), meter = $('#music-upload-meter');
  const status = $('#music-upload-status'), submit = $('#music-upload-submit');
  const closeButton=dialog.querySelector('[data-close="music-upload-dialog"]');
  const setUploading=value=>{submit.disabled=value;if(closeButton)closeButton.disabled=value;form.setAttribute('aria-busy',String(value));};
  file.addEventListener('change', () => {
   const chosen = file.files[0];
   errorNode.textContent = '';
   label.textContent = chosen ? `${chosen.name} · ${sizeText(chosen.size)}` : '选择本地音乐';
   if (chosen && !form.elements.title.value) form.elements.title.value = chosen.name.replace(/\.[^.]+$/, '').slice(0, 120);
   if (chosen && (!/\.(mp3|flac|m4a|ogg|wav)$/i.test(chosen.name) || chosen.size > 104857600)) {
    errorNode.textContent = '请选择 100 MB 以内的 MP3、FLAC、M4A、OGG 或 WAV 音频';
    file.value = '';
    label.textContent = '选择本地音乐';
   }
  });
  form.addEventListener('submit', event => {
   event.preventDefault();
   if (submit.disabled||uploadJob||!mounted||!csrf) return;
   const chosen = file.files[0];
   if (!chosen) { errorNode.textContent = '请先选择音乐文件'; return; }
   if (!form.elements.title.value.trim()) { errorNode.textContent = '请填写音乐标题'; return; }
   const data = new FormData();
   data.append('title', form.elements.title.value.trim());
   data.append('artist', form.elements.artist.value.trim());
   data.append('file', chosen);
   setUploading(true);
   errorNode.textContent = '';
   progress.hidden = false;
   meter.value = 0;
   progress.dataset.state = 'uploading';
   progress.dataset.percent = '0%';
   progress.style.setProperty('--upload-percent', '0');
   status.textContent = '准备上传…';
   const xhr = new XMLHttpRequest();
   const job={xhr,epoch:mountEpoch,token:csrf,reset:()=>setUploading(false)};
   uploadJob=job;
   const current=()=>uploadJob===job&&mounted&&job.epoch===mountEpoch&&job.token===csrf;
   xhr.open('POST', `${base}/api/music`);
   xhr.timeout=900000;
   xhr.setRequestHeader('X-CSRF-Token', job.token);
   xhr.responseType = 'json';
   xhr.upload.onprogress = progressEvent => {
    if (!current()||!progressEvent.lengthComputable) return;
    const percent = Math.round(progressEvent.loaded / progressEvent.total * 100);
    meter.value = percent;
    progress.dataset.percent = `${percent}%`;
    progress.style.setProperty('--upload-percent', String(percent));
    progress.dataset.state = percent >= 100 ? 'saving' : 'uploading';
    status.textContent = percent >= 100 ? '上传完成，正在保存…' : `上传中 ${percent}%`;
   };
   xhr.onload = () => {
    if (!current())return;
    if (xhr.status >= 200 && xhr.status < 300) {
     progress.dataset.state = 'done';
     dialog.close();
     form.reset();
     label.textContent = '选择本地音乐';
     progress.hidden = true;
     feedback('音乐已上传，已经出现在曲库里');
     void fetchTracks();
    } else {
     const body = xhr.response;
     progress.dataset.state = 'error';
     status.textContent = '保存失败';
     errorNode.textContent = body?.message || `上传失败 (${xhr.status})`;
    }
   };
   const uncertain=()=>{if(!current())return;progress.dataset.state='error';status.textContent='连接中断或超时';errorNode.textContent='保存结果不确定。请先检查曲库，再决定是否重新上传。';};
   xhr.onerror=uncertain;xhr.ontimeout=uncertain;xhr.onabort=uncertain;
   xhr.onloadend=()=>{if(uploadJob===job){uploadJob=null;setUploading(false);}};
   try{xhr.send(data);}catch{uncertain();if(uploadJob===job){uploadJob=null;setUploading(false);}}
  });
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  dialog.addEventListener('close', () => {
   if (dialog.open||submit.disabled) return;
   progress.hidden = true;
   form.reset();
   label.textContent = '选择本地音乐';
   errorNode.textContent = '';
  });
 }

 function openUpload(token) {
  if (!mounted||uploadJob||!dialog||dialog.open) return;
  if (token) csrf = token;
  bindUploader();
  const form = $('#music-upload-form');
  form?.reset();
  const label = $('#music-file-label');
  if (label) label.textContent = '选择本地音乐';
  const errorNode = $('#music-upload-error');
  if (errorNode) errorNode.textContent = '';
  const progress = $('#music-upload-progress');
  if (progress) progress.hidden = true;
  dialog.showModal();
  $('#music-title')?.focus();
 }

 function mount(main, options = {}) {
  if (!main) return;
  unmount();
  root = main;
  mounted = true;
  mountEpoch++;
  csrf = options.csrf || '';
  tracks=[];currentId=null;
  refs = {
   page: $('[data-cloud-page]', main), hero: $('[data-cloud-hero]', main), canvas: $('[data-cloud-canvas]', main),
   player: $('[data-cloud-player]', main), title: $('[data-cloud-title]', main), artist: $('[data-cloud-artist]', main),
   seek: $('[data-cloud-seek]', main), current: $('[data-cloud-current]', main), duration: $('[data-cloud-duration]', main),
   toggle: $('[data-cloud-toggle]', main), volume: $('[data-cloud-volume]', main), tracks: $('[data-cloud-tracks]', main),
   count: $('[data-cloud-count]', main), size: $('[data-cloud-size]', main), total: $('[data-cloud-total]', main),
   mode: $('[data-cloud-mode]', main), search: $('[data-cloud-search]', main)
  };
  if (!refs.page) { mounted = false; refs = null; return; }
  bindRoot(main);
  pointerCleanup=bindPointer();
  filterQuery = '';
  const target=Number(options.trackId);focusTrackId=Number.isSafeInteger(target)&&target>0?target:null;
  syncPlayMode();
  const onKeyDown = event => {
   if (!mounted || event.defaultPrevented || event.ctrlKey || event.metaKey || event.repeat) return;
   if (event.target?.isContentEditable || event.target?.closest?.('input,textarea,select,button,a,dialog') || document.querySelector('dialog[open]')) return;
   if (!event.altKey && event.key === ' ') { event.preventDefault(); void toggle(); }
   else if (!event.altKey && event.key === 'ArrowLeft') { event.preventDefault(); void step(-1); }
   else if (!event.altKey && event.key === 'ArrowRight') { event.preventDefault(); void step(1); }
  };
  document.addEventListener('keydown', onKeyDown);
  keyCleanup = () => document.removeEventListener('keydown', onKeyDown);
  if (refs.volume) {
   refs.volume.value = String(Math.round(volume * 100));
   refs.volume.style.setProperty('--cloud-fill', `${refs.volume.value}%`);
  }
  currentId = null;
  stop();
  resetPlayer();
  lyrics=window.meTubeLyrics?.bind(audio,refs.page,id=>window.meTubeTimedTextPrefs?.forMedia('music',options.user?.id,id))||null;
  startCanvas();
  collectionQueue=options.request&&options.current?window.meTubeMusicCollectionCore?.createQueue()||null:null;
  if(collectionQueue&&options.request&&options.current){
   try{window.meTubeMusicCollections?.mount({root:main,request:options.request,current:options.current,confirmDelete:options.confirmCollectionDelete,focusId:options.collectionId,bridge:{
    library:()=>tracks.slice(),
    playCollection(rows){if(!mounted)return;const first=collectionQueue.install(rows);void playTrack(first,true);},
    clearCollection(){const old=currentId;collectionQueue.clear();if(old!=null&&trackIndex(old)<0){stop();currentId=null;resetPlayer();syncActiveRow();}}
   }});}catch{window.meTubeMusicCollections?.unmount();}
  }
  if(options.request&&options.current){
   try{window.meTubeMusicHistory?.mount({root:main,player:audio,request:options.request,current:options.current,bridge:{
    currentTrack,
    resume(track,positionMs){if(!mounted)return;collectionQueue?.clear();historyTrack=track;void playTrack(track.id,false,positionMs);}
   }});}catch{window.meTubeMusicHistory?.unmount();}
  }
  void fetchTracks();
 }

 function unmount() {
  window.meTubeMusicHistory?.unmount();cancelHistoryResume();historyTrack=null;
  window.meTubeMusicCollections?.unmount();collectionQueue?.clear();collectionQueue=null;
  if (!mounted && !root) return;
  mounted = false;
  mountEpoch++;
  // Invalidate before abort: stale completion must never update a remounted account.
  if(uploadJob){const job=uploadJob;uploadJob=null;job.reset();try{job.xhr.abort();}catch{}}
  libraryLoad++;
  libraryRequest?.abort();libraryRequest=null;
  clearTimeout(wakeTimer);wakeTimer=0;lastWakeValue=null;lastWakeAt=0;
  pointerCleanup?.();pointerCleanup=null;
  lyrics?.dispose();lyrics=null;
  keyCleanup?.();
  keyCleanup = null;
  canvasCleanup?.();
  canvasCleanup = null;
  stop();
  tracks=[];currentId=null;focusTrackId=null;csrf='';
  if (dialog?.open) dialog.close();
  root = null;
  refs = null;
 }

 bindUploader();

 window.meTubeCloud = { mount, unmount, openUpload };
})();
