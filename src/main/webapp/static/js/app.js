"use strict";
const $=(s,root=document)=>root.querySelector(s);
const base=location.pathname.replace(/(?:static\/index\.html)?\/?$/,"").replace(/\/$/,"");
const state={user:null,csrf:"",needsSetup:false,categories:[],register:false,routeVersion:0,playerCleanup:null,social:null,editorMode:'upload',editorVideoId:null,coverObjectUrl:'',coverFile:null,coverJob:null,uploading:false,uploadJob:null,playlists:[],playlist:null,pickerVideoId:null,pickerVideoIds:[],pickerHandoff:false,playlistContext:null,queueContext:null,organizeMode:false,selectedIds:new Set(),playlistSource:{id:0,scope:'favorites',keyword:'',selected:new Set(),items:[]},profileData:null,watchingAuthor:null,coCreators:[],creatorUsers:null,creatorOwnerId:0};
const categoriesCache=window.meTubeSessionCache?.create({ttl:10000});
const sessionScope=()=>state.user?String(state.user.id)+':'+state.csrf:null;
const invalidateCategories=()=>categoriesCache?.clear();
let authJob=null;
function cancelAuthJob(){const job=authJob;if(!job)return;authJob=null;job.controller.abort();job.unlock();}
const confirmedJobs=new WeakSet();
async function confirmedMutation(button,title,message,operation){
 if(confirmedJobs.has(button))return;
 const current=routeCurrent();confirmedJobs.add(button);
 const disabled=button.disabled;
 try{
  if(!await confirmAction(title,message,button)||!current())return;
  button.disabled=true;button.setAttribute('aria-busy','true');
  await operation(current);
 }catch(error){if(current())throw error;}
 finally{confirmedJobs.delete(button);button.disabled=disabled;button.removeAttribute('aria-busy');}
}
// Route/session-scoped native dialogs. Capture the trigger before asynchronous work.
function createScopedDialogs(doc,scope){
 const records=new Map(),bound=new WeakSet();
 function focusNode(node){
  if(!node?.isConnected||node.disabled||node.closest?.('[hidden],[inert]'))return false;
  node.focus?.({preventScroll:true});return doc.activeElement===node;
 }
 function restore(record){
  if(!record||record.scope!==scope()||doc.querySelector('dialog[open]'))return;
  if(focusNode(record.returnTarget))return;
  if(record.trigger!==record.returnTarget&&focusNode(record.trigger))return;
  focusNode(doc.getElementById('main'));
 }
 function unlock(record,restoreFocus=true){
  if(!record?.locked)return;
  record.locked=false;for(const [node,disabled] of record.controls)node.disabled=disabled;record.controls.clear();record.dialog.removeAttribute('aria-busy');
  const active=doc.activeElement;
  if(restoreFocus&&current(record)&&(active===record.dialog||!record.dialog.contains(active)||active?.disabled)){
   if(!record.dialog.contains(record.busyFocus)||!focusNode(record.busyFocus)){
    for(const node of record.dialog.querySelectorAll('button,input:not([type=hidden]),select,textarea'))if(focusNode(node))break;
   }
  }
  record.busyFocus=null;
 }
 function invalidate(id,{focus=false,close=true}={}){
  const record=records.get(id);if(!record)return;
  records.delete(id);unlock(record,false);if(close&&record.dialog.open)record.dialog.close();if(focus)restore(record);
 }
 function open(id,trigger=doc.activeElement){
  const dialog=doc.getElementById(id);if(!dialog||dialog.open)return null;
  if(!bound.has(dialog)){
   bound.add(dialog);
   dialog.addEventListener('cancel',event=>{
    const record=records.get(id);if(!record)return;
    // Own the cancel transition: the browser may have saved a now-hidden menu item
    // or lost focus when busy disabled the last focused form control.
    event.preventDefault();if(record.locked)return;
    invalidate(id,{focus:record.scope===scope()});
   });
   dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    const record=records.get(id),active=doc.activeElement,trigger=record?.trigger;
    // A native/direct close event is queued. Never steal a newer panel's focus.
    const focus=!active||active===doc.body||active===doc.documentElement||dialog.contains(active)||active===trigger||active===record?.returnTarget||Boolean(trigger?.closest?.('details')?.contains(active));
    invalidate(id,{focus,close:false});
   });
  }
  invalidate(id);
  const menu=trigger?.closest?.('details'),summary=menu?.querySelector(':scope > summary');
  const returnTarget=summary||trigger;
  // Menus are transient. Focus their persistent summary BEFORE showModal captures
  // the native return point, and do not depend on the menu staying open.
  if(summary){menu.open=false;focusNode(summary);}
  const record={dialog,trigger,returnTarget,scope:scope(),locked:false,controls:new Map(),serial:0,busyFocus:null};
  records.set(id,record);
  dialog.showModal();
  return record;
 }
 function current(record){return !!record&&records.get(record.dialog.id)===record&&record.scope===scope()&&record.dialog.open;}
 function begin(id){
  const record=records.get(id);
  if(!current(record)||record.locked)return null;
  record.locked=true;record.serial++;
  record.busyFocus=record.dialog.contains(doc.activeElement)?doc.activeElement:null;
  record.dialog.setAttribute('aria-busy','true');
  for(const node of record.dialog.querySelectorAll('button,input,select,textarea')){record.controls.set(node,node.disabled);node.disabled=true;}
  if(!record.dialog.contains(doc.activeElement)||doc.activeElement?.disabled)record.dialog.focus({preventScroll:true});
  return record;
 }
 function reset(){for(const id of [...records.keys()])invalidate(id);}
 return {open,current,begin,unlock,invalidate,reset,get:id=>records.get(id),busy:id=>Boolean(records.get(id)?.locked)};
}
const scopedDialogs=createScopedDialogs(document,()=>sessionScope()+'|'+state.routeVersion+'|'+location.hash);
const routeCurrent=()=>{const session=sessionScope(),version=state.routeVersion,hash=location.hash;return ()=>session!==null&&session===sessionScope()&&version===state.routeVersion&&hash===location.hash;};
function resetRouteDialogs(){scopedDialogs.reset();state.pickerVideoId=null;state.pickerVideoIds=[];state.pickerHandoff=false;state.playlistSource={id:0,scope:'favorites',keyword:'',selected:new Set(),items:[]};}

const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const sizeText=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:n<1073741824?`${(n/1048576).toFixed(1)} MB`:`${(n/1073741824).toFixed(2)} GB`;
const dateText=d=>!d?"":Array.isArray(d)?`${d[0]}-${String(d[1]).padStart(2,'0')}-${String(d[2]).padStart(2,'0')}`:String(d).slice(0,10);
const timeText=t=>{const seconds=Math.max(0,Math.floor(Number(t)||0));return seconds>=3600?`${Math.floor(seconds/3600)}:${String(Math.floor(seconds%3600/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`:`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;};
const countText=n=>{const value=Math.max(0,Math.floor(Number(n)||0));if(value>=100000000)return `${(value/100000000).toFixed(1).replace(/\.0$/,'')} 亿`;return value>=10000?`${(value/10000).toFixed(value>=100000?0:1).replace(/\.0$/,'')} 万`:`${value}`;};
const titles={search:"综合搜索",home:"首页",library:"视频库",categories:"分类浏览",screening:"温馨放映室",music:"流体云音乐",onlineMusic:"在线音乐",anime:"看动漫",animeDetail:"番剧详情",animePlay:"番剧播放",following:"关注动态",user:"作者主页",favorites:"我的收藏",watchlater:"稍后观看",history:"播放历史",uploads:"我的上传",profile:"个人中心",settings:"设置",playlists:"播放列表",playlist:"播放列表",admin:"管理后台",watch:"正在播放"};
const iconPaths={play:'<path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',left:'<path d="m14 6-6 6 6 6"/>',right:'<path d="m10 6 6 6-6 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',expand:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',plus:'<path d="M12 5v14M5 12h14"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',heart:'<path d="M20.5 4.7a5.5 5.5 0 0 0-8 0l-.5.5-.5-.5a5.5 5.5 0 0 0-8 7.5L12 21l8.5-8.8a5.5 5.5 0 0 0 0-7.5Z"/>',film:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',music:'<path d="M9 18V5l12-2v13M9 8l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',book:'<path d="M12 5v16M3 3c4 0 6 0 9 2 3-2 5-2 9-2v16c-4 0-6 0-9 2-3-2-5-2-9-2Z"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',coin:'<circle cx="12" cy="12" r="9"/><path d="M9 8.5 12 12l3-3.5M12 12v4.5M9.5 14.5h5"/>',comment:'<path d="M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z"/>',trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',settings:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.5"/><circle cx="9" cy="17" r="2.5"/>'};
const icon=name=>`<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]||iconPaths.play}</svg>`;
iconPaths.more='<circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="19" r="1" fill="currentColor"/>';
iconPaths.pause='<path d="M8 5v14M16 5v14"/>';iconPaths.trash='<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5"/>';
iconPaths.volume='<path d="M4 9v6h4l5 4V5L8 9Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>';
iconPaths.playlist='<path d="M4 6h12M4 12h12M4 18h7"/><path d="m16 14 5 3-5 3Z"/>';iconPaths.up='<path d="m6 14 6-6 6 6"/>';iconPaths.down='<path d="m6 10 6 6 6-6"/>';iconPaths.search='<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>';iconPaths.repeat='<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';iconPaths.camera='<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/>';iconPaths.check='<path d="M20 6 9 17l-5-5"/>';
const imagePath=file=>`${base}/static/images/metube/${file}`;
// Chromium can reuse decoded media/image resources even with HTTP no-store.
 // One identity per page and playback mount (never a cache-buster per frame/range).
 const privateMediaPage=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
 let privateMediaSequence=0;
 const freshVideoStream=id=>`${base}/api/videos/${Number(id)}/stream?playback=${privateMediaPage}-${(++privateMediaSequence).toString(36)}`;
 // Stable within a rendered route, fresh on a new route or successful edit.
 const coverUrl=v=>v?.coverUrl||v?.thumbnailUrl||(v?.hasCover?`${base}/api/videos/${v.id}/cover?view=${privateMediaPage}-${state.routeVersion}`:`${base}/static/images/cover.svg?v=studio1`);
const artworks=[
 {file:'hero-sakura.jpg',title:'樱花坡道',subtitle:'坡道上的长发少女',alt:'樱花树下的长发少女',position:'65% 38%'},
 {file:'clannad-road.jpg',title:'五人合影',subtitle:'樱花坡道上的五位角色',alt:'樱花坡道上的五位角色',position:'50% 35%'},
 {file:'clannad-stream.jpg',title:'溪水边',subtitle:'站在溪水中的紫发少女',alt:'站在清澈溪水中的紫发少女',position:'50% 20%'},
 {file:'clannad-trio.jpg',title:'花田',subtitle:'蓝天花田里的三位角色',alt:'蓝天下花田中的三位角色',position:'50% 22%'},
 {file:'clannad-fly.jpg',title:'团子',subtitle:'少女与彩色团子',alt:'少女与彩色团子们',position:'50% 31%'},
 {file:'sunset-smile.jpg',title:'晚霞',subtitle:'彩色光影中的微笑少女',alt:'彩色光影中的微笑少女',position:'55% 35%'},
 {file:'pink-spring.jpg',title:'樱花与肩',subtitle:'粉色樱花背景中的少女',alt:'粉色樱花背景中的少女',position:'70% 27%'},
 {file:'clannad-group.jpg',title:'放学路',subtitle:'紫色树影下的五位角色',alt:'紫色树影下的五位角色',position:'55% 34%'},
 {file:'clannad-new-group.jpg',title:'围坐',subtitle:'四位少女围坐在一起',alt:'四位少女围坐在一起',position:'50% 40%'},
 {file:'clannad-kitchen.jpg',title:'厨房',subtitle:'厨房里拥抱的两位少女',alt:'厨房里拥抱的两位少女',position:'62% 35%'},
 {file:'clannad-sweets.jpg',title:'甜点',subtitle:'彩色甜点世界里的少女们',alt:'彩色甜点世界里的少女们',position:'50% 48%'},
 {file:'clannad-tennis.jpg',title:'网球场',subtitle:'蓝天球场上的网球少女们',alt:'蓝天球场上的网球少女们',position:'55% 40%'},
 {file:'clannad-garden.jpg',title:'草地茶会',subtitle:'草地上喝茶的三位少女',alt:'草地上喝茶的三位少女',position:'50% 50%'},
 {file:'clannad-afterstory.jpg',title:'运动场',subtitle:'运动场上姿态各异的四位少女',alt:'运动场上姿态各异的四位少女',position:'52% 40%'},
 {file:'clannad-sakura-walk.jpg',title:'樱花归途',subtitle:'樱花树下走过的四位学生',alt:'樱花树下走过的四位学生',position:'50% 42%'},
 {file:'nagisa-snow.jpg',title:'雪中的渚',subtitle:'冬日坡道上的古河渚',alt:'雪中回望的古河渚',position:'50% 35%'},
 {file:'clannad-keyart.jpg',title:'主视觉',subtitle:'樱花坡道上的 CLANNAD',alt:'CLANNAD 主视觉群像',position:'50% 45%'},
 {file:'tomoyo-kick.jpg',title:'回旋踢',subtitle:'樱花飞起的瞬间',alt:'樱花中回旋踢的坂上智代',position:'50% 40%'},
 {file:'tomoyo-blossom.jpg',title:'樱花树下',subtitle:'制服与花瓣',alt:'樱花树下穿制服行走的坂上智代',position:'55% 40%'},
 {file:'clannad-classroom.jpg',title:'教室午后',subtitle:'放学后的教室',alt:'放学后教室里的 CLANNAD 角色',position:'50% 42%'},
 {file:'clannad-trio-hd.jpg',title:'三人',subtitle:'树影下的三位少女',alt:'树影下的三位 CLANNAD 少女',position:'50% 35%'},
 {file:'kyou-nagisa-dango.jpg',title:'两只团子',subtitle:'藤林杏与古河渚',alt:'抱着团子的藤林杏与古河渚',position:'50% 38%'},
 {file:'clannad-birthday.jpg',title:'生日会',subtitle:'热闹的客厅',alt:'客厅里聚在一起的 CLANNAD 角色',position:'50% 42%'},
 {file:'nagisa-dango-sky.jpg',title:'天空与团子',subtitle:'樱色天空下',alt:'樱色天空下的古河渚与团子',position:'50% 45%'},
 {file:'nagisa-tomoya.jpg',title:'并肩',subtitle:'樱花季的两个人',alt:'樱花树下的古河渚与冈崎朋也',position:'50% 42%'},
 {file:'tokiwokizamu-uta.jpg',title:'時を刻む唄',subtitle:'时间写进歌里',alt:'時を刻む唄 的封面画面',position:'50% 50%'},
 {file:'tomoyo-beach.jpg',title:'海边',subtitle:'夏日与海风',alt:'海边戴帽的坂上智代',position:'50% 42%'},
 {file:'tomoyo-portrait.png',title:'肖像',subtitle:'镜头里的坂上智代',alt:'相框中的坂上智代',position:'50% 45%'},
 {file:'tomoyo-fence.jpg',title:'坡道尽头',subtitle:'铁丝网旁的少女',alt:'铁丝网旁站立的坂上智代',position:'50% 50%'},
 {file:'mei-frame.jpg',title:'定格',subtitle:'春原芽衣的午后',alt:'相框中的春原芽衣',position:'50% 42%'}
];
const features=[
 {art:7,heroFile:'entry/clannad-group.jpg',kicker:'CLANNAD · 放学以后',title:'放学以后',copy:'放学路上，<br>五个人一起出现在树影下。'},
 {art:1,heroFile:'entry/clannad-road.jpg',kicker:'CLANNAD · 樱花坡道',title:'樱花坡道',copy:'一条开满樱花的坡道，<br>长发少女正走过去。'},
 {art:2,heroFile:'entry/clannad-stream.jpg',kicker:'CLANNAD · 夏天',title:'溪水边',copy:'夏天的溪水边，<br>紫发少女站在水里。',compact:true}
];
let featureIndex=0,artworkIndex=0,artworkTrigger=null,featureTimer=null,featurePaused=false,featureCleanup=null,featureLoad=null,featureLoadVersion=0;
let sceneIndex=-1,sceneFrame=0,sceneTimer=null,sceneStarted=false,sceneSwitch=0,scenePointerFrame=0;
let scenePointerReset=null;
const sceneMotion=matchMedia('(prefers-reduced-motion: reduce)');
let sceneAuto=localStorage.getItem('metube-scene-auto')!=='false';
function sceneRandomIndex(){
 if(artworks.length<2)return 0;
 const pick=Math.floor(Math.random()*(artworks.length-1));
 return sceneIndex<0||pick<sceneIndex?pick:pick+1;
}
function setScene(index,{manual=false,instant=false}={}){
 const next=((Number(index)||0)%artworks.length+artworks.length)%artworks.length;
 if(next===sceneIndex){updateSceneUI();return;}
 const field=$('.scene-field');if(!field){sceneIndex=next;return;}
 const frames=field.querySelectorAll('.scene-frame');if(frames.length<2){sceneIndex=next;return;}
 const token=++sceneSwitch,art=artworks[next];
 const apply=()=>{
  if(token!==sceneSwitch||!field.isConnected)return;
  const current=sceneIndex<0?0:sceneFrame,coming=sceneIndex<0?0:1-sceneFrame,frame=frames[coming];
  frame.style.backgroundImage=`url("${imagePath(art.file)}")`;
  frame.style.backgroundPosition=art.position||'50% 30%';
  if(sceneIndex>=0)frames[current].classList.remove('is-active');
  frame.classList.add('is-active');
  sceneFrame=coming;sceneIndex=next;updateSceneUI();
  if(sceneStarted)scheduleScene();
 };
 if(instant){apply();return;}
 const image=new Image();
 image.onload=()=>{image.onload=null;image.onerror=null;apply();};
 image.onerror=()=>{image.onload=null;image.onerror=null;apply();};
 image.src=imagePath(art.file);
 if(image.complete&&image.naturalWidth>0)apply();
}
function updateSceneUI(){
 const art=artworks[Math.max(0,sceneIndex)],count=$('#scene-count'),title=$('#scene-title'),status=$('#scene-picker-status'),auto=$('#scene-auto');
 if(count)count.textContent=`画面 ${String(Math.max(0,sceneIndex)+1).padStart(2,'0')} / ${String(artworks.length).padStart(2,'0')}`;
 if(title&&art)title.textContent=art.title;
 if(auto){auto.setAttribute('aria-pressed',String(sceneAuto));auto.classList.toggle('is-off',!sceneAuto);auto.setAttribute('aria-label',sceneAuto?'暂停背景自动切换':'开启背景自动切换');auto.title=sceneAuto?'自动切换已开启':'自动切换已暂停';}
 if(status)status.textContent=sceneMotion.matches?'系统已开启减少动态效果 · 仅手动切换':(sceneAuto?'自动切换已开启 · 每 22–32 秒随机更换':'自动切换已暂停 · 仍可手动切换');
 document.querySelectorAll('[data-action="scene-select"]').forEach(button=>{const active=Number(button.dataset.index)===sceneIndex;button.classList.toggle('is-current',active);button.setAttribute('aria-pressed',String(active));});
}
function scheduleScene(){
 clearTimeout(sceneTimer);sceneTimer=null;
 if(!sceneStarted||!sceneAuto||sceneMotion.matches||document.hidden)return;
 if(!$('#shell')||$('#shell').hidden)return;
 sceneTimer=setTimeout(()=>{sceneTimer=null;setScene(sceneRandomIndex());},22000+Math.random()*10000);
}
function startScene(route){
 if(!$('.scene-field'))return;
 sceneStarted=true;
 if(sceneIndex<0)setScene(route==='home'?features[featureIndex].art:Math.floor(Math.random()*artworks.length),{instant:true});
 updateSceneUI();scheduleScene();
}
function stopScene(){
 sceneStarted=false;sceneSwitch++;clearTimeout(sceneTimer);sceneTimer=null;scenePointerReset?.();
 $('.scene-field')?.classList.remove('is-lit');
}
function renderScenePicker(){
 const list=$('#scene-picker-list');if(!list)return;
 list.innerHTML=artworks.map((art,index)=>`<button type="button" class="scene-thumb" data-action="scene-select" data-index="${index}" aria-pressed="false" aria-label="切换到 ${escapeHtml(art.title)}"><img src="${imagePath(art.file)}" alt="" loading="lazy"><span class="scene-thumb-shade" aria-hidden="true"></span><span class="scene-thumb-copy"><b>${String(index+1).padStart(2,'0')}</b><strong>${escapeHtml(art.title)}</strong></span></button>`).join('');
 updateSceneUI();
}
function bindScenePointer(){
 const field=$('.scene-field');if(!field)return;
 let x=0,y=0,lastPaint=0,trailing=0;
 const paint=()=>{
  scenePointerFrame=0;
  if(!sceneStarted||document.hidden||sceneMotion.matches){leave();return;}
  const stamp=performance.now(),wait=28-(stamp-lastPaint);
  if(wait>0){trailing=setTimeout(()=>{trailing=0;paint();},wait);return;}
  lastPaint=stamp;
  field.style.setProperty('--scene-pointer-x',`${x}px`);
  field.style.setProperty('--scene-pointer-y',`${y}px`);
  field.classList.add('is-lit');
 };
 const move=event=>{
  if(!sceneStarted||document.hidden||event.pointerType==='touch'||sceneMotion.matches)return;
  x=event.clientX;y=event.clientY;
  if(scenePointerFrame||trailing)return;
  scenePointerFrame=requestAnimationFrame(paint);
 };
 const leave=()=>{
  if(scenePointerFrame){cancelAnimationFrame(scenePointerFrame);scenePointerFrame=0;}
  if(trailing){clearTimeout(trailing);trailing=0;}
  field.classList.remove('is-lit');
 };
 scenePointerReset=leave;
 document.addEventListener('pointermove',move,{passive:true});
 document.documentElement.addEventListener('pointerleave',leave);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();});
}
function circularSeal(){return `<div class="rb-seal" aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false"><defs><path id="rb-seal-track" d="M50 50m-36 0a36 36 0 1 1 72 0a36 36 0 1 1-72 0"></path></defs><circle class="rb-seal-plate" cx="50" cy="50" r="48"></circle><circle class="rb-seal-hair" cx="50" cy="50" r="45"></circle><circle class="rb-seal-hair" cx="50" cy="50" r="27"></circle><g class="rb-seal-orbit"><text class="rb-seal-text"><textPath href="#rb-seal-track" startOffset="0">精选放映 · 本地片单 · MEITU · CLANNAD ·</textPath></text></g></svg><span class="rb-seal-core">${icon('film')}</span></div>`;}
function featureContent(index){
 const f=features[index],a=artworks[f.art];
 return `<img class="spotlight-image" data-art="${f.art}" src="${imagePath(f.heroFile||a.file)}" alt="" fetchpriority="high"><div class="spotlight-shade"></div><a class="mobile-hero-brand" href="#home" aria-label="MeTube 首页"><img src="static/images/logo.svg" alt=""><span>MeTube</span></a><div class="spotlight-wordmark" aria-hidden="true"><strong>MeTube</strong><small>本地视频库</small></div><div class="spotlight-copy"><span class="glass-light" aria-hidden="true"><i></i><i></i><i></i></span><span class="glass-cursor" aria-hidden="true"></span><span class="glass-sheen" aria-hidden="true"></span><span class="glass-edge" aria-hidden="true"></span><div class="glass-stage-index" aria-hidden="true"><span>正在放映</span><strong>0${index+1}</strong><small>MeTube · CLANNAD</small></div><span class="spotlight-kicker"><i></i>${f.kicker}</span><h2 data-text-pressure>${f.title}</h2><p>${f.copy}</p><div class="spotlight-actions"><a href="#library" class="button primary" data-magnet>${icon('play')}去视频库</a><button class="spotlight-preview" data-action="artwork" data-index="${f.art}">${icon('expand')}看大图</button></div></div>`;
}
function cancelFeatureLoad(){featureLoadVersion++;if(featureLoad){featureLoad.onload=null;featureLoad.onerror=null;featureLoad=null;}}
function syncFeatureCompact(index){
 $('.spotlight')?.classList.toggle('is-compact',Boolean(features[index]?.compact));
}
function changeFeature(index){
 const next=(index+features.length)%features.length,content=$('#feature-content');if(!content)return;
 clearTimeout(featureTimer);featureTimer=null;$('.spotlight')?.classList.remove('is-cycling','is-glass-active');
 cancelFeatureLoad();if(next===featureIndex){scheduleFeature();return;}
 const version=featureLoadVersion,image=new Image();featureLoad=image;
 image.onload=()=>{
  if(version!==featureLoadVersion||!content.isConnected||$('#feature-content')!==content)return;
  featureLoad=null;image.onload=null;image.onerror=null;featureIndex=next;
  syncFeatureCompact(featureIndex);
  window.meTubeMagnet?.unmount(content);window.meTubeTextPressure?.unmount();content.innerHTML=featureContent(featureIndex);window.meTubeMagnet?.mount(content);window.meTubeTextPressure?.mount($('#main'));
  $('#feature-count').textContent=`0${featureIndex+1} / 0${features.length}`;
  document.querySelectorAll('[data-action="feature-select"]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===featureIndex)));scheduleFeature();
 };
 image.onerror=()=>{if(version!==featureLoadVersion)return;featureLoad=null;image.onload=null;image.onerror=null;scheduleFeature();};
 image.src=imagePath(features[next].heroFile||artworks[features[next].art].file);
 if(image.complete&&image.naturalWidth>0)image.onload?.();
}
function scheduleFeature(){
 clearTimeout(featureTimer);featureTimer=null;
 const hero=$('.spotlight');if(!hero)return;
 hero.classList.remove('is-cycling');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(reduced)hero.classList.remove('is-glass-active');
 const button=hero.querySelector('[data-action="feature-pause"]');
 if(button){button.setAttribute('aria-pressed',String(featurePaused));button.setAttribute('aria-label',featurePaused?'继续自动轮播':'暂停自动轮播');button.innerHTML=featurePaused?icon('play'):'<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" fill="none" stroke="currentColor" stroke-width="2"/></svg>';}
 if(featurePaused||document.hidden||reduced||hero.matches(':hover,:focus-within'))return;
 void hero.offsetWidth;hero.classList.add('is-cycling');
 featureTimer=setTimeout(()=>changeFeature(featureIndex+1),8000);
}
function startFeatureAutoplay(){
 featureCleanup?.();const hero=$('.spotlight');if(!hero)return;
 window.meTubeHomeRays?.mount(hero.querySelector('.home-rays'));
 window.meTubeHomeGlass?.mount(hero.querySelector('.home-glass-slot'));
 window.meTubeHomeInteraction?.mount($('#main'));
 const stop=()=>{clearTimeout(featureTimer);featureTimer=null;hero.classList.remove('is-cycling');};
 const key=event=>{if(event.target.matches('input,textarea,select'))return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();changeFeature(featureIndex+(event.key==='ArrowLeft'?-1:1));}};
 const focusOut=event=>{if(!hero.contains(event.relatedTarget))scheduleFeature();};
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 const glassMove=event=>{
  if(event.pointerType==='touch'||motion.matches)return;
  const copy=hero.querySelector('.spotlight-copy');if(!copy)return;
  const rect=copy.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
  if(x<0||y<0||x>rect.width||y>rect.height){hero.classList.remove('is-glass-active');return;}
  copy.style.setProperty('--glass-x',`${x.toFixed(0)}px`);copy.style.setProperty('--glass-y',`${y.toFixed(0)}px`);hero.classList.add('is-glass-active');
 };
 const glassLeave=()=>hero.classList.remove('is-glass-active');
 hero.addEventListener('pointerenter',stop);hero.addEventListener('pointerleave',scheduleFeature);hero.addEventListener('pointerleave',glassLeave);hero.addEventListener('pointermove',glassMove,{passive:true});hero.addEventListener('focusin',stop);hero.addEventListener('focusout',focusOut);hero.addEventListener('keydown',key);document.addEventListener('visibilitychange',scheduleFeature);motion.addEventListener('change',scheduleFeature);
 featureCleanup=()=>{stop();cancelFeatureLoad();window.meTubeHomeRays?.unmount();window.meTubeHomeGlass?.unmount();window.meTubeHomeInteraction?.unmount($('#main'));window.meTubeHeroPixels?.cancel($('#feature-content'));hero.classList.remove('is-glass-active');hero.removeEventListener('pointerenter',stop);hero.removeEventListener('pointerleave',scheduleFeature);hero.removeEventListener('pointerleave',glassLeave);hero.removeEventListener('pointermove',glassMove);hero.removeEventListener('focusin',stop);hero.removeEventListener('focusout',focusOut);hero.removeEventListener('keydown',key);document.removeEventListener('visibilitychange',scheduleFeature);motion.removeEventListener('change',scheduleFeature);featureCleanup=null;};scheduleFeature();
}
function showArtwork(index,trigger,origin){artworkIndex=(index+artworks.length)%artworks.length;let d=$('#artwork-dialog');if(!d){d=document.createElement('dialog');d.id='artwork-dialog';d.className='artwork-dialog';d.setAttribute('aria-labelledby','artwork-title');d.innerHTML=`<div class="artwork-header"><div><span class="artwork-eyebrow">画面收藏</span><h2 id="artwork-title"></h2></div><button class="round-control" data-close="artwork-dialog" aria-label="关闭图片预览">${icon('close')}</button></div><div class="artwork-stage"><button class="round-control artwork-prev" data-action="artwork-prev" aria-label="上一张图片">${icon('left')}</button><img id="artwork-image" alt=""><button class="round-control artwork-next" data-action="artwork-next" aria-label="下一张图片">${icon('right')}</button></div><div class="artwork-footer"><p id="artwork-description"></p><span id="artwork-count" aria-live="polite"></span><a id="artwork-download" class="button" download>${icon('download')}保存原图</a></div>`;d.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();showArtwork(artworkIndex+(e.key==='ArrowLeft'?-1:1));}});d.addEventListener('close',()=>{window.meTubeArtworkPixels?.cancel(d.querySelector('.artwork-stage'));if(artworkTrigger?.isConnected)artworkTrigger.focus();});d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});document.body.append(d);}const a=artworks[artworkIndex];$('#artwork-image').src=imagePath(a.file);$('#artwork-image').alt=a.alt;$('#artwork-title').textContent=a.title;$('#artwork-description').textContent=a.subtitle;$('#artwork-count').textContent=`${artworkIndex+1} / ${artworks.length}`;$('#artwork-download').href=imagePath(a.file);if(!d.open){artworkTrigger=trigger||document.activeElement;d.showModal();}window.meTubeArtworkPixels?.reveal(d.querySelector('.artwork-stage'),$('#artwork-image'),origin);}
window.meTubeArtwork={open:showArtwork};
let toastTimer;
function toast(message,error=false){if(window.meTubeFeedback){clearTimeout(toastTimer);window.meTubeFeedback.show(message,error);return;}const el=$('#toast');el.textContent=message;el.classList.toggle('error',error);el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,4000);}
async function api(path,options={},isCurrent=()=>true){
 const session=sessionScope();
 const headers={...(options.headers||{})};if(options.body&&!(options.body instanceof FormData))headers['Content-Type']='application/json';
 if(options.method&&!['GET','HEAD'].includes(options.method))headers['X-CSRF-Token']=state.csrf;
 let response;
 try{response=await fetch(`${base}/api${path}`,{...options,headers});}
 catch{throw new Error('暂时无法连接 MeTube，请确认本地服务已启动后重试。');}
 const data=await response.json().catch(()=>({message:'服务器响应异常'}));
 if(!response.ok){if(response.status===401&&!path.startsWith('/auth/')&&session===sessionScope()&&isCurrent()){state.user=null;showAuth();}throw new Error(data.message||`请求失败 (${response.status})`);}
 if(session===sessionScope()&&['POST','PUT','DELETE'].includes(options.method)&&/^\/(?:videos(?:\/\d+|\/import)?|admin\/categories(?:\/\d+)?)$/.test(path))invalidateCategories();
 return data;
}
const routeApi=current=>(path,options={})=>api(path,options,current);
const json=(method,body)=>({method,body:JSON.stringify(body)});
function showAuth(){window.meTubeMediaIntegrity?.unmount();window.meTubePersonalBackup?.unmount();window.meTubeAnimeWatchPlan?.unmount();window.meTubePersonalCheckpoints?.unmount();window.meTubeVideoWorkspace?.unmount();window.meTubePersonalSearch?.unmount();window.meTubeWorkspaceTransfer?.unmount();window.meTubeClipCollections?.unmount();window.meTubeMediaCatalog?.unmount();window.meTubeSegmentPlayer?.unmount();window.meTubeSubtitleWorkbench?.unmount();cancelAuthJob();resetRouteDialogs();window.meTubeGlass?.close?.(false);window.meTubeBatchImport?.reset?.();window.meTubeFingerprints?.reset?.();window.meTubeHoldConfirm?.close?.();cancelVideoUpload();state.creatorUsers=null;window.meTubeDemoMedia?.unmount();state.routeVersion++;invalidateCategories();state.categories=[];state.homeVideos=[];window.meTubeGlobalSearch?.close(true);state.lastViewHash=null;window.meTubeLineSidebar?.unmount();window.meTubeEntryDialog?.reset();$('#entry-stage').hidden=false;window.meTubeChips?.unmount($('#main'));window.meTubePreview?.unmount($('#main'));window.meTubeFolders?.unmount($('#main'));state.playlistDragCleanup?.();state.playlistDragCleanup=null;window.meTubeDepth?.unmount($('#main'));window.meTubeOrbit?.unmount($('#main'));window.meTubeCategories?.unmount($('#main'));window.meTubeHolo?.unmount($('#main'));window.meTubeRadar?.unmount($('#main'));window.meTubeChroma?.unmount($('#main'));window.meTubeLattice?.unmount($('#main'));window.meTubeLanyard?.unmount($('#main'));window.meTubeDecrypt?.unmount($('#main'));window.meTubeShinyTitle?.unmount($('#main'));window.meTubeCardSwap?.unmount($('#main'));window.meTubeBounceCards?.unmount($('#main'));window.meTubeRollingGallery?.unmount($('#main'));window.meTubeImageTrail?.unmount($('#main'));window.meTubeMagnet?.unmount($('#main'));window.meTubeGlare?.unmount($('#main'));window.meTubeScrollReveal?.unmount($('#main'));window.meTubeCountRoll?.unmount($('#main'));window.meTubeRotatingText?.unmount($('#main'));window.meTubeScreeningPetals?.unmount($('#main'));window.meTubeScreeningStage?.unmount($('#main'));window.meTubeScreeningReel?.unmount($('#main'));window.meTubeScreeningStars?.unmount($('#main'));window.meTubeScreeningTheater?.unmount($('#main'));window.meTubeCloud?.unmount();window.meTubeAnime?.unmount();unmountExtraFx();featureCleanup?.();stopScene();clearTimeout(featureTimer);window.meTubeMusic.leave();window.meTubeMusic.setAccount(null);if(state.playerCleanup){state.playerCleanup();state.playerCleanup=null;}$('#shell').hidden=true;document.body.dataset.page='auth';$('#auth-page').hidden=false;$('#entry-panel').hidden=true;$('#entry-panel-scrim').hidden=true;$('#entry-fallback').hidden=true;if(window.meTubeEntry){try{window.meTubeEntry.mount($('#entry-stage'),{onPrimary:()=>openEntryForm('login'),onRegister:()=>openEntryForm('register'),onError:()=>{$('#entry-stage').hidden=true;$('#entry-fallback').hidden=false;}});}catch{$('#entry-fallback').hidden=false;}}else{$('#entry-fallback').hidden=false;}if($('#auth-page').dataset.reducedMotion!=='true')window.meTubeMagnet?.mount($('#auth-page'));window.meTubeSpecular?.mount($('#auth-page'));document.title='登录 · MeTube';closePopovers();syncLoginBgm();}
function showShell(){window.meTubeEntryDialog?.reset();window.meTubeEntry?.unmount();$('#entry-panel').hidden=true;$('#entry-panel-scrim').hidden=true;window.meTubeMagnet?.unmount($('#auth-page'));window.meTubeGlare?.unmount($('#auth-page'));stopLoginBgm();window.meTubeMusic.setAccount(state.user.id);window.meTubeMusic.enter();$('#auth-page').hidden=true;$('#shell').hidden=false;$('#admin-nav').hidden=state.user.role!=='ADMIN';$('#user-button').textContent=state.user.username.slice(0,1).toUpperCase();$('#menu-username').textContent=state.user.username;window.meTubeLineSidebar?.mount(document);}
function closePopovers(except=null){['notification-panel','account-menu','scene-picker'].forEach(id=>{if(id===except)return;const el=$('#'+id);if(el)el.hidden=true;});$('.notification-trigger')?.setAttribute('aria-expanded',String(except==='notification-panel'));$('#user-button')?.setAttribute('aria-expanded',String(except==='account-menu'));$('#scene-picker-toggle')?.setAttribute('aria-expanded',String(except==='scene-picker'));}
function setTheme(dark){document.body.classList.toggle('theme-dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light';localStorage.setItem('metube-theme2',dark?'dark':'light');const button=$('#theme-toggle');if(button){button.setAttribute('aria-label',dark?'切换浅色模式':'切换深色模式');button.title=dark?'切换浅色模式':'切换深色模式';}const menuButton=$('#account-menu [data-action="toggle-theme"]');if(menuButton)menuButton.textContent=dark?'切换浅色模式':'切换深色模式';}
function syncMotionControls(){
 const motion=window.meTubeMotion;if(!motion)return;
 const mode=motion.mode,reduced=motion.effective==='reduced';
 const toggle=$('#motion-toggle');
 if(toggle){toggle.setAttribute('aria-pressed',String(!reduced));toggle.setAttribute('aria-label',reduced?'开启动效':'减弱动效');toggle.title=reduced?'开启动效':'减弱动效';}
 for(const name of ['auto','full','reduced']){const button=$(`#motion-menu-${name}`);if(button)button.setAttribute('aria-pressed',String(mode===name));}
 const note=$('#motion-menu-note');
 if(note)note.textContent=mode==='auto'?(motion.systemReduced?'系统动画已关闭 · 当前减弱':'跟随系统 · 当前完整'):(mode==='full'?'已强制开启完整动效':'已强制减弱动效');
 const notice=$('#motion-notice');
 if(notice)notice.hidden=!(mode==='auto'&&motion.systemReduced);
 const auth=$('#auth-page');
 if(auth)auth.dataset.reducedMotion=String(reduced);
 try{window.meTubeEntry?.setReducedMotion(reduced);}catch{}
}
function togglePopover(id){const el=$('#'+id);if(!el)return;const open=el.hidden;closePopovers(open?id:null);el.hidden=!open;if(open)window.meTubeAnimatedList?.enter(el);if(open&&id==='scene-picker'){updateSceneUI();window.meTubeAnimatedList?.enter($('#scene-picker-list'));}}
let bgmFadeTimer;
function syncLoginBgm(){const audio=$('#login-bgm'),button=$('#bgm-toggle'),label=$('#bgm-label');if(!audio||!button||!label)return;if(window.meTubeCleanPreview){button.hidden=true;audio.pause();return;}const playing=!audio.paused;button.setAttribute('aria-pressed',String(playing));button.setAttribute('aria-label',playing?'暂停永夜抄背景音乐':'播放永夜抄背景音乐');label.textContent=playing?'暂停《永夜抄》':'播放《永夜抄》';}
async function toggleLoginBgm(){const audio=$('#login-bgm');if(!audio||window.meTubeCleanPreview)return;clearInterval(bgmFadeTimer);if(!audio.paused){audio.pause();syncLoginBgm();return;}if(!audio.src)audio.src=`${base}/static/audio/login-bgm.mp3`;audio.volume=.32;try{await audio.play();syncLoginBgm();}catch{$('#bgm-label').textContent='音频暂时无法播放';toast('背景音乐加载失败，请刷新页面后重试。',true);setTimeout(syncLoginBgm,2600);}}
function stopLoginBgm(){const audio=$('#login-bgm');if(!audio||audio.paused){syncLoginBgm();return;}clearInterval(bgmFadeTimer);const initial=audio.volume||.32;let step=0;bgmFadeTimer=setInterval(()=>{step++;audio.volume=Math.max(0,initial*(1-step/18));if(step>=18){clearInterval(bgmFadeTimer);audio.pause();audio.currentTime=0;audio.volume=.32;syncLoginBgm();}},50);}
function setAuthMode(register){state.register=register;const setup=register&&state.needsSetup;$('#auth-title').textContent=setup?'首次设置 · 创建管理员账号':register?'创建你的 MeTube 账号':'欢迎回来';$('#auth-subtitle').textContent=setup?'此设备尚未创建账号。空库中第一个注册账号将成为管理员，请设置自己的用户名和密码。':register?'注册后可以上传视频、建播放列表、收藏和记录进度。':'登录后查看自己的视频、收藏和播放记录。';$('#auth-submit').textContent=setup?'创建账号并开始使用':register?'注册':'登录';$('#auth-switch-text').textContent=register?'已经有账号？':'还没有账号？';$('#auth-toggle').textContent=register?'立即登录':'创建账号';$('#auth-form').elements.password.autocomplete=register?'new-password':'current-password';$('#auth-error').textContent='';}
function openEntryForm(mode){if($('#auth-submit').disabled)return;setAuthMode(mode==='register');if(window.meTubeEntryDialog)return window.meTubeEntryDialog.open();const p=$('#entry-panel'),s=$('#entry-panel-scrim');p.hidden=false;s.hidden=false;p.classList.add('is-open');s.classList.add('is-open');window.meTubeEntry?.setFormOpen(true);$('#auth-form').elements.username.focus();}
function closeEntryForm(){if($('#auth-submit').disabled)return;if(window.meTubeEntryDialog)return window.meTubeEntryDialog.close();for(const id of ['entry-panel','entry-panel-scrim']){$(`#${id}`).hidden=true;$(`#${id}`).classList.remove('is-open');}window.meTubeEntry?.setFormOpen(false);}
async function refreshSession(current=()=>true,signal){const s=await api('/auth/me',{signal},current);if(!current())return;state.user=s.user;state.csrf=s.csrf;state.needsSetup=!s.user&&s.needsSetup===true;window.meTubeCleanPreview=s.cleanMode===true;document.documentElement.dataset.cleanPreview=String(window.meTubeCleanPreview);window.meTubeMusic?.setCleanPreview?.(window.meTubeCleanPreview);}
function showInitialAuth(){showAuth();if(state.needsSetup)openEntryForm('register');}
async function refreshCategories(){const scope=sessionScope();if(!scope)return;const current=()=>scope===sessionScope();const result=categoriesCache?await categoriesCache.get(scope,()=>api('/categories',{},current)):{value:await api('/categories',{},current)};if(!current()||(categoriesCache&&!categoriesCache.current(scope,result.token)))return;const data=result.value;if(!Array.isArray(data))throw new Error('分类响应异常');if(state.categories===data)return;state.categories=data;$('#upload-category').innerHTML=state.categories.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');window.meTubeLogoLoop?.sync(state.categories);}
function routeParts(){const [path,query]=location.hash.slice(1).split('?');const parts=(path||'home').split('/');if(parts[0]==='anime'&&parts[1]==='series'&&parts[2])return {route:'animeDetail',id:parts[2],params:new URLSearchParams(query||'')};const [route,id]=parts;return {route:titles[route]?route:'home',id,params:new URLSearchParams(query||'')};}
const mediaVideos=new Map(),durationCache=new Map();
function durationKey(v){return `metube-duration:${v.id}:${v.fileSize}:${dateText(v.uploadTime)}`;}
function videoDuration(v){const key=durationKey(v);let duration=durationCache.get(key);if(!duration)try{duration=Number(localStorage.getItem(key));}catch{}return Number.isFinite(duration)&&duration>0?duration:0;}
function rememberDuration(v,duration){if(!Number.isFinite(duration)||duration<=0)return;durationCache.set(durationKey(v),duration);try{localStorage.setItem(durationKey(v),String(duration));}catch{}}
function updateDuration(v,duration){
 document.querySelectorAll(`[data-duration="${v.id}"]`).forEach(el=>el.textContent=duration?timeText(duration):'时长未知');
 document.querySelectorAll(`[data-watch-time="${v.id}"]`).forEach(el=>el.textContent=`已观看 ${timeText(Number(el.dataset.progress)||0)}${duration?' / '+timeText(duration):''}`);
 document.querySelectorAll(`[data-watch-progress="${v.id}"]`).forEach(el=>{el.hidden=!duration;if(duration){el.max=duration;el.value=Math.min(duration,Number(el.dataset.progress)||0);}});
 document.querySelectorAll(`[data-cover-progress="${v.id}"]`).forEach(el=>{const progress=Math.max(0,Number(el.dataset.progress)||0);const percent=duration?Math.min(100,progress/duration*100):0;el.classList.toggle('is-pending',!duration);el.max=100;el.value=percent;});
}
function hydrateDurations(){
 const videos=[...new Map([...mediaVideos,...(state.homeVideos||[]).map(v=>[v.id,v])]).values()],pending=[];let cancelled=false;const cancels=new Set();
 state.metadataCleanup=()=>{cancelled=true;for(const cancel of [...cancels])cancel();};
 for(const v of videos){const duration=videoDuration(v);if(duration)updateDuration(v,duration);else pending.push(v);}
 function inspect(v){return new Promise(resolve=>{const probe=document.createElement('video');probe.preload='metadata';probe.muted=true;let settled=false,timer;const finish=duration=>{if(settled)return;settled=true;clearTimeout(timer);cancels.delete(cancel);probe.onloadedmetadata=null;probe.onerror=null;probe.removeAttribute('src');probe.load();if(!cancelled){if(duration)rememberDuration(v,duration);updateDuration(v,duration);}resolve();};const cancel=()=>finish(0);cancels.add(cancel);probe.onloadedmetadata=()=>finish(Number.isFinite(probe.duration)?probe.duration:0);probe.onerror=()=>finish(0);timer=setTimeout(cancel,12000);probe.src=`${base}/api/videos/${v.id}/stream`;});}
 async function worker(){while(!cancelled&&pending.length)await inspect(pending.shift());}
 void Promise.all([worker(),worker()]);
}
/* The framing hints are data, not markup styling: this site's CSP is style-src 'self',
 * so a style attribute parsed out of a template is dropped whole and logs a security
 * error, while the same declaration written through CSSOM applies. */
function hydrateArtFraming(root){for(const img of root.querySelectorAll('img[data-art-position]'))img.style.objectPosition=img.dataset.artPosition;}
function creatorMembers(v){
 const names=String(v?.creatorNames||'').split(',').map(name=>name.trim()).filter(Boolean);
 const ids=String(v?.creatorIds||'').split(',').map(id=>Number(id));
 if(!names.length)return [{id:Number(v?.userId)||0,name:v?.username||''}];
 return names.map((name,index)=>({id:Number.isFinite(ids[index])&&ids[index]>0?ids[index]:Number(v?.userId)||0,name}));
}
function creatorByline(v){
 return creatorMembers(v).map(member=>member.id?`<a class="creator-link" href="#user/${member.id}">${escapeHtml(member.name)}</a>`:`<span>${escapeHtml(member.name)}</span>`).join(' <span class="creator-x" aria-hidden="true">×</span> ');
}
function videoCard(v,{compact=false,showAvatar=true,showProgress=true,showCoverRepair=false,playlistId=null,queueQuery='',selectable=false,current=false,history=false}={}){
 mediaVideos.set(v.id,v);const duration=videoDuration(v),progress=Math.max(0,Number(v.progress)||0),percent=duration?Math.min(100,progress/duration*100):0;const watchHref=escapeHtml(`#watch/${v.id}${playlistId?`?playlist=${playlistId}`:(queueQuery?`?${queueQuery}`:'')}`);
 const progressBar=showProgress&&progress>0?`<progress class="cover-progress ${duration?'':'is-pending'}" data-cover-progress="${v.id}" data-progress="${progress}" max="100" value="${percent}" aria-label="已观看 ${timeText(progress)}"></progress>`:'';
 if(compact)return `<article class="video-card compact-card${current?' is-current':''}" data-video-id="${v.id}"${current?' aria-current="true"':''}><a class="cover" href="${watchHref}" aria-label="播放 ${escapeHtml(v.title)}"><img src="${coverUrl(v)}" alt="${escapeHtml(v.title)} 封面" loading="lazy"><span class="play">${icon('play')}</span>${current?'<span class="now-playing">正在播放</span>':''}<span class="cover-duration" data-duration="${v.id}">${duration?timeText(duration):'--:--'}</span>${progressBar}</a><div class="video-copy"><div class="video-title-row"><h3><a href="${watchHref}" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</a></h3>${videoMenu(v,{history})}</div><p class="video-author">${creatorByline(v)}</p><p>${v.playCount} 次观看 · ${dateText(v.uploadTime)}</p></div></article>`;
 const repair=showCoverRepair&&!v.hasCover?`<button type="button" class="cover-repair" data-action="repair-cover" data-id="${Number(v.id)}" aria-label="为 ${escapeHtml(v.title)} 生成封面">生成封面</button>`:'';
 const selectChip=selectable?`<button type="button" class="card-select-chip" data-action="select-toggle" data-id="${v.id}" aria-pressed="false" aria-label="选择 ${escapeHtml(v.title)}">${icon('check')}</button>`:'';
 return `<article class="video-card" data-video-id="${v.id}">${selectChip}<a class="cover" data-preview-src="${base}/api/videos/${v.id}/stream" href="${watchHref}" aria-label="播放 ${escapeHtml(v.title)}"><img src="${coverUrl(v)}" alt="${escapeHtml(v.title)} 封面" loading="lazy"><span class="play">${icon('play')}</span><span class="cover-duration" data-duration="${v.id}">${duration?timeText(duration):'--:--'}</span>${progressBar}</a><div class="card-quick-actions" role="group" aria-label="${escapeHtml(v.title)} 的快捷操作">${savedAction(v,'watch-later',false,true)}${savedAction(v,'favorite',false,true)}</div>${repair}<div class="video-details">${showAvatar?`<span class="creator-avatar" aria-hidden="true">${escapeHtml(v.username.slice(0,1).toUpperCase())}</span>`:''}<div class="video-copy"><div class="video-title-row"><h3><a href="${watchHref}" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</a></h3>${videoMenu(v,{history})}</div><p class="video-author">${creatorByline(v)}</p><p>${v.playCount} 次观看 · ${dateText(v.uploadTime)}</p><span class="video-category">${escapeHtml(v.categoryName)}</span></div></div></article>`;
}
function savedActionLabel(kind,value){return kind==='favorite'?(value?'已收藏':'收藏'):(value?'已加入稍后观看':'稍后观看');}
function savedAction(v,kind,menu=false,quick=false){const value=kind==='favorite'?!!v.favorite:!!v.watchLater;const label=(menu||quick)&&value?(kind==='favorite'?'取消收藏':'从稍后观看移除'):savedActionLabel(kind,value);return `<button type="button" class="${quick?'card-quick-action':menu?'card-save-action':'button watch-save-action'} ${value?'is-saved':''}" data-action="${kind}" data-id="${v.id}" data-value="${value}"${quick?` data-video-title="${escapeHtml(v.title)}" aria-label="${label}：${escapeHtml(v.title)}" title="${label}"`:''} aria-pressed="${value}">${icon(kind==='favorite'?'heart':'clock')}<span>${label}</span></button>`;}
function videoMenu(v,{history=false}={}){return `<details class="video-menu"><summary aria-label="${escapeHtml(v.title)} 的更多操作" title="更多操作">${icon('more')}</summary><div class="video-menu-content" aria-label="视频操作">${savedAction(v,'watch-later',true)}${savedAction(v,'favorite',true)}<button type="button" class="card-save-action" data-action="playlist-add" data-id="${v.id}">${icon('playlist')}<span>加入播放列表</span></button>${history?`<button type="button" class="card-save-action danger" data-action="remove-history" data-id="${v.id}">${icon('close')}<span>从历史移除</span></button>`:''}</div></details>`;}
function closeVideoMenus(except){document.querySelectorAll('.video-menu[open],.watch-manage[open]').forEach(menu=>{if(menu!==except)menu.open=false;});}
function syncFollow(id,value,followers){
 const uid=Number(id);
 document.querySelectorAll(`[data-action="follow"][data-id="${uid}"]`).forEach(button=>{
  button.dataset.value=String(value);button.setAttribute('aria-pressed',String(value));button.classList.toggle('is-following',value);
  button.innerHTML=`${icon(value?'heart':'plus')}<span>${value?'已关注':'关注'}</span>`;
 });
 if(followers!==undefined&&followers!==null)document.querySelectorAll(`[data-followers-for="${uid}"]`).forEach(el=>{el.textContent=countText(followers);el.dataset.count=String(followers);});
}
function syncSavedAction(id,kind,value){
 const field=kind==='favorite'?'favorite':'watchLater';const video=mediaVideos.get(Number(id));if(video)video[field]=value;if(state.watching?.id===Number(id))state.watching[field]=value;
 document.querySelectorAll(`[data-action="${kind}"][data-id="${Number(id)}"]`).forEach(button=>{button.dataset.value=String(value);button.setAttribute('aria-pressed',String(value));button.classList.toggle('is-saved',value);const quick=button.classList.contains('card-quick-action'),menu=quick||button.classList.contains('card-save-action'),label=menu&&value?(kind==='favorite'?'取消收藏':'从稍后观看移除'):savedActionLabel(kind,value);button.innerHTML=`${icon(kind==='favorite'?'heart':'clock')}<span>${label}</span>`;if(quick){button.title=label;button.setAttribute('aria-label',`${label}：${button.dataset.videoTitle}`);}if(kind==='favorite'&&value){button.classList.remove('is-pulsing');void button.offsetWidth;button.classList.add('is-pulsing');setTimeout(()=>button.classList.remove('is-pulsing'),600);}});
}
// One request per video and state prevents shortcut/menu duplicates racing.
const savedJobs=new Set();
async function changeSavedVideo(id,kind,value){
 if(!state.user)return false;const userId=state.user.id,csrf=state.csrf,isCurrent=()=>state.user?.id===userId&&state.csrf===csrf;
 const key=`${userId}:${csrf}:${Number(id)}:${kind}`;if(savedJobs.has(key))return false;
 savedJobs.add(key);const buttons=[...document.querySelectorAll(`[data-action="${kind}"][data-id="${Number(id)}"]`)];
 const disabled=buttons.map(button=>button.disabled);buttons.forEach(button=>{button.disabled=true;button.setAttribute('aria-busy','true');});
 try{await api(`/videos/${Number(id)}/${kind}`,{method:value?'PUT':'DELETE'},isCurrent);if(!isCurrent())return false;syncSavedAction(id,kind,value);return true;}
 catch(error){if(!isCurrent())return false;throw error;}
 finally{savedJobs.delete(key);buttons.forEach((button,i)=>{button.disabled=disabled[i];button.removeAttribute('aria-busy');});}
}
function radarPanel(query){const safe=escapeHtml(query);return `<div class="radar-empty-visual" data-radar data-radar-query="${safe}" aria-hidden="true"><div class="radar-scope"><span class="radar-fallback"></span><canvas class="radar-canvas"></canvas><span class="radar-hud radar-hud-top">本地搜索</span><span class="radar-hud radar-hud-bottom">没有找到结果</span></div><span class="radar-query"><b>${safe}</b><i>/</i>没有匹配</span></div>`;}
function emptyArt(){return `<div class="empty-visual" data-bounce-cards aria-hidden="true">${[['heart','rose',-34,5,-12],['music','ink',0,-4,0],['folder','amber',34,5,12]].map(([glyph,tone,x,y,r])=>`<span class="bounce-card bounce-card--${tone}" data-bounce-card data-x="${x}" data-y="${y}" data-rotate="${r}"><span class="bounce-card-face">${icon(glyph)}</span></span>`).join('')}<span class="empty-icon">${icon('film')}</span></div>`;}
function empty(title='MeTube 里还没有视频',description='上传一段本地视频试试。',upload=true,visual=''){return `<div class="empty${visual?' empty-radar':''}">${visual||emptyArt()}<h3>${title}</h3><p>${description}</p>${upload?`<button class="button primary" data-action="upload">${icon('plus')}上传第一个视频</button>`:`<a class="button" href="#library">浏览视频库 ${icon('arrow')}</a>`}</div>`;}
function depthGallery(content,kind='video',gridClass='video-grid',label='视频选择',holo=false,sourceAttrs=''){return `<div class="depth-browser" data-depth-kind="${kind}" data-depth-label="${escapeHtml(label)}"${holo?' data-holo':''}><div class="depth-island"></div><div class="depth-source ${gridClass}"${sourceAttrs?` ${sourceAttrs}`:''}>${content}</div></div>`;}
function cards(items,emptyTitle,emptyDescription,upload,holo=false,visual='',history=false){return items.length?depthGallery(items.map(v=>videoCard(v,{showCoverRepair:upload,history})).join(''),'video','video-grid','视频选择',holo):empty(emptyTitle,emptyDescription,upload,visual);}
function collectionCards(items,emptyTitle,emptyDescription,upload,holo,queueQuery,visual,history){return items.length?depthGallery(items.map(v=>videoCard(v,{showCoverRepair:upload,history,queueQuery,selectable:true})).join(''),'video','video-grid','视频选择',holo):empty(emptyTitle,emptyDescription,upload,visual);}
function adminRoleCell(u){
 const chip=`<span class="admin-chip ${u.role==='ADMIN'?'is-admin':''}">${u.role==='ADMIN'?'管理员':'普通用户'}</span>`;
 if(u.id===state.user.id)return chip;
 return `<span class="rubber-segment" role="radiogroup" aria-label="${escapeHtml(u.username)} 的角色" data-rubber-segment data-active="${u.role==='ADMIN'?1:0}"><span class="rubber-segment__pill" aria-hidden="true"></span>${[['普通用户','USER'],['管理员','ADMIN']].map(([label,role])=>{const active=u.role===role;return `<button type="button" class="rubber-segment__item" role="radio" tabindex="${active?0:-1}" aria-checked="${active}"${active?' data-lit="true"':''}${active?'':` data-action="user-role" data-id="${u.id}" data-role="${u.role}" data-enabled="${u.enabled}"`}>${label}</button>`;}).join('')}</span>`;
}
function adminStatusCell(u){
 const chip=`<span class="admin-chip ${u.enabled?'is-on':'is-off'}">${u.enabled?'正常':'已停用'}</span>`;
 if(u.id===state.user.id)return chip;
 return `<button type="button" class="squish-switch" role="switch" aria-checked="${u.enabled}" aria-label="${escapeHtml(u.username)} 的账号状态" data-squish-switch data-action="user-toggle" data-id="${u.id}" data-role="${u.role}" data-enabled="${u.enabled}"${u.enabled?' data-on':''}><span class="squish-switch__track"><span class="squish-switch__thumb"></span></span></button><span class="admin-status-label">${u.enabled?'正常':'已停用'}</span>`;
}
function adminPanel(toolbar,table){return `<div class="admin-panel" data-admin-panel><div class="admin-table-toolbar">${toolbar}</div><div class="table-wrap admin-table-wrap">${table}</div></div>`;}
function statsView(s,admin=false){
 if(admin){
  const total=Number(s.diskTotal)||0,free=Number(s.diskFree)||0,used=total?Math.min(100,Math.max(0,(total-free)/total*100)):0;
  const disk=total?`磁盘已用 ${used.toFixed(0)}% · 剩余 ${sizeText(free)}`:'磁盘信息不可用';
  return `<div class="stats bento" data-magic-bento><div class="stat stat-plays"><span class="stat-label">累计播放</span><strong data-count="${s.plays??0}">${s.plays??0}</strong><span class="stat-icon">▷</span></div><div class="stat stat-bytes"><span class="stat-label">存储空间</span><strong>${sizeText(Number(s.bytes))}</strong><div class="slosh" data-fill="${used.toFixed(1)}" role="img" aria-label="${escapeHtml(disk)}"><i></i></div><div class="ram-bar" data-fill="${used.toFixed(1)}" aria-hidden="true"></div><small><span class="ram-label">本地磁盘</span>${escapeHtml(disk)}</small></div><div class="stat stat-users"><span class="stat-label">注册用户</span><strong data-count="${s.users??0}">${s.users??0}</strong><span class="stat-icon">♙</span></div><div class="stat stat-videos"><span class="stat-label">视频总数</span><strong data-count="${s.videos??0}">${s.videos??0}</strong><span class="stat-icon">▦</span></div><div class="stat stat-categories"><span class="stat-label">视频分类</span><strong data-count="${s.categories??0}">${s.categories??0}</strong><span class="stat-icon">▤</span></div></div>`;
 }
 const metrics=[[s.videos,'视频总数','▦'],[s.categories,'视频分类','▤'],[s.favorites,'我的收藏','♡'],[sizeText(Number(s.bytes)),'本地容量','▣']];
 return `<div class="stats">${metrics.map(([n,l,i])=>`<div class="stat"><div><span class="stat-label">${l}</span><strong${typeof n==='number'?` data-count="${n}"`:''}>${n??0}</strong></div><span class="stat-icon">${i}</span></div>`).join('')}</div>`;
}
function syncSidebarStatus(s){$('#library-status-state').textContent='运行正常';$('#library-status-metrics').textContent=`${Number(s.videos)||0} 个视频 · ${sizeText(Number(s.bytes)||0)}`;}
function homeStatus(s){return `<div class="library-pulse" aria-label="媒体库概况"><strong>${icon('folder')} 媒体库已就绪</strong><span>${Number(s.videos)||0} 个视频</span><span>${Number(s.categories)||0} 个分类</span><span>${sizeText(Number(s.bytes)||0)} 已使用</span>${Number(s.favorites)>0?`<span>${s.favorites} 个收藏</span>`:''}</div>`;}
function chips(selected='',prefix='library',params=new URLSearchParams()){const href=categoryId=>escapeHtml(routeWithParams(prefix,params,{categoryId:categoryId===null?null:String(categoryId),page:'1'}));return `<div class="chips" data-chip-group="${escapeHtml(prefix)}"><a class="chip ${!selected?'active':''}" ${!selected?'aria-current="page"':''} href="${href(null)}">全部</a>${state.categories.map(c=>`<a class="chip ${String(c.id)===String(selected)?'active':''}" ${String(c.id)===String(selected)?'aria-current="page"':''} href="${href(c.id)}">${escapeHtml(c.name)}</a>`).join('')}${prefix==='library'?'<a class="chip" href="#history">已观看</a>':''}</div>`;}
function resumeCard(v){
 return `<a class="resume-feature" href="#watch/${v.id}" aria-label="继续观看 ${escapeHtml(v.title)}，已观看 ${timeText(v.progress)}"><div class="resume-cover" data-glare><img src="${coverUrl(v)}" alt=""><span>${icon('play')}</span></div><div class="resume-copy"><span class="mini-label">继续观看</span><h3>${escapeHtml(v.title)}</h3><p data-watch-time="${v.id}" data-progress="${Number(v.progress)||0}">已观看 ${timeText(v.progress)}</p><progress class="watch-progress" data-watch-progress="${v.id}" data-progress="${Number(v.progress)||0}" aria-label="${escapeHtml(v.title)} 观看进度" hidden></progress></div><span class="resume-arrow">${icon('arrow')}</span></a>`;
}
function artworkCard(a,i){return `<button class="artwork-card" data-action="artwork" data-index="${i}"><span class="artwork-thumb"><img src="${imagePath(a.file)}" alt="${escapeHtml(a.alt)}" loading="lazy"><img class="chroma-color" src="${imagePath(a.file)}" alt="" aria-hidden="true" loading="lazy" decoding="async"><span class="artwork-open">${icon('expand')}</span></span><span class="artwork-card-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.subtitle)}</small></span></button>`;}
function artworkOrbit(){return `<div class="artwork-orbit" data-orbit-gallery role="group" aria-label="${artworks.length} 张画面轨道" aria-describedby="orbit-help"><div class="artwork-orbit-stage"><div class="orbit-island"></div><span class="artwork-orbit-loading" aria-hidden="true">正在准备画面轨道</span></div><p class="sr-only" id="orbit-help">使用左右方向键浏览画面，按回车或空格打开大图，也可以直接拖动轨道。</p></div>`;}
function homeSection(title,items,route,subtitle,{progress=true,holo=route==='favorites'}={}){
 return items.length?`<section class="home-section media-section"><div class="section-heading"><div><h2>${title}</h2><p>${subtitle}</p></div><a href="#${route}" class="section-link">查看全部 ${icon('arrow')}</a></div>${depthGallery(items.map(v=>videoCard(v,{showProgress:progress})).join(''),'video','video-grid home-video-grid',title,holo)}</section>`:'';
}
function velocityRibbon(text,direction='1',speed='.42'){return `<div class="velocity-ribbon" data-scroll-velocity data-direction="${direction}" data-speed="${speed}" data-velocity-text="${escapeHtml(text)}" aria-hidden="true"></div>`;}
async function categoryPreviewItems(known=[]){
 const work=async(c,i)=>{
  let video=known.find(v=>String(v.categoryId)===String(c.id));
  if(!video&&Number(c.videoCount)>0){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),2200);try{const list=await api(`/videos?categoryId=${encodeURIComponent(c.id)}&size=1`,{signal:controller.signal});video=list.items?.[0];}catch{}finally{clearTimeout(timer);}}
  const art=artworks[(i+1)%artworks.length];
  return {...c,image:video?coverUrl(video):imagePath(art.file),alt:video?`${video.title} 封面`:art.alt,illustration:!video};
 };
 const result=window.meTubeSessionCache?await window.meTubeSessionCache.mapLimited(state.categories,4,work):await Promise.all(state.categories.map(work));
 if(!state.user)throw new Error('登录已过期，请重新登录。');
 return result;
}
function categoryGallery(items,compact=false){
 if(window.meTubeCategories?.render)return window.meTubeCategories.render(items,{compact});
 return `<div class="category-grid">${items.map(c=>`<a href="#library?categoryId=${encodeURIComponent(c.id)}" class="category-card"><img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.alt)}" loading="lazy"><span class="category-overlay"></span><div class="category-copy"><h3>${escapeHtml(c.name)}</h3><p>${escapeHtml(c.description)||'看看这个分类里的视频。'}</p><small>${Math.max(0,Number(c.videoCount)||0)} 个视频 ${c.illustration?'· 主题插画':''}${icon('arrow')}</small></div></a>`).join('')}</div>`;
}
function homeCategoryPanel(items){
 if(!items.length)return '';
 return `<aside class="home-category-panel home-category-gallery" aria-label="按分类浏览"><div><span class="mini-label">分类</span><h3>按类型找</h3><p>选一个分类，直接看视频。</p></div>${categoryGallery(items,true)}<a href="#categories" class="home-category-all">全部分类 ${icon('arrow')}</a></aside>`;
}
function libraryStartPanel(){
 return `<section class="library-start" aria-labelledby="library-start-title"><div><span class="mini-label">${window.meTubeCleanPreview?'干净预览 · 本地媒体':'开始使用 · 01'}</span><h2 id="library-start-title">建立你的私人媒体库</h2><p>选择自己有权使用的本地视频或音乐，文件将复制到 MeTube 的媒体目录。原始文件不会被移动或删除。无需配置外部片源即可使用本地媒体库。</p></div><div class="library-start-actions"><button type="button" class="button primary" data-action="batch-import">${icon('folder')}批量导入视频</button><button type="button" class="button" data-action="upload">${icon('plus')}上传单个视频</button><a class="button" href="#music">${icon('music')}管理音乐</a><a class="button" href="#anime">查看番剧设置</a></div><div class="library-start-note">MP4 / WebM / MOV · 单个视频最大 1 GB · 可一次选择多段视频</div><details class="library-demo" data-demo-media><summary>没有素材？生成原创本地演示文件</summary><p>无需摄像头、麦克风、下载工具或外部片源。生成 6 秒几何图案 WebM、WAV 测试音、SRT / VTT 与 LRC，素材只在浏览器内存中创建。请在独立测试库中手动导入，正常媒体库不会被自动修改。</p><div class="library-start-actions"><button type="button" class="button" data-demo-generate>生成演示素材</button><button type="button" class="button compact" data-demo-cancel hidden>取消生成</button></div><p data-demo-status role="status" aria-live="polite">点击生成后逐个下载所需文件。</p><div class="library-start-actions library-demo-links" data-demo-links aria-label="原创素材下载"></div></details></section>`;
}
async function home(){
 const version=state.routeVersion,scope=sessionScope(),current=()=>version===state.routeVersion&&scope===sessionScope();
 const recentPromise=api('/videos?size=12',{},current);
 const previewPromise=recentPromise.then(recent=>current()?categoryPreviewItems(recent.items||[]):[]);
 const [statsResult,recentResult,historyResult,favoritesResult,previewResult]=await Promise.allSettled([api('/stats',{},current),recentPromise,api('/videos?scope=history&size=8',{},current),api('/videos?scope=favorites&size=4',{},current),previewPromise]);
 if(!current())return '';
 if(!state.user)throw new Error('登录已过期，请重新登录。');
 if(recentResult.status==='rejected')throw recentResult.reason;
 const s=statsResult.status==='fulfilled'?statsResult.value:null;
 const recent=recentResult.value;
 const history=historyResult.status==='fulfilled'?historyResult.value:{items:[]};
 const favorites=favoritesResult.status==='fulfilled'?favoritesResult.value:{items:[]};
 const unavailable=[historyResult.status==='rejected'?'最近观看':null,favoritesResult.status==='rejected'?'我的收藏':null].filter(Boolean);
 if(s)syncSidebarStatus(s);
 else{$('#library-status-state').textContent='统计暂不可用';$('#library-status-metrics').textContent='视频仍可浏览';}
 state.homeVideos=[...new Map([...history.items,...recent.items,...favorites.items].map(v=>[v.id,v])).values()];
 const categoryItems=previewResult.status==='fulfilled'?previewResult.value:state.categories.map((c,i)=>{const art=artworks[(i+1)%artworks.length];return {...c,image:imagePath(art.file),alt:art.alt,illustration:true};});
 const unfinished=history.items.filter(v=>v.progress>0&&(!videoDuration(v)||v.progress<videoDuration(v)-2));
 const continuing=unfinished.slice(0,4),continuingIds=new Set(continuing.map(v=>v.id));
 const watched=history.items.filter(v=>!continuingIds.has(v.id)).slice(0,4);
 const newest=recent.items.slice(0,4);
 const visibleIds=new Set([...newest,...continuing,...watched,...favorites.items].map(v=>v.id));
 const preferredCategories=new Set(history.items.map(v=>v.categoryId));
 const suggestions=recent.items.filter(v=>!visibleIds.has(v.id)).sort((a,b)=>Number(preferredCategories.has(b.categoryId))-Number(preferredCategories.has(a.categoryId))).slice(0,4);
 const sparse=newest.length<3&&state.categories.length>0;
 return `<div class="home-experience">${Number(recent.total)===0&&Array.isArray(recent.items)&&recent.items.length===0?libraryStartPanel():''}<section class="spotlight" aria-label="精选推荐" aria-roledescription="轮播" tabindex="0"><div class="spotlight-signal" aria-hidden="true"><i></i> 精选放映 <span>本地片单</span></div>${circularSeal()}<div id="feature-content" class="feature-content" aria-live="off">${featureContent(featureIndex)}</div><div class="home-rays" aria-hidden="true"></div><div class="spotlight-bottom"><span class="home-glass-slot" aria-hidden="true"></span><div class="feature-dots" aria-label="选择主题">${features.map((f,i)=>`<button data-action="feature-select" data-index="${i}" aria-label="主题 ${i+1}：${artworks[f.art].title}" aria-pressed="${i===featureIndex}"><b aria-hidden="true">0${i+1}</b><span></span></button>`).join('')}</div><div class="feature-pagination"><span id="feature-count" role="status" aria-label="当前主题">0${featureIndex+1} / 0${features.length}</span><button class="round-control" data-action="feature-pause" aria-label="暂停自动轮播" aria-pressed="false"></button><button class="round-control" data-action="feature-prev" aria-label="上一个主题">${icon('left')}</button><button class="round-control" data-action="feature-next" aria-label="下一个主题">${icon('right')}</button></div></div></section>
 <div class="discover-heading"><div><span class="discover-eyebrow">本地视频库 <i aria-hidden="true"></i> <span class="browse-rotate" data-rotate-words="按分类找片|按最新找片|按播放找片|按标题找片" aria-label="按分类、最新、播放或标题找片"><span class="rotate-word" aria-hidden="true">按分类找片</span></span></span><h1 aria-label="今天看点什么" data-text-pressure><span class="rb-blur-piece" aria-hidden="true">今天</span><span class="rb-blur-piece rb-title-accent" aria-hidden="true">看点什么</span><span class="rb-blur-piece red-period" aria-hidden="true">.</span></h1></div><span class="discover-terminal" aria-hidden="true">本地片单</span></div><nav class="discovery-filters" aria-label="按视频分类浏览">${chips()}</nav>
  ${s?homeStatus(s):'<p class="muted" role="status">媒体库统计暂时无法读取，视频仍可浏览。</p>'}
 ${unavailable.length?`<p class="muted" role="status">${unavailable.join('、')}暂时无法读取，其他视频仍可浏览。</p>`:''}
 ${continuing.length?`<section class="home-section resume-section"><div class="section-heading"><div><h2>继续观看</h2><p>没看完的，接着看。</p></div><a href="#history" class="section-link">查看全部 ${icon('arrow')}</a></div><div class="resume-grid">${continuing.map(resumeCard).join('')}</div></section>`:''}
 <section class="home-section media-section recent-section"><div class="section-heading"><div><h2>最近入库</h2><p>最近放进媒体库的视频。</p></div><div class="library-start-actions"><button type="button" class="button compact" data-action="batch-import">${icon('plus')}批量导入</button><a href="#library" class="section-link">查看全部 ${icon('arrow')}</a></div></div><div class="home-latest-layout ${sparse?`is-sparse count-${newest.length}`:''}">${newest.length?depthGallery(newest.map(v=>videoCard(v)).join(''),'video','video-grid home-video-grid','最近入库'):`<div class="video-grid home-video-grid"><button class="upload-card" data-action="upload"><span class="upload-orbit">${icon('plus')}</span><strong>上传第一段视频</strong><span>选择本地文件即可上传。</span></button></div>`}${homeCategoryPanel(categoryItems)}</div></section>
 ${homeSection('最近观看',watched,'history','你看过的视频。',{progress:true})}
 ${homeSection(preferredCategories.size?'推荐视频':'更多可看',suggestions,'library',preferredCategories.size?'按你常看的分类挑的。':'媒体库里剩下的。')}
 ${velocityRibbon('CLANNAD · 夏日雨声 · 樱花落下 · 本地片单 · 永远在一起 ·','-1','.5')}
 ${homeSection('我的收藏',favorites.items,'favorites','点过收藏的视频。')}
 <section class="home-section artwork-section"><div class="section-heading"><div><h2>画面收藏</h2><p>CLANNAD 的截图，拖动轨道或点开图片存原图。</p></div><span class="artwork-total">${icon('spark')} ${artworks.length} 张画面</span></div>${artworkOrbit()}${depthGallery(artworks.map(artworkCard).join(''),'image','artwork-grid','画面收藏',true,'data-chroma')}</section>

 </div>`;
}
async function screening(){
 const version=state.routeVersion,scope=sessionScope(),current=()=>version===state.routeVersion&&scope===sessionScope();
 const api=routeApi(current);
 const posterData=[
  {art:3,tag:'古河家 · 主角',name:'古河渚',copy:'有点容易害羞，却总是认真地努力着。她喜欢戏剧，喜欢热腾腾的面包，也喜欢这条开满樱花的上学路。',quote:'哪怕再微小的愿望，也值得被认真对待。'},
  {art:2,tag:'图书馆 · 溪流',name:'一之濑琴美',copy:'喜欢在图书馆的角落读书，会光着脚踩进清凉的小溪。安静的世界里，藏着最柔软、最真诚的心。',quote:'昨天的你，是今天的我的朋友。'},
  {art:12,tag:'草地 · 茶会',name:'伊吹风子',copy:'抱着亲手雕刻的小海星，把祝福一个个送给路过的人。她相信，认真的心意，总有一天会被收到。',quote:'请收下这颗海星，它代表着幸福。'},
  {art:9,tag:'面包房 · 厨房',name:'藤林杏',copy:'性格爽朗、爱逞强，嘴上不饶人，却会系起围裙，和朋友一起烤出一盘热乎乎、香喷喷的面包。',quote:'喜欢的东西，就要大声说出来。'},
  {art:4,tag:'大家 · 团子大家族',name:'团子大家族',copy:'不同的故事聚在一起，彼此陪伴，就组成了温暖的大家族。',quote:'无论走多远，这里都有等你回来的位置。'}
 ];
 const frameIndexes=[9,11,13,15,18,21];
 const featureData=[
  ['film','本地存放','视频文件、封面和时长都留在本机，不经过外部服务。'],
  ['grid','分类整理','给视频分好类，按主题翻找，比在文件夹里翻更快。'],
  ['playlist','播放列表','把想连着看的片段排成一单，按自己的顺序往下播。'],
  ['heart','收藏与稍后','喜欢的点收藏，来不及看的放进稍后观看。'],
  ['clock','接着上次','播放进度会自动记住，下次从停下的地方继续。'],
  ['spark','封面截帧','上传后从视频里取一帧做封面，也可以自己换一张。']
 ];
 const [statsResult,recentResult]=await Promise.allSettled([api('/stats'),api('/videos?size=6')]);
 if(!current())return '';
 if(!state.user)throw new Error('登录已过期，请重新登录。');
 if(recentResult.status==='rejected')throw recentResult.reason;
 const stats=statsResult.status==='fulfilled'?statsResult.value:null;
 const recent=(recentResult.value?.items||[]).slice(0,6);
 state.homeVideos=recent;
 if(stats)syncSidebarStatus(stats);
 const count=value=>Math.max(0,Number(value)||0);
 const videos=count(stats?.videos),categories=count(stats?.categories),plays=count(stats?.plays),favorites=count(stats?.favorites),bytes=count(stats?.bytes);
 const heroArt=artworks[0],reelArt=artworks[1],first=recent[0];
 const facts=stats?`<ul class="screening-hero-facts"><li><strong data-count="${videos}">${videos}</strong><span>段视频</span></li><li><strong data-count="${categories}">${categories}</strong><span>个分类</span></li><li><strong data-count="${plays}">${plays}</strong><span>次播放</span></li></ul>`:'';
 const posters=posterData.map((poster,index)=>{const art=artworks[poster.art];return `<article class="screening-poster${index%2?' is-flipped':''}"><button type="button" class="screening-poster-media" data-action="artwork" data-index="${poster.art}" data-screening-tilt="4" data-screening-drift="0.04" data-glare aria-label="查看画面：${escapeHtml(art.title)}"><img src="${imagePath(art.file)}" alt="${escapeHtml(art.alt)}" loading="lazy" data-art-position="${art.position}"><span class="screening-poster-tag">${poster.tag}</span><span class="screening-poster-open">${icon('expand')} 看大图</span></button><div class="screening-poster-copy"><span class="screening-poster-index">0${index+1} / ${poster.name}</span><h3>${poster.name}</h3><p>${poster.copy}</p><blockquote>${poster.quote}</blockquote></div></article>`;}).join('');
 const frames=frameIndexes.map(index=>{const art=artworks[index];return `<button type="button" class="screening-frame" data-action="artwork" data-index="${index}" data-screening-drift="0.05" data-glare aria-label="查看画面：${escapeHtml(art.title)}"><img src="${imagePath(art.file)}" alt="${escapeHtml(art.alt)}" loading="lazy" data-art-position="${art.position}"><span class="screening-frame-label"><span class="screening-frame-bar" aria-hidden="true"></span><span class="screening-frame-title">${escapeHtml(art.title)}</span></span></button>`;}).join('');
 const features=featureData.map(([name,title,copy])=>`<article class="screening-feature"><span class="screening-feature-icon">${icon(name)}</span><h3>${title}</h3><p>${copy}</p></article>`).join('');
 const numbers=stats?`<section class="home-section screening-section screening-stats-section"><div class="section-heading"><div><h2>放映室的家底</h2><p>数字来自这台机器上的媒体库，打开页面时实时读取。</p></div><span class="screening-stamp">本地统计</span></div><div class="stats screening-numbers" aria-label="媒体库概况"><div class="screening-number"><span>视频</span><strong data-count="${videos}">${videos}</strong><small>段影像</small></div><div class="screening-number"><span>分类</span><strong data-count="${categories}">${categories}</strong><small>个分类</small></div><div class="screening-number"><span>累计播放</span><strong data-count="${plays}">${plays}</strong><small>次打开</small></div><div class="screening-number"><span>我的收藏</span><strong data-count="${favorites}">${favorites}</strong><small>个视频</small></div></div><p class="screening-storage">本地占用 ${sizeText(bytes)} · 文件只保存在这台机器上</p></section>`:'';
 return `<div class="screening-page"><section class="screening-hero" aria-labelledby="screening-title"><span class="screening-hero-backdrop" aria-hidden="true"><img src="${imagePath(heroArt.file)}" alt="" data-screening-drift="0.12" data-art-position="${heroArt.position}"></span><canvas class="screening-petals" data-screening-petals aria-hidden="true"></canvas><div class="screening-hero-copy"><span class="screening-kicker"><i aria-hidden="true"></i> 温馨放映室 · 本地片单</span><h1 id="screening-title">把喜欢的故事，<em>留给下一次重逢。</em></h1><p class="screening-lead">这里没有推荐算法，只有你亲手放进媒体库的片段。挑一段，坐下来，让熟悉的画面再亮一次。</p>${facts}<div class="screening-hero-actions">${first?`<a class="screening-button primary" data-specular data-specular-line="#fff4d9" data-specular-base="#5b222c" data-magnet data-star-border="#fff4d9" href="#watch/${first.id}">${icon('play')}开始放映</a>`:`<button type="button" class="screening-button primary" data-specular data-specular-line="#fff4d9" data-specular-base="#5b222c" data-magnet data-star-border="#fff4d9" data-action="upload">${icon('plus')}上传第一段视频</button>`}<a class="screening-button ghost" data-magnet href="#library">走进视频库 ${icon('arrow')}</a></div><p class="screening-hero-note"><span class="screening-live-dot" aria-hidden="true"></span>所有画面来自本地媒体库</p></div><button type="button" class="screening-hero-frame" data-action="artwork" data-index="0" data-screening-tilt="5" data-screening-drift="0.03" data-screening-lift="-4" data-glare aria-label="查看封面画面：${escapeHtml(heroArt.title)}"><img src="${imagePath(heroArt.file)}" alt="${escapeHtml(heroArt.alt)}" data-art-position="${heroArt.position}"><span class="screening-hero-caption"><b>${escapeHtml(heroArt.title)}</b><small>${escapeHtml(heroArt.subtitle)}</small></span><span class="screening-hero-expand">${icon('expand')}</span></button></section>
 <section class="screening-reel" data-screening-reel aria-label="放映室画面展开"><div class="screening-reel__track" data-reel-track><div class="screening-reel__stage" data-reel-stage><div class="screening-reel__frame" data-reel-frame><img class="screening-reel__media" src="${imagePath(reelArt.file)}" alt="${escapeHtml(reelArt.alt)}" data-art-position="${reelArt.position}" loading="lazy" draggable="false" data-reel-media><span class="screening-reel__scrim" data-reel-scrim aria-hidden="true"></span><div class="screening-reel__overlay" data-reel-overlay inert><span class="screening-reel__eyebrow">放映室 · 中场</span><h2>有些画面，值得再亮一次。</h2><p>从一张剧照开始，让它慢慢铺满整块屏幕。那些留在记忆里的画面，总会在安静的时候重新亮起来。</p><button type="button" class="screening-button screening-reel__action" data-action="artwork" data-index="1">${icon('expand')}看这张画面</button></div></div><p class="screening-reel__title" data-reel-title aria-hidden="true">把喜欢的故事，铺满整个画面。</p><p class="screening-reel__hint" data-reel-hint aria-hidden="true">继续向下滚动</p></div></div></section>
 <section class="home-section screening-section"><div class="section-heading"><div><h2>与你重逢的人们</h2><p>在这条樱花盛开的路上，每个人都带着属于自己的温柔。点开画面，可以看大图。</p></div><span class="screening-stamp">${artworks.length} 张画面</span></div><div class="screening-posters">${posters}</div></section>
 <section class="home-section screening-section"><div class="section-heading"><div><h2>此刻的放映室</h2><p>最近放进媒体库的视频，挑一段就能开始。</p></div><a href="#library" class="section-link">查看全部 ${icon('arrow')}</a></div>${recent.length?`<div class="video-grid screening-video-grid">${recent.map(v=>videoCard(v,{showAvatar:false})).join('')}</div>`:`<div class="screening-empty">${empty('放映室还没有视频','上传一段本地视频，它会出现在这里。',true)}</div>`}</section>
 ${numbers}
 <section class="home-section screening-section"><div class="section-heading"><div><h2>这里能做的事</h2><p>不依赖外部服务，放映、整理和收藏都在本机完成。</p></div></div><div class="screening-features">${features}</div></section>
 <section class="home-section screening-section"><div class="section-heading"><div><h2>画面收藏</h2><p>CLANNAD 的截图，悬停展开某一格，点开可以保存原图。</p></div><span class="screening-stamp">${frameIndexes.length} 格胶片</span></div><div class="screening-filmstrip">${frames}</div></section>
 ${velocityRibbon('把喜欢的故事 · 留给下一次重逢 · 本地放映室 · 每一帧都值得 ·','1','.46')}
 <section class="screening-cta" aria-labelledby="screening-cta-title"><div><span class="screening-cta-eyebrow">下一场放映</span><h2 id="screening-cta-title">还有一段故事，等你放进来。</h2><p>上传本地视频，它会和这些画面一起，留在这间放映室里。</p></div><div class="screening-cta-actions"><button type="button" class="screening-button solid-dark" data-specular data-specular-line="#ffd9a6" data-specular-base="#2a0f17" data-magnet data-star-border="#ffd9a6" data-action="upload">${icon('plus')}上传视频</button><a class="screening-button line-dark" data-magnet href="#library">去视频库 ${icon('arrow')}</a></div></section></div>`;
}
function pageHead(title,subtitle,action=''){return `<div class="page-heading"><div><h1 data-text="${escapeHtml(title)}"><span class="decrypt-text" data-decrypt>${title}</span></h1><p>${subtitle}</p></div>${action}</div>`;}
function routeWithParams(route,params,updates){const p=new URLSearchParams(params);Object.entries(updates).forEach(([k,v])=>v===null?p.delete(k):p.set(k,v));return `#${route}${p.size?'?'+p:''}`;}
function sortControls(route,params,selected){
 const latestLabel=route==='favorites'?'最近收藏':route==='history'?'最近观看':route==='watchlater'?'最近加入':'最新';
 return `<nav class="sort-controls" aria-label="视频排序"><span>排序</span><a class="${selected==='latest'?'active':''}" href="${routeWithParams(route,params,{sort:'latest',page:'1'})}">${latestLabel}</a><a class="${selected==='popular'?'active':''}" href="${routeWithParams(route,params,{sort:'popular',page:'1'})}">最多播放</a><a class="${selected==='title'?'active':''}" href="${routeWithParams(route,params,{sort:'title',page:'1'})}">标题</a></nav>`;
}
const queueTitleMap={library:'视频库队列',favorites:'我的收藏',watchlater:'稍后观看',history:'播放历史',uploads:'我的上传',following:'关注动态'};
function collectionQueueQuery(route,params){
 const scope=route==='library'?'all':route;
 const qs=new URLSearchParams({queue:scope});
 if(params.get('categoryId'))qs.set('qcat',params.get('categoryId'));
 if(params.get('keyword'))qs.set('qkw',params.get('keyword'));
 if(params.get('sort')&&params.get('sort')!=='latest')qs.set('qsort',params.get('sort'));
 return qs.toString();
}
function favoritesAnimeStrip(series){
 if(!Array.isArray(series)||!series.length)return '';
 const cardsHtml=series.slice(0,4).map(s=>{
  const img=s.cover?`${base}/api/anime/cover?u=${encodeURIComponent(s.cover)}`:`${base}/static/images/cover.svg?v=studio1`;
  const sub=`${s.ruleName?escapeHtml(s.ruleName)+' · ':''}${s.lastEpisodeName?'看到 '+escapeHtml(s.lastEpisodeName):'已收藏番剧'}`;
  return `<a class="favorites-anime-card" href="#anime/series/${Number(s.id)}"><img src="${img}" alt="" loading="lazy"><span class="favorites-anime-copy"><strong>${escapeHtml(s.title)}</strong><small>${sub}</small></span></a>`;
 }).join('');
 return `<section class="favorites-anime-strip" aria-label="我的追番快捷入口"><div class="favorites-anime-head"><div class="favorites-anime-title"><h2>我的追番</h2><span class="favorites-anime-count">${series.length} 部</span></div><a class="favorites-anime-link" href="#anime">进入看动漫 ${icon('arrow')}</a></div><div class="favorites-anime-row">${cardsHtml}</div></section>`;
}
function batchToolbar(route,count){
 const extras=route==='favorites'
  ?'<button type="button" class="button compact" data-action="batch-op" data-op="watch-later" disabled>加入稍后观看</button><button type="button" class="button danger compact" data-action="batch-op" data-op="unfavorite" disabled>取消收藏</button>'
  :route==='watchlater'
  ?'<button type="button" class="button compact" data-action="batch-op" data-op="favorite" disabled>加入收藏</button><button type="button" class="button danger compact" data-action="batch-op" data-op="unwatch-later" disabled>移出清单</button>'
  :route==='history'
  ?'<button type="button" class="button compact" data-action="batch-op" data-op="favorite" disabled>加入收藏</button><button type="button" class="button danger compact" data-action="batch-op" data-op="remove-history" disabled>移出历史</button>'
  :'<button type="button" class="button compact" data-action="batch-op" data-op="favorite" disabled>加入收藏</button><button type="button" class="button compact" data-action="batch-op" data-op="watch-later" disabled>加入稍后观看</button>';
 return `<section class="batch-bar" id="batch-bar" hidden aria-label="批量整理操作"><div class="batch-bar-info"><span>已选择 <b data-batch-count>0</b> / ${count} 个视频</span><button type="button" class="text-button" data-action="select-all">全选本页</button><button type="button" class="text-button" data-action="select-none">清空选择</button></div><div class="batch-bar-actions"><button type="button" class="button primary compact" data-action="batch-playlist" disabled>${icon('playlist')}加入播放列表</button>${extras}</div></section>`;
}
function rollingGallery(items){
 const picks=items.slice(0,10);
 if(picks.length<5)return '';
 return `<section class="rolling-gallery" data-rolling-gallery aria-label="滚动画廊">
  <div class="rolling-gallery-copy"><div class="eyebrow">滚动画廊</div><h2>把封面转起来。</h2><p>拖动或按方向键浏览，点封面直接播放。悬停或聚焦时自动轮转暂停。</p><div class="rolling-gallery-controls"><button type="button" class="rolling-gallery-arrow" data-roll-prev aria-label="上一张">${icon('left')}</button><span class="rolling-gallery-count"><b data-roll-index>01</b> / ${String(picks.length).padStart(2,'0')}</span><button type="button" class="rolling-gallery-arrow" data-roll-next aria-label="下一张">${icon('right')}</button></div></div>
  <div class="rolling-gallery-stage" data-roll-stage role="region" aria-roledescription="carousel" aria-label="视频封面滚动画廊" tabindex="0"><div class="rolling-gallery-ring" data-roll-ring>${picks.map((v,i)=>`<a class="rolling-gallery-card" href="#watch/${Number(v.id)}" data-roll-card data-roll-at="${i}" aria-label="播放 ${escapeHtml(v.title)}"><img src="${coverUrl(v)}" alt="" loading="${i?'lazy':'eager'}"><span class="rolling-gallery-veil" aria-hidden="true"></span><span class="rolling-gallery-meta"><strong>${escapeHtml(v.title)}</strong><small>${escapeHtml(v.username||'本地上传')} · ${Number(v.playCount)||0} 次播放</small></span></a>`).join('')}</div><span class="rolling-gallery-hint" aria-hidden="true">拖动 / ← →</span></div>
 </section>`;
}
const searchKinds={all:'全部',video:'视频',music:'音乐',anime:'我的追番',playlist:'我的播放列表',category:'分类'};
function searchHref(keyword,kind='all',page=1){
 const q=new URLSearchParams({keyword,kind,page:String(page)});
 return '#search?'+q.toString();
}
async function searchPage(params){
 const keyword=(params.get('keyword')||'').trim().slice(0,120);
 const requested=params.get('kind')||'all';
 const kind=Object.hasOwn(searchKinds,requested)?requested:'all';
 const rawPage=Number(params.get('page')||1);
 const page=kind==='all'?1:Number.isSafeInteger(rawPage)&&rawPage>0&&rawPage<=1000?rawPage:1;
 const version=state.routeVersion,owner=state.user?.id;
 const isCurrent=()=>version===state.routeVersion&&state.user?.id===owner;
 const tabs='<nav class="media-search-tabs" aria-label="搜索类型">'+Object.entries(searchKinds).map(([key,label])=>`<a class="button${kind===key?' primary':''}" ${kind===key?'aria-current="page"':''} href="${escapeHtml(searchHref(keyword,key))}">${label}</a>`).join('')+'</nav>';
 const form=`<form class="media-search-form" data-media-search><input type="search" name="keyword" maxlength="120" value="${escapeHtml(keyword)}" aria-label="搜索本地媒体" placeholder="输入片名、作者、歌名或分类"><button class="button primary" type="submit">${icon('search')}搜索</button></form>`;
 const browseDefault='<a class="button" data-search-browse-default href="#library">返回全部视频</a>';
 if(!keyword)return `<div class="media-search">${pageHead('综合搜索','只检索本机已入库内容，不请求外部番剧源。')}${form}${tabs}<p class="media-search-empty" role="status">输入关键词，查找视频、音乐、追番或播放列表。</p>${browseDefault}</div>`;
 const data=await api('/search?'+new URLSearchParams({keyword,kind,page:String(page)}),{},isCurrent);
 if(!isCurrent())return '';
 if(!Array.isArray(data.groups))throw new Error('搜索响应异常，请重试。');
 const hrefFor=(type,id)=>type==='video'?'#watch/'+id:type==='music'?'#music?track='+id:type==='anime'?'#animeDetail/'+id:type==='playlist'?'#playlist/'+id:'#library?categoryId='+id;
 const glyphs={video:'film',music:'music',anime:'play',playlist:'playlist',category:'folder'};
 let matched=0;
 const sections=data.groups.filter(g=>g&&Object.hasOwn(glyphs,g.kind)&&(kind==='all'||kind===g.kind)).map(g=>{
  const hits=(Array.isArray(g.items)?g.items:[]).filter(hit=>Number.isSafeInteger(Number(hit.id))&&Number(hit.id)>0);
  matched+=hits.length;
  if(!hits.length&&kind==='all')return '';
  const rows=hits.map(hit=>`<a class="media-search-hit" href="${hrefFor(g.kind,Number(hit.id))}"><span class="media-search-glyph" aria-hidden="true">${icon(glyphs[g.kind])}</span><span class="media-search-copy"><strong>${escapeHtml(hit.title)}</strong><small>${escapeHtml(hit.subtitle)}</small></span>${icon('arrow')}</a>`).join('');
  const more=kind==='all'&&g.hasMore?`<a class="section-link" href="${escapeHtml(searchHref(keyword,g.kind))}">更多结果 ${icon('arrow')}</a>`:'';
  const pages=kind!=='all'&&(page>1||g.hasMore)?`<nav class="media-search-pages" aria-label="搜索分页">${page>1?`<a class="button" href="${escapeHtml(searchHref(keyword,kind,page-1))}">上一页</a>`:''}<span>第 ${page} 页</span>${g.hasMore&&page<1000?`<a class="button" href="${escapeHtml(searchHref(keyword,kind,page+1))}">下一页</a>`:''}</nav>`:'';
  return `<section class="media-search-section"><div class="section-heading"><h2>${searchKinds[g.kind]} <span class="muted">· 本页 ${hits.length} 项</span></h2>${more}</div>${rows?`<div class="media-search-grid">${rows}</div>`:'<p class="media-search-empty">这一页没有匹配内容。</p>'}${pages}</section>`;
 }).join('');
 return `<div class="media-search">${pageHead('综合搜索','在本地媒体库中查找 · 不联网搜索')}${form}${tabs}<p class="media-search-summary" role="status">“${escapeHtml(keyword)}” · 本页展示 ${matched} 项</p>${sections||'<p class="media-search-empty">没有匹配内容，试试其他关键词。</p>'}${matched?'':browseDefault}</div>`;
}
async function library(route,params){
 state.organizeMode=false;state.selectedIds.clear();
 const scope={library:'all',favorites:'favorites',watchlater:'watchlater',uploads:'uploads',history:'history',following:'following'}[route];
 const q=new URLSearchParams(params);q.set('scope',scope);q.set('size','12');
 const keyword=params.get('keyword')||'';const category=params.get('categoryId')||'';const sort=params.get('sort')||'latest';
 const loadAnime=route==='favorites'&&!keyword&&!category&&(!params.get('page')||params.get('page')==='1');
 const [list,animeSeries]=await Promise.all([api(`/videos?${q}`),loadAnime?api('/anime/series').catch(()=>[]):Promise.resolve([])]);
 const items=list.items||[];const total=Number(list.total)||0;const pageNum=Number(list.page)||1;const pageSize=Number(list.size)||12;
 const queueQs=items.length?collectionQueueQuery(route,params):'';
 const buttons=[];
 if(items.length)buttons.push(`<a class="button ${route==='uploads'?'':'primary'}" href="${escapeHtml(`#watch/${items[0].id}?${queueQs}`)}">${icon('play')}播放全部</a>`);
 if(route==='uploads'||(route==='library'&&!keyword&&!category)){buttons.push(`<button type="button" class="button" data-action="upload">${icon('plus')}上传视频</button>`);buttons.push(`<button type="button" class="button primary" data-action="batch-import">${icon('folder')}批量导入</button>`);}
 if(route==='uploads'&&!keyword)buttons.push('<button type="button" class="button" data-action="video-fingerprints">媒体指纹与重复检查</button>');
 if(route==='history'&&total)buttons.push('<button class="button" data-action="clear-history">清空历史</button>');
 const action=buttons.length?`<div class="page-actions">${buttons.join('')}</div>`:'';
 const pageUrl=n=>routeWithParams(route,params,{page:String(n)});
 const subtitle=keyword?`“${escapeHtml(keyword)}” 的筛选结果 · 共 ${total} 个视频`:`${route==='history'?'看过的视频':route==='favorites'?'按最近收藏排列的个人收藏':route==='uploads'?'管理自己上传的视频':route==='watchlater'?'准备以后看的视频':route==='following'?'你关注的作者和联合投稿的新视频':'浏览和整理你的本地视频'} · ${total} 个`;
 const animeHtml=route==='favorites'?favoritesAnimeStrip(animeSeries):'';
 const catStrip=state.categories.length?`<nav class="category-strip" aria-label="筛选视频分类">${chips(category,route,params)}</nav>`:'';
 const filterForm=`<form class="collection-filter" data-collection-filter data-route="${route}"><input type="search" value="${escapeHtml(keyword)}" placeholder="在${titles[route]}中筛选..." aria-label="在${titles[route]}中筛选" maxlength="120">${keyword?`<a class="collection-filter-clear" href="${escapeHtml(routeWithParams(route,params,{keyword:null,page:'1'}))}">清除</a>`:''}<button type="submit" class="collection-filter-submit" aria-label="筛选" title="筛选">${icon('search')}</button></form>`;
 const organizeBtn=items.length?`<button type="button" class="button compact organize-toggle-btn" data-action="organize-toggle" aria-pressed="false">${icon('check')}<span>批量整理</span></button>`:'';
 return `<div class="library-page">${pageHead(titles[route],subtitle,action)}${animeHtml}${catStrip}${route==='library'&&!keyword?rollingGallery(items):''}<div class="library-toolbar">${filterForm}<div class="library-toolbar-right">${sortControls(route,params,sort)}${organizeBtn}</div></div>${items.length?batchToolbar(route,items.length):''}${collectionCards(items,keyword?'没有找到相关视频':route==='favorites'?'还没有收藏视频':route==='watchlater'?'稍后观看清单还没有视频':route==='history'?'还没有观看记录':route==='uploads'?'还没有上传视频':route==='following'?'关注动态还是空的':'这里还没有视频',keyword?'试试其他关键词，或换一个分类。':route==='favorites'?'看到喜欢的视频时，点击收藏就会出现在这里。':route==='watchlater'?'在视频卡片的更多菜单中，加入准备以后观看的内容。':route==='history'?'开始播放视频后，观看记录会自动保存在这里。':route==='following'?'去作者主页点下关注，TA 的新视频和联合投稿会出现在这里。':'上传一段本地视频，建立自己的媒体库。',route==='uploads',route==='favorites',queueQs,keyword?radarPanel(keyword):'',route==='history')}${total?`<div class="pagination">${pageNum>1?`<a class="button" href="${pageUrl(pageNum-1)}">${icon('left')}上一页</a>`:''}<span>第 ${pageNum} / ${Math.max(1,Math.ceil(total/pageSize))} 页</span>${pageNum*pageSize<total?`<a class="button" href="${pageUrl(pageNum+1)}">下一页${icon('right')}</a>`:''}</div>`:''}</div>`;
}
async function userPage(id,params){
 const authorId=Number(id);if(!Number.isInteger(authorId)||authorId<=0)throw new Error('作者不存在');
 const query=new URLSearchParams(params);query.set('scope','user');query.set('authorId',String(authorId));query.set('size','12');
 const [profile,list]=await Promise.all([api(`/users/${authorId}`),api(`/videos?${query}`)]);
 if(!state.user)throw new Error('登录已过期，请重新登录。');
 const sort=params.get('sort')||'latest';
 const sortLink=value=>{const p=new URLSearchParams(params);p.set('sort',value);p.set('page','1');return `#user/${authorId}?${p}`;};
 const pageUrl=number=>{const p=new URLSearchParams(params);p.set('page',String(number));return `#user/${authorId}?${p}`;};
 const followButton=profile.self?'':`<button type="button" class="button follow-button ${profile.following?'is-following':''}" data-action="follow" data-id="${profile.id}" data-value="${!!profile.following}" aria-pressed="${!!profile.following}">${icon(profile.following?'heart':'plus')}<span>${profile.following?'已关注':'关注'}</span></button>`;
 const role=profile.role==='ADMIN'?'管理员':'创作者';
 const sortNav=`<nav class="sort-controls" aria-label="视频排序"><span>排序</span>${[['latest','最新'],['popular','最多播放'],['title','标题']].map(([value,label])=>`<a class="${sort===value?'active':''}" href="${sortLink(value)}">${label}</a>`).join('')}</nav>`;
 const hero=`<section class="creator-hero" aria-label="${escapeHtml(profile.username)} 的创作数据"><div class="creator-identity"><span class="creator-avatar creator-avatar-lg" aria-hidden="true">${escapeHtml(profile.username.slice(0,1).toUpperCase())}</span><div><span class="creator-role">${role} · ${dateText(profile.createTime)} 加入</span><h2>${escapeHtml(profile.username)}</h2><p>${profile.self?'这是你自己的作者主页。':'关注后，就可以在关注动态里看到 TA 的新视频。'}</p></div></div><div class="creator-stats"><div><strong data-followers-for="${profile.id}">${countText(profile.followers)}</strong><span>粉丝</span></div><div><strong>${countText(profile.followingCount)}</strong><span>关注</span></div><div><strong>${Number(profile.videoCount)||0}</strong><span>视频</span></div></div>${followButton}</section>`;
 return `<div class="creator-page">${pageHead(escapeHtml(profile.username),`${role} · ${Number(profile.videoCount)||0} 个视频${profile.self?' · 你的主页':' · 点下关注，第一时间看到新投稿'}`)}${hero}<div class="library-toolbar">${sortNav}</div>${cards(list.items,'这位作者还没有视频','等 TA 上传或参与联合投稿后，这里会出现。',false,false,'',false)}${list.total?`<div class="pagination">${list.page>1?`<a class="button" href="${pageUrl(list.page-1)}">${icon('left')}上一页</a>`:''}<span>第 ${list.page} / ${Math.max(1,Math.ceil(list.total/list.size))} 页</span>${list.page*list.size<list.total?`<a class="button" href="${pageUrl(list.page+1)}">下一页${icon('right')}</a>`:''}</div>`:''}</div>`;
}
async function categories(){const items=await categoryPreviewItems();return `<div class="categories-page">${pageHead('分类浏览','按分类找视频。')}${items.length?categoryGallery(items):empty('还没有视频分类','管理员添加分类后，可以在这里浏览。',false)}</div>`;}
function musicPage(){
 const upload=`<button class="button primary cloud-upload-button" data-action="music-upload">${icon('plus')}上传音乐</button>`;
 return `<div class="cloud-music-page" data-cloud-page>
 <section class="cloud-hero" data-cloud-hero aria-labelledby="cloud-title">
  <canvas class="cloud-canvas" data-cloud-canvas aria-hidden="true"></canvas>
  <div class="cloud-hero-copy">
   <span class="cloud-kicker"><i aria-hidden="true"></i>流体云音乐 · 本地音轨</span>
   <h1 id="cloud-title" data-text-pressure>让音轨，<em>在云里流动。</em></h1>
   <p class="cloud-lead">把自己喜欢的音乐放进来，让声音在这片流体云里慢慢展开。文件只保存在这台机器上。</p>
   <div class="cloud-hero-actions">${upload}<a class="button cloud-library-link" href="#library">去视频库 ${icon('arrow')}</a></div>
   <p class="cloud-meta" role="status"><span data-cloud-count>正在读取音轨</span><span data-cloud-size></span></p>
  </div>
  <div class="cloud-float" aria-hidden="true"><span class="cloud-blob cloud-blob-a"></span><span class="cloud-blob cloud-blob-b"></span><span class="cloud-blob cloud-blob-c"></span><span class="cloud-disc">${icon('music')}<i></i><b></b></span></div>
 </section>
 <section class="cloud-stage" aria-label="流体云音乐播放器">
  <aside class="cloud-player" data-cloud-player aria-label="音乐播放器">
   <div class="cloud-player-visual" aria-hidden="true"><span class="cloud-player-halo"></span><span class="cloud-player-core">${icon('music')}</span><span class="cloud-eq"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span></div>
   <div class="cloud-player-body">
    <span class="cloud-player-eyebrow">正在播放</span>
    <h2 data-cloud-title>还没有选择音轨</h2>
    <p data-cloud-artist>从下面的曲库挑一首，让云流动起来。</p>
    <div class="cloud-progress"><span data-cloud-current>0:00</span><input class="cloud-seek" data-cloud-seek type="range" min="0" max="1000" value="0" step="1" aria-label="播放进度" disabled><span data-cloud-duration>0:00</span></div>
    <div class="cloud-controls">
     <button type="button" class="cloud-control" data-cloud-prev aria-label="上一首" title="上一首">${icon('left')}</button>
     <button type="button" class="cloud-control cloud-toggle" data-cloud-toggle aria-label="播放" title="播放 / 暂停"><span class="cloud-icon-play">${icon('play')}</span><span class="cloud-icon-pause">${icon('pause')}</span></button>
     <button type="button" class="cloud-control" data-cloud-next aria-label="下一首" title="下一首">${icon('right')}</button>
     <button type="button" class="cloud-control cloud-mode" data-cloud-mode aria-label="播放模式：列表循环" title="播放模式：列表循环">${icon('repeat')}</button>
     <label class="cloud-volume">${icon('volume')}<span class="sr-only">音量</span><input data-cloud-volume type="range" min="0" max="100" value="80" step="1" aria-label="音量"></label>
    </div>
    ${window.meTubeLyrics?.markup()||''}
   </div>
  </aside>
  <div class="cloud-library">
   <div class="cloud-library-head"><div><span class="cloud-library-eyebrow">云端曲库</span><h2>所有音轨</h2><p>共 <b data-cloud-total>0</b> 首 · 登录后都能播放</p></div><div class="cloud-library-actions"><input type="search" class="cloud-search" data-cloud-search placeholder="筛选歌名或歌手..." aria-label="筛选音乐曲库">${upload}</div></div>
   <div class="cloud-tracks" data-cloud-tracks aria-busy="true"><div class="cloud-loading" role="status">正在读取音轨…</div></div>
  </div>
 </section>
</div>`;
}
function playlistCover(p){return p.coverVideoId?`${base}/api/videos/${p.coverVideoId}/cover`:`${base}/static/images/cover.svg?v=studio1`;}
function playlistFolder(p){const count=Math.max(0,Number(p.videoCount)||0);return `<a class="playlist-card playlist-folder" href="#playlist/${Number(p.id)}" data-playlist-folder="${Number(p.id)}" data-preview-count="${count}"><span class="playlist-folder-stage" aria-hidden="true" data-glare><span class="folder-back"></span>${Array.from({length:Math.min(3,count)},(_,i)=>`<span class="folder-sheet">${i===0?`<img src="${playlistCover(p)}" alt="" loading="lazy">`:''}</span>`).join('')}<span class="folder-front">${icon('playlist')}<span class="folder-front-label">播放列表</span></span><span class="playlist-count">${count} 个视频</span></span><span class="playlist-copy"><strong>${escapeHtml(p.name)}</strong><small>${dateText(p.updateTime)} 更新</small><span>${escapeHtml(p.description)||'还没有简介'}</span></span></a>`;}
function emptyPlaylists(){return `<div class="empty"><div class="empty-icon">${icon('playlist')}</div><h3>还没有播放列表</h3><p>按主题把视频分组，比如周末看、学习用、纪录片。</p><button class="button primary" data-action="playlist-create">${icon('plus')}新建第一个播放列表</button></div>`;}
function playlistSwap(list){
 const picks=[...list].filter(p=>Number(p.videoCount)>0).sort((a,b)=>Number(b.videoCount)-Number(a.videoCount)||String(b.updateTime||'').localeCompare(String(a.updateTime||''))).slice(0,4);
 if(picks.length<3)return '';
 return `<section class="playlist-swap" data-card-swap aria-label="精选播放列表">
  <div class="playlist-swap-copy"><div class="eyebrow">精选卡组</div><h2>常看的列表，叠成一叠。</h2><p>卡组会自动轮换。悬停暂停，点后方的卡面或圆点翻到想要的一组。</p><div class="playlist-swap-controls"><button type="button" class="playlist-swap-arrow" data-swap-prev aria-label="上一组播放列表">${icon('left')}</button><span class="playlist-swap-dots">${picks.map((p,i)=>`<button type="button" class="playlist-swap-dot" data-swap-dot="${i}" aria-label="显示播放列表 ${escapeHtml(p.name)}"${i===0?' aria-current="true"':''}></button>`).join('')}</span><button type="button" class="playlist-swap-arrow" data-swap-next aria-label="下一组播放列表">${icon('right')}</button><span class="playlist-swap-count"><b data-swap-index>01</b> / ${String(picks.length).padStart(2,'0')}</span></div></div>
  <div class="playlist-swap-stage" data-swap-stage><div class="playlist-swap-deck" data-swap-deck>${picks.map((p,i)=>`<a class="playlist-swap-card${i===0?' is-front':''}" href="#playlist/${Number(p.id)}" data-swap-card data-swap-index="${i}"${i?' tabindex="-1" aria-hidden="true"':''}><img src="${playlistCover(p)}" alt=""><span class="playlist-swap-veil" data-swap-veil aria-hidden="true"></span><span class="playlist-swap-meta"><small>精选 · ${String(i+1).padStart(2,'0')}</small><strong>${escapeHtml(p.name)}</strong><span>${Number(p.videoCount)} 个视频 · ${dateText(p.updateTime)} 更新</span></span></a>`).join('')}</div></div>
 </section>`;
}
async function playlistsPage(){
 const list=await api('/playlists');state.playlists=list;
 const action=`<button class="button primary" data-action="playlist-create">${icon('plus')}新建播放列表</button>`;
 return `<div class="playlists-page">${pageHead('播放列表',`共 ${list.length} 个播放列表`,action)}${list.length?`${playlistSwap(list)}<div class="playlist-grid">${list.map(playlistFolder).join('')}</div>`:emptyPlaylists()}</div>`;
}
function playlistRow(v,index,total,playlistId){
 mediaVideos.set(v.id,v);const duration=videoDuration(v);const href=`#watch/${v.id}?playlist=${playlistId}`;
 return `<article class="playlist-row" data-video-id="${v.id}"><button type="button" class="playlist-drag-handle" aria-label="拖动调整 ${escapeHtml(v.title)} 的顺序，也可使用右侧上下移动按钮" title="拖动排序" ${total<2?'disabled':''}><span class="playlist-grip" aria-hidden="true">⠿</span><span class="playlist-index" aria-hidden="true">${String(index+1).padStart(2,'0')}</span></button><a class="playlist-row-cover" href="${href}" aria-label="播放 ${escapeHtml(v.title)}"><img src="${coverUrl(v)}" alt="" loading="lazy"><span class="play">${icon('play')}</span></a><div class="playlist-row-copy"><h3><a href="${href}">${escapeHtml(v.title)}</a></h3><p>${escapeHtml(v.username)} · ${escapeHtml(v.categoryName)} · ${sizeText(v.fileSize)}</p></div><span class="playlist-duration" data-duration="${v.id}">${duration?timeText(duration):'--:--'}</span><div class="playlist-row-actions"><button type="button" class="icon-button" data-action="playlist-move" data-id="${v.id}" data-dir="-1" data-playlist="${playlistId}" ${index===0?'disabled':''} aria-label="上移 ${escapeHtml(v.title)}" title="上移">${icon('up')}</button><button type="button" class="icon-button" data-action="playlist-move" data-id="${v.id}" data-dir="1" data-playlist="${playlistId}" ${index===total-1?'disabled':''} aria-label="下移 ${escapeHtml(v.title)}" title="下移">${icon('down')}</button><button type="button" class="text-button playlist-remove" data-action="playlist-remove" data-id="${v.id}" data-playlist="${playlistId}">移除</button></div></article>`;
}
async function playlistPage(id){
 const p=await api(`/playlists/${Number(id)}`);state.playlist=p;if(!state.playlists.some(item=>item.id===p.id))state.playlists=[...state.playlists,p];
 const items=p.items||[];if(items.length)state.homeVideos=items;
 const action=`<div class="playlist-actions">${items.length?`<a class="button primary playlist-play-all" href="#watch/${items[0].id}?playlist=${p.id}">${icon('play')}播放全部</a>`:''}<button type="button" class="button ${items.length?'':'primary'}" data-action="playlist-browse-add" data-id="${p.id}">${icon('plus')}挑选视频</button><button class="button" data-action="playlist-edit" data-id="${p.id}">编辑</button><button class="button danger" data-action="playlist-delete" data-id="${p.id}">删除</button></div>`;
 return `<div class="playlist-detail">${pageHead(escapeHtml(p.name),`${p.description?escapeHtml(p.description)+' · ':''}${items.length} 个视频 · ${dateText(p.updateTime)} 更新`,action)}${items.length?`<p class="playlist-sort-status" role="status">拖动左侧手柄调整顺序，也可使用上下移动按钮。</p><div class="playlist-rows">${items.map((v,i)=>playlistRow(v,i,items.length,p.id)).join('')}</div>`:`<div class="empty"><div class="empty-icon">${icon('playlist')}</div><h3>这个播放列表还是空的</h3><p>可以从我的收藏或视频库一次性勾选加入，也可以去视频库慢慢挑。</p><div class="page-actions"><button type="button" class="button primary" data-action="playlist-browse-add" data-id="${p.id}">${icon('plus')}挑选视频加入</button><a class="button" href="#library">去视频库挑选 ${icon('arrow')}</a></div></div>`}</div>`;
}
async function watch(id,routeParams=routeParts().params,current=()=>true){
 const request=routeApi(current);
 const v=await request(`/videos/${Number(id)}`);if(!current())return '';
 const requested=Number(routeParams.get('playlist'))||null;
 const queueScope=routeParams.get('queue');
 const allowedQueues=['all','favorites','watchlater','history','uploads','following'];
 let context=null,queueContext=null;
 if(requested){try{const p=await request(`/playlists/${requested}`);const items=p.items||[];const index=items.findIndex(item=>item.id===v.id);if(index>=0)context={id:p.id,name:p.name,items,index};}catch{}}
 else if(queueScope&&allowedQueues.includes(queueScope)){
  try{
   const apiQuery=new URLSearchParams({scope:queueScope,size:'60'});
   const backRoute=queueScope==='all'?'library':queueScope;
   const backParams=new URLSearchParams();
   if(routeParams.get('qcat')){apiQuery.set('categoryId',routeParams.get('qcat'));backParams.set('categoryId',routeParams.get('qcat'));}
   if(routeParams.get('qkw')){apiQuery.set('keyword',routeParams.get('qkw'));backParams.set('keyword',routeParams.get('qkw'));}
   if(routeParams.get('qsort')){apiQuery.set('sort',routeParams.get('qsort'));backParams.set('sort',routeParams.get('qsort'));}
   const list=await request(`/videos?${apiQuery}`);const items=list.items||[];const index=items.findIndex(item=>item.id===v.id);
   if(index>=0){
    const rawQueue=new URLSearchParams({queue:queueScope});
    if(routeParams.get('qcat'))rawQueue.set('qcat',routeParams.get('qcat'));
    if(routeParams.get('qkw'))rawQueue.set('qkw',routeParams.get('qkw'));
    if(routeParams.get('qsort'))rawQueue.set('qsort',routeParams.get('qsort'));
    queueContext={name:queueTitleMap[backRoute]||'当前列表',items,index,queueQuery:rawQueue.toString(),backHref:`#${backRoute}${backParams.size?'?'+backParams:''}`};
   }
  }catch{}
 }
 if(!current())return '';
 const activeQueue=context||queueContext;
 const recommendations=await Promise.allSettled([request(`/videos?size=8&categoryId=${encodeURIComponent(v.categoryId)}`),request('/videos?size=12'),request(`/users/${Number(v.userId)}`)]);
 if(!current())return '';
 if(!state.user)throw new Error('登录已过期，请重新登录。');
 const author=recommendations[2].status==='fulfilled'?recommendations[2].value:null;
 const description=String(v.description||'').trim();
 const related=[...new Map(recommendations.slice(0,2).flatMap(result=>result.status==='fulfilled'?result.value.items:[]).filter(item=>item.id!==v.id).map(item=>[item.id,item])).values()].slice(0,6);
 const nextInList=activeQueue?activeQueue.items[activeQueue.index+1]||null:null;
 state.watching=v;state.watchingAuthor=author;state.playlistContext=context;state.queueContext=queueContext;
 state.nextVideo=activeQueue?nextInList:(related[0]||null);const canEdit=v.userId===state.user.id||state.user.role==='ADMIN';
 const queue=activeQueue?activeQueue.items:related;
 const contextChip=context?`<a class="playlist-context" href="#playlist/${context.id}">${icon('playlist')}播放列表 · ${escapeHtml(context.name)} · ${context.index+1}/${context.items.length}</a>`:queueContext?`<a class="playlist-context" href="${escapeHtml(queueContext.backHref)}">${icon('playlist')}${escapeHtml(queueContext.name)} · ${queueContext.index+1}/${queueContext.items.length}</a>`:'';
 const sidebarHeading=context?`播放列表 · ${escapeHtml(context.name)}`:queueContext?`${escapeHtml(queueContext.name)}队列`:'接下来播放';
 const sidebarSub=activeQueue?`第 ${activeQueue.index+1} / ${activeQueue.items.length} 个 · 按清单顺序连播`:'同一分类的其他视频。';
 const sidebarLink=context?`<a class="section-link" href="#playlist/${context.id}">查看清单 ${icon('arrow')}</a>`:queueContext?`<a class="section-link" href="${escapeHtml(queueContext.backHref)}">返回列表 ${icon('arrow')}</a>`:'';
 const sidebar=queue.length?`<aside class="watch-related"><div class="section-heading"><div><h2>${sidebarHeading}</h2><p>${sidebarSub}</p></div>${sidebarLink}</div><div class="compact-grid">${queue.map(item=>videoCard(item,{compact:true,showAvatar:false,playlistId:context?.id,queueQuery:queueContext?.queueQuery||'',current:item.id===v.id})).join('')}</div></aside>`:'';
 const members=creatorMembers(v),owner=members[0];
 const followButton=author&&owner.id!==state.user.id?`<button type="button" class="button follow-button ${author.following?'is-following':''}" data-action="follow" data-id="${owner.id}" data-value="${!!author.following}" aria-pressed="${!!author.following}">${icon(author.following?'heart':'plus')}<span>${author.following?'已关注':'关注'}</span></button>`:'';
 const backHref=context?`#playlist/${context.id}`:queueContext?queueContext.backHref:'#library';
 const backLabel=context?'返回播放列表':queueContext?`返回${queueContext.name}`:'返回视频库';
 const resumeHtml=v.progress>2?`上次看到 ${timeText(v.progress)} <button type="button" class="text-button resume-restart" data-action="restart-video">从头播放</button>`:v.progress>0?`上次看到 ${timeText(v.progress)}`:'准备播放。';
 return `<div class="watch-layout ${queue.length?'has-related':''}"><section class="watch-main"><a class="back-link" href="${escapeHtml(backHref)}">${icon('left')}${escapeHtml(backLabel)}</a>${contextChip}
 <div class="player-wrap" data-electric-border><video id="player" controls playsinline preload="metadata" src="${freshVideoStream(v.id)}" poster="${coverUrl(v)}"></video><button type="button" class="icon-button player-inline-pip-close" data-player-action="close-inline-pip" aria-label="关闭页内小窗" title="关闭页内小窗" hidden>${icon('close')}</button>${nextUpPanel(state.nextVideo)}</div>
 ${playerToolbar(state.nextVideo)}${window.meTubeSubtitles?.markup()||''}<div class="resume-note" id="resume-note">${resumeHtml}</div>${danmakuBar()}
 <div class="watch-info"><div class="watch-copy"><h1 data-text="${escapeHtml(v.title)}"><span class="decrypt-text" data-decrypt>${escapeHtml(v.title)}</span></h1><p>${v.playCount} 次播放 · ${dateText(v.uploadTime)} · ${escapeHtml(v.categoryName)}</p><div class="watch-author"><a class="creator-avatar" href="#user/${owner.id}" aria-label="查看 ${escapeHtml(owner.name)} 的作者主页">${escapeHtml((owner.name||v.username).slice(0,1).toUpperCase())}</a><span class="watch-author-copy"><strong>${creatorByline(v)}</strong><small>${members.length>1?`${members.length} 人联合投稿`:'本地上传者'}${author?` · <b class="followers-count" data-followers-for="${owner.id}">${countText(author.followers)}</b> 粉丝`:''}</small></span>${followButton}</div></div>
 <div class="watch-actions">${savedAction(v,'favorite')}${savedAction(v,'watch-later')}<button type="button" class="button watch-save-action" data-action="playlist-add" data-id="${v.id}">${icon('playlist')}<span>加入播放列表</span></button>${canEdit?`<details class="watch-manage"><summary class="button">${icon('more')}管理视频</summary><div class="video-menu-content"><button data-action="edit-video" data-id="${v.id}">编辑信息</button><button class="danger" data-action="delete-video" data-id="${v.id}">删除视频</button></div></details>`:''}</div></div>
 ${description?`<details class="watch-description"><summary><strong>视频简介</strong><span>${escapeHtml(description)}</span><small>展开详情</small></summary><p>${escapeHtml(description)}</p><small>${sizeText(v.fileSize)} · 内容保存在本地媒体库</small></details>`:`<div class="watch-description"><strong>视频简介</strong><p>这个视频还没有简介。</p><small>${sizeText(v.fileSize)} · 内容保存在本地媒体库</small></div>`}
 ${socialSection(v)}${playerHelpDialog()}</section>${sidebar}</div>${danmakuSettings()}`;
}
function playerToolbar(next){return `<div class="player-toolbar" aria-label="播放设置"><div class="player-toolbar-group"><button class="button" data-player-action="next" ${next?'':'disabled'} title="下一个视频 (Shift+N)">${icon('right')}下一个</button><label class="autoplay-option"><input id="autoplay-next" type="checkbox" ${next?'':'disabled'}><span>自动连播</span></label></div><div class="player-toolbar-group"><label class="speed-option"><span>倍速</span><select id="playback-rate" aria-label="播放速度">${[.5,.75,1,1.25,1.5,1.75,2].map(rate=>`<option value="${rate}">${rate===1?'正常':rate+'×'}</option>`).join('')}</select></label><button type="button" class="button compact player-tool-btn" data-player-action="loop" aria-pressed="false" title="单集循环 (R)">${icon('repeat')}<span>循环</span></button><button type="button" class="button compact player-tool-btn" data-player-action="snapshot" title="截图保存当前画面 (S)">${icon('camera')}<span>截图</span></button><button class="icon-button" data-player-action="theater" aria-label="切换影院模式" aria-pressed="false" title="影院模式 (T)">${icon('film')}</button><button type="button" class="icon-button" data-player-action="pip" aria-label="画中画" aria-pressed="false" title="画中画 (P)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor" stroke="none"/></svg></button><button class="icon-button" data-player-action="fullscreen" aria-label="全屏播放" title="全屏 (F)">${icon('expand')}</button><button class="player-help-button" data-player-action="help" aria-label="查看播放器快捷键" title="播放器快捷键">?</button></div></div>`;}
function nextUpPanel(next){return `<aside id="next-up" class="next-up" hidden aria-live="polite">${next?`<div class="next-up-heading">即将播放 · <span id="next-up-countdown">6</span> 秒后</div><div class="next-up-preview"><img src="${coverUrl(next)}" alt=""><strong>${escapeHtml(next.title)}</strong></div><div class="next-up-actions"><button class="button" data-player-action="cancel-next">取消</button><button class="button primary" data-player-action="next">立即播放</button></div>`:'<span id="next-up-countdown"></span>'}</aside>`;}
function playerHelpDialog(){return `<dialog id="player-help" aria-labelledby="player-help-title"><div class="dialog-header"><h2 id="player-help-title">播放器快捷键</h2><button class="icon-button" data-player-action="close-help" aria-label="关闭">${icon('close')}</button></div><dl class="shortcut-list">${[['空格 / K','播放或暂停'],['← / →','后退 / 前进 5 秒'],['J / L','后退 / 前进 10 秒'],['↑ / ↓','提高或降低音量 5%'],['M','静音或恢复声音'],['P','画中画（浏览器支持时）'],['R','开启或关闭单集循环'],['S','截图保存当前画面'],['F','切换全屏'],['T','切换影院模式'],['0–9','跳转到视频对应百分比'],['Shift + N','播放下一个视频']].map(([key,label])=>`<div><dt><kbd>${key}</kbd></dt><dd>${label}</dd></div>`).join('')}</dl></dialog>`;}
function jellyGroup(id,label,items,swatch){return `<span class="danmaku-group"><span class="danmaku-group-label">${label}</span><span class="jelly-radio" id="${id}" role="radiogroup" aria-label="${label}">${items.map(([value,text],index)=>`<button type="button" class="jelly-radio__chip" role="radio" aria-checked="${index===0}" data-on="${index===0}" tabindex="${index?'-1':'0'}" data-value="${value}"><span class="jelly-radio__skin">${swatch?`<span class="jelly-radio__swatch" data-tint="${value}" aria-hidden="true"></span>`:''}<span class="jelly-radio__label">${text}</span></span></button>`).join('')}</span></span>`;}
function danmakuBar(){return `<div class="danmaku-bar" aria-label="弹幕">
 <button type="button" class="icon-button" id="danmaku-toggle" aria-pressed="true" title="弹幕开关" aria-label="弹幕开关">${icon('spark')}</button>
 <span class="danmaku-count" id="danmaku-count" role="status">弹幕加载中</span>
 ${jellyGroup('danmaku-mode','样式',[[1,'滚动'],[2,'顶部固定'],[3,'底部固定'],[4,'高级（反向）']],false)}
 ${jellyGroup('danmaku-color','颜色',[['','默认'],['#ffffff','白'],['#ffd84d','金'],['#7ad3ff','蓝'],['#a8f0c6','绿'],['#ff9ec4','粉']],true)}
 <input class="danmaku-input" id="danmaku-input" maxlength="100" placeholder="发一条弹幕，回车发送" aria-label="弹幕内容" autocomplete="off">
 <button type="button" class="button primary compact" id="danmaku-send">${icon('spark')}发送</button>
 <button type="button" class="button compact" id="danmaku-undo" disabled title="撤回本次观看中最后发出的一条弹幕">撤回上一条</button>
 <button type="button" class="button compact" id="danmaku-settings" aria-controls="danmaku-settings-dialog">弹幕设置</button>
</div>`;}
function danmakuSettings(){return `<dialog id="danmaku-settings-dialog" class="danmaku-settings" aria-labelledby="danmaku-settings-title"><div class="dialog-header"><h2 id="danmaku-settings-title">弹幕设置</h2><button type="button" class="icon-button" data-close="danmaku-settings-dialog" aria-label="关闭弹幕设置">${icon('close')}</button></div>
 <div class="dm-body"><div><span class="dm-section-title">按类型显示</span><div class="dm-filters">${[['scroll','滚动'],['fixed','固定'],['color','彩色'],['advanced','高级']].map(([key,label])=>`<button type="button" class="dm-chip" data-dm-filter="${key}" aria-pressed="true">${label}</button>`).join('')}</div><p class="dm-note">点亮表示正在显示该类型，点击即可隐藏它。</p></div>
 <div class="dm-checks"><label><input type="checkbox" id="dm-scale">弹幕随屏幕缩放</label></div>
 <div class="dm-rows"><div class="dm-row"><span>显示区域</span><input type="range" id="dm-area" min="10" max="100" step="10" aria-label="弹幕显示区域"><output id="dm-area-out">50%</output></div>
  <div class="dm-row"><span>不透明度</span><input type="range" id="dm-opacity" min="20" max="100" step="2" aria-label="弹幕不透明度"><output id="dm-opacity-out">100%</output></div>
  <div class="dm-row"><span>弹幕字号</span><input type="range" id="dm-size" min="50" max="150" step="10" aria-label="弹幕字号"><output id="dm-size-out">100%</output></div>
  <div class="dm-row"><span>弹幕速度</span><input type="range" id="dm-speed" min="0" max="3" step="1" aria-label="弹幕速度"><output id="dm-speed-out">正常</output></div></div>
 <div class="dm-advanced"><span class="dm-section-title">高级设置 · 本地屏蔽</span><textarea id="dm-block" maxlength="400" placeholder="用空格或逗号分隔，命中的弹幕不会显示" aria-label="本地屏蔽词"></textarea><p>屏蔽词只写在这台设备的浏览器里，不会上传。参考客户端里的「防挡字幕」需要字幕轨道，本地片库没有字幕，所以没有做这一项。</p></div>
 <div class="dm-foot"><p>整屏（全屏）播放时弹幕层不显示。</p><button type="button" class="button compact" id="dm-reset">恢复默认</button></div></div></dialog>`;}
function coinLabel(mine,total){return mine?`投币按钮，你已投 ${mine} 枚，共收到 ${total} 枚硬币`:`投币按钮，共收到 ${total} 枚硬币`;}
function socialSection(v){const coin=Number(v.myCoin)||0,total=Number(v.coinCount)||0;return `<section class="watch-social panel" aria-label="投币与评论">
 <div class="social-head"><div class="social-actions">
  <details class="video-menu coin-menu"><summary class="button watch-save-action pulse-heart ${coin?'is-saved':''}" id="coin-button" aria-label="${coinLabel(coin,total)}" data-liked="${String(!!coin)}"><span class="pulse-heart__pill"><span class="pulse-heart__icon" aria-hidden="true">${icon('coin')}</span><span class="ph-label">${coin?`已投 ${coin} 枚`:'投币'}</span><b class="social-count pulse-heart__count ph-count" id="coin-count" aria-hidden="true">${total}</b></span></summary>
   <div class="video-menu-content"><button type="button" data-action="coin" data-id="${v.id}" data-amount="1">投 1 枚</button><button type="button" data-action="coin" data-id="${v.id}" data-amount="2">投 2 枚</button>${coin?'<button type="button" class="danger" data-action="cancel-coin" data-id="'+v.id+'">撤回硬币</button>':''}</div></details>
  <span class="social-meta"><strong id="comment-total">${Number(v.commentCount)||0}</strong> 条评论 · <strong id="danmaku-total">${Number(v.danmakuCount)||0}</strong> 条弹幕</span>
 </div><p class="tiny muted">弹幕、评论与硬币都只属于这个本地片库，随时可以删除自己的记录。</p></div>
 <form id="comment-form" class="comment-form"><input type="hidden" id="comment-parent" value=""><label class="comment-reply-hint" id="comment-reply-hint" hidden></label><textarea id="comment-input" maxlength="500" rows="3" placeholder="写下你对这段视频的看法" aria-label="评论内容" required></textarea><div class="comment-form-foot"><span class="tiny muted" id="comment-counter">0 / 500</span><button class="button primary compact" type="submit">发表评论</button></div></form>
 <div class="comment-list" id="comment-list" aria-live="polite"></div>
 <button type="button" class="button compact" id="comment-more" hidden>加载更多评论</button></section>`;}
function commentItem(c){return `<article class="comment-item" data-comment="${c.id}"><span class="creator-avatar" aria-hidden="true">${escapeHtml(String(c.username||'?').slice(0,1).toUpperCase())}</span><div class="comment-body"><div class="comment-meta"><strong>${escapeHtml(c.username)}</strong><small>${dateText(c.createTime)}</small>${c.replyTo?`<small>回复 <b>${escapeHtml(c.replyTo)}</b></small>`:''}</div><p>${escapeHtml(c.content)}</p>
 <div class="comment-tools"><button type="button" class="menu-item" data-action="comment-reply" data-id="${c.id}" data-user="${escapeHtml(c.username)}">回复</button>${c.mine?`<button type="button" class="menu-item danger" data-action="comment-delete" data-id="${c.id}">删除</button>`:''}</div></div></article>`;}

function applyCoin(video){
 const menu=$('#main').querySelector('.coin-menu');if(!menu)return;
 const mine=Number(video.myCoin)||0,total=Number(video.coinCount)||0,summary=menu.querySelector('#coin-button');
 if(summary){
  summary.classList.toggle('is-saved',!!mine);summary.setAttribute('aria-label',coinLabel(mine,total));
  const label=summary.querySelector('.ph-label');if(label)label.textContent=mine?`已投 ${mine} 枚`:'投币';
  if(window.meTubePulseHeart)window.meTubePulseHeart.pulse(summary,{liked:!!mine,count:total});
  else{const count=summary.querySelector('#coin-count');if(count)count.textContent=total;}
 }
 const body=menu.querySelector('.video-menu-content');
 if(body)body.innerHTML=`<button type="button" data-action="coin" data-id="${video.id}" data-amount="1">投 1 枚</button><button type="button" data-action="coin" data-id="${video.id}" data-amount="2">投 2 枚</button>${mine?`<button type="button" class="danger" data-action="cancel-coin" data-id="${video.id}">撤回硬币</button>`:''}`;
 state.watching=video;
}
function setCommentReply(id,name){
 const root=$('#main'),parent=root.querySelector('#comment-parent'),hint=root.querySelector('#comment-reply-hint'),input=root.querySelector('#comment-input');
 if(!parent||!input)return;
 parent.value=id||'';if(hint){hint.hidden=!id;if(id)hint.textContent=`回复 @${name||'未知用户'}`;}
 input.focus({preventScroll:true});
}
function bindSocial(v){
 const root=$('#main'),list=root.querySelector('#comment-list'),more=root.querySelector('#comment-more'),
 form=root.querySelector('#comment-form'),input=root.querySelector('#comment-input'),
 counter=root.querySelector('#comment-counter'),parent=root.querySelector('#comment-parent');
 if(!list||!form)return null;
 const bound=[],on=(el,type,fn)=>{if(el){el.addEventListener(type,fn);bound.push([el,type,fn]);}};
 let items=[],page=0,loading=false,dead=false;
 const totals=()=>{const c=root.querySelector('#comment-total'),d=root.querySelector('#danmaku-total');if(c)c.textContent=Number(v.commentCount)||0;if(d)d.textContent=Number(v.danmakuCount)||0;};
 const paint=()=>{list.innerHTML=items.length?items.map(commentItem).join(''):'<p class="tiny muted">还没有评论，可以说两句。</p>';more.hidden=items.length>=Number(v.commentCount);};
 async function load(next){
  if(loading)return;loading=true;more.disabled=true;
  try{
   const result=await api(`/videos/${v.id}/comments?page=${next}&size=20`);if(dead)return;
   items=next>1?[...items,...result.items]:result.items;page=Number(result.page)||next;
   v.commentCount=Number(result.total)||0;paint();totals();
  }catch(error){toast(error.message,true);}finally{loading=false;more.disabled=false;}
 }
 const handle={
  destroy(){dead=true;state.social=null;bound.forEach(([el,type,fn])=>el.removeEventListener(type,fn));},
  refresh(){items=[];page=0;return load(1);},
  bumpDanmaku(delta){v.danmakuCount=Math.max(0,(Number(v.danmakuCount)||0)+delta);totals();}
 };
 on(more,'click',()=>load(page+1));
 on(input,'input',()=>{if(counter)counter.textContent=`${(input.value||'').length} / 500`;});
 on(form,'submit',async event=>{
  event.preventDefault();
  const text=(input.value||'').trim();if(!text){toast('评论内容不能为空',true);return;}
  const button=form.querySelector('button[type=submit]');button.disabled=true;
  try{
   const created=await api(`/videos/${v.id}/comments`,json('POST',{content:text,parentId:parent?.value?Number(parent.value):null}));
   if(dead)return;
   items=[created,...items];v.commentCount=(Number(v.commentCount)||0)+1;
   input.value='';if(counter)counter.textContent='0 / 500';
   setCommentReply(null);paint();totals();toast('评论已发表');
  }catch(error){toast(error.message,true);}finally{button.disabled=false;}
 });
 state.social=handle;void load(1);
 return handle;
}
// Keep queued playback history tied to the account and CSRF token at mount time.
function createWatchHistorySession(){
 const scope=sessionScope(),csrf=state.csrf;
 const current=()=>scope!==null&&scope===sessionScope();
 return {current,async send(videoId,progress,play,keepalive){
  if(!current())return null;
  const response=await fetch(`${base}/api/videos/${videoId}/history`,{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({progress,play}),keepalive});
  return current()?response:null;
 }};
}
function bindPlayer(){const v=state.watching,player=$('#player'),wrap=$('.player-wrap'),historySession=createWatchHistorySession();const stopGlow=window.meTubePlayerTools.bindGeminiGlow(player,wrap),stopAmbient=window.meTubeAmbient?.bind(player,wrap,{poster:coverUrl(v)})||(()=>{}),stopElectric=window.meTubeElectric?.bind(wrap)||(()=>{});let started=false,completed=false,lastSaved=0,needsPlayCount=false,saveQueue=Promise.resolve(),saveWarning=false,authFailed=false;
 const markOrientation=()=>{const width=player.videoWidth,height=player.videoHeight;if(!wrap||!width||!height)return;wrap.dataset.orientation=width<height?'portrait':'landscape';wrap.style.setProperty('--video-w',width);wrap.style.setProperty('--video-h',height);};
 const persist=async(progress,keepalive=false)=>{
  if(authFailed||!historySession.current())return;
  const play=needsPlayCount;let failed=false;
  for(let attempt=0;attempt<(keepalive?1:2);attempt++){
   if(!historySession.current())return;
   try{const response=await historySession.send(v.id,progress,play,keepalive);if(!response)return;
    if(response.ok){if(play)needsPlayCount=false;v.progress=progress;if(saveWarning){saveWarning=false;if($('#player')===player){toast('观看进度已恢复保存');$('#resume-note').textContent=`已保存进度 ${timeText(progress)}`;}}return;}
    failed=true;if(response.status===401){authFailed=true;state.user=null;showAuth();break;}if(response.status<500)break;
   }catch{failed=true;}
   if(attempt===0&&!keepalive)await new Promise(resolve=>setTimeout(resolve,700));
  }
  if(failed&&!authFailed&&!keepalive&&!saveWarning&&historySession.current()&&$('#player')===player){saveWarning=true;toast('观看进度未保存，请检查连接；继续播放时会重试。',true);$('#resume-note').textContent='观看进度暂未保存，请检查连接；继续播放时会重试。';}
 };
 const save=(play=false,keepalive=false,override)=>{if(authFailed||!historySession.current()||(!started&&!play)||(completed&&override===undefined))return;const progress=Number(override===undefined?player.currentTime:override);if(!Number.isFinite(progress))return;if(play)needsPlayCount=true;if(keepalive){void persist(progress,true);return;}saveQueue=saveQueue.then(()=>persist(progress),()=>persist(progress));};
 const live=()=>historySession.current()&&$('#player')===player;
 const playerEvents={
  loadedmetadata:()=>{if(!live())return;rememberDuration(v,player.duration);markOrientation();if(v.progress>0&&Number.isFinite(player.duration)&&v.progress<player.duration-2)player.currentTime=v.progress;},
  play:()=>{if(live()&&(!started||completed)){const replay=completed;completed=false;started=true;save(true,false,replay?0:undefined);}},
  timeupdate:()=>{if(live()&&Date.now()-lastSaved>10000){lastSaved=Date.now();save();}},
  pause:()=>{if(live())save();},
  ended:()=>{if(!live())return;completed=true;v.progress=0;$('#resume-note').textContent='这段视频已看完，下次会从头播放。';save(false,false,0);},
  error:()=>{if(live())$('#resume-note').textContent='暂时无法播放。请检查本机媒体文件是否被移动、删除或损坏；不要直接删除库记录。若文件完整，可尝试 H.264 / AAC 编码的 MP4。';}
 };
 for(const [type,handler] of Object.entries(playerEvents))player.addEventListener(type,handler);
 if(player.error)playerEvents.error();
 markOrientation();
 const unload=()=>save(false,true,completed?0:undefined);window.addEventListener('pagehide',unload);
 const cleanupSubtitles=window.meTubeSubtitles?.bind(player,$('#main'),window,window.meTubeTimedTextPrefs?.forMedia('video',state.user.id,v.id))||(()=>{});
 const cleanupTools=window.meTubePlayerTools.bind({player,root:$('#main'),userId:state.user.id,nextVideo:state.nextVideo,onNext:next=>{state.autoplayVideoId=next.id;const suffix=state.playlistContext?`?playlist=${state.playlistContext.id}`:(state.queueContext?`?${state.queueContext.queueQuery}`:'');location.hash=`watch/${next.id}${suffix}`;},notify:toast});
 const social=bindSocial(v);
 const danmaku=window.meTubeDanmaku?.attach({player,root:$('#main'),userId:state.user.id,video:v,notify:toast,api:{
  load:()=>api(`/videos/${v.id}/danmaku`),
  async send(payload){const created=await api(`/videos/${v.id}/danmaku`,json('POST',payload));social?.bumpDanmaku(1);return created;},
  async remove(id){await api(`/videos/${v.id}/danmaku/${Number(id)}`,{method:'DELETE'});social?.bumpDanmaku(-1);}
 }})||{destroy(){}};
 window.meTubeJellyRadio?.mount($('#main'));window.meTubePulseHeart?.mount($('#main'));
 state.playerCleanup=()=>{danmaku.destroy();social?.destroy();window.meTubeJellyRadio?.unmount($('#main'));window.meTubePulseHeart?.unmount($('#main'));stopAmbient();stopGlow();stopElectric();cleanupSubtitles();cleanupTools();save(false,false,completed?0:undefined);for(const [type,handler] of Object.entries(playerEvents))player.removeEventListener(type,handler);player.pause();player.removeAttribute('src');player.load();window.removeEventListener('pagehide',unload);};
 if(state.autoplayVideoId===v.id){state.autoplayVideoId=null;void player.play().catch(()=>toast('视频已准备好，点击播放继续观看。'));}
}
function profileLanyard(p){const s=p.stats||{};const stat=(label,value)=>`<span><strong>${Number(value)||0}</strong><small>${label}</small></span>`;return `<section class="profile-lanyard panel" id="profile-lanyard" aria-labelledby="profile-lanyard-title"><div class="profile-lanyard-copy"><span class="mini-label">账号卡</span><h2 id="profile-lanyard-title">你的账号卡</h2><p>正面是用户名、加入时间和账号编号，背面是上传、收藏和看过的数量。</p><a class="button" href="#favorites">查看我的收藏 <span aria-hidden="true">→</span></a><p class="profile-lanyard-status" id="profile-lanyard-status" role="status">可以翻面查看统计。</p></div><div class="profile-lanyard-stage" id="profile-lanyard-stage"><div class="lanyard-static" data-lanyard-static><div class="lanyard-static__inner"><div class="lanyard-static__face lanyard-static__front"><span class="lanyard-static__eyebrow">账号卡</span><span class="lanyard-static__avatar" aria-hidden="true">${escapeHtml(p.initial)}</span><strong>${escapeHtml(p.username)}</strong><span class="lanyard-static__role">${p.role==='ADMIN'?'管理员':'普通用户'}</span><span class="lanyard-static__meta">加入 ${escapeHtml(p.created||'本机账号')}</span><span class="lanyard-static__id">账号编号 · MT-${String(p.id??'0000').padStart(4,'0')}</span><span class="lanyard-static__foot">上传、收藏、看过，都在这里</span></div><div class="lanyard-static__face lanyard-static__back"><span class="lanyard-static__eyebrow">收藏统计</span><div class="lanyard-static__stats">${stat('上传的视频',s.uploads)}${stat('收藏的视频',s.favorites)}${stat('看过的视频',s.history)}${stat('播放列表',s.playlists)}</div><span class="lanyard-static__meta">数据来自当前账号</span><span class="lanyard-static__foot">MeTube 本地媒体库</span></div></div></div><div class="lanyard-webgl" id="profile-lanyard-webgl" hidden></div><button type="button" class="button compact lanyard-flip" data-lanyard-flip aria-pressed="false">翻到背面</button></div><p class="sr-only" id="profile-lanyard-summary">账号卡：${escapeHtml(p.username)}，${p.role==='ADMIN'?'管理员':'普通用户'}。上传 ${Number(s.uploads)||0} 个，收藏 ${Number(s.favorites)||0} 个，看过 ${Number(s.history)||0} 个，播放列表 ${Number(s.playlists)||0} 个。</p></section>`;}
async function profile(){const [uploads,history,favorites,playlists]=await Promise.all([api('/videos?scope=uploads&size=4'),api('/videos?scope=history&size=4'),api('/videos?scope=favorites&size=4'),api('/playlists')]);state.homeVideos=[...uploads.items,...history.items,...favorites.items];state.profileData={id:state.user.id,username:state.user.username,role:state.user.role,created:dateText(state.user.createTime),initial:state.user.username.slice(0,1).toUpperCase(),stats:{uploads:Number(uploads.total)||0,favorites:Number(favorites.total)||0,history:Number(history.total)||0,playlists:Number(playlists.length)||0}};return `<div class="profile-page">${pageHead('个人中心','账号资料、上传、收藏和观看记录。')}<section class="profile-hero"><div class="profile-identity"><div class="profile-badge">${escapeHtml(state.user.username.slice(0,1).toUpperCase())}</div><div><h2>${escapeHtml(state.user.username)}</h2><p>${state.user.role==='ADMIN'?'管理员':'普通用户'} · ${dateText(state.user.createTime)} 加入</p><span>本地媒体库</span></div></div><div class="profile-stats" data-spotlight><a href="#uploads"><strong data-count="${uploads.total}">${uploads.total}</strong><span>上传</span></a><a href="#favorites"><strong data-count="${favorites.total}">${favorites.total}</strong><span>收藏</span></a><a href="#history"><strong data-count="${history.total}">${history.total}</strong><span>看过</span></a><a href="#playlists"><strong data-count="${playlists.length}">${playlists.length}</strong><span>播放列表</span></a></div><button class="button" data-action="logout">退出登录</button></section>${profileLanyard(state.profileData)}<section class="profile-settings panel"><div><h2>账号安全</h2><p>更新密码后，其他已登录会话将自动失效。</p></div><form id="password-form" class="password-form"><label>当前密码<input name="oldPassword" type="password" autocomplete="current-password" required></label><label>新密码<input name="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128" placeholder="至少 8 位"></label><label>确认新密码<input name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="128"></label><p class="form-error" id="password-error"></p><button class="button primary">更新密码</button></form></section>${homeSection('我的视频',uploads.items,'uploads','你上传的视频。')}${homeSection('最近观看',history.items,'history','最近看过的视频。',{progress:true})}${homeSection('我的收藏',favorites.items,'favorites','点过收藏的视频。')}</div>`;}
async function admin(params){if(state.user.role!=='ADMIN')return '<div class="error-panel">需要管理员权限</div>';const tab=params.get('tab')||'overview';let result=pageHead('管理后台','管理用户、视频和分类。')+`<div class="admin-tabs">${[['overview','系统统计'],['users','用户管理'],['videos','视频管理'],['categories','分类管理']].map(([k,t])=>`<a class="chip ${tab===k?'active':''}" href="#admin?tab=${k}">${t}</a>`).join('')}</div>`;
 if(tab==='overview'){const s=await api('/stats');return result+statsView(s,true)+`<div class="panel"><h2>MeTube 运行概况</h2><p class="muted">目前有 ${s.categories} 个分类，视频文件保存在本机。</p><div class="chips"><a class="chip" href="#admin?tab=users">管理用户 →</a><a class="chip" href="#admin?tab=categories">整理分类 →</a><a class="chip" href="#admin?tab=videos">查看视频 →</a><a class="chip" href="#admin?tab=diagnostics">运行自检 →</a></div></div>`;}
 if(tab==='diagnostics'){const current=routeCurrent();const diagnostics=window.meTubeAdminDiagnostics;return result+(diagnostics?await diagnostics.load(api,current):'<section class="panel"><h2>运行自检</h2><p class="muted">诊断模块暂不可用，请刷新页面。</p></section>');}
 if(tab==='categories'){
  const toolbar=`<input type="search" class="admin-search" data-admin-search placeholder="搜索分类" aria-label="搜索分类"><span class="admin-count" data-admin-count></span><button class="button primary compact admin-add" data-action="category-add">${icon('plus')}新增分类</button>`;
  const table=`<table class="admin-table"><thead><tr><th>分类</th><th>简介</th><th>视频数量</th><th>操作</th></tr></thead><tbody>${state.categories.map(c=>`<tr data-row data-search="${escapeHtml((c.name+' '+(c.description||'')).toLowerCase())}"><td data-label="分类"><div class="admin-identity"><span class="admin-avatar admin-cat">${icon('folder')}</span><strong>${escapeHtml(c.name)}</strong></div></td><td data-label="简介" class="admin-description">${escapeHtml(c.description)||'—'}</td><td data-label="视频数量"><span class="admin-chip">${c.videoCount} 个</span></td><td data-label="操作" class="admin-actions"><details class="video-menu admin-row-menu"><summary class="icon-button" aria-label="分类操作">${icon('more')}</summary><div class="video-menu-content"><button class="menu-item" data-action="category-edit" data-id="${c.id}">编辑分类</button><button class="menu-item danger" data-action="category-delete" data-id="${c.id}">删除分类</button></div></details></td></tr>`).join('')}<tr class="admin-empty-row" data-admin-empty hidden><td colspan="4">没有匹配的分类</td></tr></tbody></table>`;
  return result+adminPanel(toolbar,table);
 }
 if(tab==='users'){
  const users=await api('/admin/users');
  const toolbar=`<input type="search" class="admin-search" data-admin-search placeholder="搜索用户名" aria-label="搜索用户"><select data-admin-role aria-label="角色筛选"><option value="all">全部角色</option><option value="ADMIN">管理员</option><option value="USER">普通用户</option></select><select data-admin-status aria-label="状态筛选"><option value="all">全部状态</option><option value="true">正常</option><option value="false">已停用</option></select><span class="admin-count" data-admin-count></span>`;
  const table=`<table class="admin-table"><thead><tr><th>用户</th><th>角色</th><th>状态</th><th>粉丝数</th><th>注册时间</th><th>操作</th></tr></thead><tbody>${users.map(u=>`<tr data-row data-search="${escapeHtml((u.username+' '+(u.role==='ADMIN'?'管理员':'普通用户')+' '+(u.enabled?'正常':'已停用')).toLowerCase())}" data-role="${u.role}" data-enabled="${u.enabled}"><td data-label="用户"><div class="admin-identity"><span class="admin-avatar">${escapeHtml(u.username.slice(0,1).toUpperCase())}</span><div><strong>${escapeHtml(u.username)}</strong>${u.id===state.user.id?'<small>当前账号</small>':''}</div></div></td><td data-label="角色">${adminRoleCell(u)}</td><td data-label="状态">${adminStatusCell(u)}</td><td data-label="粉丝数"><span class="admin-chip admin-followers" data-followers-for="${u.id}">${countText(u.followerCount)}</span></td><td data-label="注册时间">${dateText(u.createTime)}</td><td data-label="操作" class="admin-actions">${u.id===state.user.id?'<span class="tiny muted">—</span>':`<details class="video-menu admin-row-menu"><summary class="icon-button" aria-label="用户操作">${icon('more')}</summary><div class="video-menu-content"><button class="menu-item" data-action="user-toggle" data-id="${u.id}" data-role="${u.role}" data-enabled="${u.enabled}">${u.enabled?'停用账号':'启用账号'}</button><button class="menu-item" data-action="user-role" data-id="${u.id}" data-role="${u.role}" data-enabled="${u.enabled}">${u.role==='ADMIN'?'设为普通用户':'设为管理员'}</button><button class="menu-item" data-action="user-followers" data-id="${u.id}" data-followers="${u.followerCount||0}" data-boost="${u.followerBoost||0}" data-username="${escapeHtml(u.username)}">设置粉丝数</button><button class="menu-item danger" data-action="user-delete" data-id="${u.id}">删除用户</button></div></details>`}</td></tr>`).join('')}<tr class="admin-empty-row" data-admin-empty hidden><td colspan="6">没有匹配的用户</td></tr></tbody></table>`;
  return result+`<p class="tiny muted admin-note">显示最近 500 个用户；粉丝数 = 后台设定数量 + 真实关注人数。删除用户前需先处理其上传的视频。</p>`+adminPanel(toolbar,table);
 }
 if(tab==='videos'){
  const page=Math.max(1,Number(params.get('page')||1));const list=await api(`/videos?size=20&page=${page}`);
  const categories=state.categories.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  const toolbar=`<input type="search" class="admin-search" data-admin-search placeholder="搜索标题、上传者或分类" aria-label="搜索视频"><select data-admin-category aria-label="分类筛选"><option value="all">全部分类</option>${categories}</select><span class="admin-count" data-admin-count></span>`;
  const table=`<table class="admin-table"><thead><tr><th>视频</th><th>上传者</th><th>分类</th><th>操作</th></tr></thead><tbody>${list.items.map(v=>`<tr data-row data-search="${escapeHtml((v.title+' '+v.username+' '+v.categoryName).toLowerCase())}" data-category="${v.categoryId??''}"><td data-label="视频"><div class="admin-video"><img class="admin-thumb" src="${coverUrl(v)}" alt="" loading="lazy"><div><a href="#watch/${v.id}">${escapeHtml(v.title)}</a><small>${sizeText(v.fileSize)}</small></div></div></td><td data-label="上传者">${escapeHtml(v.username)}</td><td data-label="分类"><span class="admin-chip">${escapeHtml(v.categoryName)}</span></td><td data-label="操作" class="admin-actions"><details class="video-menu admin-row-menu"><summary class="icon-button" aria-label="视频操作">${icon('more')}</summary><div class="video-menu-content"><a class="menu-item" href="#watch/${v.id}">查看视频</a><button class="menu-item danger" data-action="delete-video" data-id="${v.id}">删除视频</button></div></details></td></tr>`).join('')}<tr class="admin-empty-row" data-admin-empty hidden><td colspan="4">没有匹配的视频</td></tr></tbody></table>`;
  return result+adminPanel(toolbar,table)+`<div class="pagination">${page>1?`<a class="button" href="#admin?tab=videos&page=${page-1}">上一页</a>`:''}<span>共 ${list.total} 个视频</span>${page*20<list.total?`<a class="button" href="#admin?tab=videos&page=${page+1}">下一页</a>`:''}</div>`;
 }
}
function hydrateAdminTables(root){
 root.querySelectorAll('[data-admin-panel]').forEach(panel=>{
  const rows=[...panel.querySelectorAll('tbody tr[data-row]')],search=panel.querySelector('[data-admin-search]'),role=panel.querySelector('[data-admin-role]'),status=panel.querySelector('[data-admin-status]'),category=panel.querySelector('[data-admin-category]'),count=panel.querySelector('[data-admin-count]'),empty=panel.querySelector('[data-admin-empty]');
  const apply=()=>{
   const query=(search?.value||'').trim().toLowerCase();let shown=0;
   rows.forEach(row=>{
    const visible=(!query||(row.dataset.search||'').includes(query))&&(!role||role.value==='all'||row.dataset.role===role.value)&&(!status||status.value==='all'||row.dataset.enabled===status.value)&&(!category||category.value==='all'||row.dataset.category===category.value);
    row.hidden=!visible;if(visible)shown++;
   });
   if(count)count.textContent=`显示 ${shown} / ${rows.length}`;
   if(empty)empty.hidden=shown>0;
  };
  [search,role,status,category].forEach(control=>control&&control.addEventListener(control.matches('select')?'change':'input',apply));
  apply();
 });
}
function hydrateGauges(root){root.querySelectorAll('.slosh[data-fill],.ram-bar[data-fill]').forEach(gauge=>gauge.style.setProperty('--fill',Math.min(100,Math.max(0,Number(gauge.dataset.fill)||0))+'%'));}
const loadingLabels={search:'正在搜索本地媒体',home:'正在整理首页',library:'正在读取视频库',favorites:'正在读取收藏',watchlater:'正在读取稍后观看',history:'正在读取观看记录',uploads:'正在读取我的上传',following:'正在读取关注动态',user:'正在读取作者主页',categories:'正在读取分类',screening:'正在布置放映室',music:'正在连接流体云音乐',playlists:'正在读取播放列表',playlist:'正在读取播放列表',watch:'正在准备播放',profile:'正在读取个人中心',admin:'正在读取管理数据'};
function skeletonPage(route){const cards=Array.from({length:route==='watch'?3:8},()=>'<div class="skeleton-card"><span></span><i></i><i></i></div>').join('');const label=loadingLabels[route]||'正在加载内容';return `<div class="skeleton-page" aria-label="正在加载" aria-busy="true"><div class="skeleton-loader" data-lattice-loader data-lattice-status="working" data-lattice-label="${escapeHtml(label)}" role="status"><span class="lattice-fallback">${escapeHtml(label)}</span></div><div class="skeleton-heading"></div>${route==='home'?'<div class="skeleton-hero"></div>':''}<div class="skeleton-grid">${cards}</div></div>`;}
function animateCounts(root){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 if(window.meTubeCountRoll){window.meTubeCountRoll.mount(root);return;}
 root.querySelectorAll('[data-count]').forEach(el=>{
  const target=Number(el.dataset.count);if(!Number.isFinite(target)||target<=0)return;
  const started=performance.now(),duration=650;
  const step=now=>{if(!el.isConnected)return;const t=Math.min(1,(now-started)/duration);el.textContent=String(Math.round(target*(1-Math.pow(1-t,3))));if(t<1)requestAnimationFrame(step);else el.textContent=String(target);};
  el.textContent='0';requestAnimationFrame(step);
 });
}
function bindTiltCards(root){
 if(!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let current=null,rect=null;
 const reset=()=>{if(!current)return;['--tilt-rx','--tilt-ry','--glare-x','--glare-y','--pc-rx','--pc-ry','--pc-x','--pc-y'].forEach(property=>current.style.removeProperty(property));current.classList.remove('is-tilting');current=null;rect=null;};
 const move=event=>{
  if(event.pointerType&&event.pointerType!=='mouse')return;
  const profile=event.target.closest?.('.profile-identity');
  if(profile){
   if(profile!==current){reset();current=profile;rect=profile.getBoundingClientRect();profile.classList.add('is-tilting');}
   if(!rect||!rect.width||!rect.height)return;
   const px=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width));
   const py=Math.min(1,Math.max(0,(event.clientY-rect.top)/rect.height));
   profile.style.setProperty('--pc-ry',((px-.5)*10).toFixed(2)+'deg');
   profile.style.setProperty('--pc-rx',((.5-py)*10).toFixed(2)+'deg');
   profile.style.setProperty('--pc-x',(px*100).toFixed(1)+'%');
   profile.style.setProperty('--pc-y',(py*100).toFixed(1)+'%');
   return;
  }
  const card=event.target.closest?.('.video-card');
  if(!card||card.classList.contains('compact-card')||card.closest('[data-holo]')){reset();return;}
  const cover=card.querySelector('.cover');if(!cover){reset();return;}
  if(cover!==current){reset();current=cover;rect=cover.getBoundingClientRect();cover.classList.add('is-tilting');}
  if(!rect||!rect.width||!rect.height)return;
  const px=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width));
  const py=Math.min(1,Math.max(0,(event.clientY-rect.top)/rect.height));
  cover.style.setProperty('--tilt-ry',((px-.5)*12).toFixed(2)+'deg');
  cover.style.setProperty('--tilt-rx',((.5-py)*12).toFixed(2)+'deg');
  cover.style.setProperty('--glare-x',(px*100).toFixed(1)+'%');
  cover.style.setProperty('--glare-y',(py*100).toFixed(1)+'%');
 };
 const out=event=>{if(current&&(!event.relatedTarget||!current.contains(event.relatedTarget)))reset();};
 root.addEventListener('pointermove',move,{passive:true});
 root.addEventListener('pointerout',out,{passive:true});
 root.addEventListener('pointercancel',reset);
 window.addEventListener('scroll',reset,{passive:true});
}
function bindSwipeRows(root){
 let row=null,startX=0,startY=0,dx=0,horizontal=false,cancelled=false;
 const cleanup=target=>{target.removeEventListener('pointermove',move);target.removeEventListener('pointerup',up);target.removeEventListener('pointercancel',cancel);target.classList.remove('is-swiping');target.style.removeProperty('--swipe');};
 const move=event=>{
  if(!row)return;const dX=event.clientX-startX,dY=event.clientY-startY;
  if(!horizontal){if(Math.abs(dY)>Math.abs(dX)){cancelled=true;return;}if(Math.abs(dX)<8)return;horizontal=true;}
  if(cancelled)return;
  dx=Math.max(-120,Math.min(0,dX));row.style.setProperty('--swipe',dx+'px');
 };
 const up=()=>{
  if(!row)return;const target=row,remove=!cancelled&&dx<-72,swiped=!cancelled&&Math.abs(dx)>10;
  row=null;cleanup(target);
  if(swiped){const swallow=e=>{e.preventDefault();e.stopPropagation();};root.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>root.removeEventListener('click',swallow,true),400);}
  if(remove){const button=target.querySelector('[data-action="playlist-remove"]');if(button)Promise.resolve(action(button)).catch(error=>toast(error.message,true));}
 };
 const cancel=()=>{if(!row)return;const target=row;row=null;cleanup(target);};
 root.addEventListener('pointerdown',event=>{
  if(row||event.pointerType==='mouse'||event.button!==0)return;
  const target=event.target.closest?.('.playlist-row');if(!target||event.target.closest('button')||target.closest('.playlist-rows')?.getAttribute('aria-busy')==='true')return;
  row=target;startX=event.clientX;startY=event.clientY;dx=0;horizontal=false;cancelled=false;
  target.classList.add('is-swiping');
  try{target.setPointerCapture(event.pointerId);}catch{}
  target.addEventListener('pointermove',move,{passive:true});
  target.addEventListener('pointerup',up);
  target.addEventListener('pointercancel',cancel);
 },{passive:true});
}
function mountExtraFx(root){window.meTubeMaskedHeading?.mount(root);window.meTubeScrollVelocity?.mount(root);window.meTubeSurfaces?.mount(root);window.meTubeShredder?.mount(root);window.meTubeTextPressure?.mount(root);window.meTubeSpecular?.mount(root);}
function unmountExtraFx(){window.meTubeMaskedHeading?.unmount();window.meTubeScrollVelocity?.unmount();window.meTubeShredder?.unmount();window.meTubeTextPressure?.unmount();window.meTubeSpecular?.unmount();}
function mountMediaInteractions(){
 const root=$('#main');window.meTubeChips?.mount(root);window.meTubePreview?.mount(root);window.meTubeHolo?.mount(root);window.meTubeRadar?.mount(root);window.meTubeChroma?.mount(root);window.meTubeDecrypt?.mount(root);window.meTubeShinyTitle?.mount(root);window.meTubeCardSwap?.mount(root);window.meTubeBounceCards?.mount(root);window.meTubeRollingGallery?.mount(root);
 window.meTubeFolders?.mount(root,{load:async(id,signal)=>{const playlist=await api(`/playlists/${id}`,{signal});return (playlist.items||[]).slice(0,3).map(video=>({src:coverUrl(video)}));}});
 window.meTubeSpotlight?.mount(root);window.meTubeMagicBento?.mount(root);window.meTubeMagnet?.mount(root);window.meTubeGlare?.mount(root);window.meTubeRotatingText?.mount(root);
 const playlist=state.playlist;
 if(playlist?.items?.length>1&&window.meTubePlaylistDrag){state.playlistDragCleanup=window.meTubePlaylistDrag.bind(root.querySelector('.playlist-rows'),{save:ids=>savePlaylistOrder(playlist,ids,root),notify:toast});}
}
async function savePlaylistOrder(playlist,ids,root){
 const videos=new Map(playlist.items.map(video=>[Number(video.id),video]));
 if(ids.length!==videos.size||new Set(ids).size!==ids.length||ids.some(id=>!videos.has(id)))throw new Error('播放列表已变化，请刷新后重试。');
 await api(`/playlists/${playlist.id}/order`,json('PUT',{ids}));
 if(state.playlist===playlist){playlist.items=ids.map(id=>videos.get(id));const playAll=root.querySelector('.playlist-play-all');if(playAll)playAll.href=`#watch/${ids[0]}?playlist=${playlist.id}`;}
}
async function render(){window.meTubeMediaIntegrity?.unmount();window.meTubePersonalBackup?.unmount();window.meTubeAnimeWatchPlan?.unmount();window.meTubePersonalCheckpoints?.unmount();window.meTubeVideoWorkspace?.unmount();window.meTubePersonalSearch?.unmount();window.meTubeWorkspaceTransfer?.unmount();window.meTubeClipCollections?.unmount();window.meTubeMediaCatalog?.unmount();window.meTubeSegmentPlayer?.unmount();window.meTubeSubtitleWorkbench?.unmount();resetRouteDialogs();window.meTubeGlass?.close?.(false);window.meTubeDemoMedia?.unmount();window.meTubeGlobalSearch?.close();if(!state.user){showAuth();return;}window.meTubeSpecular?.unmount($('#auth-page'));window.meTubeChips?.unmount($('#main'));window.meTubePreview?.unmount($('#main'));window.meTubeFolders?.unmount($('#main'));state.playlistDragCleanup?.();state.playlistDragCleanup=null;window.meTubeDepth?.unmount($('#main'));window.meTubeOrbit?.unmount($('#main'));window.meTubeCategories?.unmount($('#main'));window.meTubeHolo?.unmount($('#main'));window.meTubeRadar?.unmount($('#main'));window.meTubeChroma?.unmount($('#main'));window.meTubeLattice?.unmount($('#main'));window.meTubeLanyard?.unmount($('#main'));window.meTubeDecrypt?.unmount($('#main'));window.meTubeShinyTitle?.unmount($('#main'));window.meTubeCardSwap?.unmount($('#main'));window.meTubeBounceCards?.unmount($('#main'));window.meTubeRollingGallery?.unmount($('#main'));window.meTubeImageTrail?.unmount($('#main'));window.meTubeMagnet?.unmount($('#main'));window.meTubeGlare?.unmount($('#main'));window.meTubeScrollReveal?.unmount($('#main'));window.meTubeCountRoll?.unmount($('#main'));window.meTubeRotatingText?.unmount($('#main'));window.meTubeScreeningPetals?.unmount($('#main'));window.meTubeScreeningStage?.unmount($('#main'));window.meTubeScreeningReel?.unmount($('#main'));window.meTubeScreeningStars?.unmount($('#main'));window.meTubeScreeningTheater?.unmount($('#main'));window.meTubeCloud?.unmount();window.meTubeAnime?.unmount();unmountExtraFx();featureCleanup?.();clearTimeout(featureTimer);closePopovers();document.body.classList.remove('sidebar-open');if(state.metadataCleanup)state.metadataCleanup();mediaVideos.clear();state.homeVideos=[];state.playlistContext=null;state.queueContext=null;state.playlist=null;state.organizeMode=false;state.selectedIds.clear();showShell();if(state.playerCleanup){state.playerCleanup();state.playerCleanup=null;}const version=++state.routeVersion,scope=sessionScope(),current=()=>version===state.routeVersion&&scope===sessionScope();const {route,id,params}=routeParts();document.body.dataset.page=route;startScene(route);$('#breadcrumb').textContent=titles[route];$('.topbar-page').hidden=route==='home';document.title=`${titles[route]} · MeTube`;document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===route||(route==='playlist'&&a.dataset.nav==='playlists')||(route.startsWith('anime')&&a.dataset.nav==='anime')));$('#main').innerHTML=skeletonPage(route);window.meTubeLattice?.mount($('#main'));
 try{const categoryLoad=refreshCategories();if(['search','music','anime','animeDetail','animePlay','settings'].includes(route))void categoryLoad.catch(()=>{});else await categoryLoad;if(!current())return;let html;if(route==='home')html=await home();else if(route==='search')html=await searchPage(params);else if(['library','favorites','watchlater','history','uploads','following'].includes(route))html=await library(route,params);else if(route==='user')html=await userPage(id,params);else if(route==='categories')html=await categories();else if(route==='screening')html=await screening();else if(route==='music')html=await musicPage();else if(route==='playlists')html=await playlistsPage();else if(route==='playlist')html=await playlistPage(id);else if(route==='watch')html=await watch(id,params,current);else if(route==='anime'||route==='animeDetail'||route==='animePlay'||route==='settings')html=await window.meTubeAnime.render(route,id,params);else if(route==='profile')html=await profile();else html=await admin(params);if(!current())return;window.meTubeLattice?.unmount($('#main'));$('#main').innerHTML=html;window.meTubeDepth?.mount($('#main'));window.meTubeOrbit?.mount($('#main'));window.meTubeCategories?.mount($('#main'));mountMediaInteractions();mountExtraFx($('#main'));/* A re-render on the same view must not replay the entrance: page-in parks the panel 12px below where it lands, and the pointer is already on its way to the next control. */const view=location.hash;$('#main').classList.remove('page-enter');if(view!==state.lastViewHash){void $('#main').offsetWidth;$('#main').classList.add('page-enter');}state.lastViewHash=view;const mainRoutes=['home','search','library','categories','screening','music','favorites','watchlater','history','uploads','following','user','playlists','watch','profile','settings','admin'];const mainChange=mainRoutes.includes(route)&&route!==state.lastMainRoute;state.lastMainRoute=route;if(mainChange){$('#main').classList.remove('route-bloom');void $('#main').offsetWidth;$('#main').classList.add('route-bloom');clearTimeout(state.bloomTimer);state.bloomTimer=setTimeout(()=>$('#main').classList.remove('route-bloom'),2700);}if(route==='playlist'&&state.playlist)$('#breadcrumb').textContent=state.playlist.name;hydrateDurations();hydrateArtFraming($('#main'));hydrateGauges($('#main'));hydrateAdminTables($('#main'));try{if(route==='admin')window.meTubeMediaIntegrity?.mount({root:$('#main'),request:api,current});if(route==='profile'){window.meTubePersonalBackup?.mount({root:$('#main'),userId:state.user.id,current});window.meTubePersonalCheckpoints?.mount({root:$('#main'),userId:state.user.id,current,request:api});window.meTubeWorkspaceTransfer?.mount({root:$('#main'),userId:state.user.id,current,request:api});}}catch{window.meTubeMediaIntegrity?.unmount();window.meTubePersonalBackup?.unmount();window.meTubeAnimeWatchPlan?.unmount();window.meTubePersonalCheckpoints?.unmount();window.meTubeVideoWorkspace?.unmount();window.meTubePersonalSearch?.unmount();window.meTubeWorkspaceTransfer?.unmount();window.meTubeClipCollections?.unmount();}animateCounts($('#main'));if(route==='home'){startFeatureAutoplay();window.meTubeDemoMedia?.mount($('#main'));}else if(route!=='screening')api('/stats',{},current).then(s=>{if(current())syncSidebarStatus(s);}).catch(()=>{});if(route==='watch')bindPlayer();try{if(route==='watch'||route==='library')window.meTubeVideoWorkspace?.mount({root:$('#main'),route,videoId:id,userId:state.user.id,request:api,current,focusNoteId:params.get('workspaceNote')});if(route==='search')window.meTubePersonalSearch?.mount({root:$('#main'),request:api,current,initialQuery:params.get('keyword')||''});}catch{window.meTubeVideoWorkspace?.unmount();window.meTubePersonalSearch?.unmount();}try{window.meTubeMediaCatalog?.mount({root:$('#main'),userId:state.user.id,route,video:route==='watch'?state.watching:null,request:(path,signal)=>api(path,{signal},current),current});if(route==='watch'){window.meTubeSegmentPlayer?.mount({player:$('#player'),root:$('#main'),userId:state.user.id,videoId:state.watching.id,current});window.meTubeSubtitleWorkbench?.mount({player:$('#player'),root:$('#main'),current});}}catch{window.meTubeMediaCatalog?.unmount();window.meTubeSegmentPlayer?.unmount();window.meTubeSubtitleWorkbench?.unmount();}if(route==='anime'||route==='animeDetail'||route==='animePlay'||route==='settings')window.meTubeAnime.bind(route,id,params);try{if(route==='anime'||route==='animeDetail')window.meTubeAnimeWatchPlan?.mount({root:$('#main'),route,seriesId:id,request:api,current});}catch{window.meTubeAnimeWatchPlan?.unmount();}try{if(route==='watch'||route==='library')window.meTubeClipCollections?.mount({root:$('#main'),route,video:route==='watch'?state.watching:null,userId:state.user.id,request:api,current,focusId:params.get('clipCollection'),focusItem:params.get('clipItem')});}catch{window.meTubeClipCollections?.unmount();}if(route==='profile'){bindPassword();window.meTubeLanyard?.mount($('#main'),state.profileData);}window.scrollTo(0,0);window.meTubeScrollReveal?.mount($('#main'));if(route==='screening'){window.meTubeScreeningPetals?.mount($('#main'));window.meTubeScreeningStage?.mount($('#main'));window.meTubeScreeningReel?.mount($('#main'));window.meTubeScreeningStars?.mount($('#main'));window.meTubeScreeningTheater?.mount($('#main'));}if(route==='music')window.meTubeCloud?.mount($('#main'),{csrf:state.csrf,user:state.user,trackId:params.get('track'),collectionId:params.get('collection'),refresh:()=>render(),request:api,current,confirmCollectionDelete:()=>confirmAction('删除歌单？','只删除歌单记录，不删除任何音频文件。')});$('#main').focus({preventScroll:true});}catch(e){if(version===state.routeVersion){window.meTubeMediaIntegrity?.unmount();window.meTubePersonalBackup?.unmount();window.meTubeAnimeWatchPlan?.unmount();window.meTubePersonalCheckpoints?.unmount();window.meTubeVideoWorkspace?.unmount();window.meTubePersonalSearch?.unmount();window.meTubeWorkspaceTransfer?.unmount();window.meTubeClipCollections?.unmount();window.meTubeMediaCatalog?.unmount();window.meTubeSegmentPlayer?.unmount();window.meTubeSubtitleWorkbench?.unmount();window.meTubeChips?.unmount($('#main'));window.meTubePreview?.unmount($('#main'));window.meTubeFolders?.unmount($('#main'));state.playlistDragCleanup?.();state.playlistDragCleanup=null;window.meTubeDepth?.unmount($('#main'));window.meTubeOrbit?.unmount($('#main'));window.meTubeCategories?.unmount($('#main'));window.meTubeHolo?.unmount($('#main'));window.meTubeRadar?.unmount($('#main'));window.meTubeChroma?.unmount($('#main'));window.meTubeLattice?.unmount($('#main'));window.meTubeLanyard?.unmount($('#main'));window.meTubeDecrypt?.unmount($('#main'));window.meTubeShinyTitle?.unmount($('#main'));window.meTubeCardSwap?.unmount($('#main'));window.meTubeBounceCards?.unmount($('#main'));window.meTubeRollingGallery?.unmount($('#main'));window.meTubeImageTrail?.unmount($('#main'));window.meTubeMagnet?.unmount($('#main'));window.meTubeGlare?.unmount($('#main'));window.meTubeScrollReveal?.unmount($('#main'));window.meTubeCountRoll?.unmount($('#main'));window.meTubeRotatingText?.unmount($('#main'));window.meTubeScreeningPetals?.unmount($('#main'));window.meTubeScreeningStage?.unmount($('#main'));window.meTubeScreeningReel?.unmount($('#main'));window.meTubeScreeningStars?.unmount($('#main'));window.meTubeScreeningTheater?.unmount($('#main'));window.meTubeCloud?.unmount();unmountExtraFx();$('#main').innerHTML=`<div class="error-panel release-retry" role="alert"><h2>暂时无法打开</h2><p>${escapeHtml(e.message)}</p><p>确认本地服务已启动，再试一次。你的媒体文件不会因为页面加载失败而被删除。</p><div class="release-retry-actions"><button class="button primary" data-action="reload">重新加载</button><a class="button" href="#home">返回首页</a></div></div>`;$('#main').focus({preventScroll:true});}}
}
function confirmAction(title,message,trigger=document.activeElement){const current=routeCurrent();if(window.meTubeHoldConfirm)return window.meTubeHoldConfirm.open(title,message,trigger).then(ok=>ok&&current());return new Promise(resolve=>{const d=$('#confirm-dialog');$('#confirm-title').textContent=title;$('#confirm-message').textContent=message;$('#confirm-ok').onclick=()=>{d.close();resolve(current());};$('#confirm-cancel').onclick=()=>{d.close();resolve(false);};d.oncancel=()=>resolve(false);d.showModal();});}
function clearCoverPreview(){if(state.coverObjectUrl){URL.revokeObjectURL(state.coverObjectUrl);state.coverObjectUrl='';}const preview=$('#cover-preview'),empty=$('#cover-empty');preview.removeAttribute('src');preview.hidden=true;empty.hidden=false;$('#cover-remove').hidden=true;}
function setCoverPreview(source){const preview=$('#cover-preview'),empty=$('#cover-empty');if(state.coverObjectUrl){URL.revokeObjectURL(state.coverObjectUrl);state.coverObjectUrl='';}if(source instanceof File){state.coverObjectUrl=URL.createObjectURL(source);preview.src=state.coverObjectUrl;}else{preview.src=source;}preview.hidden=false;empty.hidden=true;$('#cover-remove').hidden=false;}
function syncEditorControls(){
 $('#upload-submit').disabled=state.uploading||!!state.coverJob;
 $('#cover-generate').disabled=state.uploading||!!state.coverJob||!(state.editorVideoId||$('#video-file').files[0]);
 $('#upload-form').querySelectorAll('input,select,textarea').forEach(el=>el.disabled=state.uploading);
 $('#cover-remove').disabled=state.uploading;
 $('#upload-dialog [data-close]').disabled=state.uploading;
 $('#upload-form').setAttribute('aria-busy',String(state.uploading||!!state.coverJob));
 renderCreatorPicker();
}
function cancelCoverGeneration(){state.coverJob?.abort();state.coverJob=null;syncEditorControls();}
async function generateVideoCover(){
 const source=state.editorVideoId?freshVideoStream(state.editorVideoId):$('#video-file').files[0];
 if(!source||state.uploading)return;
 cancelCoverGeneration();
 const job=new AbortController();state.coverJob=job;syncEditorControls();
 $('#cover-status').textContent='正在从视频中选取一帧…';
 try{
  const file=await window.meTubeCover.capture(source,{signal:job.signal});
  if(state.coverJob!==job)return;
  state.coverFile=file;state.coverSource='frame';$('#cover-input').value='';$('#remove-cover').value='false';setCoverPreview(file);
  $('#cover-status').textContent='已生成 1280 × 720 封面，也可以点击图片换成自己的封面。';
 }catch(error){if(state.coverJob===job&&error.name!=='AbortError')$('#cover-status').textContent=state.coverSource==='none'?`${error.message}。视频仍可正常上传。`:'截帧未完成，已保留原封面。';}
 finally{if(state.coverJob===job){state.coverJob=null;syncEditorControls();}}
}
function renderCreatorPicker(){
 const select=$('#creator-select'),list=$('#creator-selected'),hint=$('#creator-hint'),ids=$('#creator-ids');
 if(!select||!list)return;
 const ownerId=Number(state.creatorOwnerId)||0;
 const chosen=new Set(state.coCreators.map(item=>Number(item.id)));
 const options=(state.creatorUsers||[]).filter(user=>Number(user.id)!==ownerId&&!chosen.has(Number(user.id)));
 select.innerHTML=options.length?`<option value="">选择一位协作者</option>${options.map(user=>`<option value="${user.id}">${escapeHtml(user.username)}</option>`).join('')}`:'<option value="">没有可以添加的用户</option>';
 select.disabled=state.uploading||!options.length;
 list.innerHTML=state.coCreators.length?state.coCreators.map(user=>`<span class="creator-chip"><a class="creator-link" href="#user/${user.id}">${escapeHtml(user.username)}</a><button type="button" data-action="creator-remove" data-id="${user.id}" aria-label="移除共创者 ${escapeHtml(user.username)}">${icon('close')}</button></span>`).join(''):'<span class="creator-empty">还没有添加共创者。</span>';
 if(hint)hint.textContent=state.coCreators.length>=4?'最多添加 4 位共创者。视频会显示为「作者 × 共创者」。':'联合投稿会显示为「作者 × 共创者」，共创者的主页也会收录这段视频。';
 if(ids)ids.value=state.coCreators.map(user=>Number(user.id)).join(',');
 const add=$('#creator-add');if(add)add.disabled=state.uploading||!options.length||state.coCreators.length>=4;
}
async function loadCreatorUsers(){
 if(state.creatorUsers)return;
 const scope=sessionScope(),current=()=>scope!==null&&scope===sessionScope();
 try{const users=await api('/users',{},current);if(!current())return;state.creatorUsers=users;}
 catch(error){if(current())toast(error.message,true);return;}
 if($('#upload-dialog')?.open)renderCreatorPicker();
}
function openBatchImport(){
 if(!state.user||state.uploading||!window.meTubeBatchImport)return;
 if(!state.categories.length){toast('请先在管理后台创建视频分类。',true);return;}
 const owner=state.user.id,csrf=state.csrf;
 window.meTubeBatchImport.open({
  categories:state.categories,
  isCurrent:()=>state.user?.id===owner&&state.csrf===csrf,
  async upload(file,title,categoryId){
   if(state.user?.id!==owner||state.csrf!==csrf)throw Object.assign(new Error('账号会话已变化，请重新登录后检查媒体库。'),{stop:true,unauthorized:true});
   const data=new FormData();data.append('file',file,file.name);data.append('title',title);data.append('categoryId',categoryId);
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),900000);
   try{
    const response=await fetch(`${base}/api/videos/import`,{method:'POST',headers:{'X-CSRF-Token':csrf},body:data,signal:controller.signal});
    const result=await response.json().catch(()=>null);
    if(state.user?.id!==owner||state.csrf!==csrf)throw Object.assign(new Error('账号会话已变化，结果需在原账号中核对。'),{stop:true,unauthorized:true});
    if(response.status===409&&result?.code==='DUPLICATE_VIDEO')return {duplicate:true};
    if(!response.ok){
     const unauthorized=response.status===401;
     throw Object.assign(new Error(result?.message||`上传失败 (${response.status})`),{stop:unauthorized||![400,413,415,422].includes(response.status),unauthorized});
    }
    if(!result||!Number.isSafeInteger(Number(result.id))||Number(result.id)<=0)throw Object.assign(new Error('服务器已响应，但无法确认保存结果，请先检查视频库。'),{stop:true});
    return result;
   }catch(error){
    if(error.stop!==undefined)throw error;
    throw Object.assign(new Error('连接中断或超时，保存结果不确定。请先检查媒体库，不要直接重复导入。'),{stop:true});
   }finally{clearTimeout(timer);}
  },
  onClose(summary){
   if(summary.unauthorized&&state.user?.id===owner&&state.csrf===csrf){state.user=null;showAuth();toast('登录已过期，请重新登录。',true);return;}
   if(summary.saved&&state.user?.id===owner&&state.csrf===csrf){invalidateCategories();void render();}
  }
 });
}
function cancelVideoUpload(){
 const job=state.uploadJob,dialog=$('#upload-dialog');
 if(!job&&!dialog?.open)return;
 state.uploadJob=null;state.uploading=false;
 try{job?.abort();}catch{}
 cancelCoverGeneration();syncEditorControls();if(dialog?.open)dialog.close();
}
function uploadDialog(video=null){
 if(!state.user||state.uploading||$('#upload-dialog').open)return;const form=$('#upload-form');cancelCoverGeneration();state.editorMode=video?'edit':'upload';state.editorVideoId=video?.id||null;state.coverFile=null;state.coverSource=video?.hasCover?'saved':'none';form.reset();clearCoverPreview();$('#upload-error').textContent='';$('#upload-progress').hidden=true;$('#upload-meter').value=0;$('#upload-status').textContent='';$('#upload-progress').dataset.state='idle';$('#upload-progress').dataset.percent='0';$('#upload-progress').style.setProperty('--upload-percent','0');$('#remove-cover').value='false';$('#file-label').textContent='选择本地视频';$('#cover-status').textContent=video?'可以上传图片，或从这段视频中生成封面。':'选择视频后自动生成封面，也可以上传自己的图片。';
 $('#upload-heading').textContent=video?'编辑视频':'上传视频';$('#upload-submit').textContent=video?'保存修改':'开始上传';$('.video-file-field').hidden=!!video;$('#video-file').required=!video;
 if(video){form.elements.title.value=video.title||'';form.elements.description.value=video.description||'';form.elements.categoryId.value=String(video.categoryId||'');if(video.hasCover)setCoverPreview(coverUrl(video));}
 state.coCreators=video?creatorMembers(video).filter(member=>member.id&&Number(member.id)!==Number(video.userId)).map(member=>({id:Number(member.id),username:member.name})):[];
 state.creatorOwnerId=Number(video?.userId)||Number(state.user.id)||0;
 renderCreatorPicker();void loadCreatorUsers();
 window.meTubeStepper?.open(!!video);
 syncEditorControls();$('#upload-dialog').showModal();
}
function openPlaylistDialog(playlist=null,trigger=document.activeElement,pendingIds=[]){
 if($('#playlist-dialog').open)return;
 const form=$('#playlist-form');form.reset();form.elements.id.value=playlist?.id||'';form.elements.name.value=playlist?.name||'';form.elements.description.value=playlist?.description||'';
 $('#playlist-heading').textContent=playlist?'编辑播放列表':'新建播放列表';$('#playlist-error').textContent='';const record=scopedDialogs.open('playlist-dialog',trigger);if(record)record.pendingIds=[...pendingIds];
}
function renderPlaylistPicker(){
 const list=state.playlists,count=state.pickerVideoIds?.length||0;
 const hint=$('#playlist-picker-hint');if(hint)hint.textContent=count>1?`已选择 ${count} 个视频，选择一个播放列表或新建一个。`:'选择一个播放列表，或新建一个。';
 $('#playlist-picker-list').innerHTML=list.length?list.map(p=>`<button type="button" class="playlist-picker-item" data-action="playlist-pick" data-id="${p.id}" data-animated-item role="listitem"><span class="playlist-picker-icon">${icon('playlist')}</span><span class="playlist-picker-copy"><strong>${escapeHtml(p.name)}</strong><small>${p.videoCount} 个视频</small></span>${icon('plus')}</button>`).join(''):'<p class="playlist-picker-empty">还没有播放列表，先新建一个吧。</p>';
 window.meTubeAnimatedList?.refresh($('#playlist-picker-list'));
}
let pickerLoadSerial=0;
async function openPlaylistPicker(videoIdOrIds,trigger=document.activeElement){
 const ids=(Array.isArray(videoIdOrIds)?videoIdOrIds:[videoIdOrIds]).map(Number).filter(n=>Number.isInteger(n)&&n>0);
 if(!ids.length)return;
 const serial=++pickerLoadSerial,inRoute=routeCurrent(),current=()=>serial===pickerLoadSerial&&inRoute();
 const playlists=await api('/playlists',{},current);if(!current()||$('#playlist-picker').open)return;
 state.pickerVideoIds=ids;state.pickerVideoId=ids[0];state.playlists=playlists;renderPlaylistPicker();scopedDialogs.open('playlist-picker',trigger);window.meTubeAnimatedList?.enter($('#playlist-picker-list'));
}
function syncBatchUI(){
 const root=$('#main'),page=root?.querySelector('.library-page');if(!page)return;
 page.classList.toggle('is-selecting',state.organizeMode);
 const toggleBtn=page.querySelector('.organize-toggle-btn');
 if(toggleBtn){toggleBtn.setAttribute('aria-pressed',String(state.organizeMode));const span=toggleBtn.querySelector('span');if(span)span.textContent=state.organizeMode?'完成整理':'批量整理';}
 const bar=page.querySelector('.batch-bar');if(bar)bar.hidden=!state.organizeMode;
 const cards=[...page.querySelectorAll('.video-card[data-video-id]')];
 cards.forEach(card=>{
  const on=state.selectedIds.has(Number(card.dataset.videoId));
  card.classList.toggle('is-selected',on);
  const chip=card.querySelector('.card-select-chip');if(chip)chip.setAttribute('aria-pressed',String(on));
 });
 const count=state.selectedIds.size;
 const badge=page.querySelector('[data-batch-count]');if(badge)badge.textContent=String(count);
 bar?.querySelectorAll('[data-action="batch-playlist"],[data-action="batch-op"]').forEach(btn=>{btn.disabled=!count;});
}
function toggleSelectId(id,force){
 const vid=Number(id);if(!Number.isInteger(vid)||vid<=0)return;
 const next=force===undefined?!state.selectedIds.has(vid):!!force;
 if(next)state.selectedIds.add(vid);else state.selectedIds.delete(vid);
 syncBatchUI();
}
function syncPlaylistSourceCount(){
 const ps=state.playlistSource,count=ps.selected.size;
 const info=$('#playlist-source-count'),submit=$('#playlist-source-submit');
 if(info)info.textContent=count?`已选择 ${count} 个视频准备加入`:'请勾选至少一个未加入的视频';
 if(submit){submit.disabled=!count||scopedDialogs.busy('playlist-source-dialog');submit.textContent=count?`加入所选 (${count})`:'加入所选';}
}
function renderPlaylistSource(){
 const ps=state.playlistSource,listEl=$('#playlist-source-list');if(!listEl)return;
 const existing=new Set((state.playlist?.items||[]).map(v=>Number(v.id)));
 const q=(ps.keyword||'').trim().toLowerCase();
 const visible=q?ps.items.filter(v=>`${v.title||''} ${v.username||''} ${v.categoryName||''}`.toLowerCase().includes(q)):ps.items;
 if(!visible.length){
  listEl.innerHTML=`<p class="playlist-picker-empty">${ps.items.length?'没有匹配的视频，换个关键词试试':'这个分类清单里还没有视频'}</p>`;
  syncPlaylistSourceCount();return;
 }
 listEl.innerHTML=visible.map(v=>{
  const vid=Number(v.id),already=existing.has(vid),checked=!already&&ps.selected.has(vid);
  return `<label class="playlist-source-item${already?' is-existing':''}" role="listitem"><input type="checkbox" value="${vid}" ${already?'disabled checked':(checked?'checked':'')}><img src="${coverUrl(v)}" alt="" loading="lazy"><span class="playlist-source-copy"><strong>${escapeHtml(v.title)}</strong><small>${escapeHtml(v.username||'')} · ${escapeHtml(v.categoryName||'')}</small></span>${already?'<span class="playlist-source-badge">已在列表中</span>':''}</label>`;
 }).join('');
 syncPlaylistSourceCount();
}
async function loadPlaylistSource(scope){
 const record=scopedDialogs.get('playlist-source-dialog');if(!scopedDialogs.current(record)||record.locked)return;
 const serial=++record.serial,current=()=>scopedDialogs.current(record)&&!record.locked&&record.serial===serial;
 const ps=state.playlistSource;ps.scope=scope||'favorites';
 $('#playlist-source-dialog').querySelectorAll('[data-action="playlist-source-tab"]').forEach(btn=>{
  const active=btn.dataset.scope===ps.scope;btn.classList.toggle('is-active',active);btn.setAttribute('aria-selected',String(active));
 });
 $('#playlist-source-list').innerHTML='<p class="playlist-picker-empty">正在读取视频列表…</p>';
 try{const res=await api(`/videos?scope=${encodeURIComponent(ps.scope)}&size=48`,{},current);if(!current())return;ps.items=res.items||[];renderPlaylistSource();}
 catch(error){if(current())$('#playlist-source-list').textContent=error.message;}
}
async function openPlaylistSourceDialog(playlistId,trigger=document.activeElement){
 if($('#playlist-source-dialog').open)return;
 state.playlistSource={id:Number(playlistId),scope:'favorites',keyword:'',selected:new Set(),items:[]};
 $('#playlist-source-search').value='';
 syncPlaylistSourceCount();scopedDialogs.open('playlist-source-dialog',trigger);
 await loadPlaylistSource('favorites');
}
async function logout(){await api('/auth/logout',{method:'POST'});await refreshSession();showAuth();}
async function action(button,event){const {action,id}=button.dataset;
 if(action==='video-fingerprints'){
  if(!state.user||!window.meTubeFingerprints)return;
  const owner=state.user.id,csrf=state.csrf;
  window.meTubeFingerprints.open(async(path,options)=>{
   const active=()=>state.user?.id===owner&&state.csrf===csrf;
   if(!active())throw new Error('账号会话已变化，请重新登录。');
   const result=await api(path,options,active);
   if(!active())throw new Error('账号会话已变化，请重新登录。');
   return result;
  });return;
 }
 if(action==='batch-import'){openBatchImport();return;}if(action==='upload'){uploadDialog();return;}if(action==='music-upload'){window.meTubeCloud?.openUpload(state.csrf);return;}if(action==='reload'){render();return;}
 if(action==='toggle-sidebar'){if(matchMedia('(max-width: 900px)').matches){document.body.classList.toggle('sidebar-open');}else{const collapsed=!document.body.classList.contains('sidebar-collapsed');document.body.classList.toggle('sidebar-collapsed',collapsed);localStorage.setItem('metube-sidebar',collapsed?'collapsed':'expanded');}return;}
 if(action==='toggle-theme'){setTheme(!document.body.classList.contains('theme-dark'));if(button.closest('.popover'))closePopovers();return;}
 if(action==='motion-auto'){window.meTubeMotion?.set('auto');return;}
 if(action==='motion-full'){window.meTubeMotion?.set('full');return;}
 if(action==='motion-reduced'){window.meTubeMotion?.set('reduced');return;}
 if(action==='toggle-notifications'){togglePopover('notification-panel');return;}
 if(action==='toggle-account'){togglePopover('account-menu');return;}
 if(action==='feature-prev'||action==='feature-next'){changeFeature(featureIndex+(action==='feature-prev'?-1:1));return;}
 if(action==='feature-select'){changeFeature(Number(button.dataset.index));return;}
 if(action==='feature-pause'){featurePaused=!featurePaused;scheduleFeature();return;}
 if(action==='scene-prev'||action==='scene-next'){setScene((sceneIndex<0?0:sceneIndex)+(action==='scene-prev'?-1:1),{manual:true});return;}
 if(action==='scene-shuffle'){setScene(sceneRandomIndex(),{manual:true});return;}
 if(action==='scene-select'){setScene(Number(button.dataset.index),{manual:true});closePopovers();$('#scene-picker-toggle')?.focus({preventScroll:true});return;}
 if(action==='scene-auto'){sceneAuto=!sceneAuto;try{localStorage.setItem('metube-scene-auto',String(sceneAuto));}catch{}updateSceneUI();scheduleScene();return;}
 if(action==='scene-picker'){togglePopover('scene-picker');return;}
 if(action==='artwork'){showArtwork(Number(button.dataset.index),button,{x:event?.clientX,y:event?.clientY});return;}
 if(action==='artwork-prev'||action==='artwork-next'){showArtwork(artworkIndex+(action==='artwork-prev'?-1:1),undefined,{x:event?.clientX,y:event?.clientY});return;}
 if(action==='favorite'||action==='watch-later'){
  if(button.disabled)return;const value=button.dataset.value!=='true';
  if(!await changeSavedVideo(id,action,value))return;closeVideoMenus();toast(action==='favorite'?(value?'已加入收藏':'已取消收藏'):(value?'已加入稍后观看':'已从稍后观看移除'));const route=routeParts().route;if(!value&&((action==='favorite'&&route==='favorites')||(action==='watch-later'&&route==='watchlater')))await render();return;
 }
 if(action==='follow'){
  if(!state.user||button.disabled)return;const value=button.dataset.value!=='true',uid=Number(id);
  const buttons=[...document.querySelectorAll(`[data-action="follow"][data-id="${uid}"]`)];
  buttons.forEach(item=>{item.disabled=true;item.setAttribute('aria-busy','true');});
  try{const profile=await api(`/users/${uid}/follow`,{method:value?'POST':'DELETE'});syncFollow(uid,value,profile.followers);toast(value?`已关注 ${profile.username}`:'已取消关注');if(!value&&routeParts().route==='following')await render();}
  finally{buttons.forEach(item=>{if(item.isConnected){item.disabled=false;item.removeAttribute('aria-busy');}});}
  return;
 }
 if(action==='creator-add'){
  const select=$('#creator-select'),uid=Number(select?.value);if(!uid)return;
  if(state.coCreators.length>=4){toast('最多添加 4 位共创者',true);return;}
  const user=(state.creatorUsers||[]).find(item=>Number(item.id)===uid);if(!user)return;
  state.coCreators.push({id:user.id,username:user.username});renderCreatorPicker();return;
 }
 if(action==='creator-remove'){state.coCreators=state.coCreators.filter(item=>Number(item.id)!==Number(id));renderCreatorPicker();return;}
 if(action==='repair-cover'){const video=await api(`/videos/${id}`);uploadDialog(video);void generateVideoCover();return;}
 if(action==='edit-video'){const video=state.watching?.id===Number(id)?state.watching:await api(`/videos/${id}`);uploadDialog(video);return;}
 if(action==='delete-video'){if(!await confirmAction('删除这段视频？','视频文件、相关收藏和播放记录都会被删除。'))return;await api(`/videos/${id}`,{method:'DELETE'});toast('视频已删除');if(routeParts().route==='watch')location.hash='library';else render();return;}
 if(action==='clear-history'){if(!await confirmAction('清空播放历史？','只会清空你的观看记录，视频文件会保留。'))return;const shred=window.meTubeShredder?.begin([...document.querySelectorAll('#main .video-card')])||null;try{await api('/history',{method:'DELETE'});if(shred)await shred.done;toast('播放历史已清空');render();}catch(error){shred?.cancel();throw error;}return;}
 if(action==='remove-history'){if(!await confirmAction('从历史移除这条记录？','只删除这一段视频在你播放历史里的记录，视频、收藏和稍后观看都不受影响。'))return;closeVideoMenus();const card=button.closest('.video-card'),shred=window.meTubeShredder?.begin(card?[card]:[])||null;try{await api(`/videos/${Number(id)}/history`,{method:'DELETE'});if(shred)await shred.done;toast('这条观看记录已移除');render();}catch(error){shred?.cancel();throw error;}return;}
 if(action==='coin'){const amount=Number(button.dataset.amount)||1;closeVideoMenus();const video=await api(`/videos/${id}/coins`,json('POST',{amount}));applyCoin(video);toast(amount>1?'已投出 2 枚硬币':'已投出 1 枚硬币');return;}
 if(action==='cancel-coin'){closeVideoMenus();const video=await api(`/videos/${id}/coins`,{method:'DELETE'});applyCoin(video);toast('硬币已撤回');return;}
 if(action==='comment-reply'){setCommentReply(id,button.dataset.user);return;}
 if(action==='comment-delete'){const video=state.watching;if(!video)return;if(!await confirmAction('删除这条评论？','它的回复也会一起删除。'))return;await api(`/videos/${video.id}/comments/${id}`,{method:'DELETE'});toast('评论已删除');await state.social?.refresh();return;}
 if(action==='organize-toggle'){state.organizeMode=!state.organizeMode;if(state.organizeMode)$('#main')?.querySelector('.depth-browser:not(.is-depth-grid) .depth-view-toggle button:last-child')?.click();else state.selectedIds.clear();syncBatchUI();return;}
 if(action==='select-toggle'){toggleSelectId(id);return;}
 if(action==='select-all'){$('#main').querySelectorAll('.video-card[data-video-id]').forEach(c=>state.selectedIds.add(Number(c.dataset.videoId)));syncBatchUI();return;}
 if(action==='select-none'){state.selectedIds.clear();syncBatchUI();return;}
 if(action==='batch-playlist'){if(!state.selectedIds.size)return;await openPlaylistPicker([...state.selectedIds],button);return;}
 if(action==='batch-op'){
  const ids=[...state.selectedIds],op=button.dataset.op;if(!ids.length||!op)return;
  button.disabled=true;
  try{
   const res=await api('/videos/batch-action',json('POST',{action:op,videoIds:ids}));
   const opLabels={favorite:'已批量加入收藏',unfavorite:'已批量取消收藏','watch-later':'已批量加入稍后观看','unwatch-later':'已批量移出稍后观看','remove-history':'已批量移除观看记录'};
   toast(`${opLabels[op]||'操作完成'}（${res.count} 个视频）`);
   state.organizeMode=false;state.selectedIds.clear();await render();
  }finally{if(button.isConnected)button.disabled=false;}
  return;
 }
 if(action==='restart-video'){
  const player=$('#main').querySelector('#player');if(!player)return;
  player.currentTime=0;void player.play().catch(()=>{});
  const note=$('#main').querySelector('#resume-note');if(note)note.textContent='已从头开始播放。';
  if(state.watching){state.watching.progress=0;void api(`/videos/${state.watching.id}/history`,json('PUT',{progress:0,play:false})).catch(()=>{});}
  return;
 }
 if(action==='playlist-browse-add'){await openPlaylistSourceDialog(id,button);return;}
 if(action==='playlist-source-tab'){await loadPlaylistSource(button.dataset.scope);return;}
 if(action==='playlist-create'){const picker=$('#playlist-picker');if(scopedDialogs.busy('playlist-picker'))return;const record=scopedDialogs.get('playlist-picker'),pending=picker.open?[...state.pickerVideoIds]:[];const trigger=picker.open?record?.trigger:button;if(picker.open)scopedDialogs.invalidate('playlist-picker');state.pickerVideoId=null;state.pickerVideoIds=[];openPlaylistDialog(null,trigger,pending);return;}
 if(action==='playlist-edit'){const current=routeCurrent();const playlist=state.playlist?.id===Number(id)?state.playlist:await api(`/playlists/${id}`,{},current);if(current())openPlaylistDialog(playlist,button);return;}
 if(action==='playlist-add'){closeVideoMenus();await openPlaylistPicker(Number(id),button);return;}
 if(action==='playlist-pick'){
  const ids=[...state.pickerVideoIds];if(!ids.length)return;
  const record=scopedDialogs.begin('playlist-picker');if(!record)return;
  const current=()=>scopedDialogs.current(record);
  try{
   const res=ids.length===1?await api(`/playlists/${id}/videos/${ids[0]}`,{method:'PUT'},current):await api(`/playlists/${id}/videos`,json('PUT',{ids}),current);
   if(!current())return;
   toast(ids.length===1?'已加入播放列表':res.added>0?`已将 ${res.added} 个视频加入播放列表`:'所选视频均已在播放列表中');
   state.playlists=[];state.pickerVideoId=null;state.pickerVideoIds=[];state.organizeMode=false;state.selectedIds.clear();scopedDialogs.invalidate('playlist-picker',{focus:true});
   if(routeParts().route==='playlist')await render();else syncBatchUI();
  }catch(error){if(current())toast(error.message,true);}
  finally{if(current())scopedDialogs.unlock(record);}
  return;
 }
 if(action==='playlist-delete'){await confirmedMutation(button,'删除这个播放列表？','只删除清单本身，视频文件和观看记录都会保留。',async current=>{await api(`/playlists/${id}`,{method:'DELETE'},current);if(!current())return;toast('播放列表已删除');location.hash='playlists';});return;}
 if(action==='playlist-remove'){if(button.closest('.playlist-rows')?.getAttribute('aria-busy')==='true')return;await api(`/playlists/${button.dataset.playlist}/videos/${id}`,{method:'DELETE'});toast('已从播放列表移除');render();return;}
 if(action==='playlist-move'){const list=button.closest('.playlist-rows');if(list?.getAttribute('aria-busy')==='true')return;const playlist=state.playlist;const items=playlist?.items||[];const from=items.findIndex(item=>item.id===Number(id));const to=from+Number(button.dataset.dir);if(from<0||to<0||to>=items.length)return;const next=[...items];const [moved]=next.splice(from,1);next.splice(to,0,moved);button.disabled=true;list?.setAttribute('aria-busy','true');try{await savePlaylistOrder(playlist,next.map(item=>item.id),$('#main'));await render();}finally{if(list?.isConnected){list.removeAttribute('aria-busy');button.disabled=false;}}return;}
 if(action==='logout'){await logout();return;}
 if(action==='category-add'||action==='category-edit'){if($('#category-dialog').open)return;const c=state.categories.find(c=>String(c.id)===id)||{id:'',name:'',description:''};const form=$('#category-form');form.elements.id.value=c.id;form.elements.name.value=c.name;form.elements.description.value=c.description;$('#category-heading').textContent=c.id?'编辑分类':'新增分类';$('#category-error').textContent='';scopedDialogs.open('category-dialog',button);return;}
 if(action==='category-delete'){await confirmedMutation(button,'删除这个分类？','存在关联视频的分类无法删除。',async current=>{await api(`/admin/categories/${id}`,{method:'DELETE'},current);if(!current())return;toast('分类已删除');render();});return;}
 if(action==='user-followers'){
  if($('#follower-dialog').open)return;
  const form=$('#follower-form');form.reset();form.elements.id.value=id;form.elements.count.value=button.dataset.followers||'0';
  $('#follower-heading').textContent=`设置 ${button.dataset.username||'用户'} 的粉丝数`;
  $('#follower-hint').textContent=`当前显示 ${button.dataset.followers||0} 位粉丝，其中 ${button.dataset.boost||0} 位来自后台设定，真实关注会继续累加。`;
  $('#follower-error').textContent='';scopedDialogs.open('follower-dialog',button);return;
 }
 if(action==='user-delete'){await confirmedMutation(button,'删除这个用户？','删除后，该用户的收藏和播放记录也会被清空。',async current=>{await api(`/admin/users/${id}`,{method:'DELETE'},current);if(!current())return;toast('用户已删除');render();});return;}
 if(action==='user-toggle'||action==='user-role'){const role=action==='user-role'?(button.dataset.role==='ADMIN'?'USER':'ADMIN'):button.dataset.role;const enabled=action==='user-toggle'?button.dataset.enabled!=='true':button.dataset.enabled==='true';await confirmedMutation(button,'更新用户权限或状态？','该用户现有的登录状态将立即失效。',async current=>{await api(`/admin/users/${id}`,json('PUT',{role,enabled}),current);if(!current())return;toast('用户已更新');render();});}
}
document.addEventListener('click',e=>{
 if(state.organizeMode&&!e.target.closest('[data-action]')&&!e.target.closest('.video-menu,.card-quick-action,.cover-repair')){
  const card=e.target.closest('#main .video-card[data-video-id]');
  if(card){e.preventDefault();toggleSelectId(card.dataset.videoId);return;}
 }
 const close=e.target.closest('[data-close]');if(close&&!close.disabled){const id=close.dataset.close,dialog=document.getElementById(id);if(dialog?.open&&!scopedDialogs.busy(id)){if(scopedDialogs.get(id))scopedDialogs.invalidate(id,{focus:true});else dialog.close();}}const button=e.target.closest('[data-action]');if(button)action(button,e).catch(e=>toast(e.message,true));else if(!e.target.closest('.popover'))closePopovers();if(e.target.closest('.sidebar a')&&matchMedia('(max-width: 900px)').matches)document.body.classList.remove('sidebar-open');
});
document.addEventListener('submit',e=>{
 const filter=e.target.closest('[data-collection-filter]');
 if(filter){e.preventDefault();const route=filter.dataset.route||'library';const val=(filter.querySelector('input')?.value||'').trim();location.hash=routeWithParams(route,routeParts().params,{keyword:val||null,page:'1'});}
});
document.addEventListener('click',e=>{if(!e.target.closest('.video-menu,.watch-manage'))closeVideoMenus();});
document.addEventListener('toggle',e=>{if(e.target.matches('.video-menu,.watch-manage')&&e.target.open)closeVideoMenus(e.target);},true);
document.addEventListener('keydown',e=>{if(e.defaultPrevented||document.querySelector('dialog[open]'))return;if(e.key==='Escape'){const picker=$('#scene-picker');if(picker&&!picker.hidden){closePopovers();$('#scene-picker-toggle')?.focus();e.preventDefault();return;}const menu=document.querySelector('.video-menu[open],.watch-manage[open]');if(menu){closeVideoMenus();menu.querySelector('summary').focus();e.preventDefault();return;}const popover=document.querySelector('.popover:not([hidden])');if(popover){closePopovers();(popover.id==='account-menu'?$('#user-button'):$('.notification-trigger'))?.focus();e.preventDefault();return;}const panel=$('#entry-panel');if(panel&&!panel.hidden){closeEntryForm();e.preventDefault();return;}if(document.body.classList.contains('sidebar-open')){document.body.classList.remove('sidebar-open');$('#sidebar-toggle')?.focus();e.preventDefault();return;}}});
$('#upload-button').onclick=()=>uploadDialog();
$('#bgm-toggle').onclick=toggleLoginBgm;
$('#login-bgm').addEventListener('play',syncLoginBgm);$('#login-bgm').addEventListener('pause',syncLoginBgm);
$('#entry-panel-close').onclick=closeEntryForm;
$('#entry-panel-scrim').onclick=()=>{const form=$('#auth-form');if(form.elements.username.value||form.elements.password.value||authJob)return;closeEntryForm();};
$('#entry-fallback').addEventListener('click',e=>{const btn=e.target.closest&&e.target.closest('[data-entry-open]');if(btn)openEntryForm(btn.dataset.entryOpen);});
$('#motion-toggle').addEventListener('click',()=>{window.meTubeMotion?.toggle();});
window.meTubeGlobalSearch=window.meTubeGlobalSearchFactory?.bind({
 document,form:$('#search-form'),panel:$('#global-search-results'),
 active:()=>state.user?String(state.user.id)+':'+state.csrf:null,
 request:(keyword,signal,isCurrent)=>api('/search?'+new URLSearchParams({keyword,kind:'all',page:'1'}),{signal},isCurrent),
 searchHref
});
$('#search-form').onsubmit=e=>{e.preventDefault();window.meTubeGlobalSearch?.close();const keyword=$('#search-input').value.trim();location.hash=keyword?searchHref(keyword):'#library';};
document.addEventListener('submit',e=>{if(!e.target.matches?.('[data-media-search]'))return;e.preventDefault();const keyword=String(new FormData(e.target).get('keyword')||'').trim();location.hash=keyword?searchHref(keyword):'#library';});
$('#auth-toggle').onclick=()=>setAuthMode(!state.register);
$('#auth-form').onsubmit=async e=>{
 e.preventDefault();const b=$('#auth-submit');if(b.disabled||authJob)return;
 const register=state.register,form=e.target,values=Object.fromEntries(new FormData(form)),fields=[...form.querySelectorAll('input')].map(node=>[node,node.disabled]);
 const job={controller:new AbortController(),hash:location.hash,unlock:()=>{
  for(const [node,disabled] of fields)node.disabled=disabled;b.disabled=false;$('#auth-toggle').disabled=false;$('#entry-panel-close').disabled=false;
  form.removeAttribute('aria-busy');b.textContent=state.register?'注册并进入 MeTube →':'登录 MeTube →';
 }};
 authJob=job;const current=()=>authJob===job&&job.hash===location.hash;
 for(const [node] of fields)node.disabled=true;b.disabled=true;$('#auth-toggle').disabled=true;$('#entry-panel-close').disabled=true;form.setAttribute('aria-busy','true');b.textContent=register?'注册中…':'登录中…';$('#auth-error').textContent='';$('#entry-panel').focus({preventScroll:true});
 try{
  await refreshSession(current,job.controller.signal);if(!current())return;
  const data=await api(register?'/auth/register':'/auth/login',{...json('POST',values),signal:job.controller.signal},current);
  if(!current())return;state.user=data.user;state.csrf=data.csrf;state.needsSetup=false;form.reset();authJob=null;job.unlock();await render();
 }catch(err){if(current())$('#auth-error').textContent=err.message;}
 finally{if(authJob===job){authJob=null;job.unlock();if(!$('#entry-panel').hidden)$('#auth-submit').focus({preventScroll:true});}}
};
$('#video-file').onchange=e=>{
 cancelCoverGeneration();const file=e.target.files[0];$('#upload-error').textContent='';
 if(state.coverSource==='frame'){state.coverFile=null;state.coverSource='none';clearCoverPreview();}
 $('#file-label').textContent=file?`${file.name} · ${sizeText(file.size)}`:'选择本地视频';
 if(file&&(!/\.(mp4|webm|mov)$/i.test(file.name)||file.size>1073741824||file.size===0)){
  $('#upload-error').textContent=file.size>1073741824?'视频最大支持 1 GB':file.size===0?'视频文件为空，请重新选择':'请选择 MP4、WebM 或 MOV 视频';
  e.target.value='';$('#file-label').textContent='选择本地视频';
 }else if(file){
  if(!$('#upload-title').value)$('#upload-title').value=file.name.replace(/\.[^.]+$/,'').slice(0,120);
  if(state.coverSource!=='custom')void generateVideoCover();
 }
 syncEditorControls();
};
$('#cover-input').onchange=e=>{
 const file=e.target.files[0];if(!file)return;
 if(!/\.(jpe?g|png|webp)$/i.test(file.name)||(file.type&&!['image/jpeg','image/png','image/webp'].includes(file.type))){e.target.value='';$('#upload-error').textContent='封面仅支持 JPG、PNG 或 WebP';return;}
 if(file.size>5242880){e.target.value='';$('#upload-error').textContent='封面最大支持 5 MB';return;}
 cancelCoverGeneration();state.coverFile=file;state.coverSource='custom';$('#upload-error').textContent='';$('#remove-cover').value='false';setCoverPreview(file);$('#cover-status').textContent='已选择自定义封面，点击图片可重新选择。';
};
$('#cover-generate').onclick=()=>void generateVideoCover();
$('#cover-remove').onclick=e=>{e.preventDefault();cancelCoverGeneration();state.coverFile=null;state.coverSource='none';$('#cover-input').value='';$('#remove-cover').value=state.editorMode==='edit'?'true':'false';clearCoverPreview();$('#cover-status').textContent='将使用 MeTube 默认封面，仍可重新上传或从视频生成。';};
$('#upload-dialog').addEventListener('cancel',e=>{if(state.uploading)e.preventDefault();});
$('#upload-dialog').addEventListener('close',()=>{if($('#upload-dialog').open)return;cancelCoverGeneration();clearCoverPreview();state.coverFile=null;});
window.addEventListener('beforeunload',e=>{if(state.uploading){e.preventDefault();e.returnValue='';}});
$('#upload-form').onsubmit=e=>{
 e.preventDefault();if(state.uploading||state.coverJob)return;
 const form=e.target,file=form.elements.file.files[0],cover=state.coverFile,editing=state.editorMode==='edit';
 if(!editing&&!file){$('#upload-error').textContent='请选择要上传的视频';return;}
 if(file&&file.size>1073741824){$('#upload-error').textContent='视频最大支持 1 GB';return;}
 if(file&&(!/\.(mp4|webm|mov)$/i.test(file.name)||file.size===0)){$('#upload-error').textContent='请选择非空的 MP4、WebM 或 MOV 视频';return;}
 const data=new FormData(form);if(!file)data.delete('file');if(cover)data.set('cover',cover,cover.name);else data.delete('cover');if(!editing)data.delete('removeCover');data.set('creatorIds',state.coCreators.map(user=>Number(user.id)).join(','));
 state.uploading=true;syncEditorControls();$('#upload-progress').hidden=false;$('#upload-meter').value=0;$('#upload-status').textContent='准备上传…';$('#upload-error').textContent='';
 const uploadProgress=$('#upload-progress');uploadProgress.dataset.state='uploading';uploadProgress.dataset.percent='0';uploadProgress.style.setProperty('--upload-percent','0');
 const scope=sessionScope(),token=state.csrf,editorId=state.editorVideoId;
 const xhr=new XMLHttpRequest();state.uploadJob=xhr;
 const current=()=>state.uploadJob===xhr&&scope!==null&&scope===sessionScope();
 xhr.open(editing?'PUT':'POST',editing?`${base}/api/videos/${editorId}`:`${base}/api/videos`);xhr.timeout=900000;xhr.setRequestHeader('X-CSRF-Token',token);
 xhr.upload.onprogress=ev=>{if(current()&&ev.lengthComputable){const p=Math.round(ev.loaded/ev.total*100);$('#upload-meter').value=p;uploadProgress.dataset.percent=`${p}%`;uploadProgress.style.setProperty('--upload-percent',String(p));uploadProgress.dataset.state=p>=100?'saving':'uploading';$('#upload-status').textContent=p===100?'上传完成，正在保存…':`正在上传 ${p}%`;}};
 const finish=()=>{if(!current())return false;state.uploadJob=null;state.uploading=false;syncEditorControls();return true;};
 xhr.onload=()=>{
  if(!finish())return;let result;try{result=JSON.parse(xhr.responseText);}catch{result={message:'保存响应异常，请稍后重试'};}
  if(xhr.status>=200&&xhr.status<300){
   invalidateCategories();$('#upload-progress').hidden=true;const targetId=editing?editorId:result.id;$('#upload-dialog').close();form.reset();toast(editing?'视频信息已更新':'上传成功，已收进你的 MeTube');
   if(location.hash===`#watch/${targetId}`)void render();else location.hash=`watch/${targetId}`;
  }else{$('#upload-status').textContent='保存失败';$('#upload-error').textContent=result.message||'保存失败';uploadProgress.dataset.state='error';if(xhr.status===401){$('#upload-dialog').close();state.user=null;showAuth();}}
 };
 const uncertain=()=>{if(!finish())return;$('#upload-status').textContent='连接中断或超时';uploadProgress.dataset.state='error';$('#upload-error').textContent='保存结果不确定，已保留填写内容。请先检查视频库，再决定是否重试。';};
 xhr.onerror=uncertain;xhr.ontimeout=uncertain;xhr.onabort=uncertain;
 try{xhr.send(data);}catch{uncertain();}
};
$('#category-form').onsubmit=async e=>{
 e.preventDefault();const f=new FormData(e.target),id=f.get('id'),record=scopedDialogs.begin('category-dialog');if(!record)return;
 const current=()=>scopedDialogs.current(record);
 $('#category-error').textContent='';
 try{await api(`/admin/categories${id?'/'+id:''}`,json(id?'PUT':'POST',{name:f.get('name'),description:f.get('description')}),current);if(!current())return;scopedDialogs.invalidate('category-dialog',{focus:true});toast('分类已保存');render();}
 catch(err){if(current())$('#category-error').textContent=err.message;}finally{if(current())scopedDialogs.unlock(record);}
};
$('#follower-form').onsubmit=async e=>{
 e.preventDefault();const form=e.target,id=form.elements.id.value,count=Number(form.elements.count.value);
 if(scopedDialogs.busy('follower-dialog'))return;
 $('#follower-error').textContent='';
 if(!Number.isInteger(count)||count<0||count>100000000){$('#follower-error').textContent='粉丝数量须在 0 至 100000000 之间';return;}
 const record=scopedDialogs.begin('follower-dialog');if(!record)return;const current=()=>scopedDialogs.current(record);
 try{await api(`/admin/users/${id}/followers`,json('PUT',{count}),current);if(!current())return;scopedDialogs.invalidate('follower-dialog',{focus:true});toast(`粉丝基数已设为 ${countText(count)}`);render();}
 catch(err){if(current())$('#follower-error').textContent=err.message;}finally{if(current())scopedDialogs.unlock(record);}
};
$('#playlist-form').onsubmit=async e=>{
 e.preventDefault();const f=new FormData(e.target),id=f.get('id'),body={name:f.get('name'),description:f.get('description')};
 const record=scopedDialogs.begin('playlist-dialog');if(!record)return;const current=()=>scopedDialogs.current(record),pendingIds=[...(record.pendingIds||[])];$('#playlist-error').textContent='';
 try{
  const playlist=id?await api(`/playlists/${id}`,json('PUT',body),current):await api('/playlists',json('POST',body),current);
  if(!current())return;
  let addError='',addedCount=0;
  if(!id&&pendingIds.length){
   try{
    if(pendingIds.length===1){await api(`/playlists/${playlist.id}/videos/${pendingIds[0]}`,{method:'PUT'},current);addedCount=1;}
    else{const res=await api(`/playlists/${playlist.id}/videos`,json('PUT',{ids:pendingIds}),current);addedCount=res.added??0;}
   }catch(error){addError=error.message;}
  }
  if(!current())return;
  state.pickerVideoId=null;state.pickerVideoIds=[];state.playlists=[];state.organizeMode=false;state.selectedIds.clear();scopedDialogs.invalidate('playlist-dialog',{focus:true});
  if(addError)toast(`播放列表已创建，但视频加入失败：${addError}`,true);
  else toast(!id&&addedCount?`已创建并将 ${addedCount} 个视频加入播放列表`:(id?'播放列表已更新':'播放列表已创建'));
  const route=routeParts().route;if(route==='playlists'||route==='playlist')await render();else syncBatchUI();
 }
 catch(err){if(current())$('#playlist-error').textContent=err.message;}finally{if(current())scopedDialogs.unlock(record);}
};
$('#playlist-picker').addEventListener('close',()=>{if($('#playlist-picker').open)return;state.pickerVideoId=null;state.pickerVideoIds=[];});
$('#playlist-source-search').addEventListener('input',e=>{if(scopedDialogs.busy('playlist-source-dialog'))return;state.playlistSource.keyword=e.target.value||'';renderPlaylistSource();});
$('#playlist-source-list').addEventListener('change',e=>{const cb=e.target.closest('input[type="checkbox"]');if(!cb||cb.disabled||scopedDialogs.busy('playlist-source-dialog'))return;const vid=Number(cb.value);if(cb.checked)state.playlistSource.selected.add(vid);else state.playlistSource.selected.delete(vid);syncPlaylistSourceCount();});
$('#playlist-source-form').onsubmit=async e=>{
 e.preventDefault();const ps=state.playlistSource,ids=[...ps.selected];if(!ps.id||!ids.length)return;
 const record=scopedDialogs.begin('playlist-source-dialog');if(!record)return;const current=()=>scopedDialogs.current(record);
 try{const res=await api(`/playlists/${ps.id}/videos`,json('PUT',{ids}),current);if(!current())return;scopedDialogs.invalidate('playlist-source-dialog',{focus:true});toast(res.added>0?`已加入 ${res.added} 个视频`:'所选视频均已在播放列表中');if(routeParts().route==='playlist')await render();}
 catch(err){if(current())toast(err.message,true);}finally{if(current()){scopedDialogs.unlock(record);syncPlaylistSourceCount();}}
};
function bindPassword(){$('#password-form').onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));if(data.newPassword!==data.confirm){$('#password-error').textContent='两次输入的新密码不一致';return;}try{await api('/auth/password',json('PUT',data));toast('密码已更新，请重新登录');await refreshSession();showAuth();}catch(err){$('#password-error').textContent=err.message;}};}
function initHudFx(){
 if(typeof window==='undefined'||typeof document==='undefined'||!document.body||typeof document.createElement!=='function'||typeof window.requestAnimationFrame!=='function')return;
 if(document.querySelector('.hud-fx-canvas'))return;
 const reduced=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):null;
 const shell=document.getElementById('shell');
 const canvas=document.createElement('canvas');if(!canvas||typeof canvas.getContext!=='function')return;
 const ctx=canvas.getContext('2d');if(!ctx||typeof ctx.clearRect!=='function')return;
 canvas.className='hud-fx-canvas';canvas.hidden=true;canvas.setAttribute('aria-hidden','true');document.body.appendChild(canvas);
 const dpr=Math.min(1.5,window.devicePixelRatio||1),palette=['#ff6b5e','#ff2b3d','#6fe7ff'];
 let W=0,H=0,last=0,lastPaint=0,raf=0,particles=[],trail=[],bursts=[],flashes=[],pointer={x:-100,y:-100,on:false};
 const canRun=()=>!document.hidden&&!reduced?.matches&&shell&&!shell.hidden;
 const pause=()=>{if(raf){window.cancelAnimationFrame(raf);raf=0;}last=0;lastPaint=0;pointer.on=false;trail=[];bursts=[];flashes=[];ctx.clearRect(0,0,W,H);canvas.hidden=true;};
 const resize=()=>{
  W=window.innerWidth||document.documentElement.clientWidth||1;H=window.innerHeight||document.documentElement.clientHeight||1;
  canvas.width=Math.max(1,Math.round(W*dpr));canvas.height=Math.max(1,Math.round(H*dpr));ctx.setTransform(dpr,0,0,dpr,0,0);
  particles=Array.from({length:30},()=>({x:Math.random()*W,y:Math.random()*H,vx:(Math.random()-.5)*.22,vy:-.12-Math.random()*.34,r:.5+Math.random()*1.5,a:.12+Math.random()*.34,c:palette[Math.random()*palette.length|0],shape:Math.random()<.45?(Math.random()<.5?'triangle':'square'):'dot',rot:Math.random()*6.283}));
 };
 resize();window.addEventListener('resize',resize,{passive:true});
 window.addEventListener('pointermove',event=>{if(!canRun()||(event.pointerType!=='mouse'&&event.pointerType!=='pen'))return;pointer.x=event.clientX;pointer.y=event.clientY;pointer.on=true;trail.push({x:event.clientX,y:event.clientY,life:1,c:event.pointerType==='pen'?palette[2]:palette[0]});if(trail.length>28)trail.shift();},{passive:true});
 document.addEventListener('pointerleave',()=>{pointer.on=false;},{passive:true});
 const spark=(x,y,count)=>{for(let i=0;i<count;i++){const angle=Math.random()*6.283,speed=.35+Math.random()*1.35;bursts.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1,c:palette[Math.random()*palette.length|0],size:.7+Math.random()*1.5});}if(bursts.length>120)bursts.splice(0,bursts.length-120);};
 const flash=(x,y)=>flashes.push({x,y,born:performance.now()});
 const sidebar=document.querySelector('.sidebar');
 if(sidebar){
  sidebar.addEventListener('pointerover',event=>{if(!canRun())return;const link=event.target.closest&&event.target.closest('.sidebar nav>a');if(!link||(event.relatedTarget&&link.contains(event.relatedTarget)))return;const icon=link.querySelector('.ui-icon');if(!icon)return;const rect=icon.getBoundingClientRect();spark(rect.x+rect.width/2,rect.y+rect.height/2,12);},{passive:true});
  sidebar.addEventListener('pointerdown',event=>{if(!canRun())return;const link=event.target.closest&&event.target.closest('.sidebar nav>a');if(!link)return;const icon=link.querySelector('.ui-icon')||link;const rect=icon.getBoundingClientRect();flash(rect.x+rect.width/2,rect.y+rect.height/2);spark(rect.x+rect.width/2,rect.y+rect.height/2,18);},{passive:true});
 }
 const frame=now=>{
  raf=0;if(!canRun()){pause();return;}
  if(!last)last=now;
  if(now-lastPaint<15){raf=window.requestAnimationFrame(frame);return;}
  const dt=Math.min(34,now-last);last=now;lastPaint=now;ctx.clearRect(0,0,W,H);
  for(const p of particles){p.x+=p.vx*dt*.06;p.y+=p.vy*dt*.06;if(p.y<-10){p.y=H+10;p.x=Math.random()*W;}if(p.x<-10)p.x=W+10;else if(p.x>W+10)p.x=-10;ctx.globalAlpha=p.a;ctx.fillStyle=p.c;if(p.shape==='triangle'){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);p.rot+=.001;ctx.beginPath();ctx.moveTo(0,-p.r*2.4);ctx.lineTo(p.r*2,p.r*1.8);ctx.lineTo(-p.r*2,p.r*1.8);ctx.closePath();ctx.fill();ctx.restore();}else if(p.shape==='square'){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);p.rot-=.0012;ctx.fillRect(-p.r,-p.r,p.r*2,p.r*2);ctx.restore();}else{ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,6.283);ctx.fill();}}
  ctx.globalCompositeOperation='lighter';
  for(let i=bursts.length-1;i>=0;i--){const b=bursts[i];b.life-=dt/720;if(b.life<=0){bursts.splice(i,1);continue;}b.x+=b.vx*dt*.06;b.y+=b.vy*dt*.06;b.vy+=.012*dt*.06;ctx.globalAlpha=Math.max(0,b.life)*.9;ctx.strokeStyle=b.c;ctx.lineWidth=b.size;ctx.beginPath();ctx.moveTo(b.x-b.vx*1.8,b.y-b.vy*1.8);ctx.lineTo(b.x,b.y);ctx.stroke();}
  for(let i=flashes.length-1;i>=0;i--){const f=flashes[i],age=(now-f.born)/420;if(age>=1){flashes.splice(i,1);continue;}const radius=8+age*44;ctx.globalAlpha=(1-age)*.5;ctx.strokeStyle='#ff2b3d';ctx.lineWidth=2;ctx.shadowColor='#ff2b3d';ctx.shadowBlur=20;ctx.beginPath();ctx.arc(f.x,f.y,radius,0,6.283);ctx.stroke();ctx.globalAlpha=(1-age)*.35;ctx.fillStyle='#ff6b5e';ctx.beginPath();ctx.arc(f.x,f.y,2+age*5,0,6.283);ctx.fill();ctx.shadowBlur=0;}
  for(let i=1;i<trail.length;i++){const a=trail[i-1],b=trail[i];ctx.globalAlpha=(a.life+b.life)*.14;ctx.strokeStyle=a.c;ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();a.life-=.045;if(a.life<=0){trail.splice(i-1,1);i--;}}
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(pointer.on&&!document.body.classList.contains('is-target-locked')){ctx.globalAlpha=.5;ctx.strokeStyle='#6fe7ff';ctx.lineWidth=1;ctx.save();ctx.translate(pointer.x,pointer.y);ctx.rotate(now*.0006);ctx.strokeRect(-9,-9,18,18);ctx.restore();ctx.beginPath();ctx.moveTo(pointer.x-16,pointer.y);ctx.lineTo(pointer.x-6,pointer.y);ctx.moveTo(pointer.x+6,pointer.y);ctx.lineTo(pointer.x+16,pointer.y);ctx.moveTo(pointer.x,pointer.y-16);ctx.lineTo(pointer.x,pointer.y-6);ctx.moveTo(pointer.x,pointer.y+6);ctx.lineTo(pointer.x,pointer.y+16);ctx.stroke();ctx.globalAlpha=1;}
  raf=window.requestAnimationFrame(frame);
 };
 const sync=()=>{if(!canRun()){pause();return;}canvas.hidden=false;if(!raf){last=0;raf=window.requestAnimationFrame(frame);}};
 document.addEventListener('visibilitychange',sync);
 if(reduced?.addEventListener)reduced.addEventListener('change',sync);
 else if(reduced?.addListener)reduced.addListener(sync);
 if(shell&&typeof window.MutationObserver==='function')new window.MutationObserver(sync).observe(shell,{attributes:true,attributeFilter:['hidden']});
 window.addEventListener('pagehide',pause);
 window.addEventListener('pageshow',sync);
 sync();
}
syncMotionControls();renderScenePicker();bindScenePointer();
document.addEventListener('visibilitychange',scheduleScene);
sceneMotion.addEventListener?.('change',()=>{syncMotionControls();updateSceneUI();scheduleScene();});
bindTiltCards($('#main'));bindSwipeRows($('#main'));initHudFx();
window.meTubeAsciiText?.mount(document);
const onlineMusicLink=$('a[data-nav="onlineMusic"]');if(onlineMusicLink)onlineMusicLink.href=`${base}/static/online-music.html`;
window.addEventListener('hashchange',render);
setTheme(localStorage.getItem('metube-theme2')==='dark');
if(localStorage.getItem('metube-sidebar')==='collapsed')document.body.classList.add('sidebar-collapsed');
(async()=>{try{await refreshSession();if(state.user)await render();else showInitialAuth();}catch(e){state.user=null;state.csrf='';state.needsSetup=false;showAuth();openEntryForm('login');$('#auth-error').textContent='暂时无法确认本地服务状态。请确认 MeTube 仍在运行，再刷新页面重试；不要为解决启动异常重新创建账号或删除媒体库。';}})();
