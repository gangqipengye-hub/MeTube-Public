/* Accordion Gallery concept adapted to native category links. */
(() => {
 'use strict';
 const mounts=new Map();
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 function render(items,{compact=false}={}){
  if(!Array.isArray(items)||!items.length)return '';
  return `<div class="category-gallery${compact?' is-compact':''}" aria-label="分类画廊">${items.map((item,i)=>{
   const count=Math.max(0,Number(item.videoCount)||0);
   return `<a class="category-panel${i===0?' is-active':''}" href="#library?categoryId=${encodeURIComponent(item.id)}" aria-label="浏览${escape(item.name)}，${count} 个视频"><img src="${escape(item.image)}" alt="${escape(item.alt)}" loading="lazy"><span class="category-panel-shade" aria-hidden="true"></span><span class="category-panel-index" aria-hidden="true">${String(i+1).padStart(2,'0')}</span><span class="category-panel-copy"><strong>${escape(item.name)}</strong><span class="category-panel-description">${escape(item.description)||'找到此刻想看的故事'}</span><span class="category-panel-meta">${count} 个视频${item.illustration?'<span class="category-panel-illustration"> · 主题插画</span>':''}</span><span class="category-panel-enter" aria-hidden="true">进入分类 ↗</span></span></a>`;
  }).join('')}</div>`;
 }
 function mount(scope){
  scope.querySelectorAll('.category-gallery').forEach(gallery=>{
   if(mounts.has(gallery))return;
   const links=[...gallery.querySelectorAll('.category-panel')];
   if(!links.length)return;
   const activate=link=>links.forEach(item=>item.classList.toggle('is-active',item===link));
   const over=event=>{const link=event.target.closest('.category-panel');if(link&&gallery.contains(link)&&!gallery.querySelector(':focus-visible'))activate(link);};
   const focus=event=>{const link=event.target.closest('.category-panel');if(link)activate(link);};
   const key=event=>{
    const current=event.target.closest('.category-panel'),index=links.indexOf(current);
    if(index<0||event.ctrlKey||event.altKey||event.metaKey)return;
    let next;
    if(event.key==='ArrowRight')next=(index+1)%links.length;
    else if(event.key==='ArrowLeft')next=(index+links.length-1)%links.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=links.length-1;
    else return;
    event.preventDefault();links[next].focus();activate(links[next]);
   };
   gallery.addEventListener('pointerover',over,{passive:true});gallery.addEventListener('focusin',focus);gallery.addEventListener('keydown',key);
   mounts.set(gallery,()=>{gallery.removeEventListener('pointerover',over);gallery.removeEventListener('focusin',focus);gallery.removeEventListener('keydown',key);});
  });
 }
 function unmount(scope){for(const [gallery,dispose] of mounts)if(gallery===scope||scope.contains(gallery)){dispose();mounts.delete(gallery);}}
 window.meTubeCategories={render,mount,unmount};
})();
