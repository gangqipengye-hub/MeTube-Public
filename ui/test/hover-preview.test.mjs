// Deterministic offline media/DOM tests; no browser, service or media downloads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const source=await readFile(new URL('../../src/main/webapp/static/js/hover-preview.js',import.meta.url),'utf8');
const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
function fixture(){
 const window=new Window({url:'https://fixture.invalid/yingku/',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableImageFileLoading:false}});
 const document=window.document,motion=new window.EventTarget(),pointer=new window.EventTarget(),connection=new window.EventTarget();
 motion.matches=false;pointer.matches=true;connection.saveData=false;
 window.matchMedia=query=>query.includes('reduced-motion')?motion:pointer;
 Object.defineProperty(window.navigator,'connection',{value:connection,configurable:true});
 Object.defineProperty(document,'hidden',{value:false,writable:true,configurable:true});
 window.HTMLElement.prototype.getBoundingClientRect=()=>({width:320,height:180,top:30,left:30,bottom:210,right:350});
 document.body.innerHTML='<main><a class="cover" href="#watch/11" data-preview-src="/api/videos/11/stream"><img src="/cover.jpg"><span class="cover-duration">1:23</span><progress class="cover-progress" value="25"></progress></a><a class="cover" href="#watch/12" data-preview-src="/api/videos/12/stream"><img src="/second.jpg"></a></main><dialog></dialog>';
 document.body.dataset.page='library';
 const main=document.querySelector('main'),[first,second]=document.querySelectorAll('.cover');
 const timers=new Map(),plays=[],paused=[],loaded=[],observers=[];let sequence=0,now=0,deferred=false,fetches=0;
 window.setTimeout=(fn,delay=0)=>{const id=++sequence;timers.set(id,{fn,at:now+Number(delay)});return id;};
 window.clearTimeout=id=>timers.delete(id);
 window.fetch=()=>{fetches++;throw new Error('Unexpected request');};
 const NativeObserver=window.MutationObserver;
 window.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.push(this);}disconnect(){super.disconnect();this.closed=true;}};
 window.HTMLMediaElement.prototype.play=function(){
  const video=this;let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  plays.push({video,resolve,reject});
  if(!deferred){Object.defineProperty(video,'paused',{value:false,writable:true,configurable:true});resolve();}
  return promise;
 };
 window.HTMLMediaElement.prototype.pause=function(){Object.defineProperty(this,'paused',{value:true,writable:true,configurable:true});paused.push(this);};
 window.HTMLMediaElement.prototype.load=function(){loaded.push(this);};
 window.eval(source);
 const api=window.meTubePreview;
 const over=(target,type='mouse',buttons=0)=>target.dispatchEvent(new window.PointerEvent('pointerover',{bubbles:true,pointerType:type,buttons}));
 const leave=target=>target.dispatchEvent(new window.PointerEvent('pointerout',{bubbles:true,pointerType:'mouse',relatedTarget:document.body}));
 const advance=async milliseconds=>{
  const end=now+milliseconds;
  while(true){
   const next=[...timers].sort((a,b)=>a[1].at-b[1].at).find(([,timer])=>timer.at<=end);
   if(!next)break;
   now=next[1].at;timers.delete(next[0]);next[1].fn();await settle();
  }
  now=end;await settle();
 };
 return {window,document,main,first,second,api,motion,pointer,connection,timers,plays,paused,loaded,observers,over,leave,advance,fetches:()=>fetches,defer:()=>{deferred=true;},close:async()=>{api.unmount(main);await window.happyDOM.close();}};
}

test('hover dwell loads one silent preview, preserves native actions and returns to the cover after four seconds',async()=>{
 const f=fixture(),{window,document,main,first,second,api}=f;
 try{
  api.mount(main);api.mount(main);f.over(first.querySelector('img'));
  await f.advance(599);assert.equal(document.querySelector('video'),null);assert.equal(f.plays.length,0);
  await f.advance(1);
  const video=document.querySelector('video');
  assert.equal(f.plays.length,1);assert.equal(video.parentElement,first);
  assert.equal(video.dataset.hoverPreview,'');assert.equal(video.muted,true);assert.equal(video.defaultMuted,true);
  assert.equal(video.playsInline,true);assert.equal(video.loop,false);assert.equal(video.controls,false);
  assert.equal(video.getAttribute('src'),'/api/videos/11/stream');assert.equal(video.tabIndex,-1);
  assert.equal(first.querySelector('img').getAttribute('src'),'/cover.jpg');
  assert.equal(first.querySelector('.cover-duration').textContent,'1:23');
  await f.advance(3999);assert.ok(document.querySelector('video'));await f.advance(1);
  assert.equal(document.querySelector('video'),null);assert.equal(video.paused,true);assert.equal(video.getAttribute('src'),null);
  assert.ok(f.loaded.includes(video));assert.equal(first.classList.contains('is-preview-playing'),false);
  f.over(first.querySelector('img'));await f.advance(1000);assert.equal(f.plays.length,1,'same hover does not loop');
  f.leave(first);f.over(first);await f.advance(600);assert.equal(f.plays.length,2,'leaving allows another intentional hover');
  f.over(second);assert.equal(document.querySelector('video'),null);await f.advance(600);
  assert.equal(document.querySelectorAll('video').length,1);assert.equal(document.querySelector('video').parentElement,second);
  api.unmount(main);api.unmount(main);assert.equal(f.timers.size,0);assert.ok(f.observers.every(observer=>observer.closed));
  f.over(first);await f.advance(1000);assert.equal(document.querySelector('video'),null);assert.equal(f.fetches(),0);
  const click=new window.MouseEvent('click',{bubbles:true,cancelable:true});first.dispatchEvent(click);
  assert.equal(click.defaultPrevented,false);assert.equal(first.getAttribute('href'),'#watch/11');
 }finally{await f.close();}
});

test('late play results cannot revive disposed media or clear a newer preview on the same cover',async()=>{
 const f=fixture(),{document,first,main,api}=f;
 try{
  f.defer();api.mount(main);f.over(first);await f.advance(600);
  const old=f.plays[0];f.leave(first);f.over(first);await f.advance(600);
  const next=f.plays[1];next.resolve();await settle();assert.ok(first.classList.contains('is-preview-playing'));
  old.reject(new Error('play interrupted'));await settle();
  assert.ok(first.classList.contains('is-preview-playing'));assert.equal(document.querySelector('video'),next.video);
  f.leave(first);f.over(first);await f.advance(600);const late=f.plays[2];
  api.unmount(main);Object.defineProperty(late.video,'paused',{value:false,writable:true,configurable:true});late.resolve();await settle();
  assert.equal(late.video.paused,true);assert.equal(late.video.getAttribute('src'),null);assert.equal(late.video.isConnected,false);
  assert.equal(f.timers.size,0);assert.equal(document.querySelector('video'),null);
 }finally{await f.close();}
});

test('unavailable inputs never load a stream',async t=>{
 const cases={
  touch:f=>f.over(f.first,'touch'),pen:f=>f.over(f.first,'pen'),dragging:f=>f.over(f.first,'mouse',1),
  reduced:f=>{f.motion.matches=true;f.over(f.first);},coarse:f=>{f.pointer.matches=false;f.over(f.first);},
  saveData:f=>{f.connection.saveData=true;f.over(f.first);},hidden:f=>{f.document.hidden=true;f.over(f.first);},
  watch:f=>{f.document.body.dataset.page='watch';f.over(f.first);},watchRoute:f=>{f.window.location.hash='#watch/11';f.over(f.first);},
  dialog:f=>{f.document.querySelector('dialog').open=true;f.over(f.first);},
  disabled:f=>{f.first.setAttribute('aria-disabled','true');f.over(f.first);},
  hiddenParent:f=>{f.main.hidden=true;f.over(f.first);},invisible:f=>{f.first.style.opacity='0';f.over(f.first);},
  offscreen:f=>{f.first.getBoundingClientRect=()=>({width:320,height:180,left:0,right:320,top:-200,bottom:-20});f.over(f.first);},
  zeroSize:f=>{f.first.getBoundingClientRect=()=>({width:0,height:0,left:0,right:0,top:0,bottom:0});f.over(f.first);}
 };
 for(const [name,trigger]of Object.entries(cases))await t.test(name,async()=>{
  const f=fixture();try{f.api.mount(f.main);trigger(f);await f.advance(1000);assert.equal(f.plays.length,0);assert.equal(f.document.querySelector('video'),null);}finally{await f.close();}
 });
});

test('page and media interruptions release streams and cancel timers without consuming pointer events',async t=>{
 const cases={
  hide:f=>{f.document.hidden=true;f.document.dispatchEvent(new f.window.Event('visibilitychange'));},
  scroll:f=>f.window.dispatchEvent(new f.window.Event('scroll')),
  pointerdown:f=>{const event=new f.window.PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'mouse'});let reached=false;f.first.addEventListener('pointerdown',()=>{reached=true;},{once:true});f.first.dispatchEvent(event);assert.equal(event.defaultPrevented,false);assert.equal(reached,true);},
  dialog:f=>{f.document.querySelector('dialog').open=true;},
  reduced:f=>{f.motion.matches=true;f.motion.dispatchEvent(new f.window.Event('change'));},
  coarse:f=>{f.pointer.matches=false;f.pointer.dispatchEvent(new f.window.Event('change'));},
  saveData:f=>{f.connection.saveData=true;f.connection.dispatchEvent(new f.window.Event('change'));},
  disabled:f=>f.first.setAttribute('aria-disabled','true'),detached:f=>f.first.remove(),
  route:f=>f.window.dispatchEvent(new f.window.Event('hashchange')),
  error:f=>f.document.querySelector('video').dispatchEvent(new f.window.Event('error')),
  ended:f=>f.document.querySelector('video').dispatchEvent(new f.window.Event('ended'))
 };
 for(const [name,trigger]of Object.entries(cases))await t.test(name,async()=>{
  const f=fixture();try{
   f.api.mount(f.main);f.over(f.first);await f.advance(600);const video=f.document.querySelector('video');assert.ok(video);
   trigger(f);await settle();assert.equal(f.document.querySelector('video'),null);assert.equal(video.isConnected,false);
   assert.equal(video.paused,true);assert.equal(video.getAttribute('src'),null);assert.equal(f.timers.size,0);
  }finally{await f.close();}
 });
});

test('dynamic carousel cards preview only the active slide and dispose when selection changes',async()=>{
 const f=fixture(),{window,document,main,api}=f;
 try{
  api.mount(main);
  const slide=document.createElement('div');slide.className='depth-carousel__card';slide.dataset.previewSrc='/api/videos/13/stream';slide.setAttribute('aria-hidden','true');main.append(slide);
  f.over(slide);await f.advance(600);assert.equal(f.plays.length,0);
  f.leave(slide);slide.setAttribute('aria-hidden','false');f.over(slide);await f.advance(600);
  assert.equal(document.querySelector('video').parentElement,slide);
  slide.setAttribute('aria-hidden','true');await settle();assert.equal(document.querySelector('video'),null);assert.equal(f.timers.size,0);
  slide.setAttribute('aria-hidden','false');f.over(slide);await f.advance(600);assert.equal(f.plays.length,1,'inactive slide does not silently restart before leaving');
  f.leave(slide);f.over(slide);await f.advance(600);assert.equal(f.plays.length,2);
  main.innerHTML='';await settle();assert.equal(document.querySelector('video'),null);assert.equal(f.timers.size,0);
  assert.equal(window.location.hash,'');assert.equal(f.fetches(),0);
 }finally{await f.close();}
});

test('unresolved media loading times out quietly and pending dwell cancels before any video exists',async()=>{
 const f=fixture();try{
  f.defer();f.api.mount(f.main);f.over(f.first);await f.advance(599);f.leave(f.first);await f.advance(1000);assert.equal(f.plays.length,0);
  f.over(f.first);await f.advance(600);assert.equal(f.plays.length,1);await f.advance(7999);assert.ok(f.document.querySelector('video'));
  await f.advance(1);assert.equal(f.document.querySelector('video'),null);assert.equal(f.timers.size,0);
  f.plays[0].reject(new Error('network unavailable'));await settle();assert.equal(f.document.querySelector('video'),null);
 }finally{await f.close();}
});

test('preview children coexist with the real React carousel bundle and clear before its route unmount',async()=>{
 const bundle=await readFile(new URL('../../src/main/webapp/static/js/depth-carousel.js',import.meta.url),'utf8');
 const f=fixture(),{window,document,main,api}=f,errors=[];
 const reactSettle=()=>new Promise(resolve=>setTimeout(resolve,35));
 try{
  window.console.error=(...args)=>errors.push(args.join(' '));
  window.ResizeObserver=class{constructor(callback){this.callback=callback;}observe(target){queueMicrotask(()=>this.callback([{target,contentRect:{width:1024}}]));}disconnect(){}};
  window.IntersectionObserver=class{constructor(callback){this.callback=callback;}observe(target){queueMicrotask(()=>this.callback([{target,isIntersecting:false}]));}disconnect(){}};
  main.innerHTML='<div class="depth-browser" data-depth-kind="video"><div class="depth-island"></div><div class="depth-source">'+[11,12].map(id=>`<article class="video-card"><a class="cover" href="#watch/${id}" data-preview-src="/api/videos/${id}/stream"><img src="/cover-${id}.jpg"><span class="cover-duration">1:23</span></a><div class="video-details"><div class="video-copy"><h3>Video ${id}</h3></div></div></article>`).join('')+'</div></div>';
  window.eval(bundle);window.meTubeDepth.mount(main);await reactSettle();
  const slides=[...main.querySelectorAll('.depth-carousel__card')];assert.equal(slides.length,2);
  // Matches the adapter's stream metadata contract even before its next rebuild.
  slides.forEach((slide,i)=>{slide.dataset.previewSrc=`/api/videos/${11+i}/stream`;});
  api.mount(main);f.over(slides[0]);await f.advance(600);
  assert.equal(slides[0].querySelector('video')?.dataset.hoverPreview,'');assert.equal(slides[0].querySelector('img').getAttribute('src'),'https://fixture.invalid/cover-11.jpg');
  main.querySelector('.depth-carousel').dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  await reactSettle();await settle();
  assert.equal(slides[0].getAttribute('aria-hidden'),'true');assert.equal(main.querySelector('video'),null);
  assert.equal(main.querySelector('.depth-open-video').getAttribute('href'),'#watch/11');
  api.unmount(main);window.meTubeDepth.unmount(main);
  assert.equal(main.querySelector('.depth-carousel'),null);assert.equal(main.querySelector('video'),null);assert.deepEqual(errors,[]);
  assert.ok(f.observers.every(observer=>observer.closed));
 }finally{api.unmount(main);window.meTubeDepth?.unmount(main);await f.close();}
});
