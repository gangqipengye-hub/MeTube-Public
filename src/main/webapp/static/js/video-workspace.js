/* Private server workspace; mount is scoped to the host's route/session token. */
(function(win){
    'use strict';
    const C=win.meTubeVideoWorkspaceCore;
    if(!C)return;
    const doc=win.document;
    let disposeActive=null;
    function node(tag,text,cls){
        const e=doc.createElement(tag);
        if(text!==undefined)e.textContent=text;
        if(cls)e.className=cls;
        return e;
    }
    function button(label,fn,cls='button compact'){
        const e=node('button',label,cls);e.type='button';e.addEventListener('click',fn);return e;
    }
    function input(type,value,max){
        const e=node('input');e.type=type;e.value=value??'';
        if(max!==undefined)e.maxLength=max;
        return e;
    }
    function select(values,selected){
        const e=node('select');
        for(const [v,label] of values){const option=node('option',label);option.value=v;e.append(option);}
        e.value=selected;return e;
    }
    function field(label,control){const e=node('label',undefined,'vw-field');control.setAttribute('aria-label',label);e.append(node('span',label),control);return e;}
    function statusSelect(value,all=false){return select([...(all?[['any','全部状态']]:[]),...C.STATES.map(v=>[v,C.LABELS[v]])],value);}
    function ratingSelect(value){return select(Array.from({length:6},(_,i)=>[String(i),i?`${i} 星`:'未评分']),String(value));}
    const json=(method,body,signal)=>({method,body:JSON.stringify(body),signal});
    function mount({root,route,videoId,userId,request,current,focusNoteId=null}){
        unmount();
        if(!root||!['watch','library'].includes(route)||typeof request!=='function'||typeof current!=='function')return;
        let owner;
        try{owner=C.id(Number(userId));if(route==='watch')C.id(Number(videoId));}catch{return;}
        const host=route==='watch'?root.querySelector('.watch-main'):root.querySelector('.library-page');
        if(!host)return;
        const box=node('details',undefined,'panel vw-panel');box.dataset.videoWorkspace='';
        const summary=node('summary',route==='watch'?'数据库视频工作台 · 私人笔记':'私人工作台 · 全库检索');
        const body=node('div',undefined,'vw-body'),notice=node('p','展开后读取私人数据。','vw-status');
        notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
        body.append(notice);box.append(summary,body);
        const placement=route==='watch'?host.querySelector('.watch-info'):host.querySelector('.library-toolbar');
        if(placement)placement.before(box);else host.prepend(box);
        let disposed=false,loaded=false,epoch=0,controller=null,pending=false,objectUrls=new Set();
        const live=()=>!disposed&&current()&&box.isConnected;
        const report=(message,error=false)=>{if(live()){notice.textContent=message;notice.classList.toggle('vw-error',error);}};
        function cancel(){epoch++;controller?.abort();controller=null;pending=false;}
        async function run(work){
            if(!live()||pending)return;
            const token=++epoch,ctrl=new AbortController();controller=ctrl;pending=true;body.setAttribute('aria-busy','true');
            const still=()=>live()&&token===epoch&&!ctrl.signal.aborted;
            try{await work(ctrl.signal,still);}
            catch(error){if(still())report(error.message||'暂时不可用，请重试',true);}
            finally{if(controller===ctrl){controller=null;pending=false;body.removeAttribute('aria-busy');syncButtons?.();}}
        }
        let syncButtons=null;
        function setContent(...nodes){body.replaceChildren(notice,...nodes);}
        function fileDownload(filename,content){
            const url=win.URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));objectUrls.add(url);
            const a=node('a');a.href=url;a.download=filename;doc.body.append(a);a.click();a.remove();
            // Keep until disposal, or release after a safe delay; no user content is sent over the network.
            win.setTimeout(()=>{if(objectUrls.delete(url))win.URL.revokeObjectURL(url);},2000);
        }
        function listView(){
            const query=input('search','',120),tag=input('text','',32),state=statusSelect('any',true),min=ratingSelect(0),notes=input('checkbox');
            const form=node('form',undefined,'vw-filter');
            const search=button('检索',()=>{},'button primary compact');search.type='submit';
            const reset=button('重置',()=>{form.reset();state.value='any';min.value='0';searchPage(0);});
            form.append(field('标题或笔记内容',query),field('精确标签',tag),field('观看状态',state),field('最低评分',min),field('只看有笔记的视频',notes),search,reset);
            const result=node('div',undefined,'vw-results'),navigation=node('div',undefined,'vw-actions');
            const previous=button('上一页',()=>{if(history.length>1)searchPage(history.at(-2),'back');});
            const next=button('下一页',()=>{if(page?.nextBefore)searchPage(page.nextBefore,'next');});
            const batchState=statusSelect('finished'),batchButton=button('批量更新所选',saveBatch);
            const selectedText=node('span','已选0项');
            navigation.append(previous,next,field('批量状态',batchState),batchButton,selectedText);
            const hint=node('p','仅列出保存过且非空的私人工作台。其他视频请从原视频库进入播放页创建。','vw-muted');
            setContent(hint,form,navigation,result);
            let page=null,history=[0],activeFilter=null,selected=new Map();
            const filter=()=>C.filters({query:query.value,tag:tag.value,status:state.value,minRating:Number(min.value),notesOnly:notes.checked});
            syncButtons=()=>{
                for(const e of [search,reset,batchState])e.disabled=pending;
                previous.disabled=pending||history.length<2;next.disabled=pending||!page?.nextBefore;
                batchButton.disabled=pending||!selected.size;
                selectedText.textContent=`已选${selected.size}项（每次最多25项）`;
                result.querySelectorAll('input').forEach(e=>e.disabled=pending);
            };
            function renderRows(){
                result.replaceChildren();
                if(!page?.items.length)result.append(node('p','没有匹配的工作台。','vw-muted'));
                for(const row of page?.items||[]){
                    const card=node('article',undefined,'vw-row');
                    const checkbox=input('checkbox');checkbox.checked=selected.has(row.videoId);
                    checkbox.setAttribute('aria-label','选择 '+row.title);
                    checkbox.addEventListener('change',()=>{
                        if(checkbox.checked){if(selected.size>=C.LIMITS.batch){checkbox.checked=false;report('每次最多选择25项',true);return;}selected.set(row.videoId,row);}
                        else selected.delete(row.videoId);syncButtons();
                    });
                    const a=node('a',row.title);a.href='#watch/'+row.videoId;
                    const info=node('div',undefined,'vw-row-copy');
                    info.append(a,node('small',`${C.LABELS[row.status]} · ${row.rating} 星 · ${row.noteCount} 条笔记`));
                    if(row.summary)info.append(node('p',row.summary.slice(0,220)));
                    card.append(checkbox,info);result.append(card);
                }
                syncButtons();
            }
            function searchPage(before,mode='reset'){
                void run(async(signal,still)=>{
                    syncButtons();
                    const f=mode==='reset'?filter():activeFilter;
                    const data=C.page(await request('/video-workspace/search',json('POST',C.searchBody(f,before),signal),still),before);
                    if(!still())return;
                    if(mode==='reset'){activeFilter=f;history=[0];}
                    else if(mode==='next')history.push(before);
                    else if(mode==='back')history.pop();
                    page=data;selected=new Map();renderRows();report(`本页${data.items.length}项 · ${data.nextBefore?'还有更多结果':'已到末页'}`);
                });
            }
            function saveBatch(){
                if(!selected.size||!win.confirm('更新所选视频的私人观看状态？不会更改媒体文件或原播放进度。'))return;
                const submitted=C.batch([...selected.values()],batchState.value);
                void run(async(signal,still)=>{
                    syncButtons();
                    let n=null;
                    try{
                        const data=await request('/video-workspace/batch-status',json('POST',submitted,signal),still);
                        if(!still())return;
                        n=C.checkBatch(data,submitted);
                        // On success refresh the same query, not potentially changed filter inputs.
                        const before=history.at(-1),updated=C.page(await request('/video-workspace/search',json('POST',C.searchBody(activeFilter,before),signal),still),before);
                        if(!still())return;
                        page=updated;selected=new Map();renderRows();report(`已更新${n}项`);
                    }catch(error){
                        if(still()){page=null;selected=new Map();renderRows();report(n===null?'批量更新结果未确认，请重新检索核对。':`已确认更新${n}项，但刷新失败，请重新检索。`,true);}
                    }
                });
            }
            form.addEventListener('submit',e=>{e.preventDefault();searchPage(0);});
            syncButtons();searchPage(0);
        }
        function editorView(){
            const video=Number(videoId),player=host.querySelector('#player');
            const targetNote=typeof focusNoteId==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(focusNoteId)?focusNoteId:null;
            let saved=null,working=null,editing=null,uncertain=false;
            const form=node('div',undefined,'vw-edit'),actions=node('div',undefined,'vw-actions'),notesArea=node('div',undefined,'vw-notes');
            const state=statusSelect('none'),stars=ratingSelect(0),tagInput=input('text','',500),memo=node('textarea');memo.maxLength=2000;memo.rows=3;
            const save=button('保存到数据库',persist,'button primary compact'),reload=button('重新读取',load),local=button('导入本机旧笔记与目录',importLocal),download=button('导出纯文本',exportText);
            form.append(field('观看状态',state),field('评分',stars),field('标签（逗号分隔）',tagInput),field('个人总结',memo));
            actions.append(save,reload,local,download);
            const filter=input('search','',120);filter.placeholder='搜索本视频笔记';filter.setAttribute('aria-label','搜索本视频笔记');
            const add=button('新增时间戳笔记',()=>openNote(null));
            const noteToolbar=node('div',undefined,'vw-actions');noteToolbar.append(filter,add);
            const editBox=node('div',undefined,'vw-note-editor');editBox.hidden=true;
            setContent(node('p','数据库工作台与本机旧笔记相互独立；导入仅填补缺失内容，保存后才写入服务器。','vw-muted'),form,actions,noteToolbar,editBox,notesArea);
            const split=value=>value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
            function draftFromFields(){
                if(!working)throw Error('请先读取工作台');
                return C.draft({...working,status:state.value,rating:Number(stars.value),tags:split(tagInput.value),summary:memo.value});
            }
            function dirty(){
                if(!working||!saved)return false;
                try{return JSON.stringify(draftFromFields())!==JSON.stringify(C.draft(saved))||!!editing;}catch{return true;}
            }
            function syncFields(){
                state.value=working.status;stars.value=String(working.rating);tagInput.value=working.tags.join('，');memo.value=working.summary;
            }
            syncButtons=()=>{
                for(const e of [state,stars,tagInput,memo,add,filter])e.disabled=pending||!working;
                save.disabled=pending||!working||!!editing||uncertain||!dirty();
                reload.disabled=pending;local.disabled=pending||!working||!!editing;
                download.disabled=pending||!working||!!editing;
                for(const e of notesArea.querySelectorAll('button'))e.disabled=pending||!!editing;
                for(const e of editBox.querySelectorAll('button,input,textarea,select'))e.disabled=pending;
            };
            function renderNotes(){
                notesArea.replaceChildren();
                if(!working)return;
                let rows;
                try{rows=C.filteredNotes(working,filter.value);}catch(error){report(error.message,true);return;}
                if(!rows.length)notesArea.append(node('p','没有匹配的时间戳笔记。','vw-muted'));
                for(const n of rows){
                    const row=node('article',undefined,'vw-row');row.dataset.noteColor=n.color;if(n.id===targetNote){row.dataset.workspaceTarget="true";row.setAttribute("aria-label","搜索定位的笔记");}
                    const copy=node('div',undefined,'vw-row-copy');
                    copy.append(node('strong',n.title),node('small',C.formatTime(n.start)+(n.end===null?'':' — '+C.formatTime(n.end))));
                    if(n.tags.length)copy.append(node('small',n.tags.join(' · ')));
                    if(n.text)copy.append(node('p',n.text));
                    const controls=node('div',undefined,'vw-actions');
                    controls.append(button('定位',()=>{try{if(!player)throw Error('播放器不可用');player.currentTime=C.seek(n.start,player.duration);}catch(error){report(error.message,true);}}),
                        button('编辑',()=>openNote(n)),button('删除',()=>{
                            if(!win.confirm('从编辑中的副本删除这条笔记？保存后生效。'))return;
                            try{working=C.noteOperation(draftFromFields(),{type:'delete',id:n.id});renderNotes();syncButtons();report('已从副本删除，尚未保存');}catch(error){report(error.message,true);}
                        }));
                    row.append(copy,controls);notesArea.append(row);
                }
                syncButtons();
            }
            function closeNote(){editing=null;editBox.hidden=true;editBox.replaceChildren();syncButtons();}
            function openNote(n){
                if(!working||pending||editing)return;
                try{working=draftFromFields();}catch(error){report(error.message,true);return;}
                let ms=0;
                if(Number.isFinite(player?.currentTime))ms=Math.max(0,Math.min(C.LIMITS.ms,Math.round(player.currentTime*1000)));
                const key=n?.id||('note_'+(win.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2)));
                editing=key;editBox.hidden=false;
                const title=input('text',n?.title||'',100),start=input('text',C.formatTime(n?.start??ms),24),end=input('text',n?.end==null?'':C.formatTime(n.end),24);
                const tags=input('text',(n?.tags||[]).join('，'),300),content=node('textarea');content.rows=4;content.maxLength=1000;content.value=n?.text||'';
                const color=select(C.COLORS.map((x,i)=>[x,['默认','琥珀','青色','紫色'][i]]),n?.color||'neutral');
                const editor=node('div',undefined,'vw-edit');editor.append(field('笔记标题',title),field('起始时间 HH:MM:SS.mmm',start),field('结束时间（可空）',end),field('笔记标签',tags),field('笔记正文',content),field('标记颜色',color));
                function useTime(target){try{if(!Number.isFinite(player?.currentTime))throw Error('播放器未就绪');target.value=C.formatTime(Math.round(player.currentTime*1000));}catch(error){report(error.message,true);}}
                const controls=node('div',undefined,'vw-actions');
                controls.append(button('取当前时间为起点',()=>useTime(start)),button('取当前时间为终点',()=>useTime(end)),button('确认笔记修改',()=>{
                    try{const note=C.note({id:key,start:C.parseTime(start.value),end:end.value.trim()?C.parseTime(end.value):null,title:title.value,text:content.value,tags:split(tags.value),color:color.value});
                        working=C.noteOperation(draftFromFields(),{type:'put',note});closeNote();renderNotes();report('笔记已加入编辑副本，尚未保存');}
                    catch(error){report(error.message,true);}
                },'button primary compact'),button('取消笔记编辑',closeNote));
                editBox.replaceChildren(node('h3',n?'编辑笔记':'新增笔记'),editor,controls);syncButtons();title.focus();
            }
            function accept(data){
                saved=C.item(data,video);working=C.draft(saved);uncertain=false;closeNote();syncFields();renderNotes();syncButtons();
            }
            function load(){
                if(dirty()&&!win.confirm('丢弃尚未保存的修改并重新读取？'))return;
                void run(async(signal,still)=>{syncButtons();const data=await request('/video-workspace/'+video,{signal},still);if(still()){accept(data);report('数据库版本 '+saved.revision+' · '+saved.notes.length+' 条笔记'+(targetNote?(saved.notes.some(n=>n.id===targetNote)?' · 已标记搜索定位的笔记，点击定位可跳转':' · 搜索定位的笔记已不存在'):'') );}});
            }
            function persist(){
                if(editing||uncertain)return;
                let payload;try{payload=draftFromFields();}catch(error){report(error.message,true);return;}
                void run(async(signal,still)=>{
                    syncButtons();
                    try{
                        const data=await request('/video-workspace/'+video,json('PUT',payload,signal),still);
                        if(still()){
                            const checked=C.item(data,video);
                            if(checked.revision!==payload.revision+1)throw Error('保存响应版本异常');
                            accept(checked);report('已保存到数据库 · 版本 '+saved.revision);
                        }
                    }catch(error){
                        if(still()){uncertain=true;report('保存结果未确认或版本已变化。编辑副本仍保留，可导出纯文本；重新读取核对后再编辑。',true);}
                    }
                });
            }
            function importLocal(){
                try{
                    const core=win.meTubeWatchNotesCore,catalog=win.meTubeCatalogCore;
                    if(!core||!catalog)throw Error('旧本机模块不可用');
                    const localNotes=core.createStore({storage:win.localStorage,owner,media:video}).read().notes;
                    const localEntry=catalog.store(win.localStorage,owner).read().document.entries.find(e=>String(e.id)===String(video));
                    const preview=C.mergeLocal(draftFromFields(),localNotes,localEntry);
                    const p=preview.report;
                    if(!win.confirm(`确认同一媒体库和账号：新增笔记 ${p.notesAdded}，重复 ${p.notesIdentical}，冲突保留服务器副本 ${p.notesConflicts}；新增标签 ${p.tagsAdded}，字段补全 ${p.fieldsAdded}，字段冲突 ${p.fieldsConflicts}。仅更新编辑副本，是否继续？`))return;
                    working=preview.draft;syncFields();renderNotes();report('已导入编辑副本，请检查并手动保存');
                }catch(error){report(error.message||'本机数据读取失败，原副本未修改',true);}
            }
            function exportText(){try{fileDownload('metube-workspace-'+video+'.txt',C.exportText({...draftFromFields(),videoId:video,title:saved.title}));}catch(error){report(error.message,true);}}
            for(const e of [state,stars,tagInput,memo])e.addEventListener('input',syncButtons);
            filter.addEventListener('input',renderNotes);
            syncButtons();load();
        }
        const toggle=()=>{if(box.open&&!loaded&&live()){loaded=true;if(route==='watch')editorView();else listView();}};
        box.addEventListener('toggle',toggle);
        disposeActive=()=>{
            disposed=true;cancel();box.removeEventListener('toggle',toggle);box.remove();
            for(const url of objectUrls)win.URL.revokeObjectURL(url);objectUrls.clear();syncButtons=null;
        };
        if(route==='watch'&&typeof focusNoteId==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(focusNoteId)){box.open=true;toggle();}
        return disposeActive;
    }
    function unmount(){const cleanup=disposeActive;disposeActive=null;cleanup?.();}
    win.meTubeVideoWorkspace={mount,unmount};
})(window);
