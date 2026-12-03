/* One-shot native pixel reveal inspired by React Bits Pixel Transition. */
(() => {
 'use strict';
 const running=new Map(),motion=matchMedia('(prefers-reduced-motion: reduce)');
 function cancel(content){
  for(const [key,job] of running)if(!content||key===content){clearTimeout(job.timer);job.layer.remove();running.delete(key);}
 }
 function swap(content,commit){
  cancel(content);
  // Commit synchronously: links, artwork index and theme count always agree.
  commit();
  if(!content?.isConnected||motion.matches||document.hidden)return;
  const layer=document.createElement('span');layer.className='hero-pixel-layer';layer.setAttribute('aria-hidden','true');
  const columns=16,rows=6,fragment=document.createDocumentFragment();
  for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
   const pixel=document.createElement('i');
   pixel.style.setProperty('--pixel-delay',`${(col/columns)*110+((row*7+col*3)%5)*16}ms`);
   if((col+row*2)%4===0)pixel.className='is-cyan';
   fragment.append(pixel);
  }
  layer.append(fragment);content.append(layer);
  const timer=setTimeout(()=>{layer.remove();running.delete(content);},600);
  running.set(content,{layer,timer});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
 motion.addEventListener('change',()=>{if(motion.matches)cancel();});
 window.meTubeHeroPixels={swap,cancel};
})();
