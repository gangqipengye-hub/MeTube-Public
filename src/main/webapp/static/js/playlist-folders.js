/* Folder-inspired native playlist links. Only real preview images are loaded. */
(() => {
 'use strict';
 const mounts=new Map();
 function mount(scope,{load}={}){
  if(mounts.has(scope)||!load)return;
  const hydrated=new WeakSet();let disposed=false,active=null,timer=0,requestTimeout=0,controller=null;
  const cancel=()=>{clearTimeout(timer);clearTimeout(requestTimeout);timer=0;requestTimeout=0;controller?.abort();controller=null;active=null;};
  const enter=event=>{
   const card=event.target.closest('.playlist-folder');
   if(!card||!scope.contains(card)||active===card)return;
   cancel();active=card;
   if(hydrated.has(card)||Number(card.dataset.previewCount)<2)return;
   timer=setTimeout(async()=>{
    timer=0;const request=new AbortController();controller=request;
    const timeout=setTimeout(()=>request.abort(),2200);requestTimeout=timeout;
    try{
     const images=await load(Number(card.dataset.playlistFolder),request.signal);
     if(disposed||request.signal.aborted||!card.isConnected)return;
     const sheets=[...card.querySelectorAll('.folder-sheet')];
     sheets.forEach((sheet,i)=>{
      const item=images[i];sheet.hidden=!item;
      if(item){let image=sheet.querySelector('img');if(!image){image=document.createElement('img');sheet.append(image);}image.src=item.src;image.alt='';}
     });
     hydrated.add(card);
    }catch{/* Optional cover previews never block the native playlist link. */}
    finally{clearTimeout(timeout);if(requestTimeout===timeout)requestTimeout=0;if(controller===request)controller=null;}
   },150);
  };
  const leave=event=>{if(active&&!active.contains(event.relatedTarget))cancel();};
  scope.addEventListener('pointerover',enter,{passive:true});scope.addEventListener('focusin',enter);
  scope.addEventListener('pointerout',leave,{passive:true});scope.addEventListener('focusout',leave);
  mounts.set(scope,()=>{disposed=true;cancel();scope.removeEventListener('pointerover',enter);scope.removeEventListener('focusin',enter);scope.removeEventListener('pointerout',leave);scope.removeEventListener('focusout',leave);});
 }
 function unmount(scope){mounts.get(scope)?.();mounts.delete(scope);}
 window.meTubeFolders={mount,unmount};
})();
