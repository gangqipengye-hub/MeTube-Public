/* Bounded per-account/media settings; no text, file names, paths or remote data. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeTimedTextPrefs=api;
})(typeof window==='undefined'?null:window,function(root){
 'use strict';
 const limits={video:600,anime:600,music:60},MAX=128;
 const defaults=()=>({offset:0,enabled:true});
 function clean(value,max){
  return {offset:typeof value?.offset==='number'&&Number.isFinite(value.offset)&&Math.abs(value.offset)<=max?value.offset:0,enabled:value?.enabled!==false};
 }
 function forMedia(kind,owner,id,storage){
  if(!Object.hasOwn(limits,kind)||!Number.isSafeInteger(Number(owner))||Number(owner)<=0||!Number.isSafeInteger(Number(id))||Number(id)<=0)return {read:defaults,write:()=>{}};
  const key='metube-timed-text:v1:'+Number(owner)+':'+kind,media=String(Number(id)),max=limits[kind];
  function store(){return storage??root?.localStorage;}
  function entries(){
   try{
    const parsed=JSON.parse(store()?.getItem(key)||'[]');
    return Array.isArray(parsed)?parsed.filter(e=>e&&/^\d{1,16}$/.test(String(e.id))).slice(-MAX):[];
   }catch{return [];}
  }
  return {read(){return clean(entries().find(e=>String(e.id)===media),max);},write(value){
   try{const rows=entries().filter(e=>String(e.id)!==media);rows.push({id:media,...clean(value,max)});store()?.setItem(key,JSON.stringify(rows.slice(-MAX)));}catch{}
  }};
 }
 function isFileDrag(e){return Array.from(e.dataTransfer?.types||[]).includes('Files')||!!e.dataTransfer?.files?.length;}
 return {forMedia,isFileDrag};
});
