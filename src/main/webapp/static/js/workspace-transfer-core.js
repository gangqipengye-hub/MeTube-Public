/* Bounded, explicit local-to-server workspace transfer. Never writes localStorage. */
(function(root,factory){
    const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
    if(root&&root.document)root.meTubeWorkspaceTransferCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const MAX_ROWS=10,MAX_KEYS=10000,MAX_CANDIDATES=2000,MAX_BYTES=2*1024*1024;
    const fail=message=>{throw Error(message);};
    const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
    const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
    function id(value){
        if(!['string','number'].includes(typeof value)||!/^\d{1,16}$/.test(String(value)))fail('编号无效');
        const n=Number(value);if(!Number.isSafeInteger(n)||n<=0||String(n)!==String(value))fail('编号无效');return n;
    }
    function read(storage,key){const raw=storage.getItem(key);if(raw!==null&&typeof raw!=='string')fail('本机数据不可用');return raw;}
    function scan(storage,owner,{notes,catalog}){
        const uid=id(owner),count=storage.length;if(!Number.isSafeInteger(count)||count<0||count>MAX_KEYS)fail('本机键数量超限');
        const catalogKey='metube-catalog:v1:'+uid,raw=read(storage,catalogKey),entries=raw===null?[]:catalog.parseDocument(raw).entries;
        const map=new Map(entries.map(e=>[id(e.id),{videoId:id(e.id),hasCatalog:true,hasNotes:false}]));
        const prefix='metube-watch-notes:v1:'+uid+':',seen=new Set();
        for(let i=0;i<count;i++){
            const key=storage.key(i);if(typeof key!=='string'||!key.startsWith(prefix))continue;
            let video;try{video=id(key.slice(prefix.length));}catch{continue;}
            if(seen.has(video))fail('本机存储已变化，请重新读取');seen.add(video);
            const old=map.get(video)||{videoId:video,hasCatalog:false,hasNotes:false};old.hasNotes=true;map.set(video,old);
        }
        if(map.size>MAX_CANDIDATES)fail('本机候选超过2000项，请先分批整理');
        if(storage.length!==count||read(storage,catalogKey)!==raw)fail('本机存储已变化，请重新读取');
        return {owner:uid,catalogRaw:raw,rows:[...map.values()].sort((a,b)=>b.videoId-a.videoId)};
    }
    function prepare(storage,snapshot,selection,{notes,catalog,workspace}){
        if(!record(snapshot)||!Array.isArray(snapshot.rows)||!Array.isArray(selection)||!selection.length||selection.length>MAX_ROWS)fail('请选择1至10个视频');
        const owner=id(snapshot.owner),catalogKey='metube-catalog:v1:'+owner;
        if(read(storage,catalogKey)!==snapshot.catalogRaw)fail('本机目录已变化，请重新读取');
        const entries=snapshot.catalogRaw===null?[]:catalog.parseDocument(snapshot.catalogRaw).entries;
        const byId=new Map(entries.map(e=>[id(e.id),e])),available=new Map(snapshot.rows.map(r=>[id(r.videoId),r]));
        const ids=selection.map(id).sort((a,b)=>a-b);if(new Set(ids).size!==ids.length)fail('重复视频');
        const original=new Map(),rows=[];
        for(const videoId of ids){
            const found=available.get(videoId);if(!found)fail('选择已失效');
            const key=notes.storageKey(owner,videoId),raw=read(storage,key);
            if((raw!==null)!==found.hasNotes)fail('本机笔记已变化，请重新读取');
            original.set(key,raw);
            const ns=notes.readSnapshot(raw).notes,e=byId.get(videoId);
            const source=workspace.draft({revision:0,rating:e?.rating??0,status:e?.status??'none',summary:e?.note??'',tags:e?.tags??[],notes:ns});
            rows.push({videoId,expectedRevision:null,source});
        }
        if(read(storage,catalogKey)!==snapshot.catalogRaw)fail('本机目录已变化，请重新读取');
        for(const [key,value] of original)if(read(storage,key)!==value)fail('本机笔记已变化，请重新读取');
        const payload={rows};if(bytes(payload)>MAX_BYTES)fail('本批导入请求超过2MiB，请减少选择');
        return payload;
    }
    const keys=['notesAdded','notesIdentical','notesConflicts','tagsAdded','tagsSkipped','fieldsAdded','fieldsConflicts'];
    function changes(raw){
        if(!record(raw))fail('预览统计异常');
        const out={};
        for(const key of keys){const value=raw[key];if(!Number.isSafeInteger(value)||value<0||value>200)fail('预览统计异常');out[key]=value;}
        return out;
    }
    function changed(c){return !!(c.notesAdded||c.tagsAdded||c.fieldsAdded);}
    function preview(raw,payload){
        if(!record(raw)||!Array.isArray(raw.rows)||raw.rows.length!==payload.rows.length)fail('预览响应异常');
        return raw.rows.map((r,i)=>{
            const source=payload.rows[i];
            if(!record(r)||id(r.videoId)!==source.videoId||!Number.isSafeInteger(r.revision)||r.revision<0||r.revision>=Number.MAX_SAFE_INTEGER||typeof r.title!=='string'||!r.title.trim()||r.title.length>300)fail('预览视频身份或版本异常');
            const c=changes(r.changes);
            if(c.notesAdded+c.notesIdentical+c.notesConflicts!==source.source.notes.length||c.tagsAdded+c.tagsSkipped!==source.source.tags.length||c.fieldsAdded+c.fieldsConflicts>3)fail('预览统计与来源不一致');
            return {videoId:r.videoId,title:r.title,revision:r.revision,changes:c};
        });
    }
    function commit(payload,validatedPreview,confirmed){
        if(confirmed!==true)fail('请先确认同一媒体库与账号');
        const validated=preview({rows:validatedPreview},payload);
        const result={rows:payload.rows.map((r,i)=>({...r,expectedRevision:validated[i].revision}))};
        if(bytes(result)>MAX_BYTES)fail('本批提交超过2MiB，请减少选择');return result;
    }
    function result(raw,validatedPreview){
        if(!record(raw)||!Array.isArray(raw.rows)||raw.rows.length!==validatedPreview.length)fail('提交响应异常，请重新预览核对');
        let updated=0;
        raw.rows.forEach((r,i)=>{
            const p=validatedPreview[i],didChange=changed(p.changes);
            if(!record(r)||r.videoId!==p.videoId||r.changed!==didChange||r.revision!==p.revision+(didChange?1:0))fail('提交响应异常，请重新预览核对');
            if(r.changed)updated++;
        });
        return {updated,unchanged:raw.rows.length-updated};
    }
    return Object.freeze({MAX_ROWS,MAX_KEYS,MAX_CANDIDATES,MAX_BYTES,id,scan,prepare,preview,commit,result,changed});
});
