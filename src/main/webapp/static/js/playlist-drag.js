/* Pointer reorder is restricted to a dedicated handle; native links/swipes stay intact. */
(() => {
 'use strict';
 function bind(list,{save,notify=()=>{}}={}){
  if(!list||!save)return()=>{};
  let drag=null,disposed=false,saving=false,frame=0,locked=[];
  const rows=()=>[...list.querySelectorAll(':scope > .playlist-row')];
  const status=list.parentElement.querySelector('.playlist-sort-status');
  const say=text=>{if(status)status.textContent=text;};
  const markers=()=>rows().forEach(row=>row.classList.remove('drop-before','drop-after'));
  const finishVisual=job=>{
   if(frame)cancelAnimationFrame(frame);frame=0;markers();
   if(job){job.row.classList.remove('is-dragging');job.ghost?.remove();try{job.handle.releasePointerCapture(job.pointerId);}catch{}}
  };
  const targetOrder=()=>{
   const others=rows().filter(row=>row!==drag.row);
   let index=others.findIndex(row=>{const box=row.getBoundingClientRect();return drag.y<box.top+box.height/2;});
   if(index<0)index=others.length;
   markers();
   if(others[index])others[index].classList.add('drop-before');else others.at(-1)?.classList.add('drop-after');
   const next=[...others];next.splice(index,0,drag.row);return next;
  };
  const paint=()=>{
   if(!drag?.moved)return;
   drag.next=targetOrder();
   const width=Math.min(300,innerWidth-24);
   drag.ghost.style.left=`${Math.max(12,Math.min(innerWidth-width-12,drag.x+16))}px`;
   drag.ghost.style.top=`${Math.max(8,Math.min(innerHeight-68,drag.y-25))}px`;
  };
  const scroll=()=>{
   frame=0;if(!drag?.moved)return;
   const delta=drag.y<60?-12:drag.y>innerHeight-60?12:0;
   if(!delta)return;
   const before=scrollY;window.scrollBy(0,delta);paint();
   if(scrollY!==before)frame=requestAnimationFrame(scroll);
  };
  const move=event=>{
   if(!drag||event.pointerId!==drag.pointerId)return;
   drag.x=event.clientX;drag.y=event.clientY;
   if(!drag.moved&&Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<6)return;
   event.preventDefault();
   if(!drag.moved){
    drag.moved=true;drag.row.classList.add('is-dragging');
    const ghost=document.createElement('div');ghost.className='playlist-drag-ghost';ghost.setAttribute('aria-hidden','true');
    const source=drag.row.querySelector('.playlist-row-cover img');
    if(source){const image=document.createElement('img');image.src=source.src;image.alt='';ghost.append(image);}
    const label=document.createElement('span');label.textContent=drag.row.querySelector('h3')?.textContent||'调整播放顺序';ghost.append(label);document.body.append(ghost);drag.ghost=ghost;
    say('拖动中，松开后保存新顺序。');
   }
   paint();if(!frame)frame=requestAnimationFrame(scroll);
  };
  const renumber=()=>rows().forEach((row,index,all)=>{
   const number=row.querySelector('.playlist-index');if(number)number.textContent=String(index+1).padStart(2,'0');
   const up=row.querySelector('[data-action="playlist-move"][data-dir="-1"]'),down=row.querySelector('[data-action="playlist-move"][data-dir="1"]');
   if(up)up.disabled=index===0;if(down)down.disabled=index===all.length-1;
  });
  const unlock=()=>{if(!locked.length)return;list.removeAttribute('aria-busy');locked.forEach(([button,disabled])=>{button.disabled=disabled;});locked=[];renumber();};
  const cancel=()=>{if(!drag)return;const job=drag;drag=null;finishVisual(job);say('已取消排序，原顺序保持不变。');};
  const up=async event=>{
   if(!drag||event.pointerId!==drag.pointerId)return;
   const job=drag;if(Number.isFinite(event.clientY))job.y=event.clientY;
   const order=job.moved?targetOrder():rows();drag=null;finishVisual(job);
   if(!job.moved||order.every((row,i)=>row===rows()[i])){say('拖动左侧手柄调整顺序，也可使用上下移动按钮。');return;}
   saving=true;list.setAttribute('aria-busy','true');
   locked=[...list.querySelectorAll('button')].map(button=>[button,button.disabled]);locked.forEach(([button])=>{button.disabled=true;});
   say('正在保存播放顺序…');
   try{
    await save(order.map(row=>Number(row.dataset.videoId)));
    if(disposed||!list.isConnected)return;
    order.forEach(row=>list.append(row));say('播放顺序已保存。');notify('播放顺序已保存');
   }catch(error){if(!disposed){say('保存失败，原顺序保持不变。');notify(error.message||'播放顺序保存失败',true);}}
   finally{
    saving=false;
    if(!disposed&&list.isConnected){unlock();job.handle.focus({preventScroll:true});}
   }
  };
  const down=event=>{
   const handle=event.target.closest('.playlist-drag-handle');
   if(disposed||saving||list.getAttribute('aria-busy')==='true'||drag||!handle||!list.contains(handle)||handle.disabled||event.button!==0||event.isPrimary===false||rows().length<2)return;
   const row=handle.closest('.playlist-row');if(!row)return;
   event.preventDefault();handle.focus({preventScroll:true});
   drag={row,handle,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,moved:false,ghost:null,next:null};
   try{handle.setPointerCapture(event.pointerId);}catch{}
  };
  const key=event=>{if(event.key==='Escape'&&drag){event.preventDefault();cancel();}};
  const lost=event=>{if(drag&&event.pointerId===drag.pointerId)cancel();};
  const hidden=()=>{if(document.hidden)cancel();};
  list.addEventListener('pointerdown',down);list.addEventListener('pointermove',move,{passive:false});list.addEventListener('pointerup',up);list.addEventListener('pointercancel',cancel);list.addEventListener('lostpointercapture',lost);list.addEventListener('keydown',key);
  document.addEventListener('visibilitychange',hidden);window.addEventListener('blur',cancel);
  return()=>{
   disposed=true;const job=drag;drag=null;finishVisual(job);unlock();
   list.removeEventListener('pointerdown',down);list.removeEventListener('pointermove',move);list.removeEventListener('pointerup',up);list.removeEventListener('pointercancel',cancel);list.removeEventListener('lostpointercapture',lost);list.removeEventListener('keydown',key);
   document.removeEventListener('visibilitychange',hidden);window.removeEventListener('blur',cancel);
  };
 }
 window.meTubePlaylistDrag={bind};
})();
