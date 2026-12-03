import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const files=['playlist-drag','playlist-folders','music'];
const source=Object.fromEntries(await Promise.all(files.map(async name=>[name,await readFile(new URL(`../../src/main/webapp/static/js/${name}.js`,import.meta.url),'utf8')])));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const window=new Window({url:'https://fixture.invalid/yingku/',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableImageFileLoading:false}});
 const timers=new Map(),frames=new Map();let sequence=0;
 window.setTimeout=(fn,delay)=>{const id=++sequence;timers.set(id,{fn,delay});return id;};window.clearTimeout=id=>timers.delete(id);
 window.requestAnimationFrame=fn=>{const id=++sequence;frames.set(id,fn);return id;};window.cancelAnimationFrame=id=>frames.delete(id);
 const run=async delay=>{for(const [id,timer]of [...timers])if(timer.delay===delay){timers.delete(id);void timer.fn();}await settle();};
 return {window,document:window.document,timers,frames,run};
}
function dragFixture(save){
 const f=fixture(),{window,document}=f;
 document.body.innerHTML=`<section><p class="playlist-sort-status" role="status"></p><div class="playlist-rows">${[1,2,3].map((id,i)=>`<article class="playlist-row" data-video-id="${id}"><button class="playlist-drag-handle"><span class="playlist-index">0${id}</span></button><a class="playlist-row-cover" href="#watch/${id}?playlist=4"><img src="/cover/${id}.jpg"></a><div><h3>Video ${id}</h3></div><button data-action="playlist-move" data-dir="-1" ${i===0?'disabled':''}>Up</button><button data-action="playlist-move" data-dir="1" ${i===2?'disabled':''}>Down</button></article>`).join('')}</div></section>`;
 const list=document.querySelector('.playlist-rows'),rows=[...list.children],notices=[];
 for(const [i,row]of rows.entries()){
  row.getBoundingClientRect=()=>({top:i*100,height:100});
  const handle=row.querySelector('.playlist-drag-handle');handle.setPointerCapture=()=>{};
  handle.releasePointerCapture=id=>handle.dispatchEvent(new window.PointerEvent('lostpointercapture',{bubbles:true,pointerId:id}));
 }
 window.eval(source['playlist-drag']);
 const cleanup=window.meTubePlaylistDrag.bind(list,{save,notify:(...args)=>notices.push(args)});
 const fire=(type,target,y)=>target.dispatchEvent(new window.PointerEvent(type,{pointerId:1,pointerType:'mouse',isPrimary:true,button:0,bubbles:true,cancelable:true,clientX:24,clientY:y}));
 const order=()=>[...list.children].map(row=>Number(row.dataset.videoId));
 const handle=rows[0].querySelector('.playlist-drag-handle');
 const start=()=>{fire('pointerdown',handle,50);fire('pointermove',handle,260);};
 return {...f,list,rows,handle,cleanup,fire,start,order,notices};
}

test('drag saves a complete permutation before changing the DOM and keeps native controls valid',async()=>{
 let resolve,saved;
 const f=dragFixture(ids=>{saved=ids;return new Promise(done=>{resolve=done;});});
 try{
  f.start();assert.ok(f.rows[2].classList.contains('drop-after'));
  f.fire('pointerup',f.handle,260);
  assert.deepEqual([...saved],[2,3,1]);assert.deepEqual(f.order(),[1,2,3]);assert.equal(f.list.getAttribute('aria-busy'),'true');
  resolve();await settle();assert.deepEqual(f.order(),[2,3,1]);assert.equal(f.list.hasAttribute('aria-busy'),false);
  assert.equal(f.list.firstElementChild.querySelector('[data-dir="-1"]').disabled,true);
  assert.equal(f.list.lastElementChild.querySelector('[data-dir="1"]').disabled,true);
  assert.equal(f.document.activeElement,f.handle);assert.equal(f.frames.size,0);
  const link=f.rows[1].querySelector('a'),click=new f.window.MouseEvent('click',{bubbles:true,cancelable:true});
  link.dispatchEvent(click);assert.equal(click.defaultPrevented,false);
 }finally{f.cleanup();await f.window.happyDOM.close();}
});

test('failed saves and cancelled gestures preserve the original order; an existing save lock prevents racing',async()=>{
 let calls=0;
 const f=dragFixture(async()=>{calls++;throw new Error('Save unavailable');});
 try{
  f.start();f.handle.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(f.document.querySelector('.playlist-drag-ghost'),null);assert.equal(calls,0);assert.equal(f.frames.size,0);
  f.list.setAttribute('aria-busy','true');f.start();f.fire('pointerup',f.handle,260);assert.equal(calls,0);f.list.removeAttribute('aria-busy');
  f.start();f.fire('pointerup',f.handle,260);await settle();
  assert.deepEqual(f.order(),[1,2,3]);assert.equal(f.list.hasAttribute('aria-busy'),false);assert.equal(calls,1);assert.equal(f.notices.at(-1)[1],true);
 }finally{f.cleanup();await f.window.happyDOM.close();}
});

test('leaving during a pending reorder removes ghost/capture/locks and cannot mutate the abandoned view',async()=>{
 let resolve;
 const f=dragFixture(()=>new Promise(done=>{resolve=done;}));
 try{
  f.start();f.fire('pointerup',f.handle,260);f.cleanup();assert.equal(f.list.hasAttribute('aria-busy'),false);
  resolve();await settle();assert.deepEqual(f.order(),[1,2,3]);assert.equal(f.notices.length,0);assert.equal(f.document.querySelector('.playlist-drag-ghost'),null);
 }finally{await f.window.happyDOM.close();}
});

test('folder preview uses returned real images, retains links, and cancels optional pending loads',async()=>{
 const f=fixture(),{window,document}=f;let calls=0,requestSignal,pending;
 document.body.innerHTML='<a class="playlist-folder" href="#playlist/4" data-playlist-folder="4" data-preview-count="3"><span class="folder-sheet"><img src="/first.jpg"></span><span class="folder-sheet"></span><span class="folder-sheet"></span><strong>Weekend</strong></a>';
 window.eval(source['playlist-folders']);const card=document.querySelector('a');
 try{
  window.meTubeFolders.mount(document.body,{load:async(id,signal)=>{calls++;assert.equal(id,4);requestSignal=signal;return [{src:'/real/1.jpg'},{src:'/real/2.jpg'},{src:'/real/3.jpg'}];}});
  card.dispatchEvent(new window.PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));await f.run(150);
  assert.equal(calls,1);assert.equal(card.getAttribute('href'),'#playlist/4');assert.equal(card.querySelectorAll('img').length,3);assert.ok(card.querySelectorAll('img')[2].src.endsWith('/real/3.jpg'));assert.equal(f.timers.size,0);
  window.meTubeFolders.unmount(document.body);
  window.meTubeFolders.mount(document.body,{load:(id,signal)=>{requestSignal=signal;return new Promise(done=>{pending=done;});}});
  card.dispatchEvent(new window.PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));await f.run(150);
  window.meTubeFolders.unmount(document.body);assert.equal(requestSignal.aborted,true);assert.equal(f.timers.size,0);
  pending([{src:'/stale.jpg'}]);await settle();assert.ok(!card.querySelector('img').src.endsWith('/stale.jpg'));
 }finally{window.meTubeFolders.unmount(document.body);await window.happyDOM.close();}
});

test('muted hover previews do not interrupt BGM; real playback still pauses and resumes it',async()=>{
 const f=fixture(),{window,document}=f;
 document.body.innerHTML='<button id="theme-toggle"></button>';
 Object.defineProperty(document,'currentScript',{value:{src:'https://fixture.invalid/yingku/static/js/music.js'},configurable:true});
 const playCounts=new Map(),pauseCounts=new Map();
 window.HTMLMediaElement.prototype.play=function(){playCounts.set(this,(playCounts.get(this)||0)+1);Object.defineProperty(this,'paused',{value:false,writable:true,configurable:true});this.dispatchEvent(new window.Event('play'));return Promise.resolve();};
 window.HTMLMediaElement.prototype.pause=function(){pauseCounts.set(this,(pauseCounts.get(this)||0)+1);Object.defineProperty(this,'paused',{value:true,writable:true,configurable:true});this.dispatchEvent(new window.Event('pause'));};
 try{
  window.eval(source.music);window.meTubeMusic.enter();await f.run(1000);
  const audio=document.getElementById('site-bgm'),preview=document.createElement('video');preview.dataset.hoverPreview='';preview.muted=true;document.body.append(preview);
  const before=pauseCounts.get(audio)||0;await preview.play();assert.equal(pauseCounts.get(audio)||0,before);assert.equal(audio.paused,false);
  preview.pause();await settle();assert.equal(playCounts.get(audio),1);
  const real=document.createElement('video');document.body.append(real);await real.play();assert.equal(audio.paused,true);
  real.pause();await settle();assert.equal(audio.paused,false);assert.equal(playCounts.get(audio),2);
 }finally{window.meTubeMusic?.leave();await window.happyDOM.close();}
});
