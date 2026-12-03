/* Account-scoped organizer; rendered with textContent and native form controls. */
(function(root,factory){
    'use strict';
    const api=factory(root);
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeAnimeWatchPlan=api;
})(typeof window==='undefined'?null:window,function(win){
    'use strict';
    let active=null;
    function unmount(){active?.dispose();active=null;}
    function mount({root,route,seriesId,request,current=()=>true}){
        unmount();
        const C=win?.meTubeAnimePlanCore, host=root?.querySelector('.anime-page');
        if(!C||!host||!['anime','animeDetail'].includes(route)||typeof request!=='function'||!current())return ()=>{};
        const doc=root.ownerDocument, path='/anime-watch-plans';
        let disposed=false,opened=false,pending=false,generation=0,controller=null,library=null,original=null,working=null;
        let selected=new Set(),listPage=1,epPage=1,road='',epQuery='',completion='any';
        const filter={query:'',status:'all',due:'all',sort:'recent',day:C.today()};
        const node=(tag,value,cls)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;};
        const button=(value,fn,cls='button compact')=>{const n=node('button',value,cls);n.type='button';n.addEventListener('click',fn);return n;};
        const field=(name,control)=>{const label=node('label',undefined,'awp-field');control.setAttribute('aria-label',name);label.append(node('span',name),control);return label;};
        const option=(value,label)=>{const o=node('option',label);o.value=value;return o;};
        function select(values,value){const el=node('select');for(const [key,label] of values)el.append(option(key,label));el.value=value;return el;}
        const statusOptions=Object.entries(C.statuses);
        const panel=node('section',undefined,'anime-panel metube-anime-plan');panel.setAttribute('aria-label','个人追番计划');
        const heading=node('div',undefined,'awp-heading'),title=node('div');title.append(node('h2','个人追番计划'),node('p','计划日期、优先级、评分和逐线路观看记录，不修改原播放进度。','muted'));
        const toggle=button('展开追番计划',()=>{if(opened){if(dirty()){message('有未保存修改，请先保存或取消编辑。');return;}close();}else open();});toggle.setAttribute('aria-expanded','false');
        heading.append(title,toggle);panel.append(heading);
        const body=node('div',undefined,'awp-body');body.hidden=true;
        const statusLine=node('p','等待操作。','awp-status');statusLine.setAttribute('role','status');statusLine.setAttribute('aria-live','polite');
        const content=node('div');body.append(statusLine,content);panel.append(body);
        if(route==='animeDetail'){
            const hero=host.querySelector('.anime-detail-hero');if(hero)hero.after(panel);else host.append(panel);
        }else host.prepend(panel);
        const live=()=>!disposed&&panel.isConnected&&current();
        const dirty=()=>original&&working&&C.changed(original,working);
        function message(value){if(live())statusLine.textContent=value;}
        function cancel(){generation++;controller?.abort();controller=null;pending=false;}
        function close(){cancel();opened=false;body.hidden=true;toggle.textContent='展开追番计划';toggle.setAttribute('aria-expanded','false');original=working=library=null;selected.clear();content.replaceChildren();}
        function open(){if(!live())return;opened=true;body.hidden=false;toggle.textContent='收起追番计划';toggle.setAttribute('aria-expanded','true');if(route==='animeDetail')void loadDetail(Number(seriesId));else void loadLibrary();}
        function busy(value){pending=value;toggle.disabled=value;body.setAttribute('aria-busy',String(value));for(const el of content.querySelectorAll('fieldset'))el.disabled=value;}
        async function perform(url,options,onResult,onError){
            if(!live()||!opened||pending)return false;
            const token=++generation,ctrl=new AbortController();controller=ctrl;busy(true);
            const guard=()=>live()&&opened&&token===generation&&!ctrl.signal.aborted;
            try{const data=await request(url,{...options,signal:ctrl.signal},guard);if(!guard())return false;onResult(data);return true;}
            catch(error){if(guard())onError(error);return false;}
            finally{if(guard()){controller=null;busy(false);}}
        }
        function failure(){message('操作未确认。请确认数据库迁移或重新读取；不会自动重试写入。');}
        function loadLibrary(){
            if(dirty()){message('有未保存修改，请先保存或取消编辑。');return;}
            message('正在读取个人计划…');
            return perform(path,{method:'GET'},data=>{library=C.library(data);original=working=null;selected.clear();listPage=1;renderList();message(library.truncated?'仅展示最近 1000 部已保存番剧。':'追番计划已读取。');},()=>{failure();if(!library)retry(loadLibrary);});
        }
        function retry(fn){content.replaceChildren(button('重新读取',()=>void fn()));}
        function loadDetail(key){
            if(dirty()){message('请先处理当前修改。');return;}
            try{key=C.id(key);}catch{message('番剧编号无效。');return;}
            message('正在读取剧集与计划…');
            return perform(path+'/'+key,{method:'GET'},data=>{
                const value=C.detail(data);if(value.id!==key)throw Error('identity');
                original=value;working=C.draft(value);epPage=1;epQuery='';completion='any';road=C.roadGroups(value.episodes,working.markedIds)[0]?.road||'';
                renderEditor();message('计划已读取，可独立标记任意线路的剧集。');
            },()=>{failure();if(!original&&!library)retry(()=>loadDetail(key));});
        }
        function fieldset(){const f=node('fieldset',undefined,'awp-fields');f.disabled=pending;return f;}
        function pagination(result,update){
            const row=node('div',undefined,'awp-pagination');
            const prev=button('上一页',()=>update(result.page-1)),next=button('下一页',()=>update(result.page+1));
            prev.disabled=result.page<=1;next.disabled=result.page>=result.pages;
            row.append(prev,node('span',`第 ${result.page} / ${result.pages} 页 · ${result.total} 项`),next);return row;
        }
        function renderList(){
            if(!library||!live())return;
            content.replaceChildren();const controls=fieldset();
            const top=node('div',undefined,'awp-actions');top.append(button('刷新计划',()=>void loadLibrary()));controls.append(top);
            const summary=node('div',undefined,'awp-stats'),stats=C.stats(library.items,filter.day);
            for(const [label,value] of [['计划观看',stats.counts.planned],['正在追番',stats.counts.watching],['已完成',stats.counts.finished],['今日计划',stats.dueToday],['已过计划日',stats.overdue],['未来计划',stats.scheduled]]){
                const card=node('div');card.append(node('strong',String(value)),node('span',label));summary.append(card);
            }
            controls.append(summary);
            const filters=node('div',undefined,'awp-grid');
            const q=node('input');q.type='search';q.maxLength=120;q.value=filter.query;q.placeholder='标题、片源、个人备注';
            const state=select([['all','全部状态'],...statusOptions],filter.status),due=select([['all','所有日期'],['today','今天'],['overdue','已过计划日'],['future','未来'],['none','没有计划日']],filter.due);
            const order=select([['recent','最近打开'],['title','标题'],['rating','评分'],['priority','优先级'],['date','计划日']],filter.sort);
            filters.append(field('搜索',q),field('观看状态',state),field('计划日期',due),field('排序',order));controls.append(filters);
            const list=node('div',undefined,'awp-list');const bottom=node('div');
            const batchBox=node('div',undefined,'awp-actions'),count=node('span',''),target=select(statusOptions,'planned');target.setAttribute('aria-label','批量设置状态');
            const apply=button('应用选中状态',()=>void applyBatch(target.value),'button primary compact');
            batchBox.append(count,target,apply,button('清空选择',()=>{selected.clear();rows();}));controls.append(batchBox,list,bottom);content.append(controls);
            function rows(){
                filter.query=q.value;filter.status=state.value;filter.due=due.value;filter.sort=order.value;
                let filtered;try{filtered=C.filterRows(library.items,filter);}catch{message('筛选条件无效。');return;}
                const result=C.page(filtered,listPage);listPage=result.page;list.replaceChildren();
                if(!result.items.length)list.append(node('p','没有匹配的已保存番剧。请先使用现有番剧功能打开授权来源。','muted'));
                else{
                    const selectPage=button('选择本页',()=>{const next=new Set(selected);for(const item of result.items)next.add(item.id);if(next.size>C.MAX_BATCH){message('每次最多选 50 部。');return;}selected=next;rows();});
                    list.append(selectPage);
                }
                for(const item of result.items){
                    const row=node('article',undefined,'awp-series'),choose=node('input');choose.type='checkbox';choose.checked=selected.has(item.id);choose.setAttribute('aria-label','选择 '+item.title);
                    choose.addEventListener('change',()=>{if(choose.checked&&selected.size>=C.MAX_BATCH){choose.checked=false;message('每次最多选 50 部。');return;}if(choose.checked)selected.add(item.id);else selected.delete(item.id);syncCount();});
                    const copy=node('div',undefined,'awp-copy'),link=node('a',item.title);link.href='#animeDetail/'+item.id;copy.append(link,node('span',`${item.ruleName} · ${C.statuses[item.plan.status]} · ${item.plan.rating?item.plan.rating+' / 5 分':'未评分'}`,'muted'));
                    const meta=node('div',undefined,'awp-meta');meta.append(node('span',item.plan.targetDate||'无计划日'),node('span',`手动标记 ${item.manualCount} / ${item.episodeCount} 条线路记录`));
                    if(item.plan.priority)meta.append(node('span','优先级 '+item.plan.priority));
                    row.append(choose,copy,meta,button('编辑',()=>void loadDetail(item.id)));list.append(row);
                }
                bottom.replaceChildren(pagination(result,n=>{listPage=n;rows();}));syncCount();
            }
            function syncCount(){count.textContent=`已选 ${selected.size} 部（可跨页）`;apply.disabled=!selected.size;}
            for(const control of [q,state,due,order])control.addEventListener(control===q?'input':'change',()=>{listPage=1;rows();});rows();
        }
        async function applyBatch(target){
            if(!library||pending)return;
            let payload;try{payload=C.batch(library.items,selected,target);}catch{message('请选择有效的 1–50 部番剧。');return;}
            if(!win.confirm(`将选中的 ${payload.items.length} 部番剧设置为「${C.statuses[target]}」？其他资料及播放进度不变。`))return;
            message('正在保存批量计划…');
            const success=await perform(path+'/batch',{method:'POST',body:JSON.stringify(payload)},data=>{
                if(data?.updated!==payload.items.length)throw Error('batch');
                const ids=new Set(payload.items.map(item=>item.id));library.items=library.items.map(item=>ids.has(item.id)?{...item,plan:{...item.plan,status:target,revision:item.plan.revision+1}}:item);
                selected.clear();renderList();message(`已保存 ${data.updated} 部番剧的观看状态。`);
            },failure);
            if(!success&&live())message('批量结果未确认，可能存在版本冲突。请刷新后再处理，不会自动重试。');
        }
        function renderEditor(){
            if(!original||!working||!live())return;
            content.replaceChildren();const controls=fieldset(),header=node('div',undefined,'awp-actions');
            header.append(node('h3',original.title));
            if(route==='anime')header.append(button('返回计划列表',()=>{if(dirty()){message('有未保存修改，请先保存或取消编辑。');return;}original=working=null;renderList();}));
            const refresh=button('重新读取',()=>{if(dirty()){message('有未保存修改，请先取消或保存。');return;}void loadDetail(original.id);});header.append(refresh);controls.append(header);
            const grid=node('div',undefined,'awp-grid');
            const state=select(statusOptions,working.plan.status),rating=select(Array.from({length:6},(_,i)=>[String(i),i?`${i} / 5`:'未评分']),String(working.plan.rating));
            const priority=select([['0','普通'],['1','低'],['2','中'],['3','高']],String(working.plan.priority));
            const date=node('input');date.type='date';date.min='1900-01-01';date.max='9999-12-31';date.value=working.plan.targetDate||'';
            const note=node('textarea');note.rows=4;note.maxLength=2000;note.value=working.plan.note;
            grid.append(field('观看状态',state),field('个人评分',rating),field('优先级',priority),field('计划观看日',date));
            controls.append(grid,field('个人追番备注',note));
            const actions=node('div',undefined,'awp-actions'),save=button('保存计划与标记',()=>void saveEdit(),'button primary compact'),reset=button('取消未保存修改',()=>{working=C.draft(original);renderEditor();message('已恢复到最近读取的版本。');});
            actions.append(save,reset);controls.append(actions);
            function editFields(){working.plan={...working.plan,status:state.value,rating:Number(rating.value),priority:Number(priority.value),targetDate:date.value||null,note:note.value};syncDirty();}
            function syncDirty(){save.disabled=!dirty();reset.disabled=!dirty();}
            for(const el of [state,rating,priority,date,note])el.addEventListener(el===note?'input':'change',editFields);
            const progress=node('div',undefined,'awp-road-summary');controls.append(node('h3','逐线路观看标记'),node('p','自动看完按原播放进度达到 90% 判断；手动标记是独立记录。不同线路可能对应同一集，不能直接相加作为实际集数。','muted'),progress);
            const groups=C.roadGroups(original.episodes,working.markedIds),roads=select(groups.map(g=>[g.road,g.road]),road);
            if(!groups.some(g=>g.road===road)){road=groups[0]?.road||'';roads.value=road;}
            const search=node('input');search.type='search';search.maxLength=120;search.value=epQuery;
            const mode=select([['any','全部剧集'],['done','已看完'],['todo','尚未看完'],['manual','手动标记']],completion);
            const epFilters=node('div',undefined,'awp-grid');epFilters.append(field('线路',roads),field('搜索集数',search),field('标记筛选',mode));controls.append(epFilters);
            const epActions=node('div',undefined,'awp-actions');const markPage=button('标记当前筛选',()=>changeFiltered(true)),unmarkPage=button('取消当前筛选标记',()=>changeFiltered(false));epActions.append(markPage,unmarkPage);controls.append(epActions);
            const episodeList=node('div',undefined,'awp-list'),pages=node('div');controls.append(episodeList,pages);content.append(controls);
            let visible=[];
            function changeFiltered(on){
                if(!visible.length)return;
                if(visible.length>1&&!win.confirm(`${on?'标记':'取消标记'}当前线路筛选出的 ${visible.length} 条记录？`))return;
                working.markedIds=C.selectionFor(working.markedIds,visible,on);renderEpisodes();syncDirty();
            }
            function renderEpisodes(){
                const all=C.roadGroups(original.episodes,working.markedIds),group=all.find(g=>g.road===road),marked=new Set(working.markedIds);
                progress.replaceChildren();
                for(const g of all){const item=node('div',undefined,'awp-road-stat');const bar=node('progress');bar.max=Math.max(1,g.episodes.length);bar.value=g.done;bar.setAttribute('aria-label',g.road+' 观看完成度');item.append(node('strong',g.road),bar,node('span',`${g.done}/${g.episodes.length} · 自动 ${g.automatic} · 手动 ${g.manual}`));progress.append(item);}
                try{visible=C.filterEpisodes(group?.episodes||[],working.markedIds,{query:epQuery,completion});}catch{message('剧集筛选无效。');return;}
                const result=C.page(visible,epPage);epPage=result.page;episodeList.replaceChildren();
                if(!result.items.length)episodeList.append(node('p','当前没有匹配剧集。','muted'));
                for(const ep of result.items){
                    const row=node('article',undefined,'awp-episode'),check=node('input');check.type='checkbox';check.checked=marked.has(ep.id);check.setAttribute('aria-label','手动标记 '+(ep.name||String(ep.index)));
                    const info=node('div',undefined,'awp-copy'),link=node('a',ep.name||`第 ${ep.index} 集`);link.href=`#animePlay/${ep.id}?series=${original.id}`;
                    info.append(link,node('span',`原播放进度 ${C.percent(ep)}%${C.autoFinished(ep)?' · 自动看完':''}${marked.has(ep.id)?' · 手动标记':''}`,'muted'));
                    check.addEventListener('change',()=>{working.markedIds=C.selectionFor(working.markedIds,[ep],check.checked);renderEpisodes();syncDirty();const restored=[...episodeList.querySelectorAll('input')].find(n=>n.getAttribute('aria-label')===check.getAttribute('aria-label'));restored?.focus();});
                    row.append(check,info);episodeList.append(row);
                }
                pages.replaceChildren(pagination(result,n=>{epPage=n;renderEpisodes();}));markPage.disabled=unmarkPage.disabled=!visible.length;
            }
            for(const el of [roads,search,mode])el.addEventListener(el===search?'input':'change',()=>{road=roads.value;epQuery=search.value;completion=mode.value;epPage=1;renderEpisodes();});
            renderEpisodes();syncDirty();
        }
        function saveEdit(){
            if(!original||!working||pending)return;
            let payload;try{payload=C.edit(original,working);}catch{message('计划日期、评分或备注格式无效。');return;}
            const id=original.id;message('正在保存追番计划…');
            return perform(path+'/'+id,{method:'PUT',body:JSON.stringify(payload)},data=>{
                original=C.saveResponse(original,working,data);working=C.draft(original);
                if(library)library.items=library.items.map(item=>item.id===id?{...item,plan:original.plan,episodeCount:original.episodes.length,manualCount:original.markedIds.length}:item);
                renderEditor();message('计划与手动观看标记已保存。原播放进度不变。');
            },()=>message('保存结果未确认，可能存在版本冲突。保留当前草稿；请核对后再刷新。'));
        }
        function dispose(){if(disposed)return;disposed=true;cancel();panel.remove();original=working=library=null;selected.clear();}
        active={dispose};return dispose;
    }
    return Object.freeze({mount,unmount});
});
