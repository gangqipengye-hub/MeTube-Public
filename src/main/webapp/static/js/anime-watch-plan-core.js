/* Personal anime organization. Does not resolve, download or change any source or media. */
(function(root,factory){
    'use strict';
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeAnimePlanCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const statuses=Object.freeze({none:'未分类',planned:'计划观看',watching:'正在追番',paused:'暂时搁置',finished:'已完成',dropped:'不再追番'});
    const MAX_SERIES=1000, MAX_EPISODES=2000, MAX_BATCH=50, PAGE_SIZE=40;
    const own=(value,key)=>Object.hasOwn(value,key);
    const copy=value=>JSON.parse(JSON.stringify(value));
    function fail(code){const e=Error(code);e.code=code;throw e;}
    function object(value){if(!value||typeof value!=='object'||Array.isArray(value))fail('RESPONSE');return value;}
    function integer(value,min,max,code='NUMBER'){
        if(!Number.isSafeInteger(value)||value<min||value>max)fail(code);
        return value;
    }
    const id=value=>integer(value,1,Number.MAX_SAFE_INTEGER,'ID');
    const revision=value=>integer(value,0,Number.MAX_SAFE_INTEGER-1,'VERSION');
    function text(value,max,multiline=false,required=false){
        if(typeof value!=='string')fail('TEXT');
        const clean=value.replace(/\r\n?/g,'\n').trim();
        const bad=multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/:/[\x00-\x1f\x7f-\x9f]/;
        if(clean.length>max||(required&&!clean)||bad.test(clean))fail('TEXT');
        for(let i=0;i<clean.length;i++){
            const ch=clean.charCodeAt(i);
            if(ch>=0xd800&&ch<=0xdbff){const low=clean.charCodeAt(++i);if(!(low>=0xdc00&&low<=0xdfff))fail('TEXT');}
            else if(ch>=0xdc00&&ch<=0xdfff)fail('TEXT');
        }
        return clean;
    }
    function date(value){
        if(value===null||value==='')return null;
        if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('DATE');
        const [year,month,day]=value.split('-').map(Number);
        if(year<1900||year>9999||month<1||month>12||day<1)fail('DATE');
        const days=[31,year%4===0&&(year%100!==0||year%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
        if(day>days[month-1])fail('DATE');
        return value;
    }
    function status(value){if(typeof value!=='string'||!own(statuses,value))fail('STATUS');return value;}
    function plan(value){
        object(value);
        return {revision:revision(value.revision),status:status(value.status),rating:integer(value.rating,0,5,'RATING'),
            priority:integer(value.priority,0,3,'PRIORITY'),targetDate:date(value.targetDate),note:text(value.note,2000,true)};
    }
    function marks(value){
        if(!Array.isArray(value)||value.length>MAX_EPISODES)fail('MARKS');
        const result=value.map(id).sort((a,b)=>a-b);
        if(new Set(result).size!==result.length)fail('MARKS');
        return result;
    }
    function summary(value){
        object(value);
        const episodeCount=integer(value.episodeCount,0,2147483647,'COUNT');
        return {id:id(value.id),title:text(value.title,300,false,true),ruleName:text(value.ruleName,120),plan:plan(value.plan),
            episodeCount,manualCount:integer(value.manualCount,0,episodeCount,'COUNT')};
    }
    function library(value){
        object(value);
        if(!Array.isArray(value.items)||value.items.length>MAX_SERIES||typeof value.truncated!=='boolean')fail('LIBRARY');
        const items=value.items.map(summary);
        if(new Set(items.map(row=>row.id)).size!==items.length)fail('LIBRARY');
        return {items,truncated:value.truncated};
    }
    function seconds(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1e9)fail('SECONDS');return value;}
    function episode(value){
        object(value);
        return {id:id(value.id),name:text(value.name,500),road:text(value.road,300)||'默认线路',index:integer(value.index,-2147483648,2147483647),
            position:seconds(value.position),duration:seconds(value.duration)};
    }
    function detail(value){
        object(value);
        if(!Array.isArray(value.episodes)||value.episodes.length>MAX_EPISODES)fail('EPISODES');
        const episodes=value.episodes.map(episode), markedIds=marks(value.markedIds),ids=new Set(episodes.map(row=>row.id));
        if(ids.size!==episodes.length||markedIds.some(mark=>!ids.has(mark)))fail('EPISODES');
        return {id:id(value.id),title:text(value.title,300,false,true),plan:plan(value.plan),episodes,markedIds};
    }
    const fold=value=>String(value).normalize('NFKC').toLowerCase().trim();
    function today(now=new Date()){
        if(!(now instanceof Date)||!Number.isFinite(now.valueOf()))fail('DATE');
        return date(`${String(now.getFullYear()).padStart(4,'0')}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`);
    }
    function dateState(target,day){
        const d=date(target),t=date(day);
        if(!t)fail('DATE');
        return !d?'none':d<t?'overdue':d===t?'today':'future';
    }
    function autoFinished(ep){return ep.duration>0&&ep.position>=ep.duration*.9;}
    function percent(ep){return ep.duration>0?Math.min(100,Math.max(0,Math.floor(ep.position/ep.duration*100))):0;}
    function roadGroups(episodes,marked){
        const groups=new Map(),selected=new Set(marked);
        for(const ep of episodes){
            const key=ep.road;
            if(!groups.has(key))groups.set(key,{road:key,episodes:[],manual:0,automatic:0,done:0});
            const group=groups.get(key),manual=selected.has(ep.id),automatic=autoFinished(ep);
            group.episodes.push(ep);group.manual+=Number(manual);group.automatic+=Number(automatic);group.done+=Number(manual||automatic);
        }
        return [...groups.values()].map(group=>({...group,episodes:group.episodes.sort((a,b)=>a.index-b.index||a.id-b.id)}));
    }
    function filterEpisodes(episodes,marked,{query='',completion='any'}={}){
        const q=fold(text(query,120)), selected=new Set(marked);
        if(!['any','done','todo','manual'].includes(completion))fail('FILTER');
        return episodes.filter(ep=>{
            const manual=selected.has(ep.id),done=manual||autoFinished(ep);
            return (!q||fold(`${ep.name} ${ep.index} ${ep.road}`).includes(q))&&
                (completion==='any'||(completion==='done'&&done)||(completion==='todo'&&!done)||(completion==='manual'&&manual));
        });
    }
    function selectionFor(current,episodes,enable){
        const set=new Set(marks(current));
        for(const ep of episodes){const key=id(ep.id);if(enable)set.add(key);else set.delete(key);}
        return marks([...set]);
    }
    function draft(value){
        const actual=detail(value);
        return {plan:copy(actual.plan),markedIds:[...actual.markedIds]};
    }
    function edit(original,working){
        const previous=detail(original),next=plan(working.plan),markedIds=marks(working.markedIds);
        if(next.revision!==previous.plan.revision)fail('VERSION');
        const allowed=new Set(previous.episodes.map(ep=>ep.id));
        if(markedIds.some(key=>!allowed.has(key)))fail('MARKS');
        return {...next,previousMarkedIds:previous.markedIds,markedIds};
    }
    function changed(original,working){
        try{const next=edit(original,working);return JSON.stringify(next)!==JSON.stringify(edit(original,draft(original)));}
        catch{return true;}
    }
    function stats(rows,day){
        const counts=Object.fromEntries(Object.keys(statuses).map(key=>[key,0]));
        let overdue=0,dueToday=0,scheduled=0,rated=0,ratingSum=0;
        for(const row of rows){
            counts[row.plan.status]++;
            if(row.plan.rating){rated++;ratingSum+=row.plan.rating;}
            if(!['finished','dropped'].includes(row.plan.status)){
                const state=dateState(row.plan.targetDate,day);
                overdue+=Number(state==='overdue');dueToday+=Number(state==='today');scheduled+=Number(state==='future');
            }
        }
        return {counts,overdue,dueToday,scheduled,rated,averageRating:rated?ratingSum/rated:0};
    }
    function filterRows(rows,{query='',status:state='all',due='all',sort='recent',day=today()}={}){
        const q=fold(text(query,120));
        if(state!=='all')status(state);
        if(!['all','overdue','today','future','none'].includes(due)||!['recent','title','rating','priority','date'].includes(sort))fail('FILTER');
        const result=rows.filter(row=>{
            if(state!=='all'&&row.plan.status!==state)return false;
            if(due!=='all'&&(dateState(row.plan.targetDate,day)!==due||(['finished','dropped'].includes(row.plan.status)&&due!=='none')))return false;
            return !q||fold(`${row.title} ${row.ruleName} ${row.plan.note}`).includes(q);
        });
        if(sort==='title')result.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN')||a.id-b.id);
        else if(sort==='rating')result.sort((a,b)=>b.plan.rating-a.plan.rating||a.title.localeCompare(b.title,'zh-CN')||a.id-b.id);
        else if(sort==='priority')result.sort((a,b)=>b.plan.priority-a.plan.priority||a.title.localeCompare(b.title,'zh-CN')||a.id-b.id);
        else if(sort==='date')result.sort((a,b)=>(a.plan.targetDate||'9999-99-99').localeCompare(b.plan.targetDate||'9999-99-99')||a.id-b.id);
        return result;
    }
    function page(rows,number,size=PAGE_SIZE){
        integer(size,1,100,'PAGE');integer(number,1,Number.MAX_SAFE_INTEGER,'PAGE');
        const pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(number,pages);
        return {items:rows.slice((current-1)*size,current*size),pages,page:current,total:rows.length};
    }
    function batch(rows,selected,target){
        const keys=marks([...selected]);
        if(!keys.length||keys.length>MAX_BATCH)fail('SELECTION');
        const map=new Map(rows.map(row=>[row.id,row]));
        return {items:keys.map(key=>{const row=map.get(key);if(!row)fail('SELECTION');return {id:key,revision:row.plan.revision};}),status:status(target)};
    }
    function saveResponse(original,working,response){
        const actual=plan(response),expected=edit(original,working);
        if(actual.revision!==expected.revision+1)fail('RESPONSE');
        for(const key of ['status','rating','priority','targetDate','note'])if(actual[key]!==expected[key])fail('RESPONSE');
        return detail({...original,plan:actual,markedIds:expected.markedIds});
    }
    return Object.freeze({statuses,MAX_SERIES,MAX_EPISODES,MAX_BATCH,PAGE_SIZE,id,revision,text,date,status,plan,marks,summary,library,episode,detail,
        today,dateState,autoFinished,percent,roadGroups,filterEpisodes,selectionFor,draft,edit,changed,stats,filterRows,page,batch,saveResponse});
});
