/* Explicit administrator integrity check, mounted only on the existing diagnostics route. */
(function(root,factory){
    'use strict';
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeMediaIntegrity=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const labels=Object.freeze({INVALID_REFERENCE:'非法引用',INVALID_SIZE:'无效大小记录',INVALID_HASH:'无效指纹记录',REFERENCE_CONFLICT:'共享引用信息冲突',ACTIVE_RETIRED_CONFLICT:'活跃与待清理引用冲突',MISSING_ACTIVE:'缺失活跃媒体',MISSING_RETIRED:'缺失待清理媒体',UNSAFE_ENTRY:'链接或非普通文件',UNMANAGED_ENTRY:'未托管格式',DIRECTORY_UNAVAILABLE:'目录不可用',EMPTY_FILE:'空文件',OVERSIZED_FILE:'超过托管大小上限',SIZE_MISMATCH:'大小不符',HASH_MISMATCH:'指纹不符',CHANGED_DURING_READ:'读取期间变化',IO_UNAVAILABLE:'文件读取不可用',UNREFERENCED_CANDIDATE:'疑似无引用文件'});
    const counters=Object.freeze({references:'数据库引用',uniqueManagedReferences:'唯一托管引用',sharedVideoPaths:'共享视频路径',retiredOnlyPaths:'待清理路径',scannedEntries:'已扫描条目',managedFiles:'托管普通文件',managedBytes:'观察到的媒体字节',hashEligible:'可核对指纹的文件',hashesVerified:'指纹一致',hashesMismatched:'指纹不一致',hashDeferred:'暂未完成指纹核对',bytesHashed:'已读取哈希字节'});
    const flags=['referencesComplete','filesystemComplete','timedOut','entryLimitReached','referenceLimitReached','deepRequested','orphanCandidatesAvailable'];
    const validCount=n=>Number.isSafeInteger(n)&&n>=0;
    function normalize(data){
        if(!data||data.schemaVersion!==1||!data.findings||typeof data.findings!=='object')throw Error('RESPONSE');
        const result={schemaVersion:1,findings:{}};
        for(const key of flags){if(typeof data[key]!=='boolean')throw Error('RESPONSE');result[key]=data[key];}
        for(const key of Object.keys(counters)){if(!validCount(data[key]))throw Error('RESPONSE');result[key]=data[key];}
        for(const key of Object.keys(labels)){if(!validCount(data.findings[key]))throw Error('RESPONSE');result.findings[key]=data.findings[key];}
        if(result.orphanCandidatesAvailable&&(!result.referencesComplete||!result.filesystemComplete||result.timedOut))throw Error('RESPONSE');
        if(!result.orphanCandidatesAvailable&&result.findings.UNREFERENCED_CANDIDATE!==0)throw Error('RESPONSE');
        return result;
    }
    let active=null;
    function unmount(){active?.dispose();active=null;}
    function mount({root,request,current=()=>true}){
        unmount();
        const host=root?.querySelector('section[aria-label="运行自检"]');
        if(!host||!current()||typeof request!=='function')return ()=>{};
        const doc=root.ownerDocument;
        const el=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
        const panel=el('section',undefined,'panel metube-integrity');panel.setAttribute('aria-label','媒体完整性检查');
        panel.append(el('h2','媒体完整性检查'),el('p','只读检查数据库引用与实际文件；不会修复、移动、删除媒体。建议暂停导入及删除操作后检查。','muted'));
        const actions=el('div',undefined,'metube-integrity-actions');
        const button=(label)=>{const b=el('button',label,'button compact');b.type='button';actions.append(b);return b;};
        const quick=button('快速检查'),deep=button('检查并抽样核对指纹'),cancel=button('取消等待');cancel.disabled=true;
        const status=el('p','等待手动检查','muted');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        const output=el('div');panel.append(actions,status,output);host.after(panel);
        let disposed=false,generation=0,controller=null,timeoutHandle=null;
        function busy(value){quick.disabled=deep.disabled=value;cancel.disabled=!value;}
        function table(entries){
            const wrapper=el('div',undefined,'table-wrap'),table=el('table',undefined,'admin-table');
            const head=el('thead'),header=el('tr');for(const name of ['检查项目','结果']){const th=el('th',name);th.scope='col';header.append(th);}head.append(header);table.append(head);
            const body=el('tbody');for(const [name,value] of entries){const row=el('tr'),a=el('td',name),b=el('td',String(value));a.dataset.label='检查项目';b.dataset.label='结果';row.append(a,b);body.append(row);}table.append(body);wrapper.append(table);return wrapper;
        }
        function show(data){
            const r=normalize(data),partial=!r.referencesComplete||!r.filesystemComplete||r.timedOut||r.entryLimitReached||r.referenceLimitReached;
            const findings=Object.keys(labels).map(k=>[labels[k],k==='UNREFERENCED_CANDIDATE'&&!r.orphanCandidatesAvailable?'未确认':r.findings[k]]);
            const summary=Object.entries(counters).map(([key,name])=>[name,r[key].toLocaleString('zh-CN')]);
            output.replaceChildren(el('h3','检查统计'),table(summary),el('h3','异常与待确认项'),table(findings));
            const total=Object.values(r.findings).reduce((a,b)=>a+b,0);
            status.textContent=partial?'检查范围不完整，不能判定全库健康。':total?'发现异常或待确认项，请勿直接删除文件。':'本次已检查范围未发现列出的异常。';
            if(r.hashDeferred||!r.deepRequested)output.append(el('p','快速检查不读取指纹；深度模式每次最多读取 128 MiB，仅核对预算内已有指纹的文件。未检查的文件不能视为通过。','muted'));
            output.append(el('p','数据库快照与文件系统不是同一原子快照。疑似无引用文件可能由正在进行的导入或清理造成；缺失待清理文件也可能是此前成功删除的遗留记录。','muted'));
        }
        function stop(message){generation++;controller?.abort();controller=null;clearTimeout(timeoutHandle);timeoutHandle=null;busy(false);if(message)status.textContent=message;}
        async function run(full){
            if(disposed||!current()||controller)return;
            const token=++generation,ctrl=new AbortController();controller=ctrl;busy(true);output.replaceChildren();status.textContent='正在检查媒体引用与文件…';
            const live=()=>!disposed&&current()&&panel.isConnected&&generation===token;
            const timer=timeoutHandle=setTimeout(()=>{if(live())stop('等待超时。服务器可能仍在完成检查，请稍后重试。');},25000);
            try{const report=await request('/admin/media-integrity?deep='+String(full),{method:'POST',signal:ctrl.signal},live);if(live())show(report);}
            catch{if(live())status.textContent='暂时无法完成检查，请确认服务和数据库状态。';}
            finally{clearTimeout(timer);if(controller===ctrl){controller=null;timeoutHandle=null;if(live())busy(false);}}
        }
        quick.addEventListener('click',()=>void run(false));deep.addEventListener('click',()=>void run(true));cancel.addEventListener('click',()=>stop('已取消等待；服务器可能仍在完成只读检查。'));
        const dispose=()=>{if(disposed)return;disposed=true;stop();panel.remove();};
        active={dispose};return dispose;
    }
    return Object.freeze({mount,unmount,normalize,labels,counters});
});
