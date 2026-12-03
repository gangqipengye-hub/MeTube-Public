/* Original plain-text subtitle editing model; edits never write the source file. */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document)root.meTubeSubtitleWorkbenchCore=api;
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const MAX_CUES=10000,MAX_BYTES=2*1024*1024,MAX_TEXT=4000,MAX_TIME=7*86400000,MAX_HISTORY=30;
  const encoder=new TextEncoder();
  const fail=code=>{const e=Error(code);e.code=code;throw e;};
  function integer(v,min,max,code){if(!Number.isSafeInteger(v)||v<min||v>max)fail(code);return v;}
  function time(v){return integer(v,0,MAX_TIME,'TIME');}
  function parseTime(v){
    if(typeof v!=='string')fail('TIME');
    const m=/^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(v.trim());
    if(!m)fail('TIME');
    return time((Number(m[1]||0)*3600+Number(m[2])*60+Number(m[3]))*1000+Number((m[4]||'').padEnd(3,'0')));
  }
  function formatTime(v,separator='.'){const n=time(v);return `${String(Math.floor(n/3600000)).padStart(2,'0')}:${String(Math.floor(n/60000)%60).padStart(2,'0')}:${String(Math.floor(n/1000)%60).padStart(2,'0')}${separator}${String(n%1000).padStart(3,'0')}`;}
  function text(v){
    if(typeof v!=='string')fail('TEXT');
    const s=v.replace(/\r\n?/g,'\n').trim();
    // Blank lines delimit cues; do not silently change meaning on export.
    if(!s||s.length>MAX_TEXT||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)||/\n[ \t]*\n/.test(s))fail('TEXT');
    return s;
  }
  function id(v){if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,64}$/.test(v))fail('ID');return v;}
  function cue(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||!['id','start','end','text'].every(k=>Object.hasOwn(value,k)))fail('FIELDS');
    const start=time(value.start),end=time(value.end);if(end<=start)fail('RANGE');
    return {id:id(value.id),start,end,text:text(value.text)};
  }
  function normalize(values){
    if(!Array.isArray(values)||values.length>MAX_CUES)fail('CUE_LIMIT');
    const ids=new Set();let bytes=0;
    const rows=values.map(v=>{const c=cue(v);if(ids.has(c.id))fail('DUPLICATE');ids.add(c.id);bytes+=encoder.encode(c.text).length+70;if(bytes>MAX_BYTES)fail('BYTE_LIMIT');return c;});
    return rows.sort((a,b)=>a.start-b.start||a.end-b.end||(a.id<b.id?-1:a.id>b.id?1:0));
  }
  function fromParsed(values){if(!Array.isArray(values))fail('FIELDS');return normalize(values.map((c,i)=>({id:`cue${i+1}`,start:c.start,end:c.end,text:c.text})));}
  function insert(values,item){const rows=normalize(values);if(rows.some(c=>c.id===item.id))fail('DUPLICATE');return normalize([...rows,cue(item)]);}
  function update(values,item){const rows=normalize(values),next=cue(item);if(!rows.some(c=>c.id===next.id))fail('NOT_FOUND');return normalize(rows.map(c=>c.id===next.id?next:c));}
  function remove(values,ids){const rows=normalize(values);if(!Array.isArray(ids)||!ids.length)fail('SELECTION');const chosen=new Set(ids.map(id));if([...chosen].some(k=>!rows.some(c=>c.id===k)))fail('NOT_FOUND');return rows.filter(c=>!chosen.has(c.id));}
  function split(values,key,at,newId,firstText,secondText){
    const rows=normalize(values),old=rows.find(c=>c.id===id(key));if(!old)fail('NOT_FOUND');
    const point=time(at);if(point<=old.start||point>=old.end)fail('RANGE');
    return insert(update(rows,{...old,end:point,text:firstText}),{id:newId,start:point,end:old.end,text:secondText});
  }
  function join(values,keys,newId,separator='\n'){
    const rows=normalize(values);if(!Array.isArray(keys)||keys.length<2||!['\n',' '].includes(separator))fail('SELECTION');
    const chosen=new Set(keys.map(id));const indexes=rows.map((c,i)=>chosen.has(c.id)?i:-1).filter(i=>i>=0);
    if(indexes.length!==chosen.size||indexes.length<2||indexes.at(-1)-indexes[0]+1!==indexes.length)fail('ADJACENT');
    const selected=indexes.map(i=>rows[i]);return insert(remove(rows,[...chosen]),{id:newId,start:selected[0].start,end:Math.max(...selected.map(c=>c.end)),text:selected.map(c=>c.text).join(separator)});
  }
  function transform(values,scale,offset,{clip=false,duration=null,ids=null}={}){
    const rows=normalize(values);
    if(typeof scale!=='number'||!Number.isFinite(scale)||scale<0.1||scale>10||typeof offset!=='number'||!Number.isFinite(offset)||Math.abs(offset)>MAX_TIME)fail('TRANSFORM');
    if(duration!==null)time(duration);
    const target=ids===null?null:new Set(ids.map(id));
    if(target&&[...target].some(key=>!rows.some(c=>c.id===key)))fail('NOT_FOUND');
    const ceiling=duration===null?MAX_TIME:duration;
    const result=[];let moved=0,clipped=0,dropped=0,invalid=0;
    for(const c of rows){
      if(target&&!target.has(c.id)){result.push(c);continue;}
      let a=Math.round(c.start*scale+offset),b=Math.round(c.end*scale+offset);
      if(a<0||b>ceiling||b<=a){
        if(!clip){invalid++;result.push(c);continue;}
        if(b<=0||a>=ceiling||b<=a){dropped++;continue;}
        a=Math.max(0,a);b=Math.min(ceiling,b);if(b<=a){dropped++;continue;}clipped++;
      }
      if(a!==c.start||b!==c.end)moved++;
      result.push({...c,start:a,end:b});
    }
    return {cues:invalid?rows:normalize(result),summary:{moved,clipped,dropped,invalid},valid:invalid===0};
  }
  function anchorTransform(sourceA,targetA,sourceB,targetB){
    const a=time(sourceA),b=time(sourceB),x=time(targetA),y=time(targetB);
    if(b<=a||y<=x||b-a<500||y-x<500)fail('ANCHORS');
    const scale=(y-x)/(b-a),offset=x-a*scale;
    if(scale<0.1||scale>10||Math.abs(offset)>MAX_TIME)fail('TRANSFORM');return {scale,offset};
  }
  function find(values,keyword,caseSensitive=false){
    const rows=normalize(values);if(typeof keyword!=='string'||keyword.length>200)fail('SEARCH');
    const q=caseSensitive?keyword:keyword.toLowerCase();return rows.filter(c=>(caseSensitive?c.text:c.text.toLowerCase()).includes(q));
  }
  function replace(values,needle,replacement,{caseSensitive=false,ids=null}={}){
    const rows=normalize(values);
    if(typeof needle!=='string'||!needle||needle.length>200||typeof replacement!=='string'||replacement.length>200)fail('SEARCH');
    const target=ids===null?null:new Set(ids.map(id));
    if(target&&[...target].some(k=>!rows.some(c=>c.id===k)))fail('NOT_FOUND');
    // Literal replacement. No user-supplied regex or replacement metacharacters.
    const regex=new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),caseSensitive?'gu':'giu');
    let changed=0,matches=0;
    const next=rows.map(c=>{if(target&&!target.has(c.id))return c;let count=0;const out=c.text.replace(regex,()=>{count++;return replacement;});if(count){matches+=count;if(out!==c.text){changed++;return cue({...c,text:out});}}return c;});
    return {cues:normalize(next),changed,matches};
  }
  function diagnostics(values,duration=null){
    const rows=normalize(values);if(duration!==null)time(duration);
    let overlap=0,tooShort=0,outside=0,fast=0,maxEnd=0,first=rows[0]?.start??null;
    const issues=[];
    for(const c of rows){
      const flags=[];if(c.start<maxEnd){overlap++;flags.push('overlap');}maxEnd=Math.max(maxEnd,c.end);
      if(c.end-c.start<250){tooShort++;flags.push('short');}
      if(duration!==null&&c.end>duration){outside++;flags.push('outside');}
      if([...c.text.replace(/\s/g,'')].length/((c.end-c.start)/1000)>25){fast++;flags.push('fast');}
      if(flags.length)issues.push({id:c.id,flags});
    }
    return {count:rows.length,overlap,tooShort,outside,fast,first,last:rows.length?maxEnd:null,issues};
  }
  function buildIndex(values){
    const rows=normalize(values),prefix=[];let maxEnd=0;
    for(const c of rows){maxEnd=Math.max(maxEnd,c.end);prefix.push(maxEnd);}
    function active(at){
      const point=time(at);let low=0,high=rows.length;
      while(low<high){const mid=(low+high)>>1;if(rows[mid].start<=point)low=mid+1;else high=mid;}
      const result=[];for(let i=low-1;i>=0&&prefix[i]>point;i--){if(rows[i].end>point)result.push(rows[i]);}
      return result.reverse().map(c=>({...c}));
    }
    return {active};
  }
  function serialize(values,format){
    const rows=normalize(values);if(!rows.length)fail('EMPTY');if(!['srt','vtt'].includes(format))fail('FORMAT');
    // Preserve plain text for MeTube's parser. VTT entities are escaped for standard WebVTT consumers.
    const escape=v=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const output=rows.map((c,i)=>format==='srt'?`${i+1}\n${formatTime(c.start,',')} --> ${formatTime(c.end,',')}\n${c.text}`:`${formatTime(c.start)} --> ${formatTime(c.end)}\n${escape(c.text)}`).join('\n\n');
    const result=(format==='vtt'?'WEBVTT\n\n':'')+output+'\n';if(encoder.encode(result).length>MAX_BYTES)fail('BYTE_LIMIT');return result;
  }
  function history(initial=[]){
    let past=[],current=normalize(initial),future=[];
    const snapshot=()=>current.map(c=>({...c}));
    function commit(next){
      const rows=normalize(next);if(JSON.stringify(rows)===JSON.stringify(current))return false;
      past.push(current);if(past.length>MAX_HISTORY)past.shift();
      // Bound memory of snapshots for large subtitles, not just count.
      while(past.length>1&&past.reduce((sum,frame)=>sum+frame.reduce((n,c)=>n+c.text.length*2+100,0),0)>8*1024*1024)past.shift();
      current=rows;future=[];return true;
    }
    function undo(){if(!past.length)return false;future.push(current);current=past.pop();return true;}
    function redo(){if(!future.length)return false;past.push(current);current=future.pop();return true;}
    function reset(next=[]){const rows=normalize(next);past=[];future=[];current=rows;}
    return {snapshot,commit,undo,redo,reset,canUndo:()=>past.length>0,canRedo:()=>future.length>0};
  }
  return Object.freeze({MAX_CUES,MAX_BYTES,MAX_TEXT,MAX_TIME,MAX_HISTORY,time,parseTime,formatTime,cue,normalize,fromParsed,insert,update,remove,split,join,transform,anchorTransform,find,replace,diagnostics,buildIndex,serialize,history});
});
