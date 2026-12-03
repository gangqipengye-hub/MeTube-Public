const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/main/webapp/static/js/cloud-music.js'),'utf8');
class Node extends EventTarget{
 constructor(){super();this.dataset={};this.attributes={};this.style={values:new Map(),setProperty:(k,v)=>this.style.values.set(k,v)};this.classList={toggle(){},add(){},remove(){}};this.paused=true;this.currentTime=0;this.volume=1;this.src='';this.reads=0;this.textContent='';this.value='';}
 setAttribute(k,v){this.attributes[k]=v;}
 removeAttribute(k){delete this.attributes[k];if(k==='src')this.src='';}
 querySelector(){return null;}
 querySelectorAll(){return [];}
 closest(){return null;}
 getBoundingClientRect(){this.reads++;return {left:10,top:20,width:200,height:100};}
 play(){this.paused=false;this.dispatchEvent(new Event('play'));return Promise.resolve();}
 pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
 load(){}
}
function fixture(store=new Map(),withUpload=false,withGL=false){
 const document=new Node(),audio=new Node(),motion=new Node(),requests=[],frames=new Map();let next=0;
 motion.matches=false;document.body={append(){}};document.createElement=()=>audio;
 const window=new EventTarget(),uploads=[],uploadNodes=new Map();
 let lost=false,draws=0,programs=0,releases=0,deleted=0,observers=0;
 const canvas=new Node();canvas.clientWidth=400;canvas.clientHeight=200;
 const gl=new Proxy({}, {get(_,key){if(key==='isContextLost')return ()=>lost;if(key==='drawArrays')return ()=>{assert.equal(lost,false);draws++;};if(key==='createProgram')return ()=>({id:++programs});if(key==='getProgramParameter')return (_,p)=>p==='ACTIVE_UNIFORMS'?0:true;if(key==='getShaderParameter')return ()=>true;if(key==='getExtension')return ()=>({loseContext:()=>{releases++;}});if(key==='deleteProgram')return ()=>{deleted++;};if(/^create/.test(key))return ()=>({});if(/^[A-Z0-9_]+$/.test(key))return key;return ()=>{};}});
 canvas.getContext=()=>gl;audio.getContext=()=>null;
 const observe=class{constructor(){observers++;}observe(){}disconnect(){observers--;}};
 if(withUpload){
  const get=selector=>{if(!uploadNodes.has(selector))uploadNodes.set(selector,new Node());return uploadNodes.get(selector);};
  document.querySelector=get;
  const dialog=get('#music-upload-dialog'),form=get('#music-upload-form'),file=get('#music-file');
  dialog.querySelector=get;dialog.open=false;dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new Event('close'));};
  form.elements={title:{value:'Fixture'},artist:{value:''}};form.reset=()=>{};file.files=[{name:'tone.wav',size:12}];get('#music-title').focus=()=>{};
 }
 const sandbox={window,document,location:{pathname:'/static/index.html'},matchMedia:()=>motion,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},AbortController,fetch:(url,options)=>new Promise(resolve=>requests.push({url,options,resolve})),requestAnimationFrame:fn=>{const id=++next;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),clearTimeout(){},setTimeout(){return 1;},performance:{now:()=>0}};
 if(withGL){sandbox.ResizeObserver=observe;sandbox.IntersectionObserver=observe;}
 if(withUpload){sandbox.FormData=class{append(){}};sandbox.XMLHttpRequest=class{constructor(){this.upload={};uploads.push(this);}open(){}setRequestHeader(k,v){this.token=v;}send(){}abort(){this.aborted=true;this.onabort?.();this.onloadend?.();}};}
 vm.runInNewContext(source,sandbox);
 const main=()=>{const root=new Node(),nodes=new Map();root.querySelector=selector=>{if(selector==='[data-cloud-canvas]')return withGL?canvas:null;if(!nodes.has(selector))nodes.set(selector,new Node());return nodes.get(selector);};return root;};
 const flush=()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn(100);}};
 const respond=(request,data)=>request.resolve({ok:true,json:async()=>data});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 const move=(hero,x,y)=>{const e=new Event('pointermove');Object.assign(e,{clientX:x,clientY:y});hero.dispatchEvent(e);};
 return {window,document,audio,motion,requests,frames,main,flush,respond,settle,move,uploads,uploadNodes,canvas,glState:()=>({draws,programs,releases,deleted,observers}),setLost:value=>{lost=value;}};
}
test('fresh music player uses 80 percent volume, explicit zero remains valid',()=>{
 assert.equal(fixture().audio.volume,.8);
 assert.equal(fixture(new Map([['metube-cloud-volume','0']])).audio.volume,0);
});
test('one layout read per frame, latest pointer wins, hidden and unmounted work is cancelled',()=>{
 const f=fixture(),main=f.main();f.window.meTubeCloud.mount(main,{csrf:'a',user:{id:1}});
 const hero=main.querySelector('[data-cloud-hero]');
 for(let i=0;i<100;i++)f.move(hero,110+i,70);
 assert.equal(hero.reads,0);assert.equal(f.frames.size,1);f.flush();
 assert.equal(hero.reads,1);assert.equal(hero.style.values.get('--cloud-px'),'12.9px');
 f.move(hero,110,70);f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.frames.size,0);
 f.move(hero,120,70);f.flush();assert.equal(hero.reads,1);f.document.hidden=false;
 f.move(hero,120,70);f.window.meTubeCloud.unmount();f.flush();assert.equal(hero.reads,1);assert.equal(f.frames.size,0);
});
test('unmount aborts old library requests; late responses cannot populate the next account',async()=>{
 const f=fixture(),first=f.main(),second=f.main();
 f.window.meTubeCloud.mount(first,{csrf:'a',user:{id:1}});
 f.window.meTubeCloud.unmount();
 assert.equal(f.requests[0].options.signal.aborted,true);
 f.window.meTubeCloud.mount(second,{csrf:'b',user:{id:2}});
 f.respond(f.requests[1],[{id:2,title:'new-account-track',fileSize:1}]);await f.settle();
 const list=second.querySelector('[data-cloud-tracks]');assert.match(list.innerHTML,/new-account-track/);
 f.respond(f.requests[0],[{id:1,title:'old-account-track',fileSize:1}]);await f.settle();
 assert.match(list.innerHTML,/new-account-track/);assert.doesNotMatch(list.innerHTML,/old-account-track/);
 f.window.meTubeCloud.unmount();
});

test('music pointer effects suspend on blur and survive repeated route lifecycles',()=>{
 const f=fixture();
 for(let i=0;i<20;i++){
  const main=f.main();f.window.meTubeCloud.mount(main,{csrf:'a',user:{id:1}});
  const hero=main.querySelector('[data-cloud-hero]');
  f.move(hero,120,70);assert.equal(f.frames.size,1);
  f.window.dispatchEvent(new Event('blur'));assert.equal(f.frames.size,0);
  f.move(hero,130,70);f.flush();assert.equal(hero.reads,0);
  f.window.dispatchEvent(new Event('focus'));f.move(hero,140,70);f.flush();assert.equal(hero.reads,1);
  f.window.meTubeCloud.unmount();f.move(hero,140,70);assert.equal(f.frames.size,0);
 }
});

test('music upload prevents dismissal while saving and stale callbacks cannot affect a new mount',()=>{
 const f=fixture(new Map(),true),api=f.window.meTubeCloud,get=k=>f.uploadNodes.get(k);
 api.mount(f.main(),{csrf:'old',user:{id:1}});api.openUpload('old');
 const dialog=get('#music-upload-dialog'),form=get('#music-upload-form'),submit=get('#music-upload-submit');
 form.dispatchEvent(new Event('submit',{cancelable:true}));assert.equal(f.uploads.length,1);
 const first=f.uploads[0];assert.equal(first.token,'old');assert.equal(submit.disabled,true);
 assert.equal(get('[data-close="music-upload-dialog"]').disabled,true);
 const esc=new Event('cancel',{cancelable:true});dialog.dispatchEvent(esc);assert.equal(esc.defaultPrevented,true);
 api.unmount();assert.equal(first.aborted,true);assert.equal(submit.disabled,false);
 api.mount(f.main(),{csrf:'new',user:{id:2}});api.openUpload('new');form.dispatchEvent(new Event('submit',{cancelable:true}));
 assert.equal(f.uploads.length,2);assert.equal(f.uploads[1].token,'new');
 first.status=200;first.onload();first.onloadend();
 assert.equal(dialog.open,true);assert.equal(submit.disabled,true);
 f.uploads[1].ontimeout();f.uploads[1].onloadend();
 assert.equal(submit.disabled,false);assert.match(get('#music-upload-error').textContent,/保存结果不确定/);
 api.unmount();
});

test('WebGL loss stops drawing; restore rebuilds once, reduced motion stays idle, unmount releases current resources',()=>{
 const f=fixture(new Map(),false,true),api=f.window.meTubeCloud;
 api.mount(f.main(),{csrf:'a',user:{id:1}});
 assert.equal(f.canvas.dataset.contextState,'ready');assert.equal(f.glState().programs,1);
 f.flush();const before=f.glState().draws;
 f.setLost(true);const lost=new Event('webglcontextlost',{cancelable:true});f.canvas.dispatchEvent(lost);
 assert.equal(lost.defaultPrevented,true);assert.equal(f.canvas.dataset.contextState,'lost');assert.equal(f.frames.size,0);
 f.flush();assert.equal(f.glState().draws,before);
 f.motion.matches=true;f.setLost(false);f.canvas.dispatchEvent(new Event('webglcontextrestored'));
 assert.equal(f.canvas.dataset.contextState,'ready');assert.equal(f.glState().programs,2);assert.equal(f.glState().observers,2);
 f.canvas.dispatchEvent(new Event('webglcontextrestored'));assert.equal(f.glState().programs,2);
 f.flush();assert.equal(f.frames.size,0);assert(f.glState().draws>before);
 api.unmount();assert.equal(f.glState().observers,0);assert.equal(f.glState().deleted,1);assert.equal(f.glState().releases,1);
 f.canvas.dispatchEvent(new Event('webglcontextrestored'));assert.equal(f.glState().programs,2);assert.equal(f.frames.size,0);
});
