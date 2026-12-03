/* Native button highlights. No handlers are replaced and no clicks are intercepted. */
(() => {
 'use strict';
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const fine=matchMedia('(hover: hover) and (pointer: fine)');
 const selector='.button,.spotlight-preview';
 let active=null,pointer=null,frame=0;
 const reset=()=>{
  if(frame)cancelAnimationFrame(frame);
  frame=0;pointer=null;
  if(active){active.style.removeProperty('--control-x');active.style.removeProperty('--control-y');}
  active=null;
 };
 document.addEventListener('pointermove',event=>{
  if(reduced.matches||!fine.matches||event.pointerType!=='mouse'){reset();return;}
  const button=event.target.closest(selector);
  if(!button||button.matches(':disabled,[aria-disabled="true"]')){reset();return;}
  if(active!==button){reset();active=button;}
  pointer={x:event.clientX,y:event.clientY};
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;
   if(!active?.isConnected||!pointer){reset();return;}
   const box=active.getBoundingClientRect();
   active.style.setProperty('--control-x',`${Math.max(0,Math.min(box.width,pointer.x-box.left))}px`);
   active.style.setProperty('--control-y',`${Math.max(0,Math.min(box.height,pointer.y-box.top))}px`);
  });
 },{passive:true});
 document.addEventListener('pointerout',event=>{
  if(active&&!active.contains(event.relatedTarget))reset();
 },{passive:true});
 document.addEventListener('pointercancel',reset,{passive:true});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
 window.addEventListener('blur',reset);
 window.addEventListener('hashchange',reset);
 reduced.addEventListener('change',reset);
 fine.addEventListener('change',reset);
})();
