/* A tiny bounded request coalescer. Never cache across account/session changes. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeSessionCache=api;
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 function create({ttl=10000,now=()=>Date.now()}={}){
  let entry=null,generation=0;
  function clear(){generation++;entry=null;}
  function get(scope,load){
   if(!scope)return Promise.reject(new Error('Missing session'));
   if(entry?.scope===scope&&(entry.pending||entry.expires>now()))return entry.promise;
   const token=++generation,item={scope,token,pending:true,expires:0,promise:null};
   entry=item;
   item.promise=Promise.resolve().then(load).then(value=>{
    item.pending=false;item.expires=now()+ttl;
    return {value,token};
   },error=>{if(entry===item)clear();throw error;});
   return item.promise;
  }
  const current=(scope,token)=>entry?.scope===scope&&entry.token===token;
  return {get,clear,current};
 }
 async function mapLimited(items,limit,work){
  const values=Array.from(items),out=new Array(values.length);let cursor=0;
  async function run(){while(cursor<values.length){const i=cursor++;out[i]=await work(values[i],i);}}
  await Promise.all(Array.from({length:Math.min(values.length,Math.max(1,Math.floor(limit)||1))},run));return out;
 }
 return {create,mapLimited};
});
