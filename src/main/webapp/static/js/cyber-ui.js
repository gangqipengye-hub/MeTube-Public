/* React Bits interaction concepts adapted for MeTube's native SPA.
   No runtime dependencies; source references: docs/ui/react-bits.md. */
(() => {
 'use strict';
 const main=document.getElementById('main');
 if(!main)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const fine=matchMedia('(hover: hover) and (pointer: fine)');
 let active=null,frame=0,pointer=null;
 const reset=()=>{
  if(frame)cancelAnimationFrame(frame);
  frame=0;pointer=null;
  active?.classList.remove('rb-spotlit');active=null;
 };
 const hydrate=()=>{
  reset();
  main.querySelectorAll('.video-card:not(.compact-card),.home-category-panel,.resume-feature,.playlist-card,.stat').forEach(card=>{
   if(card.hasAttribute('data-rb-spotlight'))return;
   card.setAttribute('data-rb-spotlight','');
   for(const className of ['rb-card-light','rb-card-edge']){
    const light=document.createElement('span');light.className=className;light.setAttribute('aria-hidden','true');card.append(light);
   }
  });
 };
 main.addEventListener('pointermove',event=>{
  if(!fine.matches||reduced.matches||event.pointerType!=='mouse')return;
  const card=event.target.closest('[data-rb-spotlight]');
  if(!card){reset();return;}
  if(card!==active){reset();active=card;active.classList.add('rb-spotlit');}
  pointer={x:event.clientX,y:event.clientY};
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;if(!active||!pointer)return;
   const rect=active.getBoundingClientRect();
   active.style.setProperty('--rb-x',`${pointer.x-rect.left}px`);
   active.style.setProperty('--rb-y',`${pointer.y-rect.top}px`);
  });
 },{passive:true});
 main.addEventListener('pointerleave',reset);
 main.addEventListener('pointercancel',reset);
 main.addEventListener('focusin',event=>{
  const card=event.target.closest('[data-rb-spotlight]');
  if(!card||!event.target.matches(':focus-visible'))return;
  reset();active=card;card.style.setProperty('--rb-x','50%');card.style.setProperty('--rb-y','50%');card.classList.add('rb-spotlit');
 });
 main.addEventListener('focusout',event=>{if(active&&!active.contains(event.relatedTarget))reset();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
 reduced.addEventListener('change',reset);
 // Only observe direct route mounts, not duration updates or carousel frames.
 new MutationObserver(hydrate).observe(main,{childList:true});
 hydrate();
})();
