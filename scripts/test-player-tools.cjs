const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/main/webapp/static/js/player-tools.js'),'utf8');
class Node extends EventTarget{
 constructor(){super();this.hidden=true;this.checked=false;this.value='';this.open=false;this.attributes={};this.classes=new Set();this.classList={contains:x=>this.classes.has(x),toggle:(x,on)=>{on??=!this.classes.has(x);if(on)this.classes.add(x);else this.classes.delete(x);}};}
 setAttribute(key,value){this.attributes[key]=value;}
 closest(){return null;}
 focus(){this.focused=true;}
 showModal(){this.open=true;}
 close(){this.open=false;}
}
function fire(node,type,target,properties={}){const event=new Event(type,{cancelable:true});Object.defineProperty(event,'target',{value:target||node});Object.assign(event,properties);node.dispatchEvent(event);return event;}
function fixture({store=new Map(),userId=7,nextVideo={id:12},pip=false,inline=false,sharedDocument}={}){
 const document=sharedDocument||new Node(),root=new Node(),toolbar=new Node(),player=new Node();
 const rate=new Node(),autoplay=new Node(),panel=new Node(),countdown=new Node(),help=new Node(),theater=new Node(),pipButton=new Node();
 const map={'.player-toolbar':toolbar,'#playback-rate':rate,'#autoplay-next':autoplay,'#next-up':panel,'#next-up-countdown':countdown,'#player-help':help};
 const wrap=new Node(),inlineClose=new Node();
 if(inline){
  map['.player-wrap']=wrap;map['[data-player-action="close-inline-pip"]']=inlineClose;
  wrap.hasAttribute=key=>Object.hasOwn(wrap.attributes,key);wrap.removeAttribute=key=>delete wrap.attributes[key];
  wrap.showPopover=()=>{wrap.open=true;};wrap.hidePopover=()=>{wrap.open=false;};
  inlineClose.dataset={playerAction:'close-inline-pip'};inlineClose.closest=()=>inlineClose;
 }
 root.querySelector=s=>map[s];pipButton.dataset={playerAction:'pip'};toolbar.querySelector=s=>s.includes('"pip"')?pipButton:theater;
 document.body=new Node();document.hidden=false;document.querySelector=()=>help.open?help:null;
 player.currentTime=30;player.duration=100;player.paused=true;player.playCalls=0;player.muted=false;player.readyState=4;
 document.pictureInPictureEnabled=pip;document.pictureInPictureElement??=null;
 player.requestPictureInPicture=async()=>{document.pictureInPictureElement=player;player.dispatchEvent(new Event('enterpictureinpicture'));};
 document.exitPictureInPicture=async()=>{const owner=document.pictureInPictureElement;document.pictureInPictureElement=null;owner?.dispatchEvent(new Event('leavepictureinpicture'));};
 player.play=()=>{player.paused=false;player.playCalls++;player.dispatchEvent(new Event('play'));return Promise.resolve();};player.pause=()=>{player.paused=true;};
 let sequence=0;const timers=new Map(),timeouts=new Map(),nextCalls=[];
 const sandbox={window:{},document,localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},setInterval:fn=>{const id=++sequence;timers.set(id,fn);return id;},clearInterval:id=>timers.delete(id),setTimeout:(fn,ms)=>{const id=++sequence;timeouts.set(id,fn);return id;},clearTimeout:id=>timeouts.delete(id)};
 vm.runInNewContext(source,sandbox);
 const cleanup=sandbox.window.meTubePlayerTools.bind({player,root,userId,nextVideo,onNext:v=>nextCalls.push(v.id),notify:()=>{}});
 const key=(value,properties={},target=root)=>fire(document,'keydown',target,{key:value,...properties});
 const click=(target)=>fire(root,'click',target);
 pipButton.closest=()=>pipButton;
 const tick=n=>{for(let i=0;i<n;i++)for(const callback of [...timers.values()])callback();};
 const flushTimeouts=()=>{for(const [id,callback] of [...timeouts]){timeouts.delete(id);callback();}};
 return {document,root,toolbar,player,rate,autoplay,panel,countdown,help,theater,pipButton,wrap,inlineClose,timers,timeouts,nextCalls,store,cleanup,key,click,tick,flushTimeouts,window:sandbox.window};
}
test('seek shortcuts clamp to the real video duration and playback can be toggled',()=>{
 const f=fixture();f.key('j');assert.equal(f.player.currentTime,20);f.key('ArrowRight');assert.equal(f.player.currentTime,25);
 f.player.currentTime=2;f.key('j');assert.equal(f.player.currentTime,0);f.player.currentTime=98;f.key('l');assert.equal(f.player.currentTime,100);
 f.key('9');assert.equal(f.player.currentTime,90);assert(f.key('k').defaultPrevented);assert.equal(f.player.paused,false);f.key(' ');assert.equal(f.player.paused,true);
 f.key('m');assert.equal(f.player.muted,true);f.player.duration=Infinity;f.key('3');assert.equal(f.player.currentTime,90);f.cleanup();
});
test('typing, focused controls, open dialogs and modified keys never trigger video shortcuts',()=>{
 const f=fixture(),input=new Node();input.closest=()=>input;
 assert.equal(f.key('k',{},input).defaultPrevented,false);assert.equal(f.key('k',{ctrlKey:true}).defaultPrevented,false);
 f.help.open=true;assert.equal(f.key('k').defaultPrevented,false);f.help.open=false;
 const editable=new Node();editable.isContentEditable=true;assert.equal(f.key('k',{},editable).defaultPrevented,false);
 assert.equal(f.player.playCalls,0);f.cleanup();
});
test('rate preferences persist by account and invalid saved rates are ignored',()=>{
 const store=new Map([['metube-player:7:rate','1.5']]);const f=fixture({store});assert.equal(f.player.playbackRate,1.5);
 f.rate.value='2';fire(f.toolbar,'change',f.rate);assert.equal(store.get('metube-player:7:rate'),'2');f.cleanup();
 const other=fixture({store,userId:8});assert.equal(other.player.playbackRate,1);other.cleanup();
 store.set('metube-player:7:rate','999');const invalid=fixture({store});assert.equal(invalid.player.playbackRate,1);invalid.cleanup();
});
test('autoplay is opt-in and moves to a real next video once after the countdown',()=>{
 const f=fixture();f.player.dispatchEvent(new Event('ended'));assert.equal(f.timers.size,0);
 f.autoplay.checked=true;fire(f.toolbar,'change',f.autoplay);assert.equal(f.store.get('metube-player:7:autoplay'),'true');
 f.player.dispatchEvent(new Event('ended'));assert.equal(f.panel.hidden,false);f.tick(5);assert.deepEqual(f.nextCalls,[]);f.tick(1);
 assert.deepEqual(f.nextCalls,[12]);assert.equal(f.timers.size,0);f.tick(3);assert.deepEqual(f.nextCalls,[12]);f.cleanup();
});
test('replaying and leaving the page cancel pending autoplay and remove shortcuts',()=>{
 const f=fixture();f.autoplay.checked=true;f.player.dispatchEvent(new Event('ended'));f.player.play();f.tick(8);assert.deepEqual(f.nextCalls,[]);
 f.key('t');assert.equal(f.document.body.classList.contains('theater-mode'),true);f.player.dispatchEvent(new Event('ended'));f.cleanup();
 assert.equal(f.document.body.classList.contains('theater-mode'),false);assert.equal(f.timers.size,0);f.tick(8);assert.deepEqual(f.nextCalls,[]);
 const before=f.player.currentTime;f.key('j');assert.equal(f.player.currentTime,before);
});
test('an empty recommendation list cannot start autoplay or navigate to a fake next video',()=>{
 const f=fixture({nextVideo:null,store:new Map([['metube-player:7:autoplay','true']])});f.player.dispatchEvent(new Event('ended'));f.tick(8);
 assert.deepEqual(f.nextCalls,[]);assert.equal(f.key('N',{shiftKey:true}).defaultPrevented,false);f.cleanup();
});
test('gemini glow follows buffering, playing, pause and error states, then cleans up',()=>{
 const f=fixture();
 const video=new Node();video.paused=true;video.readyState=0;
 const container={dataset:{}};
 const stop=f.window.meTubePlayerTools.bindGeminiGlow(video,container);
 assert.equal(container.dataset.geminiGlow,'idle');
 video.paused=false;video.readyState=2;
 video.dispatchEvent(new Event('waiting'));assert.equal(container.dataset.geminiGlow,'loading');
 video.readyState=4;video.dispatchEvent(new Event('playing'));assert.equal(container.dataset.geminiGlow,'loading');
 f.flushTimeouts();assert.equal(container.dataset.geminiGlow,'playing');
 video.dispatchEvent(new Event('seeking'));assert.equal(container.dataset.geminiGlow,'loading');
 video.dispatchEvent(new Event('seeked'));f.flushTimeouts();assert.equal(container.dataset.geminiGlow,'playing');
 video.dispatchEvent(new Event('pause'));assert.equal(container.dataset.geminiGlow,'playing');
 f.flushTimeouts();assert.equal(container.dataset.geminiGlow,'idle');
 video.dispatchEvent(new Event('error'));assert.equal(container.dataset.geminiGlow,'error');
 stop();assert.equal(container.dataset.geminiGlow,undefined);
 video.dispatchEvent(new Event('seeking'));assert.equal(container.dataset.geminiGlow,undefined);
 assert.equal(f.timeouts.size,0);
});

test('volume and native rate changes persist by account, and repeated toggle keys are ignored',()=>{
 const store=new Map([['metube-player:7:volume','0.45'],['metube-player:7:muted','true']]);
 const f=fixture({store});
 assert.equal(f.player.volume,.45);assert.equal(f.player.muted,true);
 f.key('ArrowUp');assert.equal(f.player.volume,.5);assert.equal(f.player.muted,false);
 f.key('ArrowDown',{repeat:true});assert.equal(f.player.volume,.45);
 assert.equal(f.key('m',{repeat:true}).defaultPrevented,false);assert.equal(f.player.muted,false);
 f.player.volume=.25;f.player.muted=true;f.player.dispatchEvent(new Event('volumechange'));
 f.player.playbackRate=1.75;f.player.dispatchEvent(new Event('ratechange'));
 assert.equal(f.rate.value,'1.75');f.cleanup();
 const again=fixture({store});assert.equal(again.player.volume,.25);assert.equal(again.player.muted,true);assert.equal(again.player.playbackRate,1.75);
 again.cleanup();const other=fixture({store,userId:8});assert.equal(other.player.volume,1);assert.equal(other.player.muted,false);other.cleanup();
});
test('autoplay cancels on hidden document, seek and error, and repeated ended never restarts countdown',()=>{
 const f=fixture({store:new Map([['metube-player:7:autoplay','true']])});
 f.player.dispatchEvent(new Event('ended'));f.tick(2);f.player.dispatchEvent(new Event('ended'));
 assert.equal(f.countdown.textContent,'4');assert.equal(f.timers.size,1);
 f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.tick(9);assert.deepEqual(f.nextCalls,[]);assert.equal(f.panel.hidden,true);
 f.player.dispatchEvent(new Event('ended'));assert.equal(f.timers.size,0);
 f.document.hidden=false;f.player.dispatchEvent(new Event('ended'));f.player.dispatchEvent(new Event('seeking'));assert.equal(f.timers.size,0);
 f.player.dispatchEvent(new Event('ended'));f.player.dispatchEvent(new Event('error'));assert.equal(f.timers.size,0);f.cleanup();
});
test('picture-in-picture is capability gated and owned by the current player',async()=>{
 const unsupported=fixture();assert.equal(unsupported.pipButton.disabled,true);assert.equal(unsupported.key('p').defaultPrevented,false);unsupported.cleanup();
 const f=fixture({pip:true});assert.equal(f.pipButton.disabled,false);assert.equal(f.key('p').defaultPrevented,true);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.document.pictureInPictureElement,f.player);assert.equal(f.pipButton.attributes['aria-pressed'],'true');
 f.cleanup();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.document.pictureInPictureElement,null);
});
test('disposing while picture-in-picture is opening closes only that player when it resolves',async()=>{
 const f=fixture({pip:true});let resolveOpen;
 f.player.requestPictureInPicture=()=>new Promise(resolve=>{resolveOpen=()=>{f.document.pictureInPictureElement=f.player;resolve();};});
 f.key('p');f.cleanup();resolveOpen();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.document.pictureInPictureElement,null);
});
test('picture-in-picture keeps its button focusable and accepts P on that button',async()=>{
 const f=fixture({pip:true});f.pipButton.closest=()=>f.pipButton;
 let complete,requests=0;
 f.player.requestPictureInPicture=()=>new Promise(resolve=>{requests++;complete=()=>{f.document.pictureInPictureElement=f.player;resolve();};});
 assert.equal(f.key('k',{},f.pipButton).defaultPrevented,false);
 assert.equal(f.key('p',{},f.pipButton).defaultPrevented,true);
 assert.equal(f.pipButton.disabled,false);assert.equal(f.pipButton.attributes['aria-busy'],'true');
 f.key('p',{},f.pipButton);assert.equal(requests,1);
 complete();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.pipButton.attributes['aria-pressed'],'true');assert.equal(f.pipButton.attributes['aria-busy'],'false');
 assert.equal(f.key('p',{},f.pipButton).defaultPrevented,true);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.document.pictureInPictureElement,null);f.cleanup();
});
test('click opens an inline player when system picture-in-picture is unavailable',()=>{
 const f=fixture({inline:true});
 assert.equal(f.pipButton.disabled,false);f.click(f.pipButton);
 assert(f.wrap.classes.has('is-inline-pip'));assert.equal(f.wrap.open,true);
 assert.equal(f.inlineClose.hidden,false);assert.equal(f.pipButton.attributes['aria-pressed'],'true');
 f.click(f.inlineClose);
 assert.equal(f.wrap.open,false);assert.equal(f.inlineClose.hidden,true);
 assert.equal(f.pipButton.attributes['aria-pressed'],'false');assert.equal(f.pipButton.focused,true);f.cleanup();
});
test('a rejected system request falls back, and cleanup removes the inline player',async()=>{
 const f=fixture({pip:true,inline:true});
 f.player.requestPictureInPicture=async()=>{throw Error('native picture-in-picture rejected');};
 f.click(f.pipButton);await new Promise(resolve=>setImmediate(resolve));
 assert(f.wrap.classes.has('is-inline-pip'));assert.equal(f.player.currentTime,30);
 f.cleanup();assert.equal(f.wrap.open,false);assert.equal(f.wrap.hasAttribute('popover'),false);
 assert.equal(f.wrap.classes.has('is-inline-pip'),false);
});
test('P on the focused inline close button restores focus to the player toolbar',()=>{
 const f=fixture({inline:true});
 f.click(f.pipButton);f.inlineClose.focus();
 assert.equal(f.key('p',{},f.inlineClose).defaultPrevented,true);
 assert.equal(f.wrap.open,false);
 assert.equal(f.inlineClose.hidden,true);
 assert.equal(f.pipButton.focused,true);
 f.cleanup();
});

for(const pip of [true,false]){
 test(`switching video clears the old ${pip?'native':'inline'} PiP and binds shortcuts to the replacement`,async()=>{
  const old=fixture({pip,inline:true});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  old.click(old.pipButton);
  await tick();
  assert.equal(old.pipButton.attributes['aria-pressed'],'true');
  if(pip)assert.equal(old.document.pictureInPictureElement,old.player);
  else assert.equal(old.wrap.open,true);
  old.cleanup();
  const next=fixture({pip,inline:true,sharedDocument:old.document});
  assert.equal(next.document.pictureInPictureElement,null);
  assert.equal(old.wrap.open,false);
  assert.equal(old.wrap.hasAttribute('popover'),false);
  assert.equal(next.pipButton.attributes['aria-pressed'],'false');
  assert.equal(next.key('p',{},next.pipButton).defaultPrevented,true);
  await tick();
  assert.equal(next.pipButton.attributes['aria-pressed'],'true');
  if(pip)assert.equal(next.document.pictureInPictureElement,next.player);
  else assert.equal(next.wrap.open,true);
  old.cleanup();
  assert.equal(next.pipButton.attributes['aria-pressed'],'true');
  assert.equal(old.wrap.open,false);
  next.cleanup();
  await tick();
  assert.equal(next.document.pictureInPictureElement,null);
  assert.equal(next.wrap.open,false);
 });
}
