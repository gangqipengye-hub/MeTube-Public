/* One reusable status message, with a readable lifetime and native dismissal. */
(() => {
 'use strict';
 if(window.meTubeFeedback)return;
 const lifetime=4000,reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let root=null,messageNode=null,icon=null,bar=null,close=null,origin=null;
 let visible=false,hovered=false,focused=false,running=false,timer=0,remaining=lifetime,started=0,version=0;
 const now=()=>performance.now();
 const cancelClock=()=>{clearTimeout(timer);timer=0;running=false;};
 function progress(){
  if(!bar)return;
  bar.style.transition='none';bar.style.transform=`scaleX(${remaining/lifetime})`;
 }
 function pause(){
  if(running)remaining=Math.max(0,remaining-(now()-started));
  cancelClock();progress();
 }
 function sync(){
  if(!visible||!root||root.hidden)return;
  const paused=hovered||focused||document.hidden;
  root.dataset.feedbackPaused=String(paused);
  if(paused){pause();return;}
  if(running)return;
  if(remaining<=0){hide();return;}
  progress();void bar.offsetWidth;
  bar.style.transition=`transform ${remaining}ms linear`;bar.style.transform='scaleX(0)';
  started=now();running=true;
  const generation=version;
  timer=setTimeout(()=>{if(generation!==version)return;timer=0;running=false;remaining=0;hide();},remaining);
 }
 function usable(element){
  if(!element?.isConnected||typeof element.focus!=='function'||element.matches(':disabled,[aria-disabled="true"]'))return false;
  if(element.closest('[hidden],[inert],dialog:not([open])'))return false;
  for(let node=element;node;node=node.parentElement){const style=getComputedStyle(node);if(style.display==='none'||style.visibility==='hidden')return false;}
  return true;
 }
 function hide(){
  const restore=!!root?.contains(document.activeElement);
  version++;cancelClock();visible=false;hovered=false;focused=false;
  if(root){root.hidden=true;delete root.dataset.feedbackPaused;}
  if(restore){
   const target=usable(origin)?origin:document.querySelector('#main[tabindex]');
   if(usable(target))target.focus({preventScroll:true});
   else if(document.activeElement&&root?.contains(document.activeElement))document.activeElement.blur();
  }
  origin=null;
 }
 const enter=()=>{hovered=true;sync();};
 const leave=()=>{hovered=false;sync();};
 const focusIn=()=>{focused=true;sync();};
 const focusOut=event=>{focused=!!root?.contains(event.relatedTarget);sync();};
 const key=event=>{if(event.key==='Escape'&&root?.contains(document.activeElement)){event.preventDefault();event.stopPropagation();hide();}};
 const motion=()=>{root?.classList.toggle('feedback-reduced',reduced.matches);};
 function connect(element){
  if(root===element)return;
  if(root){
   root.removeEventListener('pointerenter',enter);root.removeEventListener('pointerleave',leave);
   root.removeEventListener('focusin',focusIn);root.removeEventListener('focusout',focusOut);root.removeEventListener('keydown',key);
   close?.removeEventListener('click',hide);
  }
  root=element;root.classList.add('feedback-toast');root.setAttribute('role','status');root.setAttribute('aria-atomic','true');
  icon=document.createElement('span');icon.className='feedback-icon';icon.setAttribute('aria-hidden','true');
  messageNode=document.createElement('span');messageNode.className='feedback-message';
  close=document.createElement('button');close.type='button';close.className='feedback-dismiss';close.textContent='×';close.setAttribute('aria-label','关闭提示');close.title='关闭提示';
  const track=document.createElement('span');track.className='feedback-lifetime';track.setAttribute('aria-hidden','true');
  bar=document.createElement('span');bar.className='feedback-progress';track.append(bar);
  root.replaceChildren(icon,messageNode,close,track);
  root.addEventListener('pointerenter',enter,{passive:true});root.addEventListener('pointerleave',leave,{passive:true});
  root.addEventListener('focusin',focusIn);root.addEventListener('focusout',focusOut);root.addEventListener('keydown',key);
  close.addEventListener('click',hide);motion();
 }
 function show(message,error=false){
  const element=document.getElementById('toast');if(!element){hide();return;}
  const carryHover=visible&&root===element&&!element.hidden&&hovered;
  const active=document.activeElement;
  if(!element.contains(active))origin=active===document.body||active===document.documentElement?null:active;
  version++;cancelClock();connect(element);
  messageNode.textContent=String(message??'');icon.textContent=error?'!':'✓';
  root.classList.toggle('error',!!error);root.hidden=false;
  visible=true;hovered=carryHover;focused=root.contains(document.activeElement);remaining=lifetime;
  motion();progress();sync();
 }
 document.addEventListener('visibilitychange',sync);
 reduced.addEventListener('change',motion);
 window.meTubeFeedback={show,hide};
})();
