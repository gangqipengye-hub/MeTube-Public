/* Execute the actual page IIFE with deterministic DOM/media doubles. No real audio/network. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import audius from '../../src/main/webapp/static/js/audius.js';
const html=fs.readFileSync(new URL('../../src/main/webapp/static/online-music.html',import.meta.url),'utf8');
const script=fs.readFileSync(new URL('../../src/main/webapp/static/js/online-music.js',import.meta.url),'utf8');
const later=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const track=(id,extra={})=>({provider:'Audius',trackId:id,title:'Track '+id,artist:'Artist '+id,duration:180,sourceUrl:'https://audius.co/fixture/'+id,artwork:'',reason:'',...extra});
const page=(ids,offset=0,more=false)=>({tracks:ids.map(id=>typeof id==='string'?track(id):id),nextOffset:offset+ids.length,more});
const resolved=id=>({track:track(id),url:'https://content.example.net/'+id+'.mp3'});
class Element extends EventTarget{
 constructor(tag='div'){super();this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attrs=new Map();this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.classList={toggle(){}};}
 get isConnected(){return this.pageRoot || this.parent?.isConnected || false;}
 get textContent(){return this.text;}
 set textContent(value){this.replaceChildren();this.text=value;}
 setAttribute(k,v){this.attrs.set(k,String(v));}getAttribute(k){return this.attrs.get(k)??null;}removeAttribute(k){this.attrs.delete(k);if(k==='src')this.src='';if(k==='href')this.href='';}
 append(...items){for(const el of items){el.parent=this;this.children.push(el);}}replaceChildren(...items){for(const el of this.children)el.parent=null;this.children=[];this.append(...items);}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}}
 querySelector(q){
  const data = /^\[data-([a-z]+)\]$/.exec(q);
  for(const el of this.children){
   if(data ? Object.hasOwn(el.dataset,data[1]) : el.tagName===q.toUpperCase())return el;
   const nested=el.querySelector(q);
   if(nested)return nested;
  }
  return null;
 }
 fire(name,extra={}){const e=new Event(name,{cancelable:true});Object.assign(e,extra);this.dispatchEvent(e);}
 click(){if(!this.disabled)this.fire('click');}focus(){this.focused=true;}
}
class Audio extends Element{
 HAVE_FUTURE_DATA = 3;
 constructor(){super('audio');this.paused=true;this.ended=false;this.duration=NaN;this.currentTime=0;this.readyState=0;this.playCalls=0;this.pauseCalls=0;this.src='';}
 play(){this.playCalls++;if(this.playError)return Promise.reject(this.playError);this.paused=false;return this.playDeferred?.promise||Promise.resolve();}
 pause(){this.pauseCalls++;this.paused=true;}
 load(){this.loaded=true;}
 metadata(duration=180){this.duration=duration;this.readyState=4;this.fire('loadedmetadata');}
 playing(){this.paused=false;this.fire('playing');}
 finish(){this.currentTime=this.duration;this.ended=true;this.paused=true;this.fire('ended');}
}
async function setup(overrides={}){
 const ids=new Map([...html.matchAll(/\bid="om-([^\"]+)"/g)].map(m=>[m[1],new Element()]));
 for(const [id,el] of ids){const tag=html.match(new RegExp('<[^>]*id="om-'+id+'"[^>]*>'))?.[0]||'';el.pageRoot=true;el.hidden=/\bhidden\b/.test(tag);el.disabled=/\bdisabled\b/.test(tag);}
 const get=id=>{assert.ok(ids.has(id),'unknown element '+id);return ids.get(id);};
 const audios=[],timers=new Map();let timer=0,sessionCalls=0;const win=new EventTarget();
 const client={search:async()=>page(['A','B','C']),resolve:async id=>resolved(id),...overrides.client};
 win.meTubeAudius={...audius,createClient:()=>client};
 const doc={body:new Element('body'),getElementById:id=>get(id.replace(/^om-/,'')),createElement:tag=>{if(tag==='audio'){const audio=new Audio();audios.push(audio);return audio;}return new Element(tag);}};
 vm.runInNewContext(script,{window:win,document:doc,localStorage:{getItem:()=>null},AbortController,AbortSignal,fetch:async(...args)=>{sessionCalls++;return overrides.session?overrides.session(...args):{ok:true,json:async()=>({user:{id:1}})};},setTimeout:fn=>{timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id)});
 await later();
 const h={get,audios,win,timers,sessionCalls:()=>sessionCalls,fireWindow:(name,extra={})=>{const e=new Event(name);Object.assign(e,extra);win.dispatchEvent(e);},enable:()=>get('enable').click(),search:async q=>{get('query').value=q;get('search').fire('submit');await later();},row:id=>get('results').children.find(x=>x.dataset.id===id),select:async id=>{h.row(id).querySelector('button').click();await later();},expire:()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}}};
 return h;
}
test('page is opt-in, ignores empty search, paginates, retries errors, and ignores stale response',async()=>{
 const old=deferred();const calls=[];let failMore=true;
 const h=await setup({client:{search:async(q,o)=>{calls.push([q,o]);if(q==='old')return old.promise;if(q==='new'&&o===2&&failMore){failMore=false;throw Error('429 fixture');}return q==='new'?(o===0?page(['A','B'],0,true):page(['B','C'],2,false)):page([]);}}});
 assert.equal(h.get('workspace').hidden,true);await h.search('ignored');assert.equal(calls.length,0);
 h.enable();await h.search('  ');assert.equal(calls.length,0);await h.search('old');await h.search('new');old.resolve(page(['STALE']));await later();assert.equal(h.row('STALE'),undefined);assert.ok(h.row('A'));
 h.get('more').click();await later();assert.match(h.get('search-status').textContent,/429/);assert.equal(h.get('retry').hidden,false);h.get('retry').click();await later();assert.deepEqual(h.get('results').children.map(x=>x.dataset.id),['A','B','C']);assert.deepEqual(calls.at(-1),['new',2]);
 await h.search('none');assert.match(h.get('search-status').textContent,/没有找到/);
});
test('actual page ignores late A/B resolution and detached audio events after selecting C',async()=>{
 const a=deferred(),b=deferred();const h=await setup({client:{resolve:id=>id==='A'?a.promise:id==='B'?b.promise:Promise.resolve(resolved(id))}});h.enable();await h.search('all');await h.select('A');await h.select('B');await h.select('C');
 a.resolve(resolved('A'));b.resolve(resolved('B'));await later();assert.equal(h.audios.length,1);assert.equal(h.get('title').textContent,'Track C');const c=h.audios[0];c.metadata();await later();c.playing();assert.match(h.row('C').querySelector('[data-marker]').textContent,/播放中/);
 // Select A after its earlier request settled. C must stop immediately and cannot change UI.
 await h.select('A');assert.equal(c.paused,true);assert.equal(c.src,'');assert.equal(c.parent,null);c.fire('error');c.fire('ended');assert.equal(h.get('title').textContent,'Track A');assert.doesNotMatch(h.get('play-status').textContent,/播放结束|音频不可用/);
});
test('page refuses a short preview and a newly restricted track without constructing audio',async()=>{
 const h=await setup({client:{resolve:async id=>{if(id==='B')throw Object.assign(Error('受限'),{code:'restricted'});return resolved(id);}}});h.enable();await h.search('all');await h.select('A');const a=h.audios[0];a.metadata(30);await later();assert.equal(a.playCalls,0);assert.equal(a.src,'');assert.match(h.get('play-status').textContent,/时长/);assert.equal(h.get('play-retry').hidden,false);
 await h.select('B');assert.equal(h.audios.length,1);assert.equal(h.row('B').querySelector('button').disabled,true);assert.equal(h.get('play-retry').hidden,true);assert.match(h.get('play-status').textContent,/受限/);
});
test('browser autoplay rejection, manual resume, seek, pause, buffering watchdog and retry',async()=>{
 const h=await setup();h.enable();await h.search('all');await h.select('A');const a=h.audios[0];a.playError=Object.assign(Error('blocked'),{name:'NotAllowedError'});a.metadata();await later();assert.match(h.get('play-status').textContent,/浏览器阻止/);assert.equal(h.timers.size,0);
 delete a.playError;h.get('toggle').click();await later();a.playing();assert.equal(h.get('toggle').textContent,'暂停');h.get('seek').value='178';h.get('seek').fire('input');assert.equal(a.currentTime,178);a.fire('timeupdate');assert.equal(h.get('current').textContent,'2:58');
 h.get('toggle').click();assert.equal(a.paused,true);assert.equal(h.timers.size,0);a.fire('waiting');assert.equal(h.timers.size,0);h.get('toggle').click();await later();a.playing();a.fire('waiting');assert.equal(h.timers.size,1);a.fire('stalled');assert.equal(h.timers.size,1);h.expire();assert.equal(a.paused,true);assert.equal(a.src,'');assert.match(h.get('play-status').textContent,/缓冲超时/);h.get('play-retry').click();await later();assert.equal(h.audios.length,2);const b=h.audios[1];b.metadata();await later();b.playing();b.ended=true;b.paused=true;b.currentTime=180;b.fire('ended');assert.equal(h.get('toggle').textContent,'重新播放');assert.equal(h.get('current').textContent,'3:00');assert.equal(h.timers.size,0);
});
test('cancel pending play and disable/pagehide; bfcache rechecks session and remains off',async()=>{
 let session=true;const h=await setup({session:async()=>({ok:true,json:async()=>({user:session?{id:1}:null})})});h.enable();await h.search('all');await h.select('A');const a=h.audios[0];a.playDeferred=deferred();a.metadata();await later();assert.equal(h.get('toggle').textContent,'暂停');h.get('toggle').click();a.playDeferred.resolve();await later();assert.equal(a.paused,true);assert.equal(h.timers.size,0);
 h.fireWindow('pagehide');assert.equal(a.src,'');assert.equal(h.get('workspace').hidden,true);assert.equal(h.get('enable').disabled,true);session=false;h.fireWindow('pageshow',{persisted:true});await later();assert.equal(h.sessionCalls(),2);assert.equal(h.get('enable').disabled,true);assert.match(h.get('access').textContent,/登录/);
});
test('a session check can be retried in place before explicitly opting into Audius', async () => {
 const pending = deferred();
 let attempts = 0, searches = 0;
 const h = await setup({
  session: async () => ++attempts === 1 ? {ok:false, status:503, json:async () => ({})} : pending.promise,
  client: {search: async () => { searches++; return page(['A']); }}
 });
 assert.match(h.get('enable').textContent, /重试/);
 assert.equal(h.get('enable').disabled, false);
 h.enable();
 h.enable();
 assert.equal(attempts, 2);
 assert.equal(h.get('enable').disabled, true);
 pending.resolve({ok:true, json:async () => ({user:{id:1}})});
 await later();
 assert.equal(h.get('enable').textContent, '启用在线音乐');
 assert.equal(h.get('workspace').hidden, true);
 await h.search('before opt-in');
 assert.equal(searches, 0);
 h.enable();
 await h.search('after opt-in');
 assert.equal(searches, 1);
});
test('session transport and response errors allow retry, guests get the MeTube sign-in link', async () => {
 for (const response of [
  () => Promise.reject(new TypeError('network')),
  () => Promise.reject(Object.assign(new Error('timeout'), {name:'TimeoutError'})),
  () => ({ok:true, json:async () => {throw new SyntaxError('invalid JSON');}}),
  () => ({ok:true, json:async () => ({})}),
  () => ({ok:true, json:async () => ({user:'invalid'})})
 ]) {
  const h = await setup({session: response});
  assert.equal(h.get('login').hidden, true);
  assert.equal(h.get('enable').disabled, false);
  assert.match(h.get('enable').textContent, /重试/);
  assert.equal(h.get('workspace').hidden, true);
 }
 for (const response of [{ok:false, status:401}, {ok:true, json:async () => ({user:null})}]) {
  const h = await setup({session: async () => response});
  assert.equal(h.get('enable').disabled, true);
  assert.equal(h.get('login').hidden, false);
  assert.equal(h.get('workspace').hidden, true);
 }
});
test('a late retry cannot replace the session result after leaving and restoring the page', async () => {
 const stale = deferred();
 const replies = [
  async () => {throw new TypeError('network');},
  () => stale.promise,
  async () => ({ok:true, json:async () => ({user:null})})
 ];
 const h = await setup({session: () => replies.shift()()});
 h.enable();
 h.fireWindow('pagehide');
 h.fireWindow('pageshow', {persisted:true});
 await later();
 stale.resolve({ok:true, json:async () => ({user:{id:1}})});
 await later();
 assert.equal(h.sessionCalls(), 3);
 assert.equal(h.get('enable').disabled, true);
 assert.equal(h.get('login').hidden, false);
 assert.equal(h.get('workspace').hidden, true);
});
test('a new buffering episode gets its own deadline after startup or a seek', async () => {
 const h = await setup();
 h.enable();
 await h.search('all');
 await h.select('A');
 const audio = h.audios[0];
 audio.metadata();
 const timer = () => [...h.timers.keys()][0];
 const starting = timer();
 assert.ok(starting);
 audio.readyState = 2;
 audio.fire('waiting');
 const firstWait = timer();
 assert.ok(firstWait);
 assert.notEqual(firstWait, starting);
 audio.fire('waiting');
 assert.equal(timer(), firstWait);
 audio.seeking = true;
 audio.fire('seeking');
 const seeking = timer();
 audio.fire('waiting');
 assert.match(h.get('play-status').textContent, /定位/);
 assert.equal(timer(), seeking);
 audio.seeking = false;
 audio.fire('seeked');
 assert.ok(timer());
 assert.notEqual(timer(), seeking);
 h.expire();
 assert.match(h.get('play-status').textContent, /缓冲超时/);
 assert.equal(h.get('play-retry').hidden, false);
});

test('a stalled download leaves playback alone while the audio has buffered data', async () => {
 const h = await setup();
 h.enable();
 await h.search('all');
 await h.select('A');
 const audio = h.audios[0];
 audio.metadata();
 audio.playing();
 audio.fire('stalled');
 assert.equal(h.timers.size, 0);
 assert.equal(h.get('play-status').textContent, '播放中');
 h.expire();
 assert.equal(audio.paused, false);
 assert.ok(audio.src);
});

test('buffering requires real playback progress to clear the timeout', async () => {
 const h = await setup();
 h.enable();
 await h.search('all');
 await h.select('A');
 const audio = h.audios[0];
 audio.metadata();
 audio.playing();
 audio.currentTime = 5;
 audio.readyState = 2;
 audio.fire('waiting');
 const timer = [...h.timers.keys()][0];
 assert.ok(timer);
 audio.fire('stalled');
 audio.fire('timeupdate');
 assert.deepEqual([...h.timers.keys()], [timer]);

 audio.seeking = true;
 audio.currentTime = 15;
 audio.readyState = 3;
 audio.fire('timeupdate');
 assert.deepEqual([...h.timers.keys()], [timer]);
 audio.seeking = false;
 audio.readyState = 2;
 audio.fire('seeked');
 audio.fire('timeupdate');
 assert.deepEqual([...h.timers.keys()], [timer]);
 audio.currentTime = 16;
 audio.fire('timeupdate');
 assert.equal(h.timers.size, 1);
 const renewed = [...h.timers.keys()][0];
 assert.notEqual(renewed, timer);
 audio.fire('timeupdate');
 assert.deepEqual([...h.timers.keys()], [renewed]);

 audio.readyState = 3;
 audio.currentTime = 17;
 audio.fire('timeupdate');
 assert.equal(h.timers.size, 0);
 assert.equal(h.get('play-status').textContent, '播放中');
 audio.readyState = 2;
 audio.fire('stalled');
 audio.fire('timeupdate');
 h.expire();
 assert.equal(audio.src, '');
 assert.equal(h.get('play-retry').hidden, false);
});

test('artwork mirror fallback and 403/404 vs transient retry policy',async()=>{
 const h=await setup({
  client:{
   search:async()=>({tracks:[track('M',{artwork:'https://bad.example.net/c.jpg',artworkMirrors:['https://good.example.net/c.jpg']}),track('G',{reason:''}),track('T',{reason:''})],nextOffset:3,more:false}),
   resolve:async id=>{
    if(id==='G')throw Object.assign(Error('音频失效 (404)'),{code:'missing'});
    if(id==='T')throw Object.assign(Error('连接 Audius 超时，请重试。'),{code:'timeout'});
    return resolved(id);
   }
  }
 });
 h.enable();await h.search('mix');
 const cover=h.row('M').children[0],img=cover.querySelector('img');
 assert.equal(img.src,'https://bad.example.net/c.jpg');
 img.fire('error');assert.equal(img.src,'https://good.example.net/c.jpg');
 img.fire('error');assert.equal(cover.textContent,'♫');
 await h.select('G');assert.equal(h.row('G').querySelector('button').disabled,true);assert.equal(h.get('play-retry').hidden,true);
 await h.select('T');assert.equal(h.get('play-retry').hidden,false);assert.match(h.get('play-status').textContent,/超时/);
});
test('now-playing artwork, license, volume, and theme toggle update cleanly',async()=>{
 const h=await setup({
  client:{
   search:async()=>({tracks:[track('ART',{artwork:'https://cdn.example.net/cover.jpg',license:'Attribution CC BY'})],nextOffset:1,more:false}),
   resolve:async id=>({track:track(id,{artwork:'https://cdn.example.net/cover.jpg',license:'Attribution CC BY'}),url:'https://content.example.net/'+id+'.mp3'})
  }
 });
 h.enable();await h.search('art');await h.select('ART');
 const a=h.audios[0];assert.equal(a.volume,0.85);assert.equal(a.muted,false);
 assert.equal(h.get('now-cover').querySelector('img').src,'https://cdn.example.net/cover.jpg');
 assert.equal(h.get('license').hidden,false);assert.equal(h.get('license').textContent,'Attribution CC BY');
 h.get('volume').value='0.4';h.get('volume').fire('input');assert.equal(a.volume,0.4);
 h.get('mute').click();assert.equal(a.muted,true);assert.equal(h.get('mute').getAttribute('aria-pressed'),'true');
 h.get('mute').click();assert.equal(a.muted,false);
 h.get('theme').click();assert.equal(h.get('theme').getAttribute('aria-pressed'),'true');
});

test('late image errors after switching tracks or disabling the page cannot replace artwork or try mirrors', async () => {
 const a = track('A', {artwork:'https://cover.example.net/a.jpg'});
 const b = track('B', {artwork:'https://cover.example.net/b.jpg', artworkMirrors:['https://mirror.example.net/b.jpg']});
 const h = await setup({client:{
  search: async () => page([a, b]),
  resolve: async id => ({...resolved(id), track:id === 'A' ? a : b})
 }});
 h.enable();
 await h.search('covers');
 await h.select('A');
 const cover = h.get('now-cover');
 const oldImage = cover.querySelector('img');
 await h.select('B');
 const newImage = cover.querySelector('img');
 oldImage.fire('error');
 assert.equal(cover.querySelector('img'), newImage, 'an old cover failure must leave B visible');
 const rowImage = h.row('B').querySelector('img');
 h.enable(); // Close online music while the B images are pending.
 for (const image of [newImage, rowImage]) {
  image.fire('error');
  assert.equal(image.src, b.artwork, 'a detached image must not request its mirror');
 }
});

test('resolved artwork mirrors and license update both the search result and the player', async () => {
 const initial = track('A', {artwork:'https://cover.example.net/a.jpg', license:'First license'});
 const fresh = {...initial, artworkMirrors:['https://mirror.example.net/a.jpg'], license:'Updated license'};
 const h = await setup({client:{
  search: async () => page([initial]),
  resolve: async () => ({...resolved('A'), track:fresh})
 }});
 h.enable();
 await h.search('artist');
 await h.select('A');
 assert.equal(h.get('license').textContent, fresh.license);
 assert.match(h.row('A').querySelector('small').textContent, /Updated license/);
 for (const container of [h.get('now-cover'), h.row('A')]) {
  const img = container.querySelector('img');
  img.fire('error');
  assert.equal(img.src, fresh.artworkMirrors[0]);
 }
});

test('confirming unchanged artwork keeps the already selected mirror', async () => {
 const art = track('A', {artwork:'https://cover.example.net/a.jpg', artworkMirrors:['https://mirror.example.net/a.jpg']});
 const pending = deferred();
 const h = await setup({client:{search:async () => page([art]), resolve:() => pending.promise}});
 h.enable();
 await h.search('artist');
 await h.select('A');
 const cover = h.get('now-cover');
 const img = cover.querySelector('img');
 img.fire('error');
 pending.resolve({...resolved('A'), track:{...art, artworkMirrors:[...art.artworkMirrors]}});
 await later();
 assert.equal(cover.querySelector('img'), img);
 assert.equal(img.src, art.artworkMirrors[0]);
});

const queueButton = (h, id) => h.row(id).querySelector('[data-enqueue]');
const queuedIds = h => h.get('queue').children.map(row => row.dataset.queueId);

test('queue survives a new search, deduplicates tracks and resolves each only when its turn starts', async () => {
 const calls = [];
 const h = await setup({client:{
  search: async q => page(q === 'first' ? ['A','B',track('R',{reason:'受限'})] : ['B','C']),
  resolve: async id => {calls.push(id); return resolved(id);}
 }});
 h.enable();
 await h.search('first');
 assert.equal(queueButton(h,'R'), null);
 queueButton(h,'A').click();
 queueButton(h,'B').click();
 await h.search('second');
 assert.equal(queueButton(h,'B').getAttribute('aria-disabled'), 'true');
 queueButton(h,'B').click();
 queueButton(h,'C').click();
 assert.deepEqual(queuedIds(h), ['A','B','C']);
 assert.deepEqual(calls, []);
 assert.equal(h.audios.length, 0);

 h.get('queue-next').click();
 await later();
 for (const [index,id] of ['A','B','C'].entries()) {
  assert.equal(h.get('title').textContent, 'Track '+id);
  assert.deepEqual(calls, ['A','B','C'].slice(0,index+1));
  const audio = h.audios[index];
  audio.metadata(); audio.playing(); audio.finish();
  audio.fire('ended');
  await later();
  if (id !== 'C') assert.equal(audio.src, '');
 }
 assert.deepEqual(queuedIds(h), []);
 assert.equal(h.get('queue-next').disabled, true);
 assert.equal(h.get('play-status').textContent, '播放结束');
});

test('direct playback takes only that track out of the queue, removing and clearing keep the current audio', async () => {
 const h = await setup();
 h.enable(); await h.search('all');
 for (const id of ['A','B','C']) queueButton(h,id).click();
 await h.select('B');
 const audio = h.audios[0];
 audio.metadata(); audio.playing();
 assert.deepEqual(queuedIds(h), ['A','C']);
 h.get('queue').children[0].querySelector('button').click();
 assert.deepEqual(queuedIds(h), ['C']);
 assert.equal(queueButton(h,'A').getAttribute('aria-disabled'), 'false');
 h.get('queue-clear').click();
 assert.deepEqual(queuedIds(h), []);
 assert.equal(queueButton(h,'C').getAttribute('aria-disabled'), 'false');
 assert.equal(audio.paused, false);
 assert.ok(audio.src);
 audio.finish(); await later();
 assert.equal(h.audios.length, 1);
});

test('a restricted queued track or a short preview stops progression and preserves the remainder', async () => {
 const calls = [];
 const h = await setup({client:{resolve:async id => {
  calls.push(id);
  if (id === 'A') throw Object.assign(Error('曲目受限'),{code:'restricted'});
  return resolved(id);
 }}});
 h.enable(); await h.search('all');
 for (const id of ['A','B','C']) queueButton(h,id).click();
 h.get('queue-next').click(); await later();
 assert.deepEqual(calls,['A']);
 assert.deepEqual(queuedIds(h),['B','C']);
 assert.equal(h.audios.length,0);
 assert.equal(h.get('play-retry').hidden,true);
 h.get('queue-next').click(); await later();
 const preview=h.audios[0];
 preview.metadata(30); preview.finish(); await later();
 assert.equal(preview.playCalls,0);
 assert.deepEqual(calls,['A','B']);
 assert.deepEqual(queuedIds(h),['C']);
 assert.equal(h.get('play-retry').hidden,false);
});

test('a paused track cannot advance the queue; skipping a pending selection and leaving cancel it', async () => {
 const b=deferred(), c=deferred(), signals=new Map();
 const h=await setup({client:{resolve:async (id,signal)=>{
  signals.set(id,signal);
  return id==='B' ? b.promise : id==='C' ? c.promise : resolved(id);
 }}});
 h.enable(); await h.search('all'); await h.select('A');
 const first=h.audios[0];
 first.metadata(); first.playing();
 queueButton(h,'B').click(); queueButton(h,'C').click();
 h.get('toggle').click();
 first.fire('ended'); await later();
 assert.deepEqual(queuedIds(h),['B','C']);
 assert.equal(h.get('play-status').textContent,'已暂停');
 h.get('queue-next').click();
 h.get('queue-next').click();
 assert.equal(signals.get('B').aborted,true);
 queueButton(h,'A').click();
 h.fireWindow('pagehide');
 assert.equal(signals.get('C').aborted,true);
 b.resolve(resolved('B')); c.resolve(resolved('C')); await later();
 h.fireWindow('pageshow',{persisted:true}); await later();
 h.enable();
 assert.equal(h.audios.length,1);
 assert.equal(first.src,'');
 assert.deepEqual(queuedIds(h),[]);
 assert.equal(h.get('title').textContent,'尚未选择曲目');
});

test('retrying a blocked queue item does not skip it or discard an explicit repeat', async () => {
 const h=await setup();
 h.enable(); await h.search('all');
 queueButton(h,'A').click(); queueButton(h,'B').click();
 h.get('queue-next').click(); await later();
 const first=h.audios[0];
 first.playError=Object.assign(Error('blocked'),{name:'NotAllowedError'});
 first.metadata(); await later();
 assert.deepEqual(queuedIds(h),['B']);
 assert.match(h.get('play-status').textContent,/浏览器阻止/);
 queueButton(h,'A').click();
 first.fire('error');
 h.get('play-retry').click(); await later();
 assert.deepEqual(queuedIds(h),['B','A']);
 assert.equal(h.get('title').textContent,'Track A');
 const retry=h.audios[1];
 retry.metadata(); retry.playing(); retry.finish(); await later();
 assert.equal(h.get('title').textContent,'Track B');
 assert.deepEqual(queuedIds(h),['A']);
 h.enable();
 assert.deepEqual(queuedIds(h),[]);
});
