// Offline tests against fixtures only. No real browser or network requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const sources=Object.fromEntries(await Promise.all(['category-gallery','hero-pixels','player-ambient'].map(async name=>[name,await readFile(new URL(`../../src/main/webapp/static/js/${name}.js`,import.meta.url),'utf8')])));
function fixture(){
 const window=new Window({url:'https://fixture.invalid/yingku/',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableImageFileLoading:false}});
 const motion=new window.EventTarget();motion.matches=false;window.matchMedia=()=>motion;
 const timers=new Map();let sequence=0;
 window.setTimeout=fn=>{const id=++sequence;timers.set(id,fn);return id;};window.clearTimeout=id=>timers.delete(id);
 Object.defineProperty(window.document,'hidden',{value:false,writable:true,configurable:true});
 return {window,document:window.document,motion,timers};
}

test('category gallery preserves real counts, escaping, native links and keyboard navigation',async()=>{
 const f=fixture(),{window,document}=f;
 try{
  window.eval(sources['category-gallery']);
  const api=window.meTubeCategories;
  document.body.innerHTML=api.render([
   {id:3,name:'动漫 <经典>',description:'温柔 & 安静',videoCount:2,image:'/real-cover.jpg',alt:'真实封面'},
   {id:4,name:'音乐',videoCount:0,image:'/art.jpg',alt:'插画',illustration:true}
  ],{compact:true});
  const gallery=document.querySelector('.category-gallery'),links=[...gallery.querySelectorAll('a')];
  assert.equal(api.render([]),'');assert.equal(links.length,2);
  assert.equal(links[0].getAttribute('href'),'#library?categoryId=3');
  assert.equal(links[0].querySelector('strong').textContent,'动漫 <经典>');
  assert.match(links[0].textContent,/2 个视频/);assert.match(links[1].textContent,/0 个视频 · 主题插画/);
  assert.equal(document.querySelector('经典'),null);
  api.mount(document.body);api.mount(document.body);
  links[0].focus();
  const right=new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});links[0].dispatchEvent(right);
  assert.equal(document.activeElement,links[1]);assert.ok(right.defaultPrevented);assert.ok(links[1].classList.contains('is-active'));
  api.unmount(document.body);
  const left=new window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true});links[1].dispatchEvent(left);
  assert.equal(left.defaultPrevented,false);
  assert.equal(links[1].getAttribute('href'),'#library?categoryId=4');
 }finally{await window.happyDOM.close();}
});

test('pixel transitions commit synchronously, never stack overlays or intercept actions, and cancel cleanly',async()=>{
 const f=fixture(),{window,document,motion,timers}=f;
 try{
  window.eval(sources['hero-pixels']);document.body.innerHTML='<div id="hero"></div>';
  const content=document.getElementById('hero'),api=window.meTubeHeroPixels;
  let commits=0,clicks=0;
  const commit=()=>{commits++;content.innerHTML=`<button>${commits}</button>`;content.querySelector('button').onclick=()=>clicks++;};
  api.swap(content,commit);assert.equal(commits,1);assert.equal(content.querySelectorAll('.hero-pixel-layer i').length,96);
  content.querySelector('button').click();assert.equal(clicks,1);
  api.swap(content,commit);assert.equal(commits,2);assert.equal(content.querySelectorAll('.hero-pixel-layer').length,1);assert.equal(timers.size,1);
  api.cancel(content);assert.equal(content.querySelector('.hero-pixel-layer'),null);assert.equal(timers.size,0);
  motion.matches=true;api.swap(content,commit);assert.equal(commits,3);assert.equal(content.querySelector('.hero-pixel-layer'),null);
  motion.matches=false;api.swap(content,commit);document.hidden=true;document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(timers.size,0);assert.equal(content.querySelector('.hero-pixel-layer'),null);
 }finally{await window.happyDOM.close();}
});

function ambientFixture(){
 const f=fixture(),{window,document}=f,images=[],observers=[],draws=[];
 let pixels=new Uint8ClampedArray([220,40,60,255,220,40,60,255,30,80,200,255,30,80,200,255]),fail=false;
 window.HTMLCanvasElement.prototype.getContext=()=>({drawImage:source=>draws.push(source),getImageData:()=>{if(fail)throw new window.DOMException('Tainted','SecurityError');return {data:pixels};}});
 window.Image=class{constructor(){images.push(this);}removeAttribute(){}};
 window.IntersectionObserver=class{constructor(callback){this.callback=callback;observers.push(this);}observe(){}disconnect(){this.closed=true;}};
 document.body.innerHTML='<div class="player-wrap" data-gemini-glow="playing"><video></video></div>';
 const video=document.querySelector('video'),container=video.parentElement;
 for(const [name,value] of Object.entries({paused:true,ended:false,readyState:2,currentTime:18}))Object.defineProperty(video,name,{value,writable:true,configurable:true});
 window.eval(sources['player-ambient']);
 return {...f,video,container,images,observers,draws,setPixels:value=>{pixels=value;},setFailure:()=>{fail=true;}};
}

test('ambient colors come from real pixels; pause, visibility, reduced motion and route disposal stop sampling',async()=>{
 const f=ambientFixture(),{window,document,video,container,motion,timers}=f;
 try{
  const cleanup=window.meTubeAmbient.bind(video,container,{poster:'/cover.jpg'});
  f.images[0].onload();
  assert.equal(container.dataset.ambientColor,'on');assert.equal(container.style.getPropertyValue('--ambient-a'),'rgb(220, 40, 60)');
  assert.equal(container.style.getPropertyValue('--ambient-b'),'rgb(30, 80, 200)');assert.equal(timers.size,0);
  f.observers[0].callback([{isIntersecting:true}]);video.paused=false;video.dispatchEvent(new window.Event('playing'));
  assert.equal(timers.size,1);assert.equal(f.draws.at(-1),video);
  video.paused=true;video.dispatchEvent(new window.Event('pause'));assert.equal(timers.size,0);
  video.paused=false;video.dispatchEvent(new window.Event('playing'));document.hidden=true;document.dispatchEvent(new window.Event('visibilitychange'));assert.equal(timers.size,0);
  document.hidden=false;document.dispatchEvent(new window.Event('visibilitychange'));assert.equal(timers.size,1);
  motion.matches=true;motion.dispatchEvent(new window.Event('change'));assert.equal(timers.size,0);
  const color=container.style.getPropertyValue('--ambient-a');
  f.setPixels(new Uint8ClampedArray([0,0,0,255,255,255,255,255]));f.images[0].onload();assert.equal(container.style.getPropertyValue('--ambient-a'),color);
  cleanup();cleanup();assert.equal(container.style.getPropertyValue('--ambient-a'),'');assert.equal(container.dataset.ambientColor,undefined);
  assert.equal(container.dataset.geminiGlow,'playing');assert.equal(video.currentTime,18);assert.ok(f.observers[0].closed);
  motion.matches=false;video.dispatchEvent(new window.Event('playing'));assert.equal(timers.size,0);
 }finally{await window.happyDOM.close();}
});

test('tainted canvas falls back to the existing glow without changing playback',async()=>{
 const f=ambientFixture(),{window,video,container,timers}=f;
 try{
  f.setFailure();const cleanup=window.meTubeAmbient.bind(video,container,{poster:'https://external.invalid/cover.jpg'});
  assert.equal(f.images.length,0);
  f.observers[0].callback([{isIntersecting:true}]);video.paused=false;video.dispatchEvent(new window.Event('playing'));
  assert.equal(container.dataset.ambientColor,undefined);assert.equal(container.dataset.geminiGlow,'playing');assert.equal(timers.size,0);
  cleanup();assert.equal(video.currentTime,18);
 }finally{await window.happyDOM.close();}
});


test('ambient readback is bounded under playback event bursts and ignores late posters',async()=>{
 const f=ambientFixture(),{window,video,container,timers}=f;
 try{
  const cleanup=window.meTubeAmbient.bind(video,container,{poster:'/cover.jpg'});
  f.observers[0].callback([{isIntersecting:true}]);video.paused=false;video.dispatchEvent(new window.Event('playing'));
  assert.equal(f.draws.length,1);
  for(let i=0;i<50;i++)video.dispatchEvent(new window.Event('loadeddata'));
  assert.equal(f.draws.length,1);assert.equal(timers.size,1);
  const color=container.style.getPropertyValue('--ambient-a');
  f.setPixels(new Uint8ClampedArray([40,220,30,255]));f.images[0].onload();
  assert.equal(container.style.getPropertyValue('--ambient-a'),color);
  const tick=()=>{const [id,fn]=timers.entries().next().value;timers.delete(id);fn();};
  tick();assert.equal(f.draws.length,1,'unchanged video timestamp does not reread pixels');
  video.currentTime=19;tick();assert.equal(f.draws.length,2);
  video.dispatchEvent(new window.Event('waiting'));assert.equal(timers.size,0);
  video.dispatchEvent(new window.Event('playing'));assert.equal(timers.size,1);assert.equal(f.draws.length,2);
  video.dispatchEvent(new window.Event('seeking'));assert.equal(timers.size,0);
  video.currentTime=3;video.dispatchEvent(new window.Event('seeked'));assert.equal(f.draws.length,3);
  cleanup();assert.equal(timers.size,0);
 }finally{await window.happyDOM.close();}
});

test('ambient focus loss cancels readback over repeated player mounts',async()=>{
 const f=ambientFixture(),{window,video,container,timers}=f;
 try{
  video.paused=false;
  for(let i=0;i<20;i++){
   const stop=window.meTubeAmbient.bind(video,container);
   f.observers.at(-1).callback([{isIntersecting:true}]);assert.equal(timers.size,1);
   window.dispatchEvent(new window.Event('blur'));assert.equal(timers.size,0);
   video.currentTime+=1;video.dispatchEvent(new window.Event('playing'));assert.equal(timers.size,0);
   window.dispatchEvent(new window.Event('focus'));assert.equal(timers.size,1);
   stop();assert.equal(timers.size,0);assert(f.observers.at(-1).closed);
  }
 }finally{await window.happyDOM.close();}
});
