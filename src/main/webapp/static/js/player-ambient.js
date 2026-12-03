/* Local poster/frame colors enhance the existing Gemini glow state machine. */
(() => {
 'use strict';
 const clamp=value=>Math.max(12,Math.min(240,Math.round(value)));
 function palette(bytes){
  const bins=new Map();
  for(let i=0;i<bytes.length;i+=4){
   const r=bytes[i],g=bytes[i+1],b=bytes[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b);
   if(bytes[i+3]<180||max<30||min>235)continue;
   const key=(r>>5)*64+(g>>5)*8+(b>>5),bin=bins.get(key)||[0,0,0,0];
   bin[0]++;bin[1]+=r;bin[2]+=g;bin[3]+=b;bins.set(key,bin);
  }
  const colors=[...bins.values()].sort((a,b)=>b[0]-a[0]).map(bin=>bin.slice(1).map(value=>value/bin[0]));
  if(!colors.length)return null;
  const first=colors[0],second=colors.find(color=>Math.hypot(...color.map((v,i)=>v-first[i]))>80)||first;
  return [first,second].map(color=>{const scale=Math.max(1,Math.min(1.8,100/Math.max(...color)));return color.map(value=>clamp(value*scale));});
 }
 function bind(video,container,{poster=video?.poster}={}){
  if(!video||!container)return()=>{};
  let context;
  try{const canvas=document.createElement('canvas');canvas.width=48;canvas.height=27;context=canvas.getContext('2d',{willReadFrequently:true});}catch{}
  if(!context)return()=>{};
  let disposed=false,timer=0,inView=!('IntersectionObserver' in window),blocked=false,previous=null,image=null,lastVideoTime=null,frameDrawn=false,waiting=false,blurred=false;
  const motion=matchMedia('(prefers-reduced-motion: reduce)'),priorA=container.style.getPropertyValue('--ambient-a'),priorB=container.style.getPropertyValue('--ambient-b'),priorFlag=container.dataset.ambientColor;
  const stop=()=>{clearTimeout(timer);timer=0;};
  const apply=colors=>{
   if(!colors||disposed)return;
   previous=previous?colors.map((color,i)=>color.map((v,j)=>Math.round(previous[i][j]*.65+v*.35))):colors;
   container.style.setProperty('--ambient-a',`rgb(${previous[0].join(', ')})`);
   container.style.setProperty('--ambient-b',`rgb(${previous[1].join(', ')})`);
   container.dataset.ambientColor='on';
  };
  const sample=source=>{
   if(disposed||blocked)return false;
   try{context.drawImage(source,0,0,48,27);apply(palette(context.getImageData(0,0,48,27).data));return true;}
   catch(error){if(error?.name==='SecurityError'){blocked=true;stop();}return false;}
  };
  const available=()=>!disposed&&!blocked&&!motion.matches&&!document.hidden&&!blurred&&inView&&!waiting&&!video.seeking&&!video.paused&&!video.ended&&video.readyState>=2;
  const tick=()=>{
   timer=0;if(!available())return;
   // Repeated events and a stalled decoder must not trigger redundant GPU readback.
   const time=video.currentTime;
   if(time!==lastVideoTime&&sample(video)){lastVideoTime=time;frameDrawn=true;}
   if(available())timer=setTimeout(tick,1200);
  };
  const sync=event=>{
   if(event?.type==='waiting'||event?.type==='seeking')waiting=true;
   if(event?.type==='playing'||event?.type==='seeked'||event?.type==='loadeddata')waiting=false;
   if(event?.type==='emptied'){lastVideoTime=null;waiting=true;}
   if(!available()){stop();return;}
   if(!timer)tick();
  };
  const events=['playing','pause','ended','waiting','seeking','seeked','loadeddata','emptied'];
  for(const event of events)video.addEventListener(event,sync);
  const onBlur=()=>{blurred=true;stop();};const onFocus=()=>{blurred=false;sync();};
 document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
 window.addEventListener('blur',onBlur);window.addEventListener('focus',onFocus);
  let observer;
  if('IntersectionObserver' in window){observer=new IntersectionObserver(entries=>{inView=!!entries[0]?.isIntersecting;sync();},{threshold:.05});observer.observe(container);}
  if(poster&&typeof Image!=='undefined'){
   try{
    // Only same-origin artwork is sampled; external/tainted media keeps the existing glow.
    const url=new URL(poster,location.href);
    if(url.origin===location.origin){image=new Image();image.onload=()=>{if(!disposed&&!frameDrawn&&!document.hidden&&!blurred)sample(image);};image.onerror=()=>{};image.src=url.href;}
   }catch{}
  }
  sync();
  return()=>{
   if(disposed)return;disposed=true;stop();observer?.disconnect();
   for(const event of events)video.removeEventListener(event,sync);
   document.removeEventListener('visibilitychange',sync);motion.removeEventListener('change',sync);
   if(image){image.onload=null;image.onerror=null;image.removeAttribute('src');image=null;}
   if(priorA)container.style.setProperty('--ambient-a',priorA);else container.style.removeProperty('--ambient-a');
   if(priorB)container.style.setProperty('--ambient-b',priorB);else container.style.removeProperty('--ambient-b');
   if(priorFlag===undefined)delete container.dataset.ambientColor;else container.dataset.ambientColor=priorFlag;
   window.removeEventListener('blur',onBlur);window.removeEventListener('focus',onFocus);
   if(context?.canvas){context.canvas.width=0;context.canvas.height=0;}
   context=null;
  };
 }
 window.meTubeAmbient={bind};
})();
