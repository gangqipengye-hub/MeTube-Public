/* Sequential local video import: no new server endpoints or inline styles. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeBatchImport=api.createDialog(root);
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 const MAX_FILES=50,MAX_BYTES=1073741824;
 function planFiles(files){
  const source=Array.from(files||[]);
  if(source.length>MAX_FILES)throw new Error('每批最多选择 50 个视频，请分批导入。');
  return source.map(file=>{
   const name=String(file.name||'');
   const title=name.replace(/\.[^.]+$/,'').trim().slice(0,120).replace(/[\uD800-\uDBFF]$/,'')||'未命名视频';
   const valid=/\.(mp4|webm|mov)$/i.test(name)&&Number.isFinite(file.size)&&file.size>0&&file.size<=MAX_BYTES;
   return {file,name,title,status:valid?'pending':'invalid',message:valid?'等待导入':'不支持的格式、空文件或超过 1 GB'};
  });
 }
 // Browser-mediated folder selection only: no background disk traversal or raw paths sent to the server.
 function planFolderFiles(files){
  const candidates=[];let ignored=0;
  for(const file of files||[]){
   if(!/\.(mp4|webm|mov)$/i.test(String(file.name||''))){ignored++;continue;}
   if(candidates.length>=MAX_FILES)throw new Error('此文件夹包含超过 50 个视频，请选择更小的子文件夹或分批选择文件。');
   candidates.push(file);
  }
  candidates.sort((a,b)=>String(a.webkitRelativePath||a.name).localeCompare(String(b.webkitRelativePath||b.name),'zh-CN',{numeric:true}));
  const items=planFiles(candidates);
  for(const item of items)item.displayName=item.file.webkitRelativePath||item.name;
  return {items,ignored};
 }
 function summarize(items,unauthorized=false){
  const count=status=>items.filter(item=>item.status===status).length;
  return {saved:count('saved'),skipped:count('skipped'),failed:count('failed'),invalid:count('invalid'),remaining:count('pending'),unauthorized};
 }
 async function runQueue(items,{upload,categoryId,shouldStop=()=>false,onChange=()=>{}}){
  let unauthorized=false;
  for(const item of items){
   if(shouldStop())break;
   if(item.status!=='pending')continue;
   item.status='uploading';item.message='正在上传';onChange(item);
   try{
    const result=await upload(item.file,item.title,categoryId);
    item.status=result?.duplicate===true?'skipped':'saved';item.message=result?.duplicate===true?'内容重复，已跳过':'已导入';
   }catch(error){
    item.status='failed';item.message=String(error?.message||'上传失败');
    unauthorized=!!error?.unauthorized;
    onChange(item);
    if(error?.stop!==false)break;
    continue;
   }
   onChange(item);
  }
  return summarize(items,unauthorized);
 }
 function createDialog(win){
  let running=false,stopping=false,started=false,items=[],options=null,summary=null,resumable=false,epoch=0;
  const get=id=>win.document.getElementById(id);
  const dialog=()=>get('batch-import-dialog');
  function paint(){
   const list=get('batch-import-list');list.replaceChildren();
   for(const item of items){
    const row=win.document.createElement('li'),name=win.document.createElement('span'),status=win.document.createElement('small');
    row.dataset.status=item.status;name.textContent=item.displayName||item.name;status.textContent=item.message;row.append(name,status);list.append(row);
   }
   const processed=items.filter(i=>!['pending','uploading'].includes(i.status)).length;
   const progress=get('batch-import-progress');progress.max=items.length||1;progress.value=processed;
   get('batch-import-submit').disabled=running||(started&&!resumable)||!items.some(i=>i.status==='pending')||!get('batch-import-category').value;
   get('batch-import-submit').textContent=started?'继续未处理文件':'开始导入';
  }
  function setBusy(value){
   running=value;
   get('batch-import-close').disabled=value;
   get('batch-import-files').disabled=value||started;
   get('batch-import-folder').disabled=value||started;
   get('batch-import-category').disabled=value||started;
   get('batch-import-stop').hidden=!value;
   get('batch-import-stop').disabled=stopping;
   get('batch-import-form').setAttribute('aria-busy',String(value));
   paint();
  }
  function open(opts){
   const d=dialog();if(!d||running||d.open)return false;
   epoch++;options=opts;items=[];summary=null;started=false;stopping=false;resumable=false;
   get('batch-import-form').reset();
   const folderSupported='webkitdirectory' in get('batch-import-folder');
   get('batch-import-folder-field').hidden=!folderSupported;
   const select=get('batch-import-category');select.replaceChildren();
   for(const category of opts.categories){
    const option=win.document.createElement('option');option.value=String(category.id);option.textContent=category.name;select.append(option);
   }
   get('batch-import-error').textContent='';get('batch-import-status').textContent='请选择本地视频。';
   setBusy(false);d.showModal();return true;
  }
  function reset(){
   epoch++;running=false;stopping=false;started=false;resumable=false;items=[];options=null;summary=null;
   const d=dialog();if(!d)return;
   if(d.open)d.close();get('batch-import-form').reset();get('batch-import-status').textContent='';get('batch-import-error').textContent='';setBusy(false);
  }
  const bind=()=>{
   const d=dialog();if(!d)return;
   function selectFiles(event,folder){
    if(running||started)return;
    get(folder?'batch-import-files':'batch-import-folder').value='';
    get('batch-import-error').textContent='';
    try{
     if(folder){
      const result=planFolderFiles(event.target.files);
      items=result.items;
      get('batch-import-status').textContent='发现 '+items.length+' 个视频 · 忽略 '+result.ignored+' 个非视频文件，请确认后导入。';
     }else{
      items=planFiles(event.target.files);
      get('batch-import-status').textContent='已选择 '+items.length+' 个文件。';
     }
    }catch(error){items=[];get('batch-import-error').textContent=error.message;get('batch-import-status').textContent='请重新选择文件。';}
    paint();
   }
   get('batch-import-files').addEventListener('change',event=>selectFiles(event,false));
   get('batch-import-folder').addEventListener('change',event=>selectFiles(event,true));
   get('batch-import-category').addEventListener('change',paint);
   get('batch-import-close').addEventListener('click',()=>{if(!running)d.close();});
   get('batch-import-stop').addEventListener('click',()=>{stopping=true;get('batch-import-stop').disabled=true;get('batch-import-status').textContent='当前文件保存结束后停止，不会继续上传。';});
   d.addEventListener('cancel',event=>{if(running)event.preventDefault();});
   d.addEventListener('close',()=>{
    if(running||d.open||!options)return;
    const done=summary,callback=options?.onClose;
    options=null;items=[];summary=null;resumable=false;get('batch-import-form').reset();paint();
    if(done)callback?.(done);
   });
   get('batch-import-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(running||(started&&!resumable)||!options||!items.some(i=>i.status==='pending'))return;
    if(options.isCurrent&&!options.isCurrent()){resumable=false;paint();get('batch-import-error').textContent='账号会话已变化，请关闭后重新检查媒体库。';return;}
    const categoryId=get('batch-import-category').value;
    if(!options.categories.some(c=>String(c.id)===categoryId))return;
    const serial=epoch,job=options,queue=items,active=()=>serial===epoch&&options===job;
    started=true;stopping=false;resumable=false;setBusy(true);
    get('batch-import-status').textContent='正在按顺序导入，请保持窗口打开。';
    try{
     const result=await runQueue(queue,{upload:job.upload,categoryId,shouldStop:()=>!active()||stopping||(job.isCurrent&&!job.isCurrent()),onChange:()=>{if(active())paint();}});
     if(!active())return;
     summary=result;
     get('batch-import-status').textContent=`成功 ${summary.saved} 个 · 重复跳过 ${summary.skipped} 个 · 失败 ${summary.failed} 个 · 无效 ${summary.invalid} 个 · 未处理 ${summary.remaining} 个`;
     // Only a deliberate stop with a confirmed current file can be resumed in place.
     resumable=stopping&&!summary.failed&&!summary.unauthorized&&summary.remaining>0&&(!options.isCurrent||options.isCurrent());
     get('batch-import-error').textContent=resumable?'可继续尚未处理的文件，已保存和重复项不会再次提交。':summary.failed||summary.remaining?'请查看各文件状态。重新导入前先检查视频库，避免重复保存。':'';
    }finally{if(active())setBusy(false);}
   });
   win.addEventListener('beforeunload',event=>{if(running){event.preventDefault();event.returnValue='';}});
  };
  if(win.document.readyState==='loading')win.document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();
  return {open,reset,isRunning:()=>running};
 }
 return {planFiles,planFolderFiles,runQueue,summarize,createDialog};
});
