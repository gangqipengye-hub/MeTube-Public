/* Owner-scoped fingerprint maintenance; sharing and physical cleanup are separate explicit actions. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeFingerprints=api.createDialog(root);
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 function createDialog(win){
  const get=id=>win.document.getElementById('video-fingerprint-'+id);
  let request=null,mode='missing',after=0,rows=[],more=false,next=0,busy=false,pending=0;
  let bound=false,epoch=0;
  const current=()=>{const serial=epoch,api=request;return ()=>serial===epoch&&api===request&&!!get('dialog')?.open;};
  function reset(){
   epoch++;request=null;mode='missing';after=0;rows=[];more=false;next=0;pending=0;busy=false;
   const d=get('dialog');if(!d)return;
   if(d.open)d.close();get('status').textContent='';render();
  }
  function controls(){
   get('close').disabled=busy;get('missing').disabled=busy;get('duplicates').disabled=busy;get('refresh').disabled=busy;
   get('next').disabled=busy||!more;get('scan').disabled=busy||mode!=='missing'||!rows.length;
   get('cleanup').disabled=busy||pending<=0;get('cleanup').textContent='清理待处理副本（'+pending+'）';
   for(const button of get('list').querySelectorAll('[data-storage-share]'))button.disabled=busy;
   get('scan').hidden=mode!=='missing';get('missing').setAttribute('aria-pressed',String(mode==='missing'));get('duplicates').setAttribute('aria-pressed',String(mode==='duplicates'));
  }
  function render(){
   const list=get('list');list.replaceChildren();
   for(const row of rows){
    const li=win.document.createElement('li'),title=win.document.createElement('strong'),detail=win.document.createElement('small');
    title.textContent=String(row.title||'未命名视频');
    detail.textContent=mode==='duplicates'?'视频 #'+row.id+' · 同组基准 #'+row.canonicalId+(row.mergeable?' · 可共享文件':' · 无需合并或格式不兼容'):'视频 #'+row.id+' · '+(row.outcome||'等待补建');
    li.append(title,detail);
    if(mode==='duplicates'&&row.mergeable===true&&Number.isSafeInteger(row.canonicalId)&&row.canonicalId!==row.id){
     const button=win.document.createElement('button');button.type='button';button.className='button compact';button.dataset.storageShare=String(row.id);button.textContent='共享文件';
     button.setAttribute('aria-label','共享视频 #'+row.id+' 的重复文件');button.addEventListener('click',()=>share(row));li.append(button);
    }
    list.append(li);
   }
   controls();
  }
  async function load(cursor=0){
   if(busy||!request)return;
   const active=current();
   busy=true;after=cursor;rows=[];more=false;render();get('status').textContent='正在读取列表…';
   try{
    const result=await request('/videos/fingerprints?mode='+mode+'&after='+after+'&limit=10',{});
    if(!active())return;
    if(!Array.isArray(result?.items)||result.items.some(row=>!Number.isSafeInteger(row.id)||row.id<=after)||!Number.isSafeInteger(result.nextAfter)||result.nextAfter<after||(result.hasMore&&result.nextAfter<=after))throw new Error('服务器列表响应异常');
    rows=result.items;more=Boolean(result.hasMore);next=result.nextAfter;pending=Number.isSafeInteger(result.pendingCleanup)&&result.pendingCleanup>=0?result.pendingCleanup:0;
    get('status').textContent=rows.length?'本页 '+rows.length+' 个视频':mode==='missing'?'本页没有待补建视频。可重新检查或查看重复报告。':'本页没有已建立指纹的重复视频。';
   }catch(error){if(active())get('status').textContent=error.message||'读取失败，请重新检查。';}
   finally{if(active()){busy=false;render();}}
  }
  async function scan(){
   if(busy||mode!=='missing'||!rows.length)return;
   const active=current();
   busy=true;controls();let done=0;
   try{
    for(const row of rows){
     if(!active())return;
     if(row.outcome==='已补建')continue;
     get('status').textContent='正在补建视频 #'+row.id+'，请勿关闭页面…';
     const result=await request('/videos/'+row.id+'/fingerprint',{method:'POST'});
     if(!active())return;
     if(result?.id!==row.id||!['INDEXED','ALREADY_INDEXED'].includes(result.status))throw new Error('服务器响应异常，结果未确认。');
     row.outcome='已补建';done++;render();
    }
    get('status').textContent='本次已确认 '+done+' 个视频。可查看重复报告或下一页。';
   }catch(error){if(active())get('status').textContent='已确认 '+done+' 个；处理停止：'+(error.message||'请求失败')+'。可重新检查后重试，或下一页跳过本页。';}
   finally{if(active()){busy=false;render();}}
  }
  async function share(row){
   if(busy||mode!=='duplicates'||!row.mergeable||!win.confirm('将两个视频指向同一份已核验文件？视频记录与关联数据不会删除；旧副本将在单独确认后清理。'))return;
   const active=current();
   busy=true;controls();get('status').textContent='正在核验文件并切换引用…';
   try{
    const result=await request('/videos/'+row.id+'/share-storage',{method:'POST',body:JSON.stringify({canonicalId:row.canonicalId})});
    if(!active())return;
    if(result?.id!==row.id||!['SHARED','ALREADY_SHARED'].includes(result.status)||!Number.isSafeInteger(result.pendingCleanup)||result.pendingCleanup<0)throw new Error('服务器结果未确认');
    row.mergeable=false;pending=result.pendingCleanup;
    get('status').textContent='引用已切换；视频记录保留。待清理副本 '+pending+' 个。';
   }catch(error){if(active())get('status').textContent=(error.message||'合并未确认')+'；请重新检查后重试。';}
   finally{if(active()){busy=false;render();}}
  }
  async function cleanup(){
   if(busy||pending<=0||!win.confirm('清理已退役且无任何引用的重复文件？此操作会释放磁盘空间，请确保已有备份。'))return;
   const active=current();
   busy=true;controls();get('status').textContent='正在再次审计引用和文件内容…';
   try{
    const result=await request('/videos/fingerprints/cleanup',{method:'POST'});
    if(!active())return;
    if(!['removed','blocked','pendingCleanup'].every(key=>Number.isSafeInteger(result?.[key])&&result[key]>=0))throw new Error('清理结果未确认');
    pending=result.pendingCleanup;
    get('status').textContent='已处理 '+result.removed+' 个旧副本；受阻 '+result.blocked+' 个；剩余 '+pending+' 个。受阻时请停止播放并检查文件后重试。';
   }catch(error){if(active())get('status').textContent=(error.message||'清理未确认')+'；请重新检查。';}
   finally{if(active()){busy=false;render();}}
  }
  function bind(){
   if(bound)return;bound=true;
   get('close').addEventListener('click',()=>{if(!busy)get('dialog').close();});
   get('dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
   get('dialog').addEventListener('close',()=>{if(!get('dialog').open)reset();});
   get('missing').addEventListener('click',()=>{if(!busy){mode='missing';load();}});
   get('duplicates').addEventListener('click',()=>{if(!busy){mode='duplicates';load();}});
   get('refresh').addEventListener('click',()=>load());
   get('next').addEventListener('click',()=>{if(more)load(next);});
   get('scan').addEventListener('click',scan);
   get('cleanup').addEventListener('click',cleanup);
  }
  return {open(api){if(busy||!get('dialog')||get('dialog').open)return false;bind();epoch++;request=api;mode='missing';pending=0;get('dialog').showModal();load();return true;},reset,isRunning:()=>busy};
 }
 return {createDialog};
});
