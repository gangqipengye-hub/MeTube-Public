/* Private search response validation and local navigation. No side effects. */
(function(root,factory){
    const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
    if(root&&root.document)root.meTubePersonalSearchCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const KINDS=Object.freeze(['note','anime','collection']);
    const fail=message=>{throw Error(message);};
    const isRecord=x=>x&&typeof x==='object'&&!Array.isArray(x);
    const id=x=>Number.isSafeInteger(x)&&x>0?x:fail('编号无效');
    const kind=x=>KINDS.includes(x)?x:fail('检索类型无效');
    const noteId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(x)?x:fail('笔记编号无效');
    function str(x,max,required=false){
        if(typeof x!=='string'||x.length>max||(required&&!x.trim())||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(x))fail('文本无效');
        return x;
    }
    function cursor(k,value){
        kind(k);if(value===null)return null;
        if(!isRecord(value))fail('游标无效');
        if(k!=='note'&&value.noteId!==null)fail('游标类型不匹配');
        return {id:id(value.id),noteId:k==='note'?noteId(value.noteId):null};
    }
    function input(k,query,after=null,limit=20){
        if(!Number.isSafeInteger(limit)||limit<1||limit>30)fail('页大小无效');
        const q=str(query,120).trim();if(/[\r\n\t]/.test(q))fail('请输入单行检索词');
        return {kind:kind(k),query:q,after:cursor(k,after),limit};
    }
    function time(x){if(!Number.isSafeInteger(x)||x<0||x>604800000)fail('时间无效');return x;}
    function hit(k,raw){
        if(!isRecord(raw))fail('检索结果无效');
        const result={id:id(raw.id),title:str(raw.title,300,true),subtitle:str(raw.subtitle,500),excerpt:str(raw.excerpt,224),noteId:null,start:null,end:null,status:null,rating:null};
        if(k==='note'){
            result.noteId=noteId(raw.noteId);result.start=time(raw.start);result.end=raw.end===null?null:time(raw.end);
            if(result.end!==null&&result.end<=result.start)fail('笔记区间无效');
        }else if(raw.noteId!==null||raw.start!==null||raw.end!==null)fail('检索结果类型不匹配');
        if(k!=='collection'){
            if(!['none','planned','watching','finished','paused','dropped'].includes(raw.status)||!Number.isSafeInteger(raw.rating)||raw.rating<0||raw.rating>5)fail('状态或评分无效');
            result.status=raw.status;result.rating=raw.rating;
        }else if(raw.status!==null||raw.rating!==null)fail('歌单结果类型不匹配');
        return result;
    }
    function follows(k,prev,next){
        if(!prev)return true;
        if(next.id<prev.id)return true;
        return k==='note'&&next.id===prev.id&&next.noteId>prev.noteId;
    }
    function page(raw,request){
        const r=input(request.kind,request.query,request.after,request.limit);
        if(!isRecord(raw)||raw.kind!==r.kind||!Array.isArray(raw.items)||raw.items.length>r.limit)fail('检索响应无效');
        let last=r.after;
        const items=raw.items.map(v=>{
            const x=hit(r.kind,v),next={id:x.id,noteId:x.noteId};
            if(!follows(r.kind,last,next))fail('检索结果重复或顺序异常');
            last=next;return x;
        });
        const next=cursor(r.kind,raw.next);
        if(next&&(items.length!==r.limit||!last||next.id!==last.id||next.noteId!==last.noteId))fail('游标不匹配');
        return {kind:r.kind,items,next};
    }
    function href(k,raw){
        const x=hit(kind(k),raw);
        if(k==='note')return '#watch/'+x.id+'?workspaceNote='+encodeURIComponent(x.noteId);
        if(k==='anime')return '#animeDetail/'+x.id;
        return '#music?collection='+x.id;
    }
    return Object.freeze({KINDS,id,kind,noteId,input,cursor,hit,page,href});
});
