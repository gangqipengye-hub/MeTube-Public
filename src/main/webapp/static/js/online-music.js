/* Independent, opt-in page. No shared media player mutations. */
(() => {
 'use strict';
 const $ = id => document.getElementById('om-'+id);
 const client = window.meTubeAudius.createClient(), searches = window.meTubeAudius.latest(), plays = window.meTubeAudius.latest(), sessions = window.meTubeAudius.latest();
 let enabled = false, authenticated = false, query = '', offset = 0, more = false, failedPage = false, loading = false;
 let tracks = [], current = null, audio = null, audioEvents = null, watchdog = 0, verified = false, phase = 'idle', wantsPlayback = false, playVersion = 0;
 let volume = 0.85, muted = false, darkMode = false;
 const queue = new Map();
 const format = value => {const s = Math.max(0,Math.floor(Number(value)||0)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
 const set = (id,value) => {$(id).textContent=value;};
 const syncThemeUi = dark => {
  darkMode = !!dark;
  document.body.classList.toggle('theme-dark', darkMode);
  const btn = $('theme');
  if (btn) { btn.textContent = darkMode ? '深色主题' : '浅色主题'; btn.setAttribute('aria-pressed', String(darkMode)); }
 };
 try { syncThemeUi(localStorage.getItem('metube-theme2')==='dark'); } catch { syncThemeUi(false); }
 const add = (parent,tag,txt,cls) => {const el=document.createElement(tag);if(txt!=null)el.textContent=txt;if(cls)el.className=cls;parent.append(el);return el;};
 function renderArtwork(target, track){
  if(!target)return;
  if(!track?.artwork){target.textContent='♫';return;}
  const sources=[track.artwork,...(Array.isArray(track.artworkMirrors)?track.artworkMirrors:[])];
  let idx=0;
  const img=document.createElement('img');
  img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
  img.addEventListener('error',()=>{
   if(!img.isConnected)return;
   idx++;
   if(idx<sources.length)img.src=sources[idx];else target.textContent='♫';
  });
  img.src=sources[0];
  target.replaceChildren(img);
 }
 function applyAudioVolume(){
  if(audio){audio.volume=volume;audio.muted=muted;}
  const muteBtn=$('mute');
  if(muteBtn){muteBtn.textContent=muted?'已静音':'音量';muteBtn.setAttribute('aria-pressed',String(muted));}
  const volInput=$('volume');
  if(volInput)volInput.value=String(volume);
 }
 function syncQueueButton(row) {
  const button = row.querySelector('[data-enqueue]');
  if (!button) return;
  const queued = queue.has(row.dataset.id);
  if (button.getAttribute('aria-disabled') === String(queued)) return;
  button.textContent = queued ? '已加入' : '加入待播';
  button.setAttribute('aria-disabled', String(queued));
  button.setAttribute('aria-label', (queued ? '已加入待播 ' : '加入待播 ') + row.querySelector('strong').textContent);
 }
 function syncQueue() {
  const empty = queue.size === 0;
  const next = $('queue-next'), clear = $('queue-clear');
  const focusHeading = empty && (document.activeElement === next || document.activeElement === clear);
  set('queue-count', queue.size + ' 首');
  $('queue-empty').hidden = !empty;
  next.disabled = clear.disabled = empty;
  for (const row of $('results').children) syncQueueButton(row);
  if (focusHeading) $('queue-heading').focus({preventScroll:true});
 }
 function removeQueued(id) {
  const entry = queue.get(id);
  if (!entry) return;
  const restoreFocus = entry.row.querySelector('button') === document.activeElement;
  const neighbor = entry.row.nextElementSibling || entry.row.previousElementSibling;
  queue.delete(id);
  entry.row.remove();
  syncQueue();
  if (restoreFocus) (neighbor?.querySelector('button') || $('queue-heading')).focus();
 }
 function clearQueue() {
  queue.clear();
  $('queue').replaceChildren();
  syncQueue();
 }
 function enqueue(track) {
  if (!enabled || track.reason || queue.has(track.trackId)) return;
  const row = add($('queue'), 'li');
  row.dataset.queueId = track.trackId;
  const item = add(row, 'div', null, 'om-queue-item');
  const copy = add(item, 'div');
  add(copy, 'strong', track.title);
  add(copy, 'small', track.artist + ' · ' + format(track.duration));
  const remove = add(item, 'button', '移除');
  remove.type = 'button';
  remove.setAttribute('aria-label', '移除 ' + track.title);
  remove.addEventListener('click', () => removeQueued(track.trackId));
  queue.set(track.trackId, {track, row});
  syncQueue();
 }
 function playNow(track) {
  removeQueued(track.trackId);
  void select(track);
 }
 function playNext() {
  const first = queue.values().next().value;
  if (first) playNow(first.track);
 }
 function syncRows() {
  for (const row of $('results').children) {
   const selected = row.dataset.id === current?.trackId;
   if(selected)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
   row.querySelector('[data-marker]').textContent = selected ? (phase==='playing' ? '播放中' : '当前曲目') : '';
  }
 }
 function renderRows() {
  const focused=document.activeElement;const focusedId=focused?.closest?.('[data-id]')?.dataset.id;
  const focusSelector = focused?.dataset?.enqueue !== undefined ? '[data-enqueue]' : focused?.localName;
  $('results').replaceChildren();
  for (const track of tracks) {
   const row=add($('results'),'li',null,'om-track');row.dataset.id=track.trackId;row.dataset.duration=String(track.duration);row.setAttribute('data-animated-item','');
   const cover=add(row,'span','♫','om-cover');cover.setAttribute('aria-hidden','true');
   renderArtwork(cover,track);
   const copy=add(row,'div',null,'om-track-copy');add(copy,'strong',track.title);
   const licenseTag=track.license?(' · '+track.license):'';
   add(copy,'small',track.artist+' · '+format(track.duration)+' · Audius'+licenseTag);
   const marker=add(copy,'small','');marker.dataset.marker='';
   const actions = add(row, 'div', null, 'om-actions');
   const button = add(actions, 'button', track.reason ? '不可播放' : '播放');
   button.type = 'button';
   button.disabled = !!track.reason;
   button.setAttribute('aria-label', button.textContent + ' ' + track.title);
   button.addEventListener('click', () => playNow(track));
   if (track.reason) {
    add(actions, 'small', track.reason);
   } else {
    const enqueueButton = add(actions, 'button');
    enqueueButton.type = 'button';
    enqueueButton.dataset.enqueue = '';
    enqueueButton.addEventListener('click', () => enqueue(track));
    syncQueueButton(row);
   }
   if(track.sourceUrl){const link=add(actions,'a','原曲 ↗');link.href=track.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';}
  }
  syncRows();
  window.meTubeAnimatedList?.refresh?.($('results'));
  window.meTubeAnimatedList?.enter?.($('results'));
  if(focusedId){const row=[...$('results').children].find(el=>el.dataset.id===focusedId);const control=row?.querySelector(focusSelector);if(control&&!control.disabled)control.focus({preventScroll:true});else $('query').focus({preventScroll:true});}
 }
 function syncSearch(){ $('results').setAttribute('aria-busy',String(loading));$('more').hidden=!more||loading||failedPage;$('retry').hidden=!failedPage||loading; }
 async function search(newQuery, append=false){
  if(!enabled)return;
  const q=String(newQuery).trim(), task=searches.begin();
  if(!append){query=q;offset=0;more=false;tracks=[];renderRows();}
  failedPage=false;loading=!!q;syncSearch();
  if(!q){set('search-status','请输入曲名或歌手。');return;}
  set('search-status','正在搜索 Audius…');
  try{
   const result=await client.search(q,offset,task.signal);if(!task.current())return;
   const seen=new Set(tracks.map(t=>t.trackId));for(const track of result.tracks)if(!seen.has(track.trackId)){tracks.push(track);seen.add(track.trackId);}
   offset=result.nextOffset;more=result.more;renderRows();set('search-status',tracks.length?'已找到 '+tracks.length+' 首曲目。':'没有找到匹配的曲目。');
  }catch(e){if(task.current()){failedPage=true;set('search-status',e.message);}}
  finally{if(task.current()){loading=false;syncSearch();}}
 }
 function clearWatchdog(){clearTimeout(watchdog);watchdog=0;}
 function showPhase(next,message){
  phase=next;set('play-status',message);
  const pending=next==='starting'||next==='buffering'||next==='seeking';
  $('player')?.classList?.toggle('is-playing',next==='playing');
  $('toggle').disabled=!verified||!audio;
  set('toggle',wantsPlayback&&(pending||next==='playing')?'暂停':next==='ended'?'重新播放':next==='paused'?'继续播放':'播放');
  syncRows();
 }
 function dropAudio(){clearWatchdog();++playVersion;wantsPlayback=false;audioEvents?.abort();audioEvents=null;const old=audio;audio=null;verified=false;if(old){old.pause();old.removeAttribute('src');old.load();old.remove();}$('player')?.classList?.toggle('is-playing',false);$('seek').disabled=true;$('toggle').disabled=true;syncRows();}
 function syncTime(){if(!audio)return;const duration=audio.duration;set('current',format(audio.currentTime));set('total',format(Number.isFinite(duration)?duration:current?.duration));if(Number.isFinite(duration)&&duration>0){$('seek').max=String(duration);$('seek').value=String(audio.currentTime);}}
 function fail(task,message,retry=true){if(!task.current())return;dropAudio();showPhase('error',message);$('play-retry').hidden=!current||!retry;}
 function armWatchdog(task,element,message){clearWatchdog();watchdog=setTimeout(()=>{if(task.current()&&audio===element)fail(task,message);},20000);}
 function pauseCurrent(){if(!audio)return;++playVersion;wantsPlayback=false;clearWatchdog();audio.pause();showPhase('paused','已暂停');}
 async function start(task,element){
  if(!task.current()||audio!==element||!verified)return;
  const version=++playVersion;wantsPlayback=true;
  showPhase('starting','正在开始播放…');armWatchdog(task,element,'播放启动超时，请重新获取音源。');
  try{await element.play();if(!task.current()||audio!==element||(!wantsPlayback&&version!==playVersion))element.pause();}
  catch(e){if(task.current()&&audio===element&&version===playVersion){wantsPlayback=false;clearWatchdog();if(e.name==='NotAllowedError'){showPhase('paused','浏览器阻止自动播放，请点播放继续。');}else fail(task,'无法播放音频，请重新获取音源。');}}
 }
 function sameArtwork(first, second){
  if(!first || first.artwork !== second.artwork)return false;
  const before = first.artworkMirrors || [], after = second.artworkMirrors || [];
  return before.length === after.length && before.every((url,index)=>url===after[index]);
 }
 function syncNowMeta(track, previous){
  set('title',track.title);set('artist',track.artist+' · Audius');
  if(!sameArtwork(previous,track))renderArtwork($('now-cover'),track);
  const licenseEl=$('license');
  if(licenseEl){licenseEl.textContent=track.license||'';licenseEl.hidden=!track.license;}
 }
 let activePlay=null;
 async function select(track){
  if(!enabled||track.reason)return;
  const task=plays.begin();activePlay=task;dropAudio();current=track;syncNowMeta(track);set('current','0:00');set('total',format(track.duration));$('seek').value='0';$('source').href=track.sourceUrl;$('source').hidden=false;$('play-retry').hidden=true;showPhase('resolving','正在检查曲目权限并获取完整音源…');
  try{
   const resolved=await client.resolve(track.trackId,task.signal);if(!task.current())return;
   current=resolved.track;syncNowMeta(current,track);$('source').href=current.sourceUrl;set('total',format(current.duration));
   const previous=tracks.find(t=>t.trackId===current.trackId);
   tracks=tracks.map(t=>t.trackId===current.trackId?current:t);
   if(previous&&(!sameArtwork(previous,current)||['title','artist','duration','sourceUrl','license','reason'].some(key=>previous[key]!==current[key])))renderRows();else syncRows();
   const el=document.createElement('audio');audio=el;el.preload='metadata';el.setAttribute('disableRemotePlayback','');applyAudioVolume();audioEvents=new AbortController();const active=()=>task.current()&&audio===el;
   const on=(name,fn)=>el.addEventListener(name,()=>{if(active())fn();},{signal:audioEvents.signal});
   on('loadedmetadata',()=>{if(verified)return;if(!window.meTubeAudius.durationMatches(el.duration,current.duration)){fail(task,'音频时长与完整曲目不符，已停止；不播放试听片段。');return;}verified=true;$('seek').disabled=false;syncTime();void start(task,el);});
   on('durationchange',()=>{if(verified&&!window.meTubeAudius.durationMatches(el.duration,current.duration))fail(task,'音频时长发生异常变化，已停止。');});
   let bufferingPosition = 0;
   const bufferTimeout = () => armWatchdog(task, el, '缓冲超时，请重新获取音源。');
   const buffering = message => {
    if (!verified || !wantsPlayback || el.seeking) return;
    if (phase !== 'buffering') {
     bufferingPosition = el.currentTime;
     bufferTimeout();
    }
    showPhase('buffering', message);
   };
   on('timeupdate', () => {
    syncTime();
    if (phase !== 'buffering' || el.paused || el.seeking || el.ended || el.currentTime <= bufferingPosition) return;
    bufferingPosition = el.currentTime;
    if (el.readyState < el.HAVE_FUTURE_DATA) {
     bufferTimeout();
    } else {
     clearWatchdog();
     showPhase('playing', '播放中');
    }
   });
   on('seeking',()=>{if(wantsPlayback){showPhase('seeking','正在定位播放进度…');armWatchdog(task,el,'定位进度超时，请重新获取音源。');}});
   on('seeked', () => {
    bufferingPosition = el.currentTime;
    syncTime();
    if (!wantsPlayback) showPhase('paused', '已暂停');
    else if (!el.paused && el.readyState >= el.HAVE_FUTURE_DATA) {
     clearWatchdog();
     showPhase('playing', '播放中');
    } else buffering('正在缓冲…');
   });
   on('waiting',()=>buffering('正在缓冲…'));
   on('stalled', () => {
    // A fetch can stall while already-buffered audio continues playing.
    if (el.readyState < el.HAVE_FUTURE_DATA) buffering('网络缓慢，等待音频…');
   });
   on('playing',()=>{if(!wantsPlayback){el.pause();return;}clearWatchdog();showPhase('playing','播放中');});
   on('pause',()=>{if(el.paused&&!el.ended){++playVersion;wantsPlayback=false;clearWatchdog();showPhase('paused','已暂停');}});
   on('ended', () => {
    if (!verified || !el.ended) return;
    const advance = wantsPlayback && queue.size > 0;
    ++playVersion; wantsPlayback = false; clearWatchdog();
    if (advance) playNext();
    else { syncTime(); showPhase('ended','播放结束'); }
   });
   on('error',()=>fail(task,'音频不可用、流地址失效或媒体格式不支持，请重新获取音源。'));
   $('audio').append(el);showPhase('loading','正在加载完整音频…');armWatchdog(task,el,'加载音频超时，请重新获取音源。');el.src=resolved.url;
  }catch(e){if(!task.current())return;const restricted=['restricted','missing'].includes(e.code);if(restricted){tracks=tracks.map(t=>t.trackId===track.trackId?{...t,reason:e.message}:t);renderRows();}fail(task,e.message,!restricted);}
 }
 function disable() {
  enabled = false;
  document.body.classList.toggle('is-enabled',false);
  searches.cancel(); plays.cancel(); activePlay = null;
  dropAudio();
  phase = 'idle'; current = null; tracks = []; query = ''; offset = 0;
  more = false; failedPage = false; loading = false;
  $('query').value = '';
  renderRows(); clearQueue(); syncSearch();
  set('title','尚未选择曲目'); set('artist','');
  if ($('now-cover')) $('now-cover').textContent = '♫';
  if ($('license')) { set('license',''); $('license').hidden = true; }
  set('current','0:00'); set('total','0:00'); set('toggle','播放');
  set('play-status','选择搜索结果开始播放。'); set('search-status','输入关键词开始搜索。');
  $('source').removeAttribute('href'); $('source').hidden = true;
  $('play-retry').hidden = true; $('workspace').hidden = true;
  set('enable','启用在线音乐'); set('access','在线音乐已关闭。');
 }
 $('enable').addEventListener('click',()=>{
  if(!authenticated){if(!$('enable').disabled)void checkSession();return;}
  if(enabled){disable();return;}
  enabled=true;document.body.classList.toggle('is-enabled',true);$('workspace').hidden=false;set('enable','关闭在线音乐');set('access','已启用 · Audius 公开曲库');$('query').focus();
 });
 $('theme')?.addEventListener('click',()=>{syncThemeUi(!darkMode);try{localStorage.setItem('metube-theme2',darkMode?'dark':'light');}catch{}});
 $('presets')?.addEventListener('click',e=>{const btn=e.target?.closest?.('[data-preset]');if(!btn||!enabled)return;const preset=btn.dataset?.preset||'';if(!preset)return;$('query').value=preset;void search(preset);});
 $('volume')?.addEventListener('input',()=>{const val=Number($('volume').value);if(Number.isFinite(val)){volume=Math.min(1,Math.max(0,val));muted=volume===0;applyAudioVolume();}});
 $('mute')?.addEventListener('click',()=>{muted=!muted;if(!muted&&volume===0)volume=0.85;applyAudioVolume();});
 $('search').addEventListener('submit',e=>{e.preventDefault();void search($('query').value);});$('more').addEventListener('click',()=>{if(more&&!loading)void search(query,true);});$('retry').addEventListener('click',()=>{if(failedPage&&!loading)void search(query,offset>0);});
 $('queue-next').addEventListener('click', playNext);
 $('queue-clear').addEventListener('click', clearQueue);
 $('toggle').addEventListener('click',()=>{if(!audio||!verified||!activePlay)return;if(wantsPlayback)pauseCurrent();else{if(audio.ended)audio.currentTime=0;void start(activePlay,audio);}});
 $('seek').addEventListener('input',()=>{if(audio&&verified)audio.currentTime=Number($('seek').value);});$('play-retry').addEventListener('click',()=>{if(current)void select(current);});
 window.addEventListener('pagehide',()=>{sessions.cancel();authenticated=false;$('enable').disabled=true;disable();});
 window.meTubeAnimatedList?.mount?.($('results'));
 window.meTubeMagnet?.mount?.(document);
 // A restored back/forward-cache page must never inherit the old session or restart playback.
 async function checkSession(){
  const task=sessions.begin(), button=$('enable'), login=$('login');
  authenticated=false;
  button.disabled=true;
  button.hidden=false;
  login.hidden=true;
  set('enable','启用在线音乐');
  set('access','正在检查 MeTube 登录状态…');
  try{
   const response=await fetch('../api/auth/me',{
    credentials:'same-origin',cache:'no-store',signal:AbortSignal.any([task.signal,AbortSignal.timeout(10000)])
   });
   if(!response.ok && response.status!==401)throw new Error('Session request failed');
   const user=response.status===401 ? null : (await response.json()).user;
   if(!task.current())return;
   if(user===null){
    button.hidden=true;
    login.hidden=false;
    set('access','请先登录 MeTube，再启用在线音乐。');
    return;
   }
   if(!Number.isInteger(user?.id) || user.id<=0)throw new Error('Invalid session response');
   authenticated=true;
   button.disabled=false;
   set('access','默认关闭。启用后才能搜索。');
  }catch{
   if(!task.current())return;
   button.disabled=false;
   set('enable','重试登录状态检查');
   set('access','暂时无法确认登录状态，请重试。');
  }
 }
 window.addEventListener('pageshow',event=>{if(event.persisted)void checkSession();});
 applyAudioVolume();
 void checkSession();
})();
