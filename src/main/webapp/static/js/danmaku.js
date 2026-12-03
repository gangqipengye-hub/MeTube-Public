/* Danmaku is drawn on a canvas lane model whose positions derive from video time, so pause, seek and rate changes stay consistent. */
(function(global){
 'use strict';
 const KEY='metube-danmaku:';
 const SPEEDS=[{label:'较慢',ms:12000},{label:'正常',ms:9000},{label:'较快',ms:7000},{label:'极快',ms:5000}];
 const FIXED_MS=5000,FIXED_ROWS=3;
 const FILTERS=[['scroll','滚动'],['fixed','固定'],['color','彩色'],['advanced','高级']];
 const BASE_FONT=25,REFERENCE_WIDTH=1280;
 const DEFAULTS={on:true,area:50,opacity:100,size:100,speed:1,scale:true,filters:{scroll:true,fixed:true,color:true,advanced:true},block:''};
 const read=(key,fallback)=>{try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback;}catch{return fallback;}};
 const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
 function prefsFor(userId){
  const reduced=global.matchMedia&&global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saved=read(KEY+userId,null)||{};
  const merged={...DEFAULTS,...saved,filters:{...DEFAULTS.filters,...(saved.filters||{})}};
  if(reduced&&saved.on===undefined)merged.on=false;
  return merged;
 }
 function blocked(text,block){return block.split(/[,，\s]+/).filter(Boolean).some(word=>text.includes(word));}
 function visible(item,prefs){
  if(!prefs.on)return false;
  const f=prefs.filters;
  if(item.mode===4){if(!f.advanced)return false;}
  else if(item.mode===2||item.mode===3){if(!f.fixed)return false;}
  else if(!f.scroll)return false;
  if(item.color&&!f.color)return false;
  return !blocked(item.content,prefs.block||'');
 }
 function fontSize(prefs,width){const scale=prefs.scale?Math.max(.6,Math.min(1.6,width/REFERENCE_WIDTH)):1;return Math.round(BASE_FONT*(prefs.size/100)*scale);}
 function durationOf(item,prefs){return item.mode===2||item.mode===3?FIXED_MS:(SPEEDS[prefs.speed]||SPEEDS[1]).ms;}
 function attach({player,root,userId,video,api,notify}){
  const wrap=root.querySelector('.player-wrap'),bar=root.querySelector('.danmaku-bar'),dialog=root.querySelector('#danmaku-settings-dialog');
  if(!wrap||!bar)return{destroy(){},reload(){},send(){}};
  const canvas=document.createElement('canvas');canvas.className='danmaku-canvas';canvas.setAttribute('aria-hidden','true');
  wrap.append(canvas);
  const ctx=canvas.getContext('2d');
  if(!ctx){canvas.remove();return{destroy(){},reload(){},send(){}};}
  const prefs=prefsFor(userId);
  let items=[],scroll=[],top=[],bottom=[],width=0,height=0,frame=0,lastPaint=0,loadedOnce=false,measured=new Map(),disposed=false,blurred=false,loadSeq=0;
  const time=()=>player.currentTime*1000;
  function sync(){
   const box=wrap.getBoundingClientRect();
   const dpr=Math.min(2,global.devicePixelRatio||1);
   width=Math.max(1,Math.round(box.width));height=Math.max(1,Math.round(box.height));
   const w=Math.round(width*dpr),h=Math.round(height*dpr);
   if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
   ctx.setTransform(dpr,0,0,dpr,0,0);
   measured.clear();
  }
  function font(){return `700 ${fontSize(prefs,width)}px "Microsoft YaHei","Noto Sans SC",system-ui,sans-serif`;}
  function textWidth(text){let w=measured.get(text);if(w===undefined){ctx.font=font();w=ctx.measureText(text).width;if(measured.size>=512)measured.clear();measured.set(text,w);}return w;}
  function laneHeight(){return Math.round(fontSize(prefs,width)*1.42);}
  function laneCount(){return Math.max(1,Math.floor(height*(prefs.area/100)/laneHeight()));}
  function place(item){
   const total=durationOf(item,prefs);
   if(item.mode===2||item.mode===3){
    const rows=FIXED_ROWS,list=item.mode===2?top:bottom;
    for(let i=0;i<rows;i++){if(!list[i]||list[i].time+total<=item.time){item.row=i;list[i]=item;return true;}}
    return false;
   }
   for(let i=0;i<laneCount();i++){if(!scroll[i]||scroll[i].time+total<=item.time+total*.12){item.lane=i;scroll[i]=item;return true;}}
   return false;
  }
  function draw(){
   ctx.clearRect(0,0,width,height);
   if(!prefs.on)return;
   const now=time(),lh=laneHeight();
   ctx.font=font();ctx.textBaseline='top';ctx.shadowColor='rgba(0,0,0,.6)';ctx.shadowBlur=4;
   ctx.globalAlpha=Math.max(.15,prefs.opacity/100);
   // The longest scrolling lifetime is 12s. Skip expired history in O(log n).
   let lo=0,hi=items.length;while(lo<hi){const mid=(lo+hi)>>1;if(items[mid].time<now-12000)lo=mid+1;else hi=mid;}
   for(let index=lo;index<items.length;index++){
    const item=items[index];if(item.time>now)break;
    if(!visible(item,prefs))continue;
    const total=durationOf(item,prefs),elapsed=now-item.time;
    if(elapsed>total)continue;
    if(item.placed==null)item.placed=place(item);
    if(!item.placed)continue;
    const w=item.width||(item.width=textWidth(item.content));
    let x,y;
    if(item.mode===2){x=(width-w)/2;y=item.row*lh;}
    else if(item.mode===3){x=(width-w)/2;y=height-(item.row+1)*lh;}
    else{x=item.mode===4?-w+(elapsed/total)*(width+w):width-(elapsed/total)*(width+w);y=item.lane*lh;}
    ctx.fillStyle=item.color||'#ffffff';
    ctx.fillText(item.content,x,y);
   }
   ctx.globalAlpha=1;ctx.shadowBlur=0;
  }
  const canLoop=()=>!disposed&&!document.hidden&&!blurred&&prefs.on&&!player.paused&&!player.seeking&&!player.ended&&(items.length>0||!loadedOnce);
  function loop(now){
   frame=0;
   if(!canLoop()){lastPaint=0;return;}
   if(lastPaint&&now>0&&now-lastPaint>0&&now-lastPaint<7.5){frame=requestAnimationFrame(loop);return;}
   lastPaint=now||0;
   draw();
   if(canLoop())frame=requestAnimationFrame(loop);
  }
  function stop(){if(frame)cancelAnimationFrame(frame);frame=0;lastPaint=0;}
  function reset(){scroll=[];top=[];bottom=[];measured.clear();for(const item of items){item.placed=null;delete item.lane;delete item.row;delete item.width;}}
  const value=(id,v)=>{const el=root.querySelector(id);if(el)el.value=v;};
  const label=(id,text)=>{const el=root.querySelector(id);if(el)el.textContent=text;};
  function paintCount(){const label=root.querySelector('#danmaku-count');if(label)label.textContent=`${items.filter(d=>visible(d,prefs)).length} 条弹幕`;}
  function render(list){items=list.map(d=>({...d,placed:null,time:d.time==null?Number(d.offsetMs)||0:Number(d.time)})).sort((a,b)=>a.time-b.time);reset();paintCount();}
  async function load(){if(disposed)return;const seq=++loadSeq;try{const list=await api.load();if(disposed||seq!==loadSeq)return;render(list);loadedOnce=true;if(!canLoop())stop();else start();}catch(error){if(!disposed&&seq===loadSeq)notify&&notify(error.message||'弹幕加载失败',true);}}
  function applyPrefs(){
   write(KEY+userId,prefs);
   const toggle=root.querySelector('#danmaku-toggle');
   if(toggle){toggle.setAttribute('aria-pressed',String(prefs.on));toggle.title=prefs.on?'关闭弹幕':'打开弹幕';}
   document.body.classList.toggle('danmaku-off',!prefs.on);
   for(const [key] of FILTERS)root.querySelector(`[data-dm-filter="${key}"]`)?.setAttribute('aria-pressed',String(!!prefs.filters[key]));
   value('#dm-area',prefs.area);label('#dm-area-out',prefs.area+'%');
   value('#dm-opacity',prefs.opacity);label('#dm-opacity-out',prefs.opacity+'%');
   value('#dm-size',prefs.size);label('#dm-size-out',prefs.size+'%');
   value('#dm-speed',prefs.speed);label('#dm-speed-out',(SPEEDS[prefs.speed]||SPEEDS[1]).label);
   const scale=root.querySelector('#dm-scale');if(scale)scale.checked=prefs.scale;
   const block=root.querySelector('#dm-block');if(block&&document.activeElement!==block)block.value=prefs.block;
   reset();sync();paintCount();if(!prefs.on){stop();draw();}else if(canLoop()){start();}
  }
  const bound=[],bind=(el,type,fn)=>{if(el){el.addEventListener(type,fn);bound.push([el,type,fn]);}return el;};
  bind(root.querySelector('#danmaku-toggle'),'click',()=>{prefs.on=!prefs.on;applyPrefs();});
  bind(root.querySelector('#danmaku-settings'),'click',()=>{if(dialog&&!dialog.open){applyPrefs();dialog.showModal();}});
  for(const [key] of FILTERS)bind(root.querySelector(`[data-dm-filter="${key}"]`),'click',()=>{prefs.filters[key]=!prefs.filters[key];applyPrefs();});
  const slider=(id,key,out,format)=>bind(root.querySelector(id),'input',e=>{prefs[key]=Number(e.target.value);label(out,format(prefs[key]));write(KEY+userId,prefs);sync();reset();});
  slider('#dm-area','area','#dm-area-out',v=>v+'%');
  slider('#dm-opacity','opacity','#dm-opacity-out',v=>v+'%');
  slider('#dm-size','size','#dm-size-out',v=>v+'%');
  slider('#dm-speed','speed','#dm-speed-out',v=>(SPEEDS[v]||SPEEDS[1]).label);
  bind(root.querySelector('#dm-scale'),'change',e=>{prefs.scale=e.target.checked;applyPrefs();});
  bind(root.querySelector('#dm-block'),'change',e=>{prefs.block=e.target.value.slice(0,400);applyPrefs();});
  bind(root.querySelector('#dm-reset'),'click',()=>{Object.assign(prefs,{...DEFAULTS,filters:{...DEFAULTS.filters}});applyPrefs();notify&&notify('弹幕设置已恢复默认');});
  const input=root.querySelector('#danmaku-input'),undo=root.querySelector('#danmaku-undo');
  let lastSent=null;
  async function send(){
   if(disposed)return;
   const text=(input&&input.value||'').trim();
   if(!text){notify&&notify('弹幕内容不能为空',true);return;}
   const payload={offset:Math.max(0,Math.round(time())),mode:Number(root.querySelector('#danmaku-mode')?.value||1),color:root.querySelector('#danmaku-color')?.value||'',content:text};
   const button=root.querySelector('#danmaku-send');if(button)button.disabled=true;
   try{
    const created=await api.send(payload);
    if(disposed)return;
    if(input)input.value='';
    items=[...items,{...created,time:created.offsetMs,placed:null}].sort((a,b)=>a.time-b.time);
    lastSent=created.id;if(undo)undo.disabled=false;
    paintCount();start();notify&&notify('弹幕已发送');
   }catch(error){if(!disposed)notify&&notify(error.message||'弹幕发送失败',true);}
   finally{if(button)button.disabled=false;}
  }
  async function retract(){
   if(disposed||!lastSent)return;
   undo.disabled=true;
   try{await api.remove(lastSent);if(disposed)return;items=items.filter(d=>d.id!==lastSent);lastSent=null;paintCount();notify&&notify('弹幕已撤回');}
   catch(error){if(!disposed){notify&&notify(error.message||'弹幕撤回失败',true);undo.disabled=false;}}
  }
  bind(root.querySelector('#danmaku-send'),'click',send);
  bind(undo,'click',retract);
  bind(input,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();send();}});
  bind(player,'seeked',reset);bind(player,'ratechange',reset);
  const start=()=>{if(!frame&&canLoop())frame=requestAnimationFrame(loop);};
  bind(player,'play',start);bind(player,'playing',start);bind(player,'pause',stop);bind(player,'seeking',stop);bind(player,'seeked',start);bind(player,'ended',stop);bind(player,'emptied',stop);bind(player,'loadedmetadata',()=>{sync();start();});
  bind(document,'visibilitychange',()=>{if(document.hidden)stop();else start();});
  bind(global,'blur',()=>{blurred=true;stop();});bind(global,'focus',()=>{blurred=false;start();});
  const observer=new ResizeObserver(()=>{sync();reset();});observer.observe(wrap);
  sync();applyPrefs();start();void load();
  return{destroy(){if(disposed)return;disposed=true;loadSeq++;stop();observer.disconnect();bound.forEach(([el,type,fn])=>el.removeEventListener(type,fn));bound.length=0;canvas.remove();canvas.width=0;canvas.height=0;measured.clear();items=[];scroll=[];top=[];bottom=[];},reload:load,send,prefs,items(){return items;}};
 }
 global.meTubeDanmaku={attach,prefsFor,visible,fontSize,durationOf,blocked,SPEEDS,FILTERS,DEFAULTS};
})(window);
