/* Short, silent previews share the existing stream without changing watch history. */
(() => {
 'use strict';
 const selector='a.cover[data-preview-src],.depth-carousel__card[data-preview-src]';
 const mounts=new Map();
 let current=null;

 function release(session){
  if(!session.video)return;
  const video=session.video;
  video.removeEventListener('playing',session.playing);
  video.removeEventListener('error',session.failed);
  video.removeEventListener('ended',session.failed);
  // A pending play() can settle after disposal; repeating release keeps it silent.
  try{video.pause();}catch{}
  video.removeAttribute('src');
  try{video.load();}catch{}
  video.remove();
  session.label?.remove();
 }
 function stop(session=current){
  if(!session)return;
  if(session.disposed){release(session);return;}
  session.disposed=true;
  clearTimeout(session.dwell);clearTimeout(session.loading);clearTimeout(session.limit);
  session.target.classList.remove('is-preview-playing');
  if(current===session)current=null;
  release(session);
 }
 function eligible(binding,target){
  if(binding.disposed||!target?.isConnected||!binding.scope.contains(target)||!target.matches(selector))return false;
  if(!binding.pointer.matches||binding.motion.matches||navigator.connection?.saveData||document.hidden)return false;
  if(document.body?.dataset.page==='watch'||/^#watch(?:\/|\?|$)/.test(location.hash)||document.querySelector('dialog[open]'))return false;
  if(target.matches('.depth-carousel__card')&&target.getAttribute('aria-hidden')!=='false')return false;
  if(!target.dataset.previewSrc?.trim()||target.closest('[hidden],[inert],[disabled],[aria-disabled="true"],[aria-hidden="true"]'))return false;
  for(let node=target;node&&node.nodeType===1;node=node.parentElement){
   const style=getComputedStyle(node);
   if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||style.opacity==='0')return false;
  }
  const rect=target.getBoundingClientRect();
  return rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<innerHeight&&rect.left<innerWidth;
 }
 function start(binding,target){
  stop();
  const session={binding,target,source:target.dataset.previewSrc,disposed:false,video:null,dwell:0,loading:0,limit:0,started:false};
  current=session;
  session.dwell=setTimeout(()=>{
   session.dwell=0;
   if(current!==session||!eligible(binding,target)||target.dataset.previewSrc!==session.source){stop(session);return;}
   const video=document.createElement('video');session.video=video;
   video.className='hover-preview-video';video.dataset.hoverPreview='';
   video.muted=true;video.defaultMuted=true;video.setAttribute('muted','');
   video.playsInline=true;video.setAttribute('playsinline','');
   video.preload='auto';video.loop=false;video.controls=false;video.tabIndex=-1;
   video.setAttribute('aria-hidden','true');
   session.failed=()=>stop(session);
   session.playing=()=>{
    if(session.disposed||current!==session||!eligible(binding,target)){stop(session);return;}
    if(session.started)return;
    session.started=true;clearTimeout(session.loading);session.loading=0;
    target.classList.add('is-preview-playing');
    session.limit=setTimeout(()=>stop(session),4000);
   };
   video.addEventListener('playing',session.playing);
   video.addEventListener('error',session.failed);
   video.addEventListener('ended',session.failed);
   const label=document.createElement('span');label.className='hover-preview-label';label.textContent='静音预览';label.setAttribute('aria-hidden','true');session.label=label;
   target.append(video,label);
   session.loading=setTimeout(()=>stop(session),8000);
   video.src=session.source;
   try{
    Promise.resolve(video.play()).then(()=>{
     if(session.disposed||current!==session)release(session);
     else session.playing();
    },()=>stop(session));
   }catch{stop(session);}
  },600);
 }
 function mount(scope){
  if(!scope?.addEventListener||mounts.has(scope))return;
  const binding={scope,disposed:false,hovered:null,pointer:matchMedia('(hover: hover) and (pointer: fine)'),motion:matchMedia('(prefers-reduced-motion: reduce)')};
  const interrupt=()=>{if(current?.binding===binding)stop();};
  const clearHover=()=>{binding.hovered=null;interrupt();};
  const over=event=>{
   if(event.pointerType!=='mouse'||event.buttons)return;
   const target=event.target.closest?.(selector);
   if(!target||target===binding.hovered)return;
   binding.hovered=target;interrupt();
   if(eligible(binding,target))start(binding,target);
  };
  const out=event=>{
   const target=binding.hovered;
   if(target&&target.contains(event.target)&&!target.contains(event.relatedTarget))clearHover();
  };
  const toggle=event=>{if(event.target.matches?.('dialog')&&(event.newState==='open'||event.target.open))interrupt();};
  const observer=new MutationObserver(records=>{
   const session=current;
   if(!session||session.binding!==binding)return;
   const target=session.target;
   const relevant=records.some(record=>record.type==='childList'||record.attributeName==='open'||record.target===target||record.target.contains(target));
   if(relevant&&(!eligible(binding,target)||target.dataset.previewSrc!==session.source))interrupt();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','inert','disabled','aria-disabled','aria-hidden','data-preview-src','class','style']});
  scope.addEventListener('pointerover',over,{passive:true});
  scope.addEventListener('pointerout',out,{passive:true});
  scope.addEventListener('pointerleave',clearHover,{passive:true});
  scope.addEventListener('pointerdown',interrupt,true);
  scope.addEventListener('pointercancel',clearHover,true);
  document.addEventListener('visibilitychange',interrupt);
  document.addEventListener('beforetoggle',toggle,true);
  document.addEventListener('toggle',toggle,true);
  window.addEventListener('scroll',interrupt,{capture:true,passive:true});
  for(const event of ['resize','blur','pagehide','hashchange'])window.addEventListener(event,interrupt);
  binding.pointer.addEventListener('change',interrupt);binding.motion.addEventListener('change',interrupt);
  const connection=navigator.connection;connection?.addEventListener?.('change',interrupt);
  mounts.set(scope,()=>{
   binding.disposed=true;clearHover();observer.disconnect();
   scope.removeEventListener('pointerover',over);scope.removeEventListener('pointerout',out);scope.removeEventListener('pointerleave',clearHover);
   scope.removeEventListener('pointerdown',interrupt,true);scope.removeEventListener('pointercancel',clearHover,true);
   document.removeEventListener('visibilitychange',interrupt);document.removeEventListener('beforetoggle',toggle,true);document.removeEventListener('toggle',toggle,true);
   window.removeEventListener('scroll',interrupt,true);
   for(const event of ['resize','blur','pagehide','hashchange'])window.removeEventListener(event,interrupt);
   binding.pointer.removeEventListener('change',interrupt);binding.motion.removeEventListener('change',interrupt);
   connection?.removeEventListener?.('change',interrupt);
  });
 }
 function unmount(scope){
  for(const [root,cleanup]of mounts){if(root===scope||scope?.contains?.(root)){cleanup();mounts.delete(root);}}
  if(current&&(current.target===scope||scope?.contains?.(current.target)))stop();
 }
 window.meTubePreview={mount,unmount};
})();
