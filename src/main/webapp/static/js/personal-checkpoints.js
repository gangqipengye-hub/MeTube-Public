/* Database-backed personal checkpoints, deliberately opt-in and separate from full library backups. */
(function(root,factory){
    'use strict';
    const api=factory(root);
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubePersonalCheckpoints=api;
})(typeof window==='undefined'?null:window,function(win){
    'use strict';
    let active=null;
    function unmount(){active?.dispose();active=null;}
    function mount({root,userId,current=()=>true,request,storage,sourceOrigin,cryptoImpl}){
        unmount();
        const C=win?.meTubeCheckpointCore,B=win?.meTubePersonalBackupCore;
        if(!root||!C||!B||!current()||typeof request!=='function')return ()=>{};
        const doc=root.ownerDocument,path='/personal-checkpoints';
        let disposed=false,opened=false,pending=false,generation=0,controller=null,rows=null,preview=null;
        const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
        const button=(text,fn,primary=false)=>{const n=el('button',text,'button compact'+(primary?' primary':''));n.type='button';n.addEventListener('click',fn);return n;};
        const panel=el('section',undefined,'panel metube-personal-checkpoints');panel.setAttribute('aria-label','个人数据库检查点');
        const heading=el('div',undefined,'pcp-heading'),title=el('div');title.append(el('h2','个人数据库检查点'),el('p','手动保存观看笔记、个人目录和片段队列的副本。只属于当前账号；并非自动同步，也不能替代完整冷备份。','muted'));
        const toggle=button('展开数据库检查点',()=>opened?close():open());toggle.setAttribute('aria-expanded','false');heading.append(title,toggle);
        const body=el('div',undefined,'pcp-body');body.hidden=true;
        const messageLine=el('p','等待操作。','pcp-status');messageLine.setAttribute('role','status');messageLine.setAttribute('aria-live','polite');
        const controls=el('fieldset',undefined,'pcp-fields'),label=el('label','检查点名称'),input=el('input');input.type='text';input.maxLength=100;input.placeholder='例如：本周学习记录';label.append(input);
        const actions=el('div',undefined,'pcp-actions');
        const make=button('创建数据库检查点',()=>void create(),true),refresh=button('刷新检查点',()=>void load());actions.append(make,refresh);
        const listBox=el('div',undefined,'pcp-list'),previewBox=el('div',undefined,'pcp-preview');previewBox.hidden=true;
        controls.append(label,el('p','最多保留 5 份，每份最多 2 MiB。内容包含私人笔记；数据库中的检查点未额外加密。','muted'),actions,listBox,previewBox);body.append(messageLine,controls);panel.append(heading,body);root.append(panel);
        const live=()=>!disposed&&panel.isConnected&&current();
        const opts=()=>({owner:userId,sourceOrigin:sourceOrigin??win.location.origin,validators:B.browserValidators(win)});
        const store=()=>storage??win.localStorage;
        const context=()=>({backup:B,options:opts(),cryptoImpl:cryptoImpl??win.crypto});
        const show=value=>{if(live())messageLine.textContent=value;};
        function cancel(){generation++;controller?.abort();controller=null;pending=false;controls.disabled=false;toggle.disabled=false;body.removeAttribute('aria-busy');}
        function clearPreview(){preview=null;previewBox.replaceChildren();previewBox.hidden=true;}
        function close(){cancel();opened=false;body.hidden=true;rows=null;clearPreview();listBox.replaceChildren();input.value='';toggle.textContent='展开数据库检查点';toggle.setAttribute('aria-expanded','false');}
        function open(){if(!live())return;opened=true;body.hidden=false;toggle.textContent='收起数据库检查点';toggle.setAttribute('aria-expanded','true');void load();}
        async function perform(task,onResult,onError){
            if(!live()||!opened||pending)return;
            const token=++generation,ctrl=new AbortController();controller=ctrl;pending=true;controls.disabled=true;toggle.disabled=true;body.setAttribute('aria-busy','true');
            const guard=()=>live()&&opened&&token===generation&&!ctrl.signal.aborted;
            try{const result=await task(guard,ctrl.signal);if(guard())onResult(result);}
            catch(error){if(guard())onError(error);}
            finally{if(guard()){pending=false;controller=null;controls.disabled=false;toggle.disabled=false;body.removeAttribute('aria-busy');}}
        }
        function load(){
            clearPreview();show('正在读取数据库检查点…');
            return perform((guard,signal)=>request(path,{method:'GET',signal},guard),data=>{
                rows=C.list(data);renderRows();show('数据库检查点已读取。');
            },()=>{rows=null;renderRows();show('检查点暂不可用，请确认数据库迁移并重新读取。');});
        }
        function renderRows(){
            listBox.replaceChildren();make.disabled=!rows||rows.length>=C.MAX_CHECKPOINTS;
            if(!rows){listBox.append(el('p','列表尚未确认，暂不能创建。','muted'));return;}
            if(!rows.length)listBox.append(el('p','还没有数据库检查点。','muted'));
            for(const row of rows){
                const item=el('article',undefined,'pcp-row'),copy=el('div',undefined,'pcp-copy');copy.append(el('strong',row.label),el('span',`${row.createdAt} · ${Math.ceil(row.bytes/1024)} KiB`,'muted'));
                const links=el('div',undefined,'pcp-actions');links.append(button('检查与恢复',()=>void inspect(row)),button('删除检查点',()=>void remove(row)));item.append(copy,links);listBox.append(item);
            }
        }
        function explanation(error){
            const codes={LABEL:'请输入有效的检查点名称。',SIZE:'检查点超过 2 MiB，请使用原 JSON 导出功能。',CRYPTO:'当前环境无法计算 SHA-256，请使用本机安全回环地址。',DIGEST:'检查点完整性校验未通过，拒绝恢复。',STALE:'检查点信息已经变化，请刷新。',SOURCE_MISMATCH:'检查点的账号或服务地址不匹配，拒绝恢复。',INVALID_MODULE_DATA:'检查点含无效的模块数据，拒绝恢复。',STORAGE_CHANGED:'本地数据正在变化，请关闭其他标签页。'};
            return codes[error?.code]||'操作未确认。原有本地数据不会主动删除；请检查列表，避免重复创建。';
        }
        function create(){
            if(!rows||rows.length>=C.MAX_CHECKPOINTS||pending)return;
            clearPreview();show('正在收集并校验当前账号的本地整理数据…');
            return perform(async(guard,signal)=>{
                const value=await C.prepare({backup:B,storage:store(),options:opts(),name:input.value,cryptoImpl:cryptoImpl??win.crypto});
                if(!guard())return null;
                if(!win.confirm(`将 ${value.recordCount} 项个人整理记录（${Math.ceil(value.bytes/1024)} KiB）保存到本机数据库？不会包含媒体或密码，也不会覆盖已有检查点。`))return null;
                if(!guard())return null;
                const req=C.createRequest(value),data=await request(req.path,{method:req.method,headers:req.headers,body:req.body,signal},guard);
                return C.verifyCreated(value,data);
            },row=>{
                if(!row){show('已取消创建。');return;}
                rows=C.list([row,...rows]);input.value='';renderRows();show('已创建独立数据库检查点。');
            },error=>show(explanation(error)));
        }
        function inspect(row){
            clearPreview();show('正在验证检查点字节、账号和模块格式…');
            return perform(async(guard,signal)=>{
                const data=await request(path+'/'+row.id,{method:'GET',signal},guard);
                if(!guard())return null;
                return C.verifyDetail(row,data,context());
            },value=>{
                if(!value)return;preview=value;renderPreview();show('校验通过，尚未恢复任何本地数据。');
            },error=>{clearPreview();show(explanation(error));});
        }
        function renderPreview(){
            const value=preview,report=B.preview(store(),value.document,opts());previewBox.replaceChildren();
            previewBox.append(el('h3',value.summary.label),el('p',`缺失 ${report.counts.missing} 项 · 相同 ${report.counts.identical} 项 · 冲突 ${report.counts.conflicts} 项`));
            const names={catalog:'个人目录',notes:'观看笔记',segments:'片段队列'},groups=el('ul');
            for(const [key,n] of Object.entries(report.groups))groups.append(el('li',`${names[key]}：可补入 ${n.missing}，相同 ${n.identical}，冲突保留 ${n.conflicts}`));previewBox.append(groups);
            const confirmLabel=el('label',undefined,'pcp-confirm'),check=el('input');check.type='checkbox';confirmLabel.append(check,doc.createTextNode('我确认这是同一媒体库，且已关闭其他 MeTube 标签页。'));
            const restore=button('仅补入缺失记录',()=>{
                if(!live()||pending||preview!==value||!check.checked)return;
                restore.disabled=true;
                try{
                    const result=B.restoreMissing(store(),value.document,{...opts(),confirmSameLibrary:true,current:live});
                    clearPreview();show(`已补入 ${result.written} 项，相同 ${result.identical} 项，保留冲突 ${result.conflicts} 项。`+(result.failed?` ${result.unprocessed} 项未完成，可重新核对后重试。`:' 重新进入相关页面即可读取。'));
                }catch(error){show(explanation(error));}
            },true);
            restore.disabled=true;check.addEventListener('change',()=>restore.disabled=!check.checked||!report.counts.missing);
            previewBox.append(confirmLabel,el('div',undefined,'pcp-actions'));previewBox.lastElementChild.append(restore,button('取消预览',()=>{clearPreview();show('已取消恢复。');}));previewBox.hidden=false;
        }
        function remove(row){
            if(pending||!win.confirm('只删除这份数据库检查点？浏览器本地笔记和媒体文件不会修改。'))return;
            clearPreview();show('正在删除选定检查点…');
            return perform((guard,signal)=>{const req=C.deleteRequest(row);return request(req.path,{method:req.method,body:req.body,signal},guard);},()=>{
                rows=rows.filter(item=>item.id!==row.id);renderRows();show('检查点已删除；本地整理数据保持不变。');
            },()=>show('删除结果未确认，请刷新列表核对。'));
        }
        function dispose(){if(disposed)return;disposed=true;cancel();clearPreview();rows=null;panel.remove();}
        active={dispose};return dispose;
    }
    return Object.freeze({mount,unmount});
});
