// Local source fixtures only: no running browser, service or media requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base=new URL('../../src/main/webapp/static/',import.meta.url);
const [source,app,html]=await Promise.all(['js/browse-interactions.js','js/app.js','index.html'].map(file=>readFile(new URL(file,base),'utf8')));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(markup=''){
 const window=new Window({url:'https://fixture.invalid/yingku/#library',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 window.document.body.innerHTML=markup;
 return {window,document:window.document};
}
function appFixture(){
 const f=fixture(html.slice(html.indexOf('<body>')+6,html.indexOf('</body>'))),requests=[];
 f.window.fetch=(url,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve,reject}));
 // music.js is a deferred module the real page loads before app.js; render() calls into it,
 // so the fixture offers the same three methods as no-ops.
 f.window.meTubeMusic={setAccount(){},enter(){},leave(){}};
 // Avoid the real startup/auth path; keep actual event handlers and functions.
 const isolated=app.slice(0,app.indexOf("bindTiltCards($('#main'));bindSwipeRows($('#main'));initHudFx();"));
 f.window.eval(isolated+'\nwindow.__app={videoCard,cards,chips,action,changeSavedVideo,state};');
 f.window.__app.state.user={id:1,username:'admin',role:'ADMIN'};f.window.__app.state.csrf='fixture-csrf';
 return {...f,api:f.window.__app,requests};
}
const video={id:11,title:'第一集 <A> "B"',username:'admin',categoryName:'动漫',categoryId:3,progress:21,duration:100,playCount:4,uploadTime:'2026-10-24',favorite:false,watchLater:false};

test('real card quick controls remain outside links and share saved state after server success',async()=>{
 const f=appFixture(),{document,api,requests}=f;
 try{
  document.querySelector('#main').innerHTML=api.videoCard({...video})+api.videoCard({...video});
  const quick=document.querySelector('.card-quick-action[data-action="favorite"]'),menu=document.querySelector('.card-save-action[data-action="favorite"]');
  assert.equal(quick.closest('a'),null);assert.ok(quick.getAttribute('aria-label').includes(video.title));
  assert.equal(document.querySelector('.cover').getAttribute('href'),'#watch/11');assert.equal(document.querySelector('.cover').dataset.previewSrc,'/yingku/api/videos/11/stream');
  const save=api.action(quick);await settle();
  assert.equal(requests.length,1);assert.equal(requests[0].options.method,'PUT');assert.equal(requests[0].options.headers['X-CSRF-Token'],'fixture-csrf');
  assert.equal(menu.disabled,true);assert.equal(quick.getAttribute('aria-pressed'),'false');
  await api.action(menu);assert.equal(requests.length,1,'menu cannot race shortcut');
  assert.equal(await api.changeSavedVideo(11,'favorite',true),false,'shared operation is deduplicated');
  requests[0].resolve({ok:true,json:async()=>({})});await save;
  for(const button of document.querySelectorAll('[data-action="favorite"]')){assert.equal(button.dataset.value,'true');assert.equal(button.disabled,false);assert.equal(button.getAttribute('aria-busy'),null);}
  assert.equal(quick.title,'取消收藏');assert.equal(quick.getAttribute('aria-label'),`取消收藏：${video.title}`);assert.equal(quick.querySelector('span').textContent,'取消收藏');
  assert.equal(document.querySelectorAll('.card-quick-actions').length,2);
 }finally{await f.window.happyDOM.close();}
});

test('failed saves preserve original state, release all controls and allow a retry',async()=>{
 const f=appFixture(),{document,api,requests}=f;
 try{
  document.querySelector('#main').innerHTML=api.videoCard({...video,watchLater:true});
  const quick=document.querySelector('.card-quick-action[data-action="watch-later"]');
  const failed=api.action(quick);requests[0].reject(new Error('offline'));
  await assert.rejects(failed,/暂时无法连接/);
  assert.equal(quick.dataset.value,'true');assert.equal(quick.disabled,false);assert.equal(quick.title,'从稍后观看移除');
  const retry=api.action(quick);assert.equal(requests.length,2);assert.equal(requests[1].options.method,'DELETE');
  requests[1].resolve({ok:true,json:async()=>({})});await retry;assert.equal(quick.dataset.value,'false');assert.equal(quick.title,'稍后观看');
 }finally{await f.window.happyDOM.close();}
});

test('responses from an old account or session cannot update a new account, log it out or block its controls',async t=>{
 for(const scenario of ['different account','same account new session','old unauthorized','old network failure'])await t.test(scenario,async()=>{
  const f=appFixture(),{document,api,requests}=f;
  try{
   const main=document.querySelector('#main');main.innerHTML=api.videoCard({...video});
   const old=api.action(main.querySelector('.card-quick-action[data-action="favorite"]'));
   api.state.user={id:scenario==='same account new session'?1:2,username:'new-user',role:'USER'};api.state.csrf='new-session-csrf';
   main.innerHTML=api.videoCard({...video});const current=main.querySelector('.card-quick-action[data-action="favorite"]');
   const next=api.action(current);assert.equal(requests.length,2,'new session owns an independent request lock');
   if(scenario==='old network failure')requests[0].reject(new Error('offline'));
   else requests[0].resolve({ok:scenario!=='old unauthorized',status:scenario==='old unauthorized'?401:200,json:async()=>({message:'expired old session'})});
   await old;assert.equal(current.dataset.value,'false');assert.equal(api.state.user.username,'new-user');assert.equal(api.state.csrf,'new-session-csrf');assert.equal(document.querySelector('#toast').hidden,true);
   requests[1].resolve({ok:true,json:async()=>({})});await next;assert.equal(current.dataset.value,'true');assert.equal(current.disabled,false);
  }finally{await f.window.happyDOM.close();}
 });
});

test('category links preserve search and sorting, reset pagination and expose the selected category',async()=>{
 const f=appFixture(),{api,document}=f;
 try{
  api.state.categories=[{id:3,name:'动漫 <经典>'},{id:4,name:'音乐'}];
  document.querySelector('#main').innerHTML=api.chips('3','library',new f.window.URLSearchParams('keyword=A+%26+B&sort=title&page=4&categoryId=3'));
  const links=[...document.querySelectorAll('a.chip')];
  assert.equal(links[1].textContent,'动漫 <经典>');assert.equal(links[1].getAttribute('aria-current'),'page');
  const target=new URL(links[2].href),query=new URLSearchParams(target.hash.split('?')[1]);
  assert.equal(query.get('keyword'),'A & B');assert.equal(query.get('sort'),'title');assert.equal(query.get('categoryId'),'4');assert.equal(query.get('page'),'1');
  const all=new URLSearchParams(new URL(links[0].href).hash.split('?')[1]);assert.equal(all.has('categoryId'),false);assert.equal(all.get('keyword'),'A & B');
  assert.equal(links[3].getAttribute('href'),'#history');
 }finally{await f.window.happyDOM.close();}
});

test('category indicator supports keyboard focus and native activation, scrolls only its strip and cleans up',async()=>{
 const f=fixture('<main><nav class="category-strip"><div class="chips" data-chip-group="library"><a class="chip" href="#library">全部</a><a class="chip" href="#library?categoryId=3">动漫</a><a class="chip active" aria-current="page" href="#library?categoryId=4">音乐</a></div></nav></main>');
 const {window,document}=f,frames=new Map();let id=0,disconnected=0;
 window.requestAnimationFrame=fn=>{frames.set(++id,fn);return id;};window.cancelAnimationFrame=id=>frames.delete(id);
 window.ResizeObserver=class{observe(){}disconnect(){disconnected++;}};
 const main=document.querySelector('main'),bar=document.querySelector('.chips'),strip=document.querySelector('nav'),links=[...bar.children];
 bar.getBoundingClientRect=()=>({left:10,width:260});strip.getBoundingClientRect=()=>({left:0,right:120,width:120});
 links.forEach((link,i)=>link.getBoundingClientRect=()=>({left:10+i*90,right:90+i*90,width:80}));
 window.eval(source);
 try{
  window.meTubeChips.mount(main);window.meTubeChips.mount(main);assert.equal(bar.querySelectorAll('.chip-indicator').length,1);
  for(const [id,fn]of frames){frames.delete(id);fn();}
  const marker=bar.querySelector('.chip-indicator');assert.equal(marker.style.width,'80px');assert.equal(marker.style.transform,'translateX(180px)');assert.ok(strip.scrollLeft>0);
  links[0].focus();const right=new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});links[0].dispatchEvent(right);
  assert.equal(right.defaultPrevented,true);assert.equal(document.activeElement,links[1]);assert.equal(marker.style.transform,'translateX(90px)');
  assert.equal(links[2].getAttribute('aria-current'),'page','focus does not activate a new route');
  const enter=new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});links[1].dispatchEvent(enter);assert.equal(enter.defaultPrevented,false);
  const modified=new window.KeyboardEvent('keydown',{key:'ArrowRight',ctrlKey:true,bubbles:true,cancelable:true});links[1].dispatchEvent(modified);assert.equal(modified.defaultPrevented,false);
  links[1].dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));assert.equal(document.activeElement,links[2]);
  links[2].dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));assert.equal(document.activeElement,links[0]);
  const click=new window.MouseEvent('click',{button:0,bubbles:true,cancelable:true});links[1].dispatchEvent(click);assert.equal(click.defaultPrevented,false);
  window.meTubeChips.unmount(main);assert.equal(bar.querySelector('.chip-indicator'),null);assert.equal(frames.size,0);assert.equal(disconnected,1);
  window.meTubeChips.mount(main);window.meTubeChips.unmount(main);assert.equal(frames.size,0);assert.equal(disconnected,2);
 }finally{window.meTubeChips.unmount(main);await window.happyDOM.close();}
});

test('only the history view offers to drop one video from the watch records',async()=>{
 const f=appFixture(),{api,document}=f;
 try{
  const history=api.videoCard({...video},{history:true});
  assert.equal((history.match(/data-action="remove-history"/g)||[]).length,1,'one removal entry per card');
  assert.ok(history.includes('data-action="playlist-add"'),'the existing menu entries stay');
  assert.equal(api.videoCard({...video}).includes('remove-history'),false,'library, favourites and uploads keep the old menu');
  assert.equal(api.videoCard({...video},{compact:true,playlistId:4}).includes('remove-history'),false,'the player queue has no removal entry');
  assert.equal((api.cards([video],'','','',false,'',true).match(/remove-history/g)||[]).length,1,'cards threads the flag down');
  assert.equal(api.cards([video],'','','').includes('remove-history'),false);
  assert.match(app,/keyword\?radarPanel\(keyword\):'',route==='history'\)/,'the library page decides by its own route');
  document.querySelector('#main').innerHTML=history;
  const button=document.querySelector('[data-action="remove-history"]');
  assert.equal(button.dataset.id,'11');assert.equal(button.closest('a'),null,'removal is a button, never wrapped in the play link');
  assert.equal(button.textContent.trim(),'从历史移除');
  assert.ok(button.classList.contains('danger'),'the destructive entry wears the class the menu already styles');
  assert.equal((app.match(/data-action="remove-history"/g)||[]).length,1,'a single template site for the whole app');
 }finally{await f.window.happyDOM.close();}
});

test('dropping one watch record asks first, deletes that row only and never counts a play',async()=>{
 const f=appFixture(),{api,document,requests}=f;
 try{
  document.querySelector('#main').innerHTML=api.videoCard({...video},{history:true});
  const button=document.querySelector('[data-action="remove-history"]');
  const cancelled=api.action(button);await settle();
  assert.equal(requests.length,0,'nothing is deleted before the user answers');
  const dialog=document.querySelector('#confirm-dialog');
  assert.equal(dialog.open,true,'the page reuses its own hold-to-confirm dialog');
  assert.equal(document.querySelector('#confirm-title').textContent,'从历史移除这条记录？');
  document.querySelector('#confirm-cancel').click();await cancelled;
  assert.equal(requests.length,0,'a cancelled confirm sends no request');
  const removal=api.action(button);await settle();
  document.querySelector('#confirm-ok').click();await settle();
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'/yingku/api/videos/11/history');
  assert.equal(requests[0].options.method,'DELETE');
  assert.equal(requests[0].options.headers['X-CSRF-Token'],'fixture-csrf');
  requests[0].resolve({ok:true,json:async()=>({message:'这条观看记录已移除'})});
  await removal;
  assert.equal(document.querySelector('#toast').hidden,false);
  assert.equal(document.querySelector('#toast').textContent,'这条观看记录已移除');
  assert.deepEqual(requests.slice(1).map(request=>request.url),['/yingku/api/categories'],'the page redraws from the server instead of editing the list locally');
  assert.equal(requests.filter(request=>/\/play$/.test(request.url)).length,0,'removing a record is not a play');
 }finally{await f.window.happyDOM.close();}
});
