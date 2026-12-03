/* Private cross-video collections; playback is delegated to the existing segment controller. */
(function(win){
    'use strict';
    const C=win.meTubeClipCollectionsCore,S=win.meTubeSegmentCore,doc=win.document;
    if(!C||!S)return;
    let active=null;
    function unmount(){const stop=active;active=null;stop?.();}
    function mount({root,route,video,userId,request,current,focusId,focusItem}){
        unmount();const host=root?.querySelector(route==='watch'?'.watch-main':'.library-page');
        if(!host||typeof request!=='function'||typeof current!=='function')return;
        const player=route==='watch'?host.querySelector('#player'):null;
        const here=video&&Number.isSafeInteger(video.id)&&video.id>0?{id:video.id,title:String(video.title||'视频')}:null;
        const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
        const box=el('details',undefined,'panel vw-panel');box.dataset.clipCollections='';
        const body=el('div',undefined,'vw-body'),status=el('p','展开后读取私人片段合集。','vw-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        let disposed=false,loaded=false,ctrl=null,epoch=0,base=null,items=[],chosen=here,editing=null,dirty=false,uncertain=false,collections=[],videoPage=0,videoTotal=0,query='';
        const live=()=>!disposed&&current()&&box.isConnected;
        const report=(text,bad=false)=>{if(live()){status.textContent=text;status.classList.toggle('vw-error',bad);}};
        const button=(title,fn)=>{const b=el('button',title,'button compact');b.type='button';b.addEventListener('click',()=>{if(live()&&!ctrl)try{fn();}catch(e){report(e.message||'操作失败',true);}});return b;};
        const field=(name,n)=>{const l=el('label',undefined,'vw-field');n.setAttribute('aria-label',name);l.append(el('span',name),n);return l;};
        const input=(type,max)=>{const n=el('input');n.type=type;if(max)n.maxLength=max;return n;};
        const actions=(...nodes)=>{const a=el('div',undefined,'vw-actions');a.append(...nodes);return a;};
        const selection=el('select');selection.setAttribute('aria-label','已保存片段合集');
        const reload=button('重新读取合集',()=>{if(canDiscard())void loadList(base?.id);}),open=button('打开合集',()=>{if(canDiscard())void loadDetail(Number(selection.value));}),create=button('新建合集',()=>{if(canDiscard())setDraft(null);});
        const editor=el('section',undefined,'vw-note-editor');editor.hidden=true;
        const name=input('text',80),description=el('textarea');description.maxLength=500;
        const heading=el('p','未保存合集','vw-muted'),rows=el('div',undefined,'vw-results');
        const save=button('保存合集',persist),discard=button('放弃草稿',()=>{if(canDiscard()){if(base)void loadDetail(base.id);else closeDraft();}}),remove=button('删除合集',deleteCollection);
        const videoQuery=input('search',120),videoResults=el('div',undefined,'vw-results'),videoHint=el('p','请选择片段所属视频。','vw-muted');
        const search=button('查找视频',()=>{query=videoQuery.value.trim();void findVideos(1);}),prev=button('视频上一页',()=>void findVideos(videoPage-1)),next=button('视频下一页',()=>void findVideos(videoPage+1));
        const chooseHere=button('选当前视频',()=>choose(here));chooseHere.hidden=!here;
        const title=input('text',100),start=input('text',16),end=input('text',16),repeat=input('number');repeat.min='1';repeat.max='20';repeat.step='1';
        const nowA=button('当前时间设 A',()=>{start.value=S.formatTime(S.seconds(player.currentTime));}),nowB=button('当前时间设 B',()=>{end.value=S.formatTime(S.seconds(player.currentTime));});
        const add=button('加入片段',addClip),cancelEdit=button('取消片段编辑',resetClip),copy=button('复制当前视频的本机片段',copyLocal);copy.hidden=!here;
        const fields=el('div',undefined,'vw-edit');fields.append(field('合集名称',name),field('合集说明',description));
        const clipFields=el('div',undefined,'vw-edit');clipFields.append(field('片段标题',title),field('开始时间 A',start),field('结束时间 B',end),field('重复次数',repeat));
        editor.append(heading,fields,actions(save,discard,remove),el('h3','片段编辑'),actions(field('视频关键词',videoQuery),search,prev,next,chooseHere),videoResults,videoHint,clipFields,actions(nowA,nowB,add,cancelEdit,copy),rows);
        body.append(el('p','合集仅保存本地媒体的时间范围和顺序，不复制文件。训练仅作用于当前视频，切换视频需手动打开。','vw-muted'),status,actions(selection,open,create,reload),editor);
        box.append(el('summary','跨视频片段合集'),body);host.append(box);
        const key=()=>Array.from(win.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        const endpoint='/clip-collections';
        function canDiscard(){return !dirty||win.confirm('放弃未保存的合集修改？');}
        function sync(){
            const busy=!!ctrl;body.setAttribute('aria-busy',String(busy));
            for(const n of body.querySelectorAll('button,input,select,textarea'))n.disabled=busy;
            open.disabled=busy||!selection.value;save.disabled=busy||uncertain||editor.hidden;remove.disabled=busy||!base||dirty||uncertain;
            prev.disabled=busy||videoPage<=1;next.disabled=busy||videoPage*20>=videoTotal;
            nowA.disabled=nowB.disabled=busy||!player||!chosen||chosen.id!==here?.id;
            add.disabled=busy||!chosen;cancelEdit.disabled=busy||!editing;chooseHere.disabled=busy||!here;copy.disabled=busy||!here;
            for(const n of rows.querySelectorAll('[data-boundary]'))n.disabled=busy||n.dataset.boundary==='true';
            for(const n of rows.querySelectorAll('[data-train]'))n.disabled=busy||dirty||uncertain;
        }
        async function run(work){
            if(!live()||ctrl)return;const token=++epoch,abort=new AbortController();ctrl=abort;sync();
            const valid=()=>live()&&token===epoch&&!abort.signal.aborted;
            try{await work(abort.signal,valid);}catch(e){if(valid())report(e.message||'暂时无法读取合集。',true);}
            finally{if(ctrl===abort){ctrl=null;if(live())sync();}}
        }
        const send=(path,method,payload,signal,valid)=>request(path,{method,...(payload===undefined?{}:{body:JSON.stringify(payload)}),signal},valid);
        function setOptions(preferred){
            selection.replaceChildren();const empty=el('option','请选择合集');empty.value='';selection.append(empty);
            for(const item of collections){const opt=el('option',`${item.name} · ${item.count} 段`);opt.value=String(item.id);selection.append(opt);}
            selection.value=preferred&&collections.some(x=>x.id===preferred)?String(preferred):'';
        }
        async function loadList(preferred){
            await run(async(signal,valid)=>{
                const data=C.summaries(await send(endpoint,'GET',undefined,signal,valid));if(!valid())return;
                collections=data;setOptions(preferred);if(preferred&&collections.some(x=>x.id===preferred)){
                    const detail=C.detail(await send(endpoint+'/'+preferred,'GET',undefined,signal,valid),preferred);if(!valid())return;setDraft(detail);
                }else closeDraft();report(`共 ${data.length} 个私人合集。`);
            });
        }
        async function loadDetail(id){if(!id)return;await run(async(signal,valid)=>{const d=C.detail(await send(endpoint+'/'+C.id(id),'GET',undefined,signal,valid),id);if(valid()){setDraft(d);report('已读取数据库合集。');}});}
        function closeDraft(){base=null;items=[];dirty=false;uncertain=false;editor.hidden=true;rows.replaceChildren();resetClip();sync();}
        function setDraft(data){base=data;items=data?data.items.map(x=>({...x})):[];name.value=data?.name||'';description.value=data?.description||'';dirty=false;uncertain=false;editor.hidden=false;heading.textContent=data?`数据库版本 ${data.revision}`:'新建合集 · 尚未保存';selection.value=data?String(data.id):'';resetClip();renderRows();}
        function mark(){dirty=true;heading.textContent='未保存修改';sync();}
        name.addEventListener('input',mark);description.addEventListener('input',mark);
        function choose(value){if(!value)return;chosen={id:C.id(value.id),title:String(value.title)};videoHint.textContent='当前选择：'+chosen.title;sync();}
        function resetClip(){editing=null;chosen=here;title.value='';start.value='00:00:00.000';end.value='';repeat.value='1';add.textContent='加入片段';videoHint.textContent=here?'当前选择：'+here.title:'请选择片段所属视频。';sync();}
        async function findVideos(page){if(!Number.isInteger(page)||page<1||page>1000000)return;
            await run(async(signal,valid)=>{const params=new URLSearchParams({scope:'all',size:'20',page:String(page),keyword:query});
                const data=C.videoPage(await send('/videos?'+params,'GET',undefined,signal,valid),page);if(!valid())return;
                videoPage=page;videoTotal=data.total;videoResults.replaceChildren();
                for(const v of data.items){const b=button('选择 '+v.title,()=>choose(v));videoResults.append(b);}if(!data.items.length)videoResults.append(el('p','没有匹配的视频。','vw-muted'));report(`视频查询第 ${page} 页，共 ${videoTotal} 项。`);
            });
        }
        function addClip(){if(!chosen)return;const value=C.display({id:editing||key(),videoId:chosen.id,videoTitle:chosen.title,title:title.value,start:S.parseTime(start.value),end:S.parseTime(end.value),repeats:Number(repeat.value)});
            if(player&&here?.id===chosen.id&&Number.isFinite(player.duration))S.range(value.start,value.end,player.duration);
            items=C.put(items,value);mark();resetClip();renderRows();report('片段已加入草稿，保存后生效。');
        }
        function copyLocal(){if(!here)return;const saved=S.store(win.localStorage,userId,here.id).read().items;const result=C.copySegments(items,here,saved,key);items=result.items;if(result.added)mark();renderRows();report(`加入 ${result.added} 段，跳过重复 ${result.skipped} 段。`);}
        function editClip(item){editing=item.id;choose({id:item.videoId,title:item.videoTitle});title.value=item.title;start.value=S.formatTime(item.start);end.value=S.formatTime(item.end);repeat.value=String(item.repeats);add.textContent='更新片段';sync();title.focus();}
        function train(item,contiguous){if(!base||dirty||uncertain||!here)throw Error('请先保存合集。');const queue=C.trainingItems(base,item.id,here.id,contiguous);
            if(!win.meTubeSegmentPlayer?.startExternal(userId,here.id,queue))throw Error('当前播放器无法定位片段。');report(`已启用 ${queue.length} 段当前视频训练；请使用原播放器播放。`);}
        function renderRows(){rows.replaceChildren();
            for(const [index,item] of items.entries()){
                const row=el('article',undefined,'vw-row');row.dataset.clipKey=item.id;const text=el('div',undefined,'vw-row-copy');
                text.append(el('strong',`${index+1}. ${item.title}`),el('small',`${item.videoTitle} · ${S.formatTime(item.start)} – ${S.formatTime(item.end)} · ${item.repeats} 次`));
                if(base&&!dirty&&base.items.some(x=>x.id===item.id)){const a=el('a','打开视频');a.href=C.href(base.id,item);text.append(a);}
                if(base&&String(base.id)===String(focusId)&&item.id===focusItem)text.append(el('strong','当前链接指定片段（未自动播放）'));
                const up=button('上移',()=>{items=C.move(items,item.id,-1);mark();renderRows();}),down=button('下移',()=>{items=C.move(items,item.id,1);mark();renderRows();});
                up.dataset.boundary=String(index===0);down.dataset.boundary=String(index===items.length-1);
                const controls=actions(button('编辑',()=>editClip(item)),up,down,button('移除片段',()=>{items=C.remove(items,item.id);if(editing===item.id)resetClip();mark();renderRows();}));
                if(base&&!dirty&&here?.id===item.videoId){const one=button('训练本段',()=>train(item,false)),suffix=button('训练后续同视频片段',()=>train(item,true));one.dataset.train=suffix.dataset.train='';controls.append(one,suffix);}
                row.append(text,controls);rows.append(row);
            }
            if(!items.length)rows.append(el('p','合集尚无片段。','vw-muted'));sync();
        }
        function persist(){if(uncertain)return;const before=base,payload=before?C.editPayload(before,name.value,description.value,items):C.input(name.value,description.value,items);
            void run(async(signal,valid)=>{try{const saved=C.detail(await send(endpoint+(before?'/'+before.id:''),before?'PUT':'POST',payload,signal,valid),before?.id??null);if(!valid())return;
                collections=[{id:saved.id,revision:saved.revision,name:saved.name,description:saved.description,count:saved.items.length},...collections.filter(x=>x.id!==saved.id)];setOptions(saved.id);setDraft(saved);report('合集已保存。');
            }catch(e){if(valid()){uncertain=true;report('保存结果未确认，请先重新读取核对，避免重复提交。',true);}}});
        }
        function deleteCollection(){if(!base||dirty||uncertain||!win.confirm('删除这个私人合集？原视频不会被删除。'))return;const target=base.id,payload=C.deletePayload(base);
            void run(async(signal,valid)=>{try{const result=await send(endpoint+'/'+target,'DELETE',payload,signal,valid);if(!valid())return;if(result?.deleted!==true)throw Error('删除未确认');collections=collections.filter(x=>x.id!==target);setOptions(null);closeDraft();report('合集已删除，原视频保留。');}
                catch(e){if(valid()){uncertain=true;report('删除结果未确认，请重新读取。',true);}}});}
        const toggle=()=>{if(box.open&&!loaded&&live()){loaded=true;const preferred=Number(focusId);void loadList(Number.isSafeInteger(preferred)&&preferred>0?preferred:null);}};
        box.addEventListener('toggle',toggle);active=()=>{disposed=true;epoch++;ctrl?.abort();ctrl=null;box.removeEventListener('toggle',toggle);box.remove();};sync();
        if(focusId){box.open=true;toggle();}return unmount;
    }
    win.meTubeClipCollections={mount,unmount};
})(window);
