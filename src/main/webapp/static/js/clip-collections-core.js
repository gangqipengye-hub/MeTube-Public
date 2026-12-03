/* Persistent clip collection transport and pure draft operations. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root&&root.document)root.meTubeClipCollectionsCore=api;})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const MAX_ITEMS=100,MAX_COLLECTIONS=50,MAX_TIME=604800000,MIN_SPAN=500;
    const fail=message=>{throw Error(message);},record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
    function int(v,a,b,label){if(!Number.isSafeInteger(v)||v<a||v>b)fail(label+'无效');return v;}
    const id=v=>int(v,1,Number.MAX_SAFE_INTEGER,'编号');
    const revision=v=>int(v,1,Number.MAX_SAFE_INTEGER-1,'版本');
    const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(v)?v:fail('片段编号无效');
    function text(raw,max,required=false,multiline=false){
        if(typeof raw!=='string')fail('文本无效');const clean=raw.replace(/\r\n?/g,'\n').trim();
        if(clean.length>max||(required&&!clean)||(multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/:/[\x00-\x1f\x7f-\x9f]/).test(clean))fail('文本无效');return clean;
    }
    function clip(value){
        if(!record(value))fail('片段无效');const start=int(value.start,0,MAX_TIME,'起点'),end=int(value.end,0,MAX_TIME,'终点');
        if(end-start<MIN_SPAN)fail('区间至少0.5秒');return {id:key(value.id),videoId:id(value.videoId),title:text(value.title,100,true),start,end,repeats:int(value.repeats,1,20,'重复次数')};
    }
    function display(value){return {...clip(value),videoTitle:text(value.videoTitle,300,true)};}
    function unique(items,convert){
        if(!Array.isArray(items)||items.length>MAX_ITEMS)fail('最多100个片段');const seen=new Set();
        return items.map(v=>{const clean=convert(v);if(seen.has(clean.id))fail('片段编号重复');seen.add(clean.id);return clean;});
    }
    function input(name,description,items){return {name:text(name,80,true),description:text(description,500,false,true),items:unique(items,clip)};}
    function summary(raw){
        if(!record(raw))fail('合集摘要无效');return {id:id(raw.id),revision:revision(raw.revision),name:text(raw.name,80,true),description:text(raw.description,500,false,true),count:int(raw.count,0,MAX_ITEMS,'片段数量')};
    }
    function summaries(raw){
        if(!Array.isArray(raw)||raw.length>MAX_COLLECTIONS)fail('合集列表无效');const seen=new Set();return raw.map(v=>{const x=summary(v);if(seen.has(x.id))fail('合集编号重复');seen.add(x.id);return x;});
    }
    function detail(raw,expected=null){
        if(!record(raw))fail('合集详情无效');const actual=id(raw.id);if(expected!==null&&actual!==id(expected))fail('合集身份不匹配');
        return {id:actual,revision:revision(raw.revision),name:text(raw.name,80,true),description:text(raw.description,500,false,true),items:unique(raw.items,display)};
    }
    function editPayload(base,name,description,items){const d=detail(base);return {revision:d.revision,previousIds:d.items.map(v=>v.id),...input(name,description,items)};}
    function deletePayload(base){const d=detail(base);return {revision:d.revision,previousIds:d.items.map(v=>v.id)};}
    function put(items,value){const current=unique(items,display),clean=display(value),i=current.findIndex(v=>v.id===clean.id);if(i<0)current.push(clean);else current[i]=clean;return unique(current,display);}
    function remove(items,value){const current=unique(items,display),k=key(value);if(!current.some(x=>x.id===k))fail('片段不存在');return current.filter(x=>x.id!==k);}
    function move(items,value,direction){
        const current=unique(items,display),k=key(value);if(![-1,1].includes(direction))fail('方向无效');const i=current.findIndex(x=>x.id===k);if(i<0)fail('片段不存在');
        const j=i+direction;if(j>=0&&j<current.length)[current[i],current[j]]=[current[j],current[i]];return current;
    }
    function identity(value){return JSON.stringify([value.videoId,value.title,value.start,value.end,value.repeats]);}
    function copySegments(items,video,segments,makeKey){
        const current=unique(items,display),videoId=id(video.id),videoTitle=text(video.title,300,true),seen=new Set(current.map(identity));let added=0,skipped=0;
        if(!Array.isArray(segments)||segments.length>MAX_ITEMS)fail('片段列表无效');
        for(const source of segments){
            const candidate=display({...source,id:key(makeKey()),videoId,videoTitle});const signature=identity(candidate);
            if(seen.has(signature)){skipped++;continue;}seen.add(signature);current.push(candidate);added++;
        }
        return {items:unique(current,display),added,skipped};
    }
    function videoPage(raw,expectedPage){
        if(!record(raw)||!Array.isArray(raw.items)||raw.items.length>20||raw.page!==expectedPage||raw.size!==20||!Number.isSafeInteger(raw.total)||raw.total<0)fail('曲库响应异常');
        const seen=new Set();const items=raw.items.map(v=>{const x={id:id(v.id),title:text(v.title,300,true)};if(seen.has(x.id))fail('视频重复');seen.add(x.id);return x;});
        return {items,page:expectedPage,total:raw.total};
    }
    function href(collection,item){const c=id(collection),v=clip(item);return '#watch/'+v.videoId+'?clipCollection='+c+'&clipItem='+encodeURIComponent(v.id);}
    function trainingItems(collection,firstId,videoId,contiguous=false){
        const d=detail(collection),k=key(firstId),v=id(videoId),i=d.items.findIndex(x=>x.id===k);
        if(i<0||d.items[i].videoId!==v)fail('当前视频与片段不匹配');
        const items=[];for(let j=i;j<d.items.length;j++){const row=d.items[j];if(row.videoId!==v)break;items.push({id:row.id,title:row.title,start:row.start,end:row.end,repeats:row.repeats});if(!contiguous)break;}
        return items;
    }
    return Object.freeze({MAX_ITEMS,MAX_COLLECTIONS,id,key,clip,display,input,summary,summaries,detail,editPayload,deletePayload,put,remove,move,copySegments,videoPage,href,trainingItems});
});
