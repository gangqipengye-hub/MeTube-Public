/* Private ordered music collections. No localStorage or second audio element. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.meTubeMusicCollectionCore=api;
})(globalThis,function(){
 'use strict';
 const MAX_TRACKS=500,MAX_COLLECTIONS=100;
 const id=value=>{
  if(!Number.isSafeInteger(value)||value<=0)throw Error('编号无效');
  return value;
 };
 function text(value,max,required=false){
  if(typeof value!=='string')throw Error('文本格式不正确');
  const result=value.trim();
  if((required&&!result)||result.length>max||/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(result))throw Error('文本长度或格式不正确');
  return result;
 }
 function ids(values){
  if(!Array.isArray(values)||values.length>MAX_TRACKS)throw Error('每个歌单最多500首');
  const list=values.map(id);
  if(new Set(list).size!==list.length)throw Error('重复音轨');
  return list;
 }
 function input(name,description,trackIds){
  const title=text(name,80,true);
  if(/[\n\t]/.test(title))throw Error('名称必须为单行');
  return {name:title,description:text(description,500),trackIds:ids(trackIds)};
 }
 function track(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('音轨格式不正确');
  return {id:id(raw.id),title:text(raw.title,120,true),artist:text(raw.artist??'',80),username:text(raw.username??'',120),fileSize:Number.isSafeInteger(raw.fileSize)&&raw.fileSize>=0?raw.fileSize:0};
 }
 function tracks(raw,max=MAX_TRACKS){
  if(!Array.isArray(raw)||raw.length>max)throw Error('曲库响应超出限制');
  const result=raw.map(track);
  if(new Set(result.map(t=>t.id)).size!==result.length)throw Error('曲库存在重复编号');
  return result;
 }
 function detail(raw){
  if(!raw||typeof raw!=='object')throw Error('歌单响应无效');
  const rows=tracks(raw.tracks),fields=input(raw.name,raw.description,rows.map(t=>t.id));
  return {id:id(raw.id),revision:id(raw.revision),name:fields.name,description:fields.description,tracks:rows};
 }
 function summaries(raw){
  if(!Array.isArray(raw)||raw.length>MAX_COLLECTIONS)throw Error('歌单列表响应无效');
  const rows=raw.map(x=>{
   const fields=input(x.name,x.description,[]);
   if(!Number.isInteger(x.count)||x.count<0||x.count>MAX_TRACKS)throw Error('歌单数量无效');
   return {id:id(x.id),revision:id(x.revision),name:fields.name,description:fields.description,count:x.count};
  });
  if(new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('重复歌单');
  return rows;
 }
 function editPayload(base,name,description,trackIds){
  const previous=detail(base);
  return {revision:previous.revision,previousTrackIds:previous.tracks.map(t=>t.id),...input(name,description,trackIds)};
 }
 function deletePayload(base){const d=detail(base);return {revision:d.revision,previousTrackIds:d.tracks.map(t=>t.id)};}
 function move(list,trackId,direction){
  const out=ids(list),index=out.indexOf(id(trackId));
  if(![-1,1].includes(direction))throw Error('方向无效');
  if(index<0||index+direction<0||index+direction>=out.length)return out;
  [out[index],out[index+direction]]=[out[index+direction],out[index]];return out;
 }
 function append(list,selected){
  const next=[...new Set([...ids(list),...ids(selected)])];return ids(next);
 }
 function match(rows,query){
  const words=String(query).normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return rows.filter(t=>{const hay=`${t.title} ${t.artist} ${t.username}`.normalize('NFKC').toLocaleLowerCase();return words.every(word=>hay.includes(word));});
 }
 // Playback state belongs to the existing cloud player. This module only chooses ordered IDs.
 function createQueue(random=Math.random){
  let active=null;
  return {
   install(raw){const next=tracks(raw);if(!next.length)throw Error('空歌单不能播放');active=next;return active[0].id;},
   clear(){active=null;},
   active(){return active!==null;},
   snapshot(){return active?active.map(x=>({...x})):[];},
   contains(trackId){return active?.some(x=>x.id===trackId)??false;},
   get(trackId){return active?.find(x=>x.id===trackId)??null;},
   remove(trackId){if(active){active=active.filter(x=>x.id!==trackId);if(!active.length)active=null;}},
   order(library){return active?active.map(x=>x.id):library.map(x=>x.id);},
   choose(library,current,direction,mode){
    const order=this.order(library),index=order.indexOf(current);
    if(!order.length)return null;
    if(index<0)return order[0];
    if(mode==='shuffle'&&order.length>1){
     const r=random();if(!Number.isFinite(r)||r<0||r>=1)throw Error('随机源无效');
     let next=Math.floor(r*(order.length-1));if(next>=index)next++;return order[next];
    }
    return order[(index+(direction<0?-1:1)+order.length)%order.length];
   }
  };
 }
 return {MAX_TRACKS,MAX_COLLECTIONS,id,ids,input,track,tracks,detail,summaries,editPayload,deletePayload,move,append,match,createQueue};
});
