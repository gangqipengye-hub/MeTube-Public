/* Profile page: explicitly preview then import legacy local workspaces. */
(function(win){
    'use strict';
    const C=win.meTubeWorkspaceTransferCore,W=win.meTubeVideoWorkspaceCore,N=win.meTubeWatchNotesCore,M=win.meTubeCatalogCore;
    if(!C||!W||!N||!M)return;
    const deps={workspace:W,notes:N,catalog:M},doc=win.document;
    let active=null;
    function el(tag,value,cls){const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;}
    function btn(value,action,cls='button compact'){const b=el('button',value,cls);b.type='button';b.addEventListener('click',action);return b;}
    function unmount(){const cleanup=active;active=null;cleanup?.();}
    function mount({root,userId,request,current}){
        unmount();const host=root?.querySelector('.profile-page');if(!host||typeof request!=='function'||typeof current!=='function')return;
        const box=el('details',undefined,'panel vw-panel');box.dataset.workspaceTransfer='';
        const body=el('div',undefined,'vw-body'),notice=el('p','展开后读取当前账号本机旧笔记和目录。','vw-status');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
        const controls=el('div',undefined,'vw-actions'),list=el('div',undefined,'vw-results'),previewList=el('div',undefined,'vw-results');
        const search=el('input');search.type='search';search.placeholder='按视频编号筛选';search.setAttribute('aria-label','筛选旧数据视频编号');search.maxLength=16;
        const rescan=btn('重新扫描本机',scan),previous=btn('上一页',()=>{page--;renderRows();}),next=btn('下一页',()=>{page++;renderRows();});
        const count=el('span','已选0项'),makePreview=btn('预览所选',preview,'button primary compact');
        controls.append(rescan,search,previous,next,count,makePreview);
        const confirmation=el('label',undefined,'vw-field'),agree=el('input');agree.type='checkbox';confirmation.append(agree,el('span','我已核对下方视频名称、同一媒体库与账号，确认仅补入缺失资料。'));
        const apply=btn('事务提交',commit,'button primary compact');
        const confirmBox=el('div',undefined,'vw-note-editor');confirmBox.hidden=true;confirmBox.append(previewList,confirmation,apply);
        body.append(el('p','本机旧数据没有可靠的媒体库标识，不能自动证明编号指向同一视频。每批最多10项；请逐一核对预览中的服务器视频名称。原本机数据不会删除，已有数据库笔记不会被覆盖。','vw-muted'),notice,controls,list,confirmBox);
        box.append(el('summary','批量迁移旧笔记与标签到数据库'),body);host.append(box);
        let disposed=false,loaded=false,controller=null,epoch=0,snapshot=null,selected=new Set(),page=0,payload=null,planned=null;
        const live=()=>!disposed&&current()&&box.isConnected;
        function report(value,error=false){if(live()){notice.textContent=value;notice.classList.toggle('vw-error',error);}}
        function invalidate(){payload=planned=null;agree.checked=false;confirmBox.hidden=true;previewList.replaceChildren();}
        function filtered(){const q=search.value.trim();return (snapshot?.rows||[]).filter(r=>String(r.videoId).includes(q));}
        function sync(){const busy=!!controller;rescan.disabled=search.disabled=busy;previous.disabled=busy||page<=0;next.disabled=busy||(page+1)*25>=filtered().length;makePreview.disabled=busy||!selected.size;apply.disabled=busy||!planned||!agree.checked;agree.disabled=busy;count.textContent=`已选${selected.size}项 · 每批最多${C.MAX_ROWS}项`;list.querySelectorAll('input').forEach(x=>x.disabled=busy);}
        function renderRows(){
            const rows=filtered();page=Math.max(0,Math.min(page,Math.max(0,Math.ceil(rows.length/25)-1)));list.replaceChildren();
            for(const row of rows.slice(page*25,page*25+25)){
                const check=el('input');check.type='checkbox';check.checked=selected.has(row.videoId);
                check.setAttribute('aria-label','选择视频编号 '+row.videoId);
                check.addEventListener('change',()=>{
                    if(check.checked){if(selected.size>=C.MAX_ROWS){check.checked=false;report('每批最多10项',true);return;}selected.add(row.videoId);}else selected.delete(row.videoId);
                    invalidate();sync();
                });
                const label=el('label',undefined,'vw-row');label.append(check,el('strong','视频编号 '+row.videoId),el('span',[row.hasNotes?'旧笔记':'',row.hasCatalog?'旧目录':''].filter(Boolean).join(' · ')));list.append(label);
            }
            if(!rows.length)list.append(el('p','没有符合条件的旧资料。','vw-muted'));sync();
        }
        function scan(){
            if(!live()||controller)return;
            invalidate();selected.clear();page=0;
            try{snapshot=C.scan(win.localStorage,userId,deps);renderRows();report(`发现 ${snapshot.rows.length} 个候选视频，请选择后预览。`);}
            catch(error){snapshot=null;renderRows();report(error.message||'本机旧资料读取失败',true);}
        }
        async function run(work){
            if(!live()||controller)return;
            const token=++epoch,ctrl=new AbortController();controller=ctrl;sync();body.setAttribute('aria-busy','true');
            const valid=()=>live()&&token===epoch&&!ctrl.signal.aborted;
            try{await work(ctrl.signal,valid);}catch(error){if(valid())report(error.message||'操作未确认，请重新预览核对。',true);}
            finally{if(controller===ctrl){controller=null;body.removeAttribute('aria-busy');sync();}}
        }
        const send=(endpoint,value,signal,valid)=>request('/video-workspace/transfer/'+endpoint,{method:'POST',body:JSON.stringify(value),signal},valid);
        function preview(){
            if(!snapshot||!selected.size)return;invalidate();
            let value;try{value=C.prepare(win.localStorage,snapshot,[...selected],deps);}catch(error){report(error.message,true);return;}
            void run(async(signal,valid)=>{
                const raw=await send('preview',value,signal,valid);if(!valid())return;
                const rows=C.preview(raw,value);payload=value;planned=rows;
                for(const row of rows){
                    const c=row.changes,article=el('article',undefined,'vw-row');const copy=el('div',undefined,'vw-row-copy');
                    const link=el('a',row.title);link.href='#watch/'+row.videoId;
                    copy.append(link,el('small','视频编号 '+row.videoId+' · 数据库版本 '+row.revision),el('p',`笔记新增 ${c.notesAdded}，相同 ${c.notesIdentical}，冲突保留 ${c.notesConflicts}；标签新增 ${c.tagsAdded}，跳过 ${c.tagsSkipped}；字段补全 ${c.fieldsAdded}，冲突保留 ${c.fieldsConflicts}。`));
                    article.append(copy);previewList.append(article);
                }
                agree.checked=false;confirmBox.hidden=false;report('预览完成，尚未修改数据库。请核对全部名称和冲突。');
            });
        }
        function commit(){
            if(!payload||!planned||!agree.checked)return;
            let value;try{value=C.commit(payload,planned,true);}catch(error){report(error.message,true);return;}
            const expected=planned;
            void run(async(signal,valid)=>{
                // Consume confirmation even if transport fails. A fresh preview is required before retrying.
                invalidate();
                try{
                    const raw=await send('commit',value,signal,valid);if(!valid())return;
                    const summary=C.result(raw,expected);selected.clear();renderRows();report(`事务完成：${summary.updated} 项更新，${summary.unchanged} 项不变。本机原数据保留。`);
                }catch(error){if(valid())report('提交结果未确认或数据版本已变化。请重新预览核对，不要直接重试。',true);}
            });
        }
        search.addEventListener('input',()=>{page=0;renderRows();});agree.addEventListener('change',sync);
        const toggle=()=>{if(box.open&&!loaded&&live()){loaded=true;scan();}};box.addEventListener('toggle',toggle);
        active=()=>{disposed=true;epoch++;controller?.abort();controller=null;box.removeEventListener('toggle',toggle);box.remove();invalidate();};sync();
    }
    win.meTubeWorkspaceTransfer={mount,unmount};
})(window);
