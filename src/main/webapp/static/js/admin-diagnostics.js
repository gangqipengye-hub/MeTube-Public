(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.meTubeAdminDiagnostics=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const count=value=>Number.isSafeInteger(value)&&value>=0?String(value):'不可用';
 const status=(value,yes,no)=>value===true?yes:value===false?no:'不可用';
 const unavailable='暂时无法获取诊断。请确认本地服务已启动，再次进入运行自检。';
 const intro='只读、脱敏的即时检查；不修改数据或执行修复。';
 const advice='结构存在不等于完整迁移已验收；表观可写不是写入测试。启动失败时请使用桌面只读自检工具，不要删除数据库或重置凭据。';
 function diagnosticRows(report){
  if(!report||typeof report!=='object'||Array.isArray(report))return null;
  const schemaMissing=report.schemaChecksComplete===true?'未检测到':'未确认';
  return [
   ['数据库连接',status(report.databaseReachable,'已连接','未确认')],
   ['结构探针',status(report.schemaChecksComplete,'已完成','部分不可用')],
   ['注册锁表',status(report.registrationGuardPresent,'存在',schemaMissing)],
   ['视频指纹字段',status(report.videoFingerprintPresent,'存在',schemaMissing)],
   ['共享存储表',status(report.sharedStoragePresent,'存在',schemaMissing)],
   ['全库启用番剧规则',count(report.enabledAnimeRules)],
   ['全库待清理文件记录',count(report.pendingRetiredVideoFiles)],
   ['干净预览',status(report.cleanMode,'已启用','未启用')],
   ['媒体目录表观可写性',status(report.mediaDirectoriesAppearWritable,'表观可写','未确认可写')]
  ];
 }
 function formatSummary(rows){
  return ['运行自检',...(rows===null?[unavailable]:[intro,...rows.map(([label,value])=>label+': '+value),advice])].join('\n');
 }
 function render(report){
  const rows=diagnosticRows(report);
  const back='<p class="diagnostics-actions"><a class="chip" href="#admin?tab=overview">返回系统统计</a> <button type="button" class="button compact" data-diagnostics-copy>复制诊断摘要</button> <span class="muted" data-diagnostics-copy-status role="status" aria-live="polite"></span></p>';
  if(rows===null)return '<section class="panel" aria-label="运行自检"><h2>运行自检</h2><p class="muted">'+unavailable+'</p>'+back+'</section>';
  return '<section class="panel" aria-label="运行自检"><h2>运行自检</h2><p class="muted">只读、脱敏的即时检查；不修改数据或执行修复。</p><div class="table-wrap"><table class="admin-table"><thead><tr><th scope="col">检查项目</th><th scope="col">状态</th></tr></thead><tbody>'+rows.map(([label,value])=>'<tr><td data-label="检查项目">'+label+'</td><td data-label="状态">'+value+'</td></tr>').join('')+'</tbody></table></div><p class="muted">结构存在不等于完整迁移已验收；表观可写不是写入测试。启动失败时请使用桌面只读自检工具，不要删除数据库或重置凭据。</p>'+back+'</section>';
 }
 async function load(api,current,{timeout=5000}={}){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeout);
  try{
   const data=await api('/admin/diagnostics',{signal:abort.signal},current);
   return current()?render(data):'';
  }catch{return current()?render(null):'';}
  finally{clearTimeout(timer);}
 }
 if(typeof document!=='undefined')document.addEventListener('click',async event=>{
  const button=event.target instanceof Element?event.target.closest('[data-diagnostics-copy]'):null;
  if(!button)return;
  const section=button.closest('section[aria-label="运行自检"]');
  const status=section?.querySelector('[data-diagnostics-copy-status]');
  if(!section||!status)return;
  const table=section.querySelector('table.admin-table');
  const rows=table?Array.from(table.querySelectorAll('tbody tr'),row=>Array.from(row.cells,cell=>cell.textContent.trim())):null;
  const summary=formatSummary(rows);
  try{await navigator.clipboard.writeText(summary);status.textContent='摘要已复制';}
  catch{status.textContent='复制失败，请手动选择摘要';}
 });
 return {render,load,diagnosticRows,formatSummary};
});
