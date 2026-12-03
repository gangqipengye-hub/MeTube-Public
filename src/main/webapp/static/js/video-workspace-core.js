/* Personal server-side video workspace. No storage or network side effects in this module. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root&&root.document)root.meTubeVideoWorkspaceCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const STATES=Object.freeze(['none','planned','watching','finished','paused']);
    const LABELS=Object.freeze({none:'未分类',planned:'计划观看',watching:'观看中',finished:'已完成',paused:'暂缓'});
    const COLORS=Object.freeze(['neutral','amber','teal','violet']);
    const LIMITS=Object.freeze({notes:200,ms:604800000,bytes:512*1024,tags:12,noteTags:8,batch:25,page:50});
    const encoder=new TextEncoder();
    const fail=message=>{throw new Error(message);};
    const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
    function int(value,min,max,label){
        if(!Number.isSafeInteger(value)||value<min||value>max)fail(label+'无效');
        return value;
    }
    const id=value=>int(value,1,Number.MAX_SAFE_INTEGER,'编号');
    const revision=value=>int(value,0,Number.MAX_SAFE_INTEGER-1,'版本');
    const rating=value=>int(value,0,5,'评分');
    const status=value=>STATES.includes(value)?value:fail('观看状态无效');
    function text(value,max,required=false,multiline=false){
        if(typeof value!=='string')fail('文本无效');
        const clean=value.replace(/\r\n?/g,'\n').trim();
        const forbidden=multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/:/[\x00-\x1f\x7f-\x9f]/;
        if(clean.length>max||(required&&!clean)||forbidden.test(clean))fail('文本长度或字符无效');
        for(let i=0;i<clean.length;i++){
            const ch=clean.charCodeAt(i);
            if(ch>=0xd800&&ch<=0xdbff){const next=clean.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))fail('字符编码无效');}
            else if(ch>=0xdc00&&ch<=0xdfff)fail('字符编码无效');
        }
        return clean;
    }
    function tagKey(value){
        const key=value.normalize('NFKC').toLowerCase().trim();
        if(!key||key.length>96)fail('标签标准化长度无效');
        return key;
    }
    function tags(value,max=12,length=32){
        if(!Array.isArray(value)||value.length>max)fail('标签数量超限');
        const result=new Map();
        for(const raw of value){
            const name=text(raw,length,true);
            if(/[,，]/.test(name))fail('标签不能包含逗号');
            const key=tagKey(name);
            if(result.has(key))fail('标签重复');
            result.set(key,name);
        }
        return [...result].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,v])=>v);
    }
    const time=value=>int(value,0,LIMITS.ms,'时间');
    function parseTime(value){
        if(typeof value!=='string')fail('时间无效');
        const m=/^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value.trim());
        if(!m)fail('时间格式须为 HH:MM:SS.mmm');
        return time((Number(m[1]||0)*3600+Number(m[2])*60+Number(m[3]))*1000+Number((m[4]||'').padEnd(3,'0')));
    }
    function formatTime(ms){
        time(ms);
        const p=v=>String(v).padStart(2,'0');
        return p(Math.floor(ms/3600000))+':'+p(Math.floor(ms/60000)%60)+':'+p(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0');
    }
    function note(raw){
        if(!record(raw)||typeof raw.id!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(raw.id))fail('笔记编号无效');
        const start=time(raw.start),end=raw.end===null?null:time(raw.end);
        if(end!==null&&end<=start)fail('结束时间须晚于起点');
        if(!COLORS.includes(raw.color))fail('颜色无效');
        return {id:raw.id,start,end,title:text(raw.title,100,true),text:text(raw.text,1000,false,true),tags:tags(raw.tags,8,24),color:raw.color};
    }
    const utf8=value=>encoder.encode(value).length;
    function draft(raw){
        if(!record(raw)||!Array.isArray(raw.notes)||raw.notes.length>LIMITS.notes)fail('笔记数量超限');
        const summary=text(raw.summary,2000,false,true),cleanTags=tags(raw.tags),ids=new Set();
        let bytes=utf8(summary)+cleanTags.reduce((sum,t)=>sum+utf8(t),0);
        const notes=raw.notes.map(n=>{
            const v=note(n);
            if(ids.has(v.id))fail('笔记编号重复');
            ids.add(v.id);
            bytes+=128+utf8(v.id)+utf8(v.title)+utf8(v.text)+v.tags.reduce((sum,t)=>sum+utf8(t)+8,0);
            if(bytes>LIMITS.bytes)fail('工作台文本容量超限');
            return v;
        }).sort((a,b)=>a.start-b.start||(a.id<b.id?-1:a.id>b.id?1:0));
        return {revision:revision(raw.revision),rating:rating(raw.rating),status:status(raw.status),summary,tags:cleanTags,notes};
    }
    function item(raw,expected){
        if(!record(raw)||id(raw.videoId)!==id(expected))fail('视频身份不匹配');
        return {videoId:raw.videoId,title:text(raw.title,300,true),...draft(raw)};
    }
    function page(raw,before=0,limit=25){
        if(!record(raw)||!Array.isArray(raw.items)||raw.items.length>limit)fail('搜索响应异常');
        let last=before||Number.MAX_SAFE_INTEGER+1;
        const items=raw.items.map(row=>{
            if(!record(row))fail('搜索条目异常');
            const videoId=id(row.videoId);
            if(videoId>=last)fail('搜索顺序异常');
            last=videoId;
            const rev=revision(row.revision);
            if(rev===0)fail('搜索版本异常');
            return {videoId,title:text(row.title,300,true),revision:rev,rating:rating(row.rating),status:status(row.status),summary:text(row.summary,2000,false,true),noteCount:int(row.noteCount,0,200,'笔记数量')};
        });
        if(raw.nextBefore!==null&&(items.length!==limit||raw.nextBefore!==last))fail('分页游标异常');
        return {items,nextBefore:raw.nextBefore};
    }
    function filters(value={}){
        const q=text(value.query??'',120),tag=text(value.tag??'',32);
        if(tag)tags([tag]);
        const state=value.status??'any';
        if(state!=='any')status(state);
        if(typeof (value.notesOnly??false)!=='boolean')fail('筛选无效');
        return {query:q,tag,status:state,minRating:rating(value.minRating??0),notesOnly:value.notesOnly??false};
    }
    function searchBody(value,before=0,limit=25){
        return {...filters(value),before:int(before,0,Number.MAX_SAFE_INTEGER,'游标'),limit:int(limit,1,50,'页大小')};
    }
    function batch(rows,nextStatus){
        if(!Array.isArray(rows)||!rows.length||rows.length>LIMITS.batch)fail('请选择1至25个视频');
        const seen=new Set();
        const targets=rows.map(row=>{
            const videoId=id(row.videoId),rev=revision(row.revision);
            if(!rev||seen.has(videoId))fail('批量编号或版本无效');
            seen.add(videoId);
            return {videoId,revision:rev};
        }).sort((a,b)=>a.videoId-b.videoId);
        return {targets,status:status(nextStatus)};
    }
    function checkBatch(raw,submitted){
        if(!record(raw)||!Array.isArray(raw.updated)||raw.updated.length!==submitted.targets.length)fail('批量响应异常');
        for(let i=0;i<raw.updated.length;i++){
            const a=raw.updated[i],b=submitted.targets[i];
            if(!record(a)||a.videoId!==b.videoId||a.revision!==b.revision+1)fail('批量响应版本异常');
        }
        return raw.updated.length;
    }
    function mergeLocal(remote,localNotes,localCatalog){
        const next=draft(remote),report={notesAdded:0,notesIdentical:0,notesConflicts:0,tagsAdded:0,tagsSkipped:0,fieldsAdded:0,fieldsConflicts:0};
        const existing=new Map(next.notes.map(n=>[n.id,n]));
        if(!Array.isArray(localNotes)||localNotes.length>LIMITS.notes)fail('本地笔记异常');
        for(const raw of localNotes){
            const n=note(raw),old=existing.get(n.id);
            if(!old){existing.set(n.id,n);report.notesAdded++;}
            else if(JSON.stringify(old)===JSON.stringify(n))report.notesIdentical++;
            else report.notesConflicts++;
        }
        if(localCatalog){
            for(const tag of tags(localCatalog.tags)){
                if(next.tags.some(t=>tagKey(t)===tagKey(tag))){report.tagsSkipped++;continue;}
                if(next.tags.length===12){report.tagsSkipped++;continue;}
                next.tags.push(tag);report.tagsAdded++;
            }
            for(const [key,empty,value] of [['rating',0,rating(localCatalog.rating)],['status','none',status(localCatalog.status)],['summary','',text(localCatalog.note,400,false,true)]]){
                if(value===empty||value===next[key])continue;
                if(next[key]===empty){next[key]=value;report.fieldsAdded++;}
                else report.fieldsConflicts++;
            }
        }
        next.notes=[...existing.values()];
        return {draft:draft(next),report};
    }
    function noteOperation(current,operation){
        const next=draft(current);
        if(operation.type==='delete'){
            if(!next.notes.some(n=>n.id===operation.id))fail('笔记已不存在');
            next.notes=next.notes.filter(n=>n.id!==operation.id);
        }else if(operation.type==='put'){
            const n=note(operation.note);
            const index=next.notes.findIndex(x=>x.id===n.id);
            if(index<0)next.notes.push(n);else next.notes[index]=n;
        }else fail('笔记操作无效');
        return draft(next);
    }
    function filteredNotes(raw,query){
        const q=text(query,120).normalize('NFKC').toLowerCase();
        return draft(raw).notes.filter(n=>[n.title,n.text,...n.tags].join('\n').normalize('NFKC').toLowerCase().includes(q));
    }
    function seek(ms,duration){
        time(ms);
        if(!Number.isFinite(duration)||duration<=0||ms/1000>duration)fail('视频时间尚不可用或已超出范围');
        return ms/1000;
    }
    function exportText(raw){
        const w=item(raw,raw.videoId);
        // Plain text, not Markdown/HTML. Newlines remain readable without interpreting user content.
        return [w.title,`视频编号：${w.videoId}`,`状态：${LABELS[w.status]} · 评分：${w.rating}/5`,`标签：${w.tags.join('、')}`,w.summary,'',...w.notes.flatMap(n=>[`${formatTime(n.start)}${n.end===null?'':' — '+formatTime(n.end)}  ${n.title}`,n.tags.length?'标签：'+n.tags.join('、'):'',n.text,''])].join('\n');
    }
    return Object.freeze({STATES,LABELS,COLORS,LIMITS,id,revision,rating,status,text,tags,tagKey,time,parseTime,formatTime,note,draft,item,page,filters,searchBody,batch,checkBatch,mergeLocal,noteOperation,filteredNotes,seek,exportText});
});
