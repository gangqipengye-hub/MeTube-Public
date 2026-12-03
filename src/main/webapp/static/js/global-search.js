/* Debounced local search, with real links and explicit keyboard focus. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeGlobalSearchFactory=api;
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 const kinds={video:'视频',music:'音乐',anime:'我的追番',playlist:'我的播放列表',category:'分类'};
 function hitHref(kind,id){
  if(!Number.isSafeInteger(id)||id<=0)return null;
  switch(kind){case 'video':return '#watch/'+id;case 'music':return '#music?track='+id;case 'anime':return '#animeDetail/'+id;case 'playlist':return '#playlist/'+id;case 'category':return '#library?categoryId='+id;default:return null;}
 }
 function bind({document,form,panel,active,request,searchHref,delay=220}){
  if(!form||!panel)return null;
  const input=form.querySelector('input'),status=panel.querySelector('[data-search-status]'),groups=panel.querySelector('[data-search-groups]');
  if(!input||!status||!groups)return null;
  let generation=0,timer=null,controller=null,composing=false,disposed=false;
  function cancel(){generation++;clearTimeout(timer);timer=null;controller?.abort();controller=null;}
  function close(clear=false){cancel();panel.hidden=true;groups.replaceChildren();status.textContent='';if(clear)input.value='';}
  function link(href,title,subtitle='',all=false){
   const a=document.createElement('a');a.className='global-search-link'+(all?' global-search-all':'');a.href=href;
   const strong=document.createElement('strong');strong.textContent=String(title||'未命名');a.append(strong);
   if(subtitle){const small=document.createElement('small');small.textContent=String(subtitle);a.append(small);}
   return a;
  }
  function render(data,keyword){
   if(!Array.isArray(data?.groups))throw new Error('搜索响应异常');
   groups.replaceChildren();let count=0;
   for(const group of data.groups){
    if(!Object.hasOwn(kinds,group?.kind)||!Array.isArray(group.items))continue;
    const section=document.createElement('section');section.className='global-search-group';
    const heading=document.createElement('h3');heading.textContent=kinds[group.kind];section.append(heading);
    let n=0;
    for(const hit of group.items.slice(0,3)){
     const href=hitHref(group.kind,Number(hit?.id));if(!href)continue;
     section.append(link(href,hit.title,hit.subtitle));n++;count++;
    }
    if(n)groups.append(section);
   }
   status.textContent=count?'快速结果 · '+count+' 项':'没有匹配的本地媒体，试试其他关键词。';
   groups.append(link(searchHref(keyword),'查看完整搜索结果','',true));
  }
  function schedule(){
   cancel();groups.replaceChildren();
   const keyword=input.value.trim().slice(0,120),owner=active();
   if(disposed||composing||!owner||!keyword){panel.hidden=true;status.textContent='';return;}
   panel.hidden=false;status.textContent='正在搜索本地媒体…';
   const token=generation;
   timer=setTimeout(async()=>{
    timer=null;
    if(token!==generation||owner!==active()||disposed)return;
    const ctrl=new AbortController();controller=ctrl;
    const current=()=>!disposed&&token===generation&&owner===active();
    try{const data=await request(keyword,ctrl.signal,current);if(current())render(data,keyword);}
    catch(error){if(current()){status.textContent='暂时无法搜索，请检查本地服务或重试。';groups.replaceChildren(link(searchHref(keyword),'打开完整搜索页面','',true));}}
    finally{if(controller===ctrl)controller=null;}
   },delay);
  }
  function keyboard(e){
   if(e.defaultPrevented||e.isComposing||composing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!active())return;
   if(e.key==='Escape'&&!panel.hidden&&(form.contains(e.target)||panel.contains(e.target))){e.preventDefault();input.focus();close();return;}
   if(document.querySelector('dialog[open]'))return;
   if(e.key==='/'&&!e.target?.isContentEditable&&!e.target?.closest?.('input,textarea,select,button,a,summary,[contenteditable],[role="textbox"]')){
    e.preventDefault();input.focus();return;
   }
   if(panel.hidden||!['ArrowDown','ArrowUp'].includes(e.key))return;
   const links=[...groups.querySelectorAll('a')],index=links.indexOf(e.target);
   if(e.target===input&&e.key==='ArrowDown'&&links.length){e.preventDefault();links[0].focus();}
   else if(index>=0){e.preventDefault();if(e.key==='ArrowUp'&&index===0)input.focus();else links[Math.max(0,Math.min(links.length-1,index+(e.key==='ArrowDown'?1:-1)))].focus();}
  }
  const startComposition=()=>{composing=true;cancel();panel.hidden=true;};
  const endComposition=()=>{composing=false;schedule();};
  const focus=()=>{if(input.value.trim()&&panel.hidden)schedule();};
  const outside=e=>{if(!panel.hidden&&!form.contains(e.target)&&!panel.contains(e.target))close();};
  input.addEventListener('input',schedule);input.addEventListener('focus',focus);
  input.addEventListener('compositionstart',startComposition);input.addEventListener('compositionend',endComposition);
  document.addEventListener('keydown',keyboard);document.addEventListener('pointerdown',outside);document.addEventListener('focusin',outside);
  return {close,dispose(){disposed=true;close();input.removeEventListener('input',schedule);input.removeEventListener('focus',focus);input.removeEventListener('compositionstart',startComposition);input.removeEventListener('compositionend',endComposition);document.removeEventListener('keydown',keyboard);document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);}};
 }
 return {bind,hitHref};
});
