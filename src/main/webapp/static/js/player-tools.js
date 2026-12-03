/* Player interactions are scoped to the current video and cleaned up on navigation. */
(function(global){
 'use strict';
 const rates=[.5,.75,1,1.25,1.5,1.75,2];
 const read=(key,fallback)=>{try{return localStorage.getItem(key)??fallback;}catch{return fallback;}};
 const write=(key,value)=>{try{localStorage.setItem(key,String(value));}catch{}};
 function bind({player,root,userId,nextVideo,onNext,notify}){
  const toolbar=root.querySelector('.player-toolbar'),rateSelect=root.querySelector('#playback-rate');
  const autoplay=root.querySelector('#autoplay-next'),panel=root.querySelector('#next-up');
  const countdown=root.querySelector('#next-up-countdown'),help=root.querySelector('#player-help');
  const theaterButton=toolbar.querySelector('[data-player-action="theater"]');
  const actionButton=name=>{
   if(typeof toolbar?.querySelectorAll==='function'){
    const hit=[...toolbar.querySelectorAll('[data-player-action]')].find(el=>el.dataset?.playerAction===name);
    if(hit)return hit;
   }
   const node=toolbar?.querySelector?.(`[data-player-action="${name}"]`);
   return node&&node.dataset?.playerAction===name?node:null;
  };
  const loopButton=actionButton('loop'),pipButton=actionButton('pip');
  const wrap=root.querySelector('.player-wrap'),inlineClose=root.querySelector('[data-player-action="close-inline-pip"]');
  const canUseInlinePip=!!wrap&&!!inlineClose;
  const prefix=`metube-player:${userId}:`;
  let timer=null,remaining=0,disposed=false,snapshotPending=false,pipPending=false,inlinePip=false;
  const storedRate=Number(read(prefix+'rate','1'));
  player.playbackRate=rates.includes(storedRate)?storedRate:1;
  rateSelect.value=String(player.playbackRate);
  autoplay.checked=read(prefix+'autoplay','false')==='true';
  const storedVolume=Number(read(prefix+'volume','1'));
  player.volume=Number.isFinite(storedVolume)&&storedVolume>=0&&storedVolume<=1?storedVolume:1;
  player.muted=read(prefix+'muted','false')==='true';
  function volumeChanged(){
   if(disposed)return;
   write(prefix+'volume',player.volume);write(prefix+'muted',player.muted);
  }
  function adjustVolume(delta){
   player.volume=Math.max(0,Math.min(1,Math.round((player.volume+delta)*100)/100));
   if(player.volume>0)player.muted=false;
   volumeChanged();
   notify('音量 '+Math.round(player.volume*100)+'%');
  }
  function toggleMute(){player.muted=!player.muted;volumeChanged();notify(player.muted?'已静音':'已恢复声音');}
  function syncRate(){
   if(!disposed&&rates.includes(player.playbackRate)){
    rateSelect.value=String(player.playbackRate);write(prefix+'rate',player.playbackRate);
   }
  }
  const nativePipAvailable=()=>document.pictureInPictureEnabled===true&&typeof player.requestPictureInPicture==='function'&&!player.disablePictureInPicture;
  const pipAvailable=()=>canUseInlinePip||nativePipAvailable();
  function syncPip(){
   if(!pipButton)return;
   const available=pipAvailable();
   const active=inlinePip||document.pictureInPictureElement===player;
   pipButton.disabled=!available;
   pipButton.setAttribute('aria-busy',String(pipPending));
   pipButton.setAttribute('aria-pressed',String(active));
   pipButton.title=inlinePip?'关闭页内小窗 (P)':!available?'当前环境不支持画中画':active?'退出画中画 (P)':'画中画 (P)';
  }
  function setInlinePip(active){
   inlinePip=active;
   wrap.classList.toggle('is-inline-pip',active);
   inlineClose.hidden=!active;
   if(active&&typeof wrap.showPopover==='function'){
    wrap.setAttribute('popover','manual');
    try{wrap.showPopover();}catch{wrap.removeAttribute('popover');}
   }else if(!active&&wrap.hasAttribute('popover')){
    wrap.hidePopover();wrap.removeAttribute('popover');
   }
   if(!disposed)syncPip();
  }
  function openInlinePip(){
   setInlinePip(true);
   notify('已打开页内小窗。');
  }
  function closeInlinePip(restoreFocus=false){
   setInlinePip(false);
   if(restoreFocus)pipButton?.focus();
  }
  async function togglePip(restoreFocus=false){
   if(disposed||pipPending||!pipAvailable())return;
   if(inlinePip){closeInlinePip(restoreFocus);return;}
   const exiting=document.pictureInPictureElement===player;
   if(!exiting&&document.pictureInPictureElement){notify('请先关闭其他视频的画中画。');return;}
   if(!exiting&&player.readyState<1){notify('请先加载视频画面。',true);return;}
   if(!exiting&&!nativePipAvailable()){openInlinePip();return;}
   pipPending=true;syncPip();
   try{
    if(exiting)await document.exitPictureInPicture();
    else{
     await player.requestPictureInPicture();
     if(disposed&&document.pictureInPictureElement===player)await document.exitPictureInPicture();
    }
   }catch{
    if(!disposed){
     if(!exiting&&canUseInlinePip&&!document.pictureInPictureElement)openInlinePip();
     else notify(exiting?'无法关闭系统画中画。':'当前视频无法进入画中画。',true);
    }
   }
   finally{pipPending=false;if(!disposed)syncPip();}
  }
  syncPip();
  function cancelNext(){clearInterval(timer);timer=null;panel.hidden=true;}
  function next(){if(disposed||!nextVideo)return;cancelNext();onNext(nextVideo);}
  function setLoop(enabled){
   const on=!!enabled;
   player.loop=on;
   if(loopButton){
    loopButton.setAttribute('aria-pressed',String(on));
    loopButton.title=on?'关闭单集循环 (R)':'单集循环 (R)';
   }
   write(prefix+'loop',on);
   if(on)cancelNext();
  }
  function toggleLoop(){setLoop(!player.loop);notify(player.loop?'已开启单集循环':'已关闭单集循环');}
  setLoop(read(prefix+'loop','false')==='true');
  function takeSnapshot(){
   if(disposed||snapshotPending)return;
   const w=Number(player.videoWidth)||0,h=Number(player.videoHeight)||0;
   if(!w||!h){notify('视频画面尚未就绪，请播放后再截图。',true);return;}
   try{
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');
    if(!ctx){notify('当前浏览器不支持截图画布。',true);return;}
    ctx.drawImage(player,0,0,w,h);
    const title=(root.querySelector('.watch-copy h1')?.textContent||'metube').replace(/[\\/:*?"<>|]+/g,'_').trim().slice(0,48)||'metube';
    const sec=Math.max(0,Math.floor(Number(player.currentTime)||0));
    const stamp=`${String(Math.floor(sec/60)).padStart(2,'0')}-${String(sec%60).padStart(2,'0')}`;
    const filename=`${title}_${stamp}.png`;
    const saveUrl=url=>{const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();};
    if(typeof canvas.toBlob==='function'){
     snapshotPending=true;
     canvas.toBlob(blob=>{
      snapshotPending=false;
      if(disposed)return;
      if(!blob){notify('截图生成失败',true);return;}
      const url=URL.createObjectURL(blob);
      saveUrl(url);
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      notify(`已保存截图 ${filename}`);
     },'image/png');
    }else{
     saveUrl(canvas.toDataURL('image/png'));
     notify(`已保存截图 ${filename}`);
    }
   }catch{snapshotPending=false;if(!disposed)notify('当前视频暂时无法截图，请稍后再试。',true);}
  }
  function setTheater(enabled){document.body.classList.toggle('theater-mode',enabled);theaterButton.setAttribute('aria-pressed',String(enabled));theaterButton.title=enabled?'退出影院模式 (T)':'影院模式 (T)';}
  function toggleTheater(){setTheater(!document.body.classList.contains('theater-mode'));}
  async function toggleFullscreen(){
   try{if(document.fullscreenElement)await document.exitFullscreen();else if(player.requestFullscreen)await player.requestFullscreen();else notify('当前浏览器暂不支持全屏。',true);}
   catch{notify('全屏未能开启，请使用播放器的全屏按钮。',true);}
  }
  function togglePlay(){if(player.paused||player.ended)void player.play().catch(()=>notify('点击播放器中的播放按钮开始观看。'));else player.pause();}
  function seek(seconds){if(Number.isFinite(player.duration))player.currentTime=Math.max(0,Math.min(player.duration,player.currentTime+seconds));}
  function ended(){
   if(player.loop||!nextVideo||!autoplay.checked||disposed||document.hidden||timer!==null)return;
   remaining=6;countdown.textContent=String(remaining);panel.hidden=false;
   timer=setInterval(()=>{
    if(disposed||document.hidden||player.loop||!autoplay.checked){cancelNext();return;}
    remaining--;countdown.textContent=String(remaining);if(remaining<=0)next();
   },1000);
  }
  function visibilityChanged(){if(document.hidden)cancelNext();}
  function toolbarClick(event){
   const button=event.target.closest('[data-player-action]');if(!button||button.disabled)return;
   const action=button.dataset.playerAction;
   if(action==='theater')toggleTheater();
   else if(action==='loop')toggleLoop();
   else if(action==='snapshot')takeSnapshot();
   else if(action==='fullscreen')void toggleFullscreen();
   else if(action==='pip')void togglePip();
   else if(action==='close-inline-pip'&&inlinePip)closeInlinePip(true);
   else if(action==='help')help.showModal();
   else if(action==='close-help')help.close();
   else if(action==='next')next();
   else if(action==='cancel-next')cancelNext();
  }
  function change(event){
   if(event.target===rateSelect){const rate=Number(rateSelect.value);if(rates.includes(rate)){player.playbackRate=rate;write(prefix+'rate',rate);}}
   else if(event.target===autoplay){write(prefix+'autoplay',autoplay.checked);if(!autoplay.checked)cancelNext();}
  }
  function keydown(event){
   const target=event.target,key=event.key.toLowerCase();
   if(event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||target?.isContentEditable||document.querySelector('dialog[open]'))return;
   if(target?.closest?.('input,textarea,select,button,a,summary,[contenteditable],dialog')&&!(key==='p'&&(target===pipButton||target===inlineClose)))return;
   let handled=true;
   if(event.repeat&&!['j','l','arrowleft','arrowright','arrowup','arrowdown'].includes(key))return;
   if(key===' '||key==='k')togglePlay();
   else if(key==='j')seek(-10);
   else if(key==='l')seek(10);
   else if(key==='arrowleft')seek(-5);
   else if(key==='arrowright')seek(5);
   else if(key==='arrowup')adjustVolume(.05);
   else if(key==='arrowdown')adjustVolume(-.05);
   else if(key==='m')toggleMute();
   else if(key==='p'&&pipAvailable())void togglePip(target===inlineClose);
   else if(key==='f')void toggleFullscreen();
   else if(key==='t')toggleTheater();
   else if(key==='r')toggleLoop();
   else if(key==='s')takeSnapshot();
   else if(key==='n'&&event.shiftKey&&nextVideo)next();
   else if(/^[0-9]$/.test(key)&&Number.isFinite(player.duration))player.currentTime=player.duration*Number(key)/10;
   else handled=false;
   if(handled)event.preventDefault();
  }
  root.addEventListener('click',toolbarClick);toolbar.addEventListener('change',change);
  document.addEventListener('keydown',keydown);document.addEventListener('visibilitychange',visibilityChanged);
  const listeners=[['ended',ended],['play',cancelNext],['seeking',cancelNext],['emptied',cancelNext],['error',cancelNext],['volumechange',volumeChanged],['ratechange',syncRate],['enterpictureinpicture',syncPip],['leavepictureinpicture',syncPip],['loadedmetadata',syncPip]];
  for(const [event,fn] of listeners)player.addEventListener(event,fn);
  let cleanupNotes=()=>{};
  try{cleanupNotes=global.meTubeWatchNotes?.mount({player,root,userId})||cleanupNotes;}catch{}
  return ()=>{
   if(disposed)return;disposed=true;try{cleanupNotes();}catch{}cancelNext();player.loop=false;setTheater(false);if(help.open)help.close();
   root.removeEventListener('click',toolbarClick);toolbar.removeEventListener('change',change);
   document.removeEventListener('keydown',keydown);document.removeEventListener('visibilitychange',visibilityChanged);
   for(const [event,fn] of listeners)player.removeEventListener(event,fn);
   if(inlinePip)setInlinePip(false);
   if(document.pictureInPictureElement===player)void document.exitPictureInPicture().catch(()=>{});
  };
 }
 /* Gemini glow: a tiny state machine over the native <video> events. It only
  * writes container.dataset.geminiGlow; every visual lives in gemini.css, so
  * the effect stays out of app.js and the DOM. The disposer removes the
  * listeners and the pending debounce timer when the SPA view is replaced. */
 function bindGeminiGlow(video,container,{debounce=140}={}){
  if(!video||!container||!container.dataset)return()=>{};
  let timer=0,disposed=false;
  const apply=state=>{if(!disposed&&container.dataset.geminiGlow!==state)container.dataset.geminiGlow=state;};
  const schedule=(state,wait=0)=>{clearTimeout(timer);if(wait)timer=setTimeout(()=>apply(state),wait);else apply(state);};
  const loading=()=>schedule('loading');
  const playing=()=>schedule('playing',debounce);
  const paused=()=>schedule('idle',60);
  const idle=()=>schedule('idle');
  const error=()=>schedule('error');
  const settled=()=>schedule(video.paused?'idle':'playing',120);
  const initial=video.error?'error':video.paused?'idle':video.readyState<3?'loading':'playing';
  const events=[['loadstart',loading],['waiting',loading],['stalled',loading],['seeking',loading],['seeked',settled],['canplay',settled],['play',loading],['playing',playing],['pause',paused],['ended',idle],['emptied',idle],['error',error]];
  for(const [type,handler] of events)video.addEventListener(type,handler);
  apply(initial);
  return ()=>{
   if(disposed)return;
   disposed=true;clearTimeout(timer);
   for(const [type,handler] of events)video.removeEventListener(type,handler);
   delete container.dataset.geminiGlow;
  };
 }
 global.meTubePlayerTools={bind,bindGeminiGlow};
})(window);
