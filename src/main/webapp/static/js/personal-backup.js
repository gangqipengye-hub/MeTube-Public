/* Original local portability controls, scoped to the signed-in profile route. */
(function(root,factory){
    'use strict';
    const api=factory(root);
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubePersonalBackup=api;
})(typeof window==='undefined'?null:window,function(win){
    'use strict';
    let active=null;
    const messages=Object.freeze({SOURCE_MISMATCH:'备份来源账号或本地服务地址不匹配。',INVALID_MODULE_DATA:'备份含无效的模块记录。',VALIDATOR_UNAVAILABLE:'备份中包含尚未安装的功能模块。',STORAGE:'浏览器存储暂不可用。',BYTE_LIMIT:'备份超过 8 MiB 上限。',RECORD_LIMIT:'备份记录超过上限。',STORAGE_CHANGED:'存储在读取时发生变化，请关闭其他标签页后重试。',CONFIRM_LIBRARY:'请确认是同一个媒体库。',ORIGIN:'仅支持本机回环地址的 MeTube。'});
    const message=error=>messages[error?.code]||'备份格式无效或操作失败。原有数据不会主动删除。';
    function unmount(){active?.dispose();active=null;}
    function mount({root,userId,current=()=>true,storage,sourceOrigin}){
        unmount();
        const core=win?.meTubePersonalBackupCore;
        if(!core||!root||!current())return ()=>{};
        const doc=root.ownerDocument;
        const el=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
        const panel=el('section',undefined,'panel metube-personal-backup');panel.setAttribute('aria-label','个人整理数据备份');
        panel.append(el('h2','个人整理数据备份'),el('p','将本地观看笔记、个人标签与片段队列导出为一个 JSON 文件。文件含私人笔记，请自行妥善保存；不包含媒体、密码、数据库或字幕文本。','muted'));
        const actions=el('div',undefined,'metube-integrity-actions');
        const button=(text)=>{const b=el('button',text,'button compact');b.type='button';actions.append(b);return b;};
        const exportButton=button('导出个人整理数据');
        const label=el('label','选择个人备份 JSON ');const file=el('input');file.type='file';file.accept='.json,application/json';label.append(file);actions.append(label);
        const status=el('p','等待操作。','muted');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        const preview=el('div');preview.hidden=true;
        panel.append(actions,status,preview);root.append(panel);
        let disposed=false,generation=0,documentValue=null;
        const urls=new Set();
        const options=()=>({owner:userId,sourceOrigin:sourceOrigin??win.location.origin,validators:core.browserValidators(win)});
        const store=()=>storage??win.localStorage;
        const live=()=>!disposed&&panel.isConnected&&current();
        function clear(){documentValue=null;preview.replaceChildren();preview.hidden=true;}
        function summary(data){
            const names={catalog:'个人目录',notes:'观看笔记',segments:'片段队列'};
            preview.replaceChildren(el('h3','恢复预览'),el('p',`缺失 ${data.counts.missing} 项 · 相同 ${data.counts.identical} 项 · 冲突 ${data.counts.conflicts} 项`));
            const list=el('ul');for(const [kind,n] of Object.entries(data.groups))list.append(el('li',`${names[kind]}：可补入 ${n.missing}，相同 ${n.identical}，保留冲突 ${n.conflicts}`));preview.append(list);
            const confirmLabel=el('label',undefined,'metube-backup-confirm'),check=el('input');check.type='checkbox';confirmLabel.append(check,doc.createTextNode('我已确认账号与媒体库一致，并关闭其他 MeTube 标签页。'));
            const restore=el('button','仅恢复缺失记录','button primary compact');restore.type='button';restore.disabled=true;
            const discard=el('button','取消恢复','button compact');discard.type='button';
            check.addEventListener('change',()=>{restore.disabled=!check.checked||!data.counts.missing;});
            restore.addEventListener('click',()=>{
                if(!live()||!documentValue||!check.checked)return;
                restore.disabled=true;
                try{
                    const result=core.restoreMissing(store(),documentValue,{...options(),confirmSameLibrary:true,current:live});
                    clear();status.textContent=`已补入 ${result.written} 项，相同 ${result.identical} 项，保留冲突 ${result.conflicts} 项。`+(result.failed?` ${result.unprocessed} 项未完成，可重新选择同一备份重试。`:' 建议重新进入相关页面刷新数据。');
                }catch(error){status.textContent=message(error);}
            });
            discard.addEventListener('click',()=>{clear();status.textContent='已取消恢复。';});
            preview.append(confirmLabel,restore,discard);preview.hidden=false;
        }
        exportButton.addEventListener('click',()=>{
            if(!live())return;
            try{
                const opts=options(),data=core.collect(store(),opts),raw=core.serialize(data,opts);
                const url=win.URL.createObjectURL(new win.Blob([raw],{type:'application/json'}));urls.add(url);
                const anchor=el('a');anchor.href=url;anchor.download='metube-personal-backup.json';panel.append(anchor);
                try{anchor.click();}finally{anchor.remove();}
                win.setTimeout(()=>{if(urls.delete(url))win.URL.revokeObjectURL(url);},1500);
                status.textContent=`已生成 ${data.records.length} 项记录的个人备份。请检查浏览器下载。`;
            }catch(error){status.textContent=message(error);}
        });
        file.addEventListener('change',async()=>{
            const selected=file.files?.[0];file.value='';const token=++generation;clear();
            if(!selected||!live())return;
            try{
                if(selected.size<=0||selected.size>core.MAX_BYTES)throw Object.assign(Error('size'),{code:'BYTE_LIMIT'});
                const raw=await selected.text();if(!live()||token!==generation)return;
                documentValue=core.parse(raw,options());const data=core.preview(store(),documentValue,options());
                summary(data);status.textContent='仅预览，尚未写入任何记录。相同账号编号不代表两个独立媒体库的媒体编号相同。';
            }catch(error){if(live()&&token===generation){clear();status.textContent=message(error);}}
        });
        const dispose=()=>{if(disposed)return;disposed=true;generation++;clear();for(const url of urls)win.URL.revokeObjectURL(url);urls.clear();panel.remove();};
        active={dispose};return dispose;
    }
    return Object.freeze({mount,unmount});
});
