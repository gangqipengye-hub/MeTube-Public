/* Native category links keep their routing; only focus and the indicator move. */
(() => {
 'use strict';
 const mounts=new Map(),positions=new Map();
 function mount(scope){
  if(!scope?.querySelectorAll||mounts.has(scope))return;
  const cleanups=[];
  scope.querySelectorAll('.chips[data-chip-group]').forEach(bar=>{
   const links=[...bar.querySelectorAll('a.chip')];if(!links.length)return;
   const selected=links.find(link=>link.classList.contains('active'))||links[0];
   const strip=bar.closest('.category-strip,.discovery-filters'),motion=matchMedia('(prefers-reduced-motion: reduce)');
   const marker=document.createElement('span');marker.className='chip-indicator';marker.setAttribute('aria-hidden','true');bar.append(marker);
   let frame=0,disposed=false;
   const point=link=>{const b=bar.getBoundingClientRect(),r=link.getBoundingClientRect();return {x:r.left-b.left,width:r.width};};
   const paint=({x,width})=>{marker.style.width=`${Math.max(0,width)}px`;marker.style.transform=`translateX(${x}px)`;};
   const reveal=link=>{
    if(!strip)return;const s=strip.getBoundingClientRect(),r=link.getBoundingClientRect();
    const shift=r.left<s.left+8?r.left-s.left-8:r.right>s.right-8?r.right-s.right+8:0;
    if(shift)strip.scrollLeft+=shift;
   };
   const move=(link,scroll=false)=>{paint(point(link));if(scroll)reveal(link);};
   const focus=()=>links.includes(document.activeElement)?document.activeElement:selected;
   const initial=positions.get(bar.dataset.chipGroup);paint(initial&&!motion.matches?initial:point(selected));
   bar.classList.add('has-chip-indicator');
   frame=requestAnimationFrame(()=>{frame=0;if(disposed)return;marker.classList.add('is-ready');move(selected,true);});
   const over=event=>{const link=event.target.closest?.('a.chip');if(links.includes(link))move(link);};
   const leave=()=>move(focus());
   const focusin=event=>{const link=event.target.closest?.('a.chip');if(links.includes(link))move(link,true);};
   const focusout=event=>{if(!bar.contains(event.relatedTarget))move(selected);};
   const click=event=>{const link=event.target.closest?.('a.chip');if(links.includes(link)&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&event.button===0)move(link);};
   const keydown=event=>{
    const index=links.indexOf(event.target);if(index<0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    let next;if(event.key==='ArrowRight')next=(index+1)%links.length;else if(event.key==='ArrowLeft')next=(index-1+links.length)%links.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=links.length-1;else return;
    event.preventDefault();links[next].focus({preventScroll:true});move(links[next],true);
   };
   const resize=()=>move(focus());
   const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
   observer?.observe(bar);window.addEventListener('resize',resize,{passive:true});motion.addEventListener('change',resize);
   bar.addEventListener('pointerover',over,{passive:true});bar.addEventListener('pointerleave',leave,{passive:true});bar.addEventListener('focusin',focusin);bar.addEventListener('focusout',focusout);bar.addEventListener('keydown',keydown);bar.addEventListener('click',click);
   cleanups.push(()=>{
    disposed=true;if(frame)cancelAnimationFrame(frame);positions.set(bar.dataset.chipGroup,point(selected));observer?.disconnect();window.removeEventListener('resize',resize);motion.removeEventListener('change',resize);
    bar.removeEventListener('pointerover',over);bar.removeEventListener('pointerleave',leave);bar.removeEventListener('focusin',focusin);bar.removeEventListener('focusout',focusout);bar.removeEventListener('keydown',keydown);bar.removeEventListener('click',click);
    marker.remove();bar.classList.remove('has-chip-indicator');
   });
  });
  mounts.set(scope,()=>cleanups.forEach(cleanup=>cleanup()));
 }
 function unmount(scope){mounts.get(scope)?.();mounts.delete(scope);}
 window.meTubeChips={mount,unmount};
})();
