"use strict";
/* MeTube · 看动漫
 * Independent multi-protocol anime source engine (auto adaptive HTML, CSS
 * selectors, standard VOD JSON API, plus backwards-compatible XPath/API
 * schemas). Verified default sources seed once per account and can be toggled,
 * health-checked, restored, edited visually, and exported from Settings.
 */
(function(){
 const A={cleanup:null,searchResults:[],rules:[],currentSeries:null,currentEpisodes:[],currentEpisode:null,hls:null,progressTimer:null,danmakuTimer:null,danmakuCleanup:null,danmakuResync:null,danmakuAnimations:new Set(),autoNextTimer:null,autoNextTarget:null,osdTimer:null,saveProgress:null,onPageHide:null,resolveToken:0,renderSeq:0,netRetries:0,mediaRetries:0,reResolves:0,searchSeq:0,discoverSeq:0,openSeq:0,discoverRuleId:undefined,playerStatusEvents:[],rateSel:null,rateHandler:null,epSortOrder:'asc',epFilterQuery:'',loopSingle:false,autoNextEnabled:true,ambientCleanup:null,glowCleanup:null,onKeyDown:null,onVisibility:null,shortcutsOpen:false,playerNode:null,snapshotJob:null,pipJob:null,hlsLoad:null};
 let ruleDialogSerial=0,ruleFileSerial=0,ruleDialogTrigger=null,ruleDialogSave=null,ruleDialogProbe=null;
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const cover=v=>{if(!v)return `${base}/static/images/cover.svg?v=studio1`;if(/^https?:\/\//i.test(v))return `${base}/api/anime/cover?u=`+encodeURIComponent(v);return v;};
 const pct=(p,d)=>d>0?Math.max(0,Math.min(100,Math.round(p/d*100))):0;
 const episodeRoad=e=>e.roadName||'播放线路1';
 const finished=e=>Number(e?.duration)>2&&Number(e?.progress)>=Number(e.duration)-2;
 const progressLabel=e=>finished(e)?'已看完':Number(e?.progress)>0?timeText(e.progress):'未观看';
 // Shared by successive player generations, never by distinct authenticated sessions.
 const checkpoints=new Map();
 let checkpointScope=null;
 const scopeNow=()=>typeof state==='undefined'?'fixture':state.user?String(state.user.id)+':'+state.csrf:null;
 function syncCheckpointScope(){
  const scope=scopeNow();
  if(scope!==checkpointScope){checkpoints.clear();checkpointScope=scope;}
  return scope;
 }
 function pruneCheckpoints(){
  const now=Date.now();
  for(const [id,record] of checkpoints){
   if(!record.flight&&now-record.updated>120000)checkpoints.delete(id);
  }
  if(checkpoints.size>128)for(const [id,record] of checkpoints){
   if(checkpoints.size<=128)break;
   if(!record.flight)checkpoints.delete(id);
  }
 }
 function checkpointFor(id){
  const scope=syncCheckpointScope();
  if(scope===null)return null;
  pruneCheckpoints();
  let record=checkpoints.get(id);
  if(!record){record={scope,id,latest:null,sent:null,flight:null,queued:null,updated:Date.now()};checkpoints.set(id,record);}
  return record;
 }
 function overlayCheckpoint(ep){
  if(!ep)return ep;
  syncCheckpointScope();pruneCheckpoints();
  const record=checkpoints.get(ep.id);
  const body=record?.latest;
  if(body)return {...ep,progress:body.position,duration:body.duration};
  return ep;
 }
 function pumpCheckpoint(record){
  if(record.flight||!record.queued||record.scope!==scopeNow()||checkpoints.get(record.id)!==record)return;
  const job=record.queued;record.queued=null;record.flight=job;
  const {body,keepalive,active,showNote}=job;
  // At most one in-flight request per episode across reopens/retries. The
  // newest pending value replaces older unsent checkpoints.
  api('/anime/progress',{...json('PUT',body),keepalive},active).then(()=>{
   record.sent=body;
   showNote(body.duration>2&&body.position>=body.duration-2?'本集已看完 · 进度已保存':`已保存进度 ${timeText(body.position)}`);
   return true;
  },()=>{
   if(!record.queued)record.queued=job;
   showNote('进度暂未保存，继续播放时会重试。');
   return false;
  }).then(ok=>{
   record.flight=null;record.updated=Date.now();
   // A failure with a newer queued value still gets one attempt; the same
   // failed job waits for the next user/media event rather than spinning.
   if(record.queued&&(ok||record.queued!==job))pumpCheckpoint(record);
  });
 }
 function enqueueCheckpoint(record,body,options,active,showNote){
  if(!record||record.scope!==scopeNow()||checkpoints.get(record.id)!==record)return;
  const equivalent=other=>other&&Math.abs(other.position-body.position)<.25&&other.duration===body.duration;
  record.latest=body;record.updated=Date.now();
  if(!options.force){
   if(equivalent(record.queued?.body)){record.queued.keepalive||=!!options.keepalive;pumpCheckpoint(record);return;}
   if(!record.queued&&equivalent(record.flight?.body))return;
   if(!record.queued&&!record.flight&&equivalent(record.sent))return;
  }
  record.queued={body,keepalive:!!options.keepalive,active,showNote};
  pumpCheckpoint(record);
 }
 const animeIcon=n=>icon(n);
 const toolIcon=n=>n==='pip'
  ?'<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><rect x="11" y="11" width="7.5" height="6" rx="1.2" fill="currentColor" stroke="none"/></svg>'
  :animeIcon(n);
 const readPref=(k,fb)=>{try{const v=localStorage.getItem(k);return v===null?fb:v;}catch{return fb;}};
 const writePref=(k,v)=>{try{localStorage.setItem(k,String(v));}catch{}};
 const normEpQuery=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').trim();
 const SHORTCUT_GUIDE=[['Space / K','播放 / 暂停'],['← / →','快退 / 快进 5 秒'],['J / L','快退 / 快进 10 秒'],['[ / ]','上一集 / 下一集'],['R','单集循环开关'],['S','原画 PNG 截帧'],['P','画中画小窗'],['T','影院宽屏模式'],['F','全屏播放'],['M','静音开关'],['?','快捷键面板']];

 function modeName(mode){
  const m=String(mode||'xpath').toLowerCase();
  if(m==='auto')return '自适应';
  if(m==='css')return 'CSS';
  if(m==='maccms')return 'VOD API';
  if(m==='api')return 'API';
  return 'XPath';
 }
 function ruleModeLabel(r){
  const s=modeName(r.searchMode),c=modeName(r.chapterMode);
  return s===c?s:`${s} / ${c}`;
 }
 function hostOf(url){
  try{return new URL(String(url||'')).hostname||'';}catch{return '';}
 }

 /* ---------- hub ---------- */
 async function hub(current){
  const [rules,series]=await Promise.all([api('/anime/rules',{},current),api('/anime/series',{},current)]);
  if(!current())return '';
  A.rules=rules;
  const enabledRules=rules.filter(r=>r.enabled!==false);
  const ruleOptions=enabledRules.length?`<option value="0">全部已启用片源（聚合）</option>`+enabledRules.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join(''):'';
  const seriesCards=series.length?series.map(s=>{const p=pct(s.progress,s.duration);return `<a class="anime-card" href="#animeDetail/${s.id}"><span class="anime-card-media"><img class="anime-cover" src="${cover(s.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="anime-card-play">${animeIcon('play')}</span>${p>0?`<progress class="anime-card-progress" value="${p}" max="100"></progress>`:''}</span><span class="anime-card-copy"><strong>${esc(s.title)}</strong><small>${esc(s.ruleName||'')}${s.lastEpisodeName?' · '+esc(s.lastEpisodeName):''}</small></span></a>`;}).join(''):'';
  let noteHtml;
  if(enabledRules.length===1){
   noteHtml='当前仅启用 1 个片源，可前往 <a href="#settings">设置 → 番剧片源</a> 一键「恢复内置片源」或新增更多片源以并发聚合搜索。';
  }else if(enabledRules.length>1){
   noteHtml=`已启用 ${enabledRules.length} 个片源并发聚合；支持自适应网页、CSS、标准 VOD API 及兼容片源，搜索、选集与站内代理播放均由 MeTube 引擎独立完成。`;
  }else if(rules.length){
   noteHtml=`当前 ${rules.length} 个片源已全部停用。<a href="#settings">去设置 → 番剧片源</a> 启用至少一个后即可搜索与浏览更新。`;
  }else{
   noteHtml=window.meTubeCleanPreview?'干净预览模式不内置片源。<a href="#settings">在设置中添加获得授权的来源</a> 后即可搜索。':`还没有可用片源。<a href="#settings">去设置 → 番剧片源</a> 新建或恢复内置片源后即可搜索。`;
  }
  return `<div class="anime-page">
   ${pageHead('看动漫','搜索、选集、站内播放与进度都在本机完成；番剧片源在「设置」里管理。',`<a class="button" href="#settings">${animeIcon('settings')}片源设置</a>`)}
   <section class="anime-panel anime-search-panel" aria-label="搜索番剧">
    <form class="anime-search-form" data-anime="search-form">
     <label class="anime-field"><span>片源</span><select name="ruleId" aria-label="选择片源" ${enabledRules.length?'':'disabled'}>${ruleOptions||(rules.length?'<option value="">已全部停用</option>':'<option value="">暂无片源</option>')}</select></label>
     <label class="anime-field anime-field-grow"><span>关键词</span><input name="keyword" type="search" placeholder="输入番剧名称，回车搜索" autocomplete="off" ${enabledRules.length?'':'disabled'}></label>
     <button type="submit" class="button primary" ${enabledRules.length?'':'disabled'}>${animeIcon('spark')}搜索</button>
    </form>
    <p class="anime-note">${noteHtml}</p>
    <div class="anime-results" data-anime="results" aria-live="polite"></div>
   </section>
   ${enabledRules.length?`<section class="anime-panel anime-discover-panel" aria-label="发现更新">
    <div class="section-heading"><div><h2>发现 · 最新更新</h2><p>来自所选片源首页或目录接口的封面墙，点击封面即可解析选集。</p></div><button type="button" class="button compact" data-anime="discover-refresh">${animeIcon('spark')}刷新</button></div>
    <div class="anime-grid anime-grid-posters" data-anime="discover-grid" aria-live="polite">${window.meTubeCleanPreview?'<p class="anime-note">干净预览不自动请求源站。确认授权后可手动刷新。</p>':'<div class="anime-loading"><span class="anime-spinner"></span>正在加载片源更新…</div>'}</div>
   </section>`:''}
   <section class="anime-panel" aria-label="我的番剧">
    <div class="section-heading"><div><h2>我的番剧</h2><p>打开过的番剧会留在这里，进度自动保存。</p></div><span class="screening-stamp">${series.length} 部</span></div>
    ${series.length?`<div class="anime-grid">${seriesCards}</div>`:`<div class="anime-empty">${animeIcon('film')}<h3>还没有番剧</h3><p>搜索并打开一部番剧，它就会出现在这里。</p></div>`}
   </section>
  </div>`;
 }

 /* ---------- settings: source management ---------- */
 async function settings(current){
  const [rules,series]=await Promise.all([api('/anime/rules',{},current),api('/anime/series',{},current)]);
  if(!current())return '';
  A.rules=rules;
  const enabledCount=rules.filter(r=>r.enabled!==false).length;
  const ruleList=rules.length?rules.map(r=>{
   const owned=series.filter(s=>s.ruleId===r.id).length;
   const enabled=r.enabled!==false;
   const host=hostOf(r.baseUrl);
   return `<li class="anime-rule-item${enabled?'':' is-disabled'}" data-rule-id="${r.id}">
    <label class="anime-rule-switch" title="${enabled?'点击停用该片源':'点击启用该片源'}"><input type="checkbox" data-anime="rule-toggle" data-id="${r.id}" ${enabled?'checked':''} aria-label="启用或停用片源 ${esc(r.name)}"><span class="anime-rule-slider" aria-hidden="true"></span></label>
    <div class="anime-rule-info">
     <div class="anime-rule-title-row"><span class="anime-rule-name">${esc(r.name)}</span>${host?`<span class="anime-rule-host">${esc(host)}</span>`:''}<span class="anime-rule-mode">${esc(ruleModeLabel(r))}</span></div>
     <div class="anime-rule-meta"><span class="anime-rule-owned">${owned} 部追番</span><span class="anime-rule-health" data-health-id="${r.id}"></span></div>
    </div>
    <div class="anime-rule-actions">
     <button type="button" class="button compact" data-anime="rule-test" data-id="${r.id}" title="检查该片源连通性与搜索解析速度">体检</button>
     <button type="button" class="button compact anime-rule-edit" data-anime="rule-update" data-id="${r.id}" data-name="${esc(r.name)}" title="可视化编辑或原位更新片源，追番和进度都会保留">编辑</button>
     <button type="button" class="button compact" data-anime="rule-export" data-id="${r.id}" title="导出为 MeTube 独立片源 JSON">导出</button>
     <button type="button" class="icon-button anime-rule-del" data-anime="rule-delete" data-id="${r.id}" data-name="${esc(r.name)}" data-owned="${owned}" aria-label="删除片源 ${esc(r.name)}" title="删除片源">${animeIcon('trash')}</button>
    </div>
   </li>`;
  }).join(''):`<li class="anime-rule-empty">还没有片源。点右上角「新建片源」或「恢复内置片源」即可开始使用。</li>`;
  return `<div class="anime-page anime-settings-page">
   ${pageHead('设置','番剧片源在这里可视化创建、体检和管理；外观与动效在下方打开。',`<div class="anime-settings-actions"><button type="button" class="button compact" data-anime="rule-restore"${window.meTubeCleanPreview?' disabled title="干净预览模式不恢复内置片源"':''}>${animeIcon('spark')}恢复内置片源</button><button type="button" class="button primary" data-anime="rule-import">${animeIcon('plus')}新建片源</button></div>`)}
   <section class="anime-panel anime-rules-panel" aria-label="番剧片源">
    <div class="section-heading"><div><h2>番剧片源</h2><p>由 MeTube 独立片源引擎驱动，支持免规则自适应解析、标准 VOD JSON 接口与 CSS/XPath 选择器（已启用 ${enabledCount} / ${rules.length}）。如缺失默认源可点右上角「恢复内置片源」一键补全，停用片源不会删除追番与进度。</p></div><span class="screening-stamp">${enabledCount}/${rules.length} 启用</span></div>
    <ul class="anime-rule-list">${ruleList}</ul>
   </section>
   <section class="anime-panel" aria-label="外观与动效">
    <div class="section-heading"><div><h2>外观与动效</h2><p>主题、动效强度与玻璃质感，设置保存在本机。</p></div><button type="button" class="button compact" data-open-visual>${animeIcon('spark')}打开视觉设置</button></div>
   </section>
   ${ruleImportDialog()}
  </div>`;
 }

 function ruleImportDialog(){
  return `<dialog id="anime-rule-dialog" class="anime-dialog" aria-labelledby="anime-rule-title">
   <div class="dialog-header"><h2 id="anime-rule-title" data-anime="rule-dialog-title">新建番剧片源</h2><button type="button" class="icon-button" data-anime="rule-close" aria-label="关闭">${animeIcon('close')}</button></div>
   <p class="anime-dialog-note" data-anime="rule-dialog-note">填写片源地址与解析模式，或切换到 JSON 视图导入 MeTube / 传统片源配置文件。</p>
   <div class="anime-dialog-tabs" role="tablist">
    <button type="button" role="tab" class="anime-dialog-tab active" data-anime="tab-visual" aria-selected="true">可视化配置</button>
    <button type="button" role="tab" class="anime-dialog-tab" data-anime="tab-json" aria-selected="false">JSON 导入 / 高级源码</button>
   </div>
   <div class="anime-dialog-pane" data-anime="visual-pane">
    <div class="anime-form-grid">
     <label class="anime-field"><span>片源名称 *</span><input type="text" data-field="name" placeholder="例如：测试番剧源" maxlength="120"></label>
     <label class="anime-field"><span>解析模式</span><select data-field="mode">
      <option value="auto">自适应网页（免写选择器）</option>
      <option value="maccms">标准 VOD JSON 接口（MacCMS）</option>
      <option value="css">CSS 选择器（MeTube 原生）</option>
      <option value="xpath">XPath 选择器</option>
      <option value="api">自定义 JSON API</option>
     </select></label>
     <label class="anime-field anime-form-full"><span>站点首页 / 接口地址 (baseUrl) *</span><input type="url" data-field="baseUrl" placeholder="https://example.com/"></label>
     <label class="anime-field anime-form-full"><span>搜索模板 (searchUrl，用 @keyword 代表关键词)</span><input type="text" data-field="searchUrl" placeholder="https://example.com/search?wd=@keyword"></label>
    </div>
    <p class="anime-mode-hint" data-anime="mode-hint">自适应模式会自动识别常见番剧详情页、海报与播放选集链接，无需手写 CSS 或 XPath。</p>
    <div class="anime-form-grid anime-selector-fields" data-anime="selector-fields" hidden>
     <label class="anime-field anime-form-full"><span>搜索结果列表选择器 (listSelector / searchList)</span><input type="text" data-field="searchList" placeholder="例如 .vod-list > li 或 //div[@class='list']/div"></label>
     <label class="anime-field"><span>标题选择器 (titleSelector)</span><input type="text" data-field="searchName" placeholder="例如 h3 a（CSS 模式可留空自动识别）"></label>
     <label class="anime-field"><span>详情链接选择器 (linkSelector)</span><input type="text" data-field="searchResult" placeholder="例如 a.thumb（CSS 模式可留空自动识别）"></label>
     <label class="anime-field"><span>线路容器选择器 (lineSelector)</span><input type="text" data-field="chapterRoads" placeholder="例如 .playlist ul"></label>
     <label class="anime-field"><span>剧集链接选择器 (episodeSelector)</span><input type="text" data-field="chapterResult" placeholder="例如 li a"></label>
    </div>
    <div class="anime-form-grid anime-api-fields" data-anime="api-fields" hidden>
     <label class="anime-field anime-form-full"><span>搜索 API JSON 配置 (searchApiConfig)</span><textarea class="anime-rule-textarea" data-field="searchApiConfig" rows="4" spellcheck="false" placeholder='{"request":{"url":"/api/search?kw=@keyword"},"listPath":"$.data[*]","namePath":"$.title","sourcePath":"$.url"}'></textarea></label>
     <label class="anime-field anime-form-full"><span>选集 API JSON 配置 (chapterApiConfig)</span><textarea class="anime-rule-textarea" data-field="chapterApiConfig" rows="4" spellcheck="false" placeholder='{"request":{"url":"@source"},"episodesPath":"$.episodes[*]","episodeNamePath":"$.name","episodeUrlPath":"$.url"}'></textarea></label>
    </div>
    <details class="anime-dialog-advanced">
     <summary>高级请求头（可选 Referer / User-Agent / 版本号）</summary>
     <div class="anime-form-grid">
      <label class="anime-field"><span>来源头 Referer</span><input type="url" data-field="referer" placeholder="https://example.com/"></label>
      <label class="anime-field"><span>版本号</span><input type="text" data-field="version" placeholder="1.0" maxlength="40"></label>
      <label class="anime-field anime-form-full"><span>User-Agent</span><input type="text" data-field="userAgent" placeholder="留空则使用默认桌面浏览器 UA"></label>
     </div>
    </details>
   </div>
   <div class="anime-dialog-pane" data-anime="json-pane" hidden>
    <div class="anime-dialog-file"><label class="button compact" for="anime-rule-file">${animeIcon('folder')}选择 JSON 文件</label><input type="file" id="anime-rule-file" accept=".json,application/json" hidden><span class="anime-dialog-filename" data-anime="filename">未选择文件</span></div>
    <textarea class="anime-rule-textarea" data-anime="rule-json" rows="12" spellcheck="false" placeholder='{"schema":"metube-anime-source/v1","name":"示例番剧源","mode":"auto","baseUrl":"https://example.com/","searchUrl":"https://example.com/search?wd=@keyword"}' aria-label="片源 JSON"></textarea>
   </div>
   <div class="anime-test-result" data-anime="test-result" role="status" hidden></div>
   <p class="anime-dialog-error" data-anime="rule-error" role="alert" hidden></p>
   <div class="anime-dialog-foot"><button type="button" class="button compact anime-dialog-test-btn" data-anime="rule-test-draft">${animeIcon('spark')}体检测试</button><button type="button" class="button" data-anime="rule-close">取消</button><button type="button" class="button primary" data-anime="rule-save">${animeIcon('plus')}<span data-anime="rule-save-text">保存片源</span></button></div>
  </dialog>`;
 }

 function sourceStrip(sources){
  if(!Array.isArray(sources)||!sources.length)return '';
  return `<ul class="anime-source-report">${sources.map(s=>`<li class="anime-source-chip${s.ok?' ok':' bad'}"><strong>${esc(s.ruleName)}</strong><span>${s.ok?s.count+' 条':esc(s.error||'失败')}</span><small>${s.elapsedMs} ms</small></li>`).join('')}</ul>`;
 }

 function busyButton(el,on,label){
  if(!el)return;
  if(on){
   if(el.dataset.idleHtml)return;
   el.dataset.idleHtml=el.innerHTML;
   el.dataset.wasDisabled=String(el.disabled);
   el.disabled=true;el.setAttribute('aria-busy','true');
   el.innerHTML=`<span class="anime-spinner sm" aria-hidden="true"></span><span>${esc(label||'处理中…')}</span>`;
  }else{
   if(!el.dataset.idleHtml)return;
   el.disabled=el.dataset.wasDisabled==='true';el.removeAttribute('aria-busy');
   el.innerHTML=el.dataset.idleHtml;delete el.dataset.idleHtml;
   delete el.dataset.wasDisabled;
  }
 }

 function busyCard(el,on){
  if(!el||!el.classList)return;
  if(on){
   if(el.classList.contains('is-busy'))return;
   el.dataset.wasDisabled=String(el.disabled);
   if(el.tagName==='BUTTON')el.disabled=true;
   el.classList.add('is-busy');el.setAttribute('aria-busy','true');
   const badge=document.createElement('span');badge.className='anime-card-busy';
   badge.innerHTML='<span class="anime-spinner sm" aria-hidden="true"></span><span>正在打开…</span>';
   el.appendChild(badge);
  }else{
   el.classList.remove('is-busy');el.removeAttribute('aria-busy');
   el.disabled=el.dataset.wasDisabled==='true';delete el.dataset.wasDisabled;
   const badge=el.querySelector('.anime-card-busy');if(badge)badge.remove();
  }
 }

 function skeletonGrid(count){
  return Array.from({length:count||8},()=>'<span class="anime-skeleton" aria-hidden="true"></span>').join('');
 }

 function resultMeta(keyword,count,sources){
  if(count<=0)return '';
  const ok=Array.isArray(sources)?sources.filter(s=>s.ok).length:0;
  return `<p class="anime-result-meta" role="status">「${esc(keyword)}」找到 <strong>${count}</strong> 部${ok?` · ${ok} 个源有结果`:''}</p>`;
 }

 function discoverMeta(count,sources){
  if(count<=0)return '';
  const ok=Array.isArray(sources)?sources.filter(s=>s.ok).length:0;
  return `<p class="anime-result-meta" role="status">共 <strong>${count}</strong> 部更新${ok?` · ${ok} 个源有结果`:''}</p>`;
 }

 function resultCard(item,index){
  return `<button type="button" class="anime-card anime-result-card" data-anime="open-series" data-index="${index}"><span class="anime-card-media"><img class="anime-cover" src="${cover(item.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="anime-card-play">${animeIcon('play')}</span></span><span class="anime-card-copy"><strong>${esc(item.title)}</strong><small>${esc(item.ruleName||'')}</small></span></button>`;
 }

 function discoverCard(item,index){
  return `<button type="button" class="anime-card anime-result-card anime-poster-card" data-anime="open-discover" data-index="${index}"><span class="anime-card-media"><img class="anime-cover" src="${cover(item.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="anime-card-play">${animeIcon('play')}</span>${item.description?`<span class="anime-poster-ep">${esc(item.description)}</span>`:''}</span><span class="anime-card-copy"><strong>${esc(item.title)}</strong><small>${esc(item.ruleName||'')}</small></span></button>`;
 }

 function episodeToolsMarkup(compact){
  const desc=A.epSortOrder==='desc';
  return `<div class="anime-ep-tools${compact?' is-compact':''}" role="region" aria-label="选集筛选与排序">
   <label class="anime-ep-search">${animeIcon('search')}<input type="search" data-anime="ep-filter" placeholder="${compact?'快速搜集数…':'搜索集数编号或标题…'}" aria-label="搜索番剧集数或标题" autocomplete="off"></label>
   <button type="button" class="button compact anime-ep-sort" data-anime="ep-sort" aria-pressed="${desc}" title="切换正序或倒序">${animeIcon(desc?'up':'down')}<span data-anime="ep-sort-text">${desc?'倒序':'正序'}</span></button>
   <span class="anime-ep-count" data-anime="ep-count" aria-live="polite"></span>
  </div>`;
 }

 function shortcutsPopoverMarkup(){
  const rows=SHORTCUT_GUIDE.map(([k,v])=>`<div class="anime-shortcuts-row"><kbd>${esc(k)}</kbd><span>${esc(v)}</span></div>`).join('');
  return `<section class="anime-shortcuts-pop" data-anime="shortcuts-pop" aria-label="播放器快捷键说明" hidden>
   <div class="anime-shortcuts-header"><strong>影院快捷键</strong><button type="button" class="anime-shortcuts-close" data-anime="shortcuts-close" aria-label="关闭快捷键说明">×</button></div>
   <div class="anime-shortcuts-grid">${rows}</div>
  </section>`;
 }

 /* ---------- series detail ---------- */
 async function detail(id,current){
  const data=await api(`/anime/series/${Number(id)}`,{},current);
  if(!current())return '';
  A.currentSeries=data.series;A.currentEpisodes=(data.episodes||[]).map(overlayCheckpoint);A.epFilterQuery='';
  const s=data.series,episodes=A.currentEpisodes;
  const roads=[...new Set(episodes.map(e=>e.roadName||'播放线路1'))];
  const roadCounts=new Map();
  episodes.forEach(e=>{const r=e.roadName||'播放线路1';roadCounts.set(r,(roadCounts.get(r)||0)+1);});
  const lastWatched=episodes.find(e=>e.id===s.lastEpisodeId);
  const preferredRoad=(lastWatched&&episodeRoad(lastWatched))||(s.ruleName==='AGE'&&roads.find(r=>r==='播放线路2'||r==='线路2'))||roads[0];
  const preferredEpisodes=episodes.filter(e=>(e.roadName||'播放线路1')===preferredRoad);
  const roadTabs=roads.length>1?`<div class="anime-road-tabs" role="tablist" aria-label="播放线路">${roads.map(r=>`<button type="button" role="tab" class="anime-road-tab${r===preferredRoad?' active':''}" data-anime="road" data-road="${esc(r)}" data-count="${roadCounts.get(r)||0}" aria-selected="${r===preferredRoad}" aria-controls="anime-episode-grid">${esc(r)}<span class="anime-road-count">${roadCounts.get(r)||0}</span></button>`).join('')}</div>`:'';
  const episodeButtons=episodes.map((e,idx)=>{const p=pct(e.progress,e.duration);return `<button type="button" class="anime-episode${e.id===s.lastEpisodeId?' is-last':''}" data-anime="play" data-id="${e.id}" data-order="${idx}" data-road="${esc(episodeRoad(e))}" data-episode-name="${esc(e.episodeName)}" title="${esc(e.episodeName)}" aria-label="播放 ${esc(e.episodeName)}，${esc(e.roadName||'播放线路1')}"><span class="anime-episode-name">${esc(e.episodeName)}</span>${finished(e)?'<small class="anime-episode-state">已看完</small>':''}${p>0?`<progress class="anime-episode-bar" value="${p}" max="100"></progress>`:''}</button>`;}).join('');
  const lastEp=episodes.find(e=>e.id===s.lastEpisodeId);
  const startEp=preferredEpisodes[0]||episodes[0];
  const resume=lastEp?`<a class="button primary" href="#animePlay/${lastEp.id}?series=${s.id}">${animeIcon('play')}继续观看 · ${esc(lastEp.episodeName)}</a>`:(startEp?`<a class="button primary" href="#animePlay/${startEp.id}?series=${s.id}">${animeIcon('play')}从第一集开始</a>`:'');
  return `<div class="anime-page anime-detail-page">
   <a class="back-link" href="#anime">${animeIcon('left')}返回看动漫</a>
   <section class="anime-detail-hero">
    <span class="anime-detail-cover"><img class="anime-cover" src="${cover(s.cover)}" alt="${esc(s.title)} 封面" referrerpolicy="no-referrer"></span>
    <div class="anime-detail-copy">
     <span class="anime-kicker">${esc(s.ruleName||'番剧')}${roads.length>1?' · '+esc(preferredRoad):''} · ${preferredEpisodes.length} 集</span>
     <h1>${esc(s.title)}</h1>
     ${s.description?`<p class="anime-detail-desc">${esc(s.description)}</p>`:''}
     <div class="anime-detail-actions">${resume}<a class="button" href="${esc(s.sourceUrl)}" target="_blank" rel="noopener noreferrer">${animeIcon('globe')}源站页面</a><button type="button" class="button danger" data-anime="series-delete" data-id="${s.id}">${animeIcon('trash')}移除</button></div>
    </div>
   </section>
   <section class="anime-panel" aria-label="选集">
    <div class="section-heading"><div><h2>选集</h2><p data-anime="road-hint">${roads.length>1?`当前 ${esc(preferredRoad)} · ${preferredEpisodes.length} 集；`:''}点击任意一集开始播放，进度会自动保存。</p></div><button type="button" class="button compact" data-anime="series-refresh" data-id="${s.id}">${animeIcon('spark')}检查更新</button></div>
    ${roadTabs}
    ${episodes.length?episodeToolsMarkup(false):''}
    <div class="anime-episode-grid" id="anime-episode-grid" data-anime="episodes">${episodeButtons||'<p class="anime-note">这部番剧还没有解析到选集。</p>'}</div>
    <div class="anime-ep-empty" data-anime="ep-empty" hidden><strong>没有找到匹配的剧集</strong><span>试试输入集数编号或清空筛选关键词</span></div>
   </section>
  </div>`;
 }

 /* ---------- player ---------- */
 async function play(id,params,isCurrent){
  const episodeId=Number(id);
  const seriesId=Number(params.get('series'))||0;
  let series=null,episodes=[];
  if(!Number.isSafeInteger(episodeId)||episodeId<=0)throw new Error('剧集编号无效');
  if(seriesId){try{const d=await api(`/anime/series/${seriesId}`,{},isCurrent);series=d.series;episodes=d.episodes||[];}catch{}}
  if(!isCurrent())return '';
  // An optional route hint is not the episode's identity. Deep links and
  // mismatched series hints use the owner-scoped local context endpoint.
  if(!series||!episodes.some(e=>Number(e.id)===episodeId)){
   const d=await api(`/anime/episodes/${episodeId}/context`,{},isCurrent);
   if(!isCurrent())return '';
   series=d.series;episodes=d.episodes||[];
   if(!series||!episodes.some(e=>Number(e.id)===episodeId))throw new Error('剧集不存在或选集已更新');
  }
  if(!isCurrent())return '';
  episodes=episodes.map(overlayCheckpoint);
  A.currentSeries=series;A.currentEpisodes=episodes;A.epFilterQuery='';A.shortcutsOpen=false;
  A.loopSingle=readPref('metube-anime-loop','false')==='true';
  A.autoNextEnabled=readPref('metube-anime-autonext','true')!=='false';
  let savedRate=1;try{savedRate=Number(localStorage.getItem('metube-anime-rate'))||1;}catch{}
  const current=episodes.find(e=>e.id===episodeId)||null;
  A.currentEpisode=current;
  const backHref=series?`#animeDetail/${series.id}`:'#anime';
  const title=current?current.episodeName:(series?series.title:'番剧播放');
  const currentRoad=current?(current.roadName||'播放线路1'):'';
  const sideEpisodes=episodes.filter(e=>!currentRoad||(e.roadName||'播放线路1')===currentRoad);
  const curSideIdx=sideEpisodes.findIndex(e=>e.id===episodeId);
  const prevEp=curSideIdx>0?sideEpisodes[curSideIdx-1]:null;
  const nextEp=curSideIdx>=0&&curSideIdx<sideEpisodes.length-1?sideEpisodes[curSideIdx+1]:null;
  const roads=[...new Set(episodes.map(episodeRoad))];
  const sideRoads=roads.length>1?`<div class="anime-road-tabs anime-side-roads" role="tablist" aria-label="浏览播放线路">${roads.map(road=>`<button type="button" role="tab" class="anime-road-tab${road===currentRoad?' active':''}" data-anime="road" data-road="${esc(road)}" aria-selected="${road===currentRoad}" aria-controls="anime-side-episodes">${esc(road)}<span class="anime-road-count">${episodes.filter(e=>episodeRoad(e)===road).length}</span></button>`).join('')}</div>`:'';
  const epList=episodes.map((e,idx)=>`<button type="button" class="anime-side-episode${e.id===episodeId?' active is-current':''}" data-anime="play" data-id="${e.id}" data-order="${idx}" data-road="${esc(episodeRoad(e))}" data-episode-name="${esc(e.episodeName)}" data-series="${series?series.id:''}" ${e.id===episodeId?'aria-current="true"':''} ${currentRoad&&episodeRoad(e)!==currentRoad?'hidden':''}><span>${esc(e.episodeName)}</span><small data-anime="episode-progress">${esc(progressLabel(e))}</small>${Number(e.duration)>0&&Number(e.progress)>0?`<progress class="anime-episode-bar" value="${pct(e.progress,e.duration)}" max="100" aria-label="观看进度"></progress>`:''}</button>`).join('');
  return `<div class="anime-page anime-play-page">
   <a class="back-link" href="${backHref}">${animeIcon('left')}${series?'返回 '+esc(series.title):'返回看动漫'}</a>
   <div class="anime-play-layout${episodes.length?' has-side':''}">
    <section class="anime-play-main">
     <div class="anime-player-wrap" data-anime="player-wrap">
      <video id="anime-player" controls playsinline preload="metadata"></video>
      <div class="anime-danmaku-layer" data-anime="danmaku-layer" aria-hidden="true"></div>
      <div class="anime-osd" data-anime="osd" role="status" aria-live="polite" aria-atomic="true" hidden><span class="anime-osd-icon" data-anime="osd-icon"></span><span class="anime-osd-text" data-anime="osd-text"></span></div>
      ${shortcutsPopoverMarkup()}
      <aside class="anime-next-card" data-anime="next-card" hidden aria-label="自动连播"><div><strong>即将播放下一集</strong><span data-anime="next-title"></span><small data-anime="next-count" role="status"></small></div><div class="anime-next-actions"><button type="button" class="button compact" data-anime="cancel-next">取消</button><button type="button" class="button primary compact" data-anime="play-next-now">立即播放</button></div></aside>
      <div class="anime-player-status" data-anime="status" role="status"><span class="anime-spinner" aria-hidden="true"></span><span data-anime="status-text">正在解析视频地址…</span></div>
      <div class="anime-player-error" data-anime="error" hidden>
       <p data-anime="error-text">解析失败。</p>
       <div class="anime-player-error-actions"><button type="button" class="button primary" data-anime="retry">${animeIcon('play')}重试</button><a class="button" data-anime="open-page" href="#" target="_blank" rel="noopener noreferrer">${animeIcon('globe')}在浏览器打开</a></div>
      </div>
     </div>
     <div class="player-toolbar" aria-label="播放设置">
      <div class="player-toolbar-group"><span class="anime-now-playing" data-anime="now">${esc(title)}</span></div>
      <div class="player-toolbar-group anime-toolbar-actions">
       <button type="button" class="button compact anime-toolbar-btn" data-anime="prev-ep" data-id="${prevEp?prevEp.id:''}" ${prevEp?'':'disabled'} title="上一集 ([)" aria-label="上一集">${animeIcon('left')}<span class="anime-toolbar-label">上一集</span></button>
       <button type="button" class="button compact anime-toolbar-btn" data-anime="next-ep" data-id="${nextEp?nextEp.id:''}" ${nextEp?'':'disabled'} title="下一集 (])" aria-label="下一集"><span class="anime-toolbar-label">下一集</span>${animeIcon('right')}</button>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="loop" aria-pressed="${A.loopSingle}" title="${A.loopSingle?'关闭单集循环 (R)':'单集循环 (R)'}" aria-label="单集循环">${animeIcon('repeat')}</button>
       <button type="button" class="button compact anime-toolbar-btn" data-anime="autonext-toggle" aria-pressed="${A.autoNextEnabled}" title="${A.autoNextEnabled?'关闭自动连播':'开启自动连播'}" aria-label="自动连播">${animeIcon('play')}<span class="anime-toolbar-label">连播</span></button>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="snapshot" title="原画截帧 PNG (S)" aria-label="原画截帧">${animeIcon('camera')}</button>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="pip" title="画中画小窗 (P)" aria-label="画中画">${toolIcon('pip')}</button>
       <label class="speed-option"><span>倍速</span><select data-anime="rate" aria-label="播放速度">${[.5,.75,1,1.25,1.5,1.75,2].map(r=>`<option value="${r}"${r===savedRate?' selected':''}>${r===1?'正常':r+'×'}</option>`).join('')}</select></label>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="theater" aria-label="切换影院模式" aria-pressed="false" title="影院模式 (T)">${animeIcon('film')}</button>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="fullscreen" aria-label="全屏播放" title="全屏 (F)">${animeIcon('expand')}</button>
       <button type="button" class="icon-button anime-toolbar-btn" data-anime="shortcuts" aria-label="快捷键说明" aria-pressed="false" aria-expanded="false" title="快捷键 (?)">${animeIcon('spark')}</button>
      </div>
     </div>
     ${window.meTubeSubtitles?.markup()||''}
     <div class="anime-danmaku-bar" aria-label="弹幕">
      <button type="button" class="icon-button" data-anime="danmaku-toggle" aria-pressed="true" title="弹幕开关" aria-label="弹幕开关">${animeIcon('spark')}</button>
      <input class="danmaku-input" data-anime="danmaku-input" maxlength="60" placeholder="发一条本地弹幕，回车发送" aria-label="弹幕内容" autocomplete="off">
      <button type="button" class="button primary compact" data-anime="danmaku-send">${animeIcon('spark')}发送</button>
      <span class="anime-danmaku-hint">弹幕只保存在本机浏览器</span>
     </div>
     <div class="anime-resume-row"><div class="resume-note" data-anime="resume" role="status">${finished(current)?'本集已看完，将从头播放。':current&&current.progress>0?`上次看到 ${timeText(current.progress)}`:'准备播放。'}</div><button type="button" class="button compact" data-anime="restart" ${current?.progress>0?'':'hidden'}>从头播放</button></div>
    </section>
    ${episodes.length?`<aside class="anime-play-side"><div class="section-heading"><div><h2>选集</h2><p>${series?esc(series.title):''}${currentRoad?' · 正在播放 '+esc(currentRoad):''}</p></div></div>${sideRoads}${episodeToolsMarkup(true)}<div class="anime-side-list" id="anime-side-episodes">${epList}</div><div class="anime-ep-empty" data-anime="ep-empty" hidden><strong>没有匹配的剧集</strong><span>试试其他集数编号</span></div></aside>`:''}
   </div>
  </div>`;
 }

 function onSettingsChange(e){
  const el=e.target;if(!el)return;
  if(el.dataset&&el.dataset.anime==='rule-toggle'){toggleRule(el);return;}
  if(el.dataset&&el.dataset.field==='mode'&&el.closest('#anime-rule-dialog')){syncModeVisibility(el.closest('#anime-rule-dialog'));}
 }

 /* ---------- binding ---------- */
 function bind(route,id,params){
  const root=$('#main');if(!root)return;
  const onFilterInput=e=>{const t=e.target;if(t?.dataset?.anime==='ep-filter'){A.epFilterQuery=t.value||'';applyEpisodeFilterAndSort(root);}};
  root.addEventListener('click',onClick);
  root.addEventListener('change',onSettingsChange);
  root.addEventListener('input',onFilterInput);
  root.addEventListener('error',onImageError,true);
  const form=root.querySelector('[data-anime="search-form"]');
  if(form)form.addEventListener('submit',onSearch);
  const ruleSel=root.querySelector('select[name="ruleId"]');
  if(ruleSel)ruleSel.addEventListener('change',loadDiscover);
  if(route==='anime'&&!window.meTubeCleanPreview)loadDiscover();
  const fileInput=root.querySelector('#anime-rule-file');
  if(fileInput)fileInput.addEventListener('change',onFile);
  const ruleDialog=root.querySelector('#anime-rule-dialog');
  const onRuleCancel=e=>{if(ruleDialogSave?.dialog===ruleDialog)e.preventDefault();};
  const onRuleClose=()=>{if(ruleDialog&&!ruleDialog.open)invalidateRuleDialog(ruleDialog,true);};
  ruleDialog?.addEventListener('cancel',onRuleCancel);
  ruleDialog?.addEventListener('close',onRuleClose);
  let cleanupSubtitles=()=>{};
  if(route==='animePlay'){
   cleanupSubtitles=window.meTubeSubtitles?.bind(root.querySelector('#anime-player'),root,window,window.meTubeTimedTextPrefs?.forMedia('anime',state.user?.id,Number(id)))||(()=>{});
   startPlayer(Number(id),params);
   const di=root.querySelector('[data-anime="danmaku-input"]');
   if(di)di.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendDanmaku();}});
   applyEpisodeFilterAndSort(root,{scrollCurrent:true});
  }
  if(route==='animeDetail')applyEpisodeFilterAndSort(root);
  A.cleanup=()=>{root.removeEventListener('click',onClick);root.removeEventListener('change',onSettingsChange);root.removeEventListener('input',onFilterInput);root.removeEventListener('error',onImageError,true);if(form)form.removeEventListener('submit',onSearch);if(ruleSel)ruleSel.removeEventListener('change',loadDiscover);if(fileInput)fileInput.removeEventListener('change',onFile);if(ruleDialog){ruleDialog.removeEventListener('cancel',onRuleCancel);ruleDialog.removeEventListener('close',onRuleClose);invalidateRuleDialog(ruleDialog,false);if(ruleDialog.open)ruleDialog.close();}cleanupSubtitles();teardownPlayer();};
 }

 function onClick(e){
  const el=e.target.closest('[data-anime]');if(!el)return;
  const action=el.dataset.anime;
  if(action==='rule-import'){openRuleDialog(null,el);}
  else if(action==='rule-update'){const r=A.rules.find(x=>String(x.id)===String(el.dataset.id));openRuleDialog(r||{id:el.dataset.id,name:el.dataset.name},el);}
  else if(action==='rule-close'){const d=$('#anime-rule-dialog');if(d&&ruleDialogSave?.dialog!==d)d.close();}
  else if(action==='tab-visual'){switchDialogTab('visual');}
  else if(action==='tab-json'){switchDialogTab('json');}
  else if(action==='rule-save'){saveRule();}
  else if(action==='rule-test-draft'){testDraftRule(el);}
  else if(action==='rule-test'){testExistingRule(el);}
  else if(action==='rule-export'){exportRule(el);}
  else if(action==='rule-restore'){restoreDefaultRules(el);}
  else if(action==='rule-delete')deleteRule(el);
  else if(action==='series-refresh')refreshSeries(el.dataset.id,el);
  else if(action==='open-series')openSeries(Number(el.dataset.index),el);
  else if(action==='open-discover')openDiscover(Number(el.dataset.index),el);
  else if(action==='discover-refresh')loadDiscover();
  else if(action==='series-delete')deleteSeries(el.dataset.id);
  else if(action==='road'){const root=$('#main');root.querySelectorAll('.anime-road-tab').forEach(t=>{const on=t===el;t.classList.toggle('active',on);t.setAttribute('aria-selected',String(on));});applyEpisodeFilterAndSort(root,{road:el.dataset.road});}
  else if(action==='ep-sort'){A.epSortOrder=A.epSortOrder==='desc'?'asc':'desc';applyEpisodeFilterAndSort($('#main'),{scrollCurrent:true});}
  else if(action==='play'){const sid=el.dataset.series||(A.currentSeries?A.currentSeries.id:'');location.hash=`#animePlay/${el.dataset.id}${sid?'?series='+sid:''}`;}
  else if(action==='prev-ep')goRelativeEpisode(-1);
  else if(action==='next-ep')goRelativeEpisode(1);
  else if(action==='cancel-next')cancelAutoNext();
  else if(action==='restart'){const v=A.playerNode;if(v&&Number.isFinite(v.duration)&&v.duration>0){cancelAutoNext();v.currentTime=0;A.saveProgress?.({force:true});void v.play?.().catch?.(()=>{});}}
  else if(action==='play-next-now')continueAutoNext();
  else if(action==='loop')toggleLoop();
  else if(action==='autonext-toggle')toggleAutoNext();
  else if(action==='snapshot')void takeSnapshot();
  else if(action==='pip')void togglePictureInPicture();
  else if(action==='shortcuts')toggleShortcuts();
  else if(action==='shortcuts-close')toggleShortcuts(false);
  else if(action==='retry'){A.lastEpisodeId=0;startPlayer(currentEpisodeId(),new URLSearchParams(location.hash.split('?')[1]||''));}
  else if(action==='theater')toggleTheater();
  else if(action==='fullscreen')void toggleFullscreen();
  else if(action==='danmaku-toggle'){const on=el.getAttribute('aria-pressed')!=='true';el.setAttribute('aria-pressed',String(on));const layer=$('#main [data-anime="danmaku-layer"]');if(layer)layer.hidden=!on;A.danmakuOn=on;A.danmakuResync?.();showOsd(on?'弹幕已开启':'弹幕已隐藏','spark');}
  else if(action==='danmaku-send')sendDanmaku();
 }

 function onImageError(e){
  const img=e.target;
  if(!img||img.tagName!=='IMG'||!img.classList.contains('anime-cover'))return;
  const box=img.closest('.anime-card-media,.anime-detail-cover');
  if(!box||box.classList.contains('cover-missing'))return;
  box.classList.add('cover-missing');
  img.hidden=true;
 }

 function currentEpisodeId(){const m=location.hash.match(/#animePlay\/(\d+)/);return m?Number(m[1]):0;}

 async function onSearch(e){
  e.preventDefault();
  const form=e.currentTarget;const raw=form.ruleId.value;const keyword=form.keyword.value.trim();
  const box=$('#main [data-anime="results"]');if(!box)return;
  if(!raw){toast('请先添加并启用片源',true);return;}
  if(!keyword){toast('请输入番剧关键词',true);return;}
  const button=form.querySelector?.('button[type="submit"]');
  const seq=++A.searchSeq;
  box.setAttribute?.('aria-busy','true');
  box.innerHTML=`<div class="anime-grid" aria-hidden="true">${skeletonGrid(6)}</div><div class="anime-loading"><span class="anime-spinner"></span>正在搜索「${esc(keyword)}」…</div>`;
  busyButton(button,true,'搜索中…');
  try{
   const data=raw==='0'
     ? await api('/anime/search-all?keyword='+encodeURIComponent(keyword))
     : {items:await api('/anime/search',json('POST',{ruleId:Number(raw),keyword})),sources:null};
   if(seq!==A.searchSeq)return;
   const items=Array.isArray(data)?data:(data.items||[]);
   A.searchResults=items;
   const strip=sourceStrip(data?.sources);
   box.innerHTML=strip+resultMeta(keyword,items.length,data?.sources)+(items.length?`<div class="anime-grid">${items.map(resultCard).join('')}</div>`:`<div class="anime-empty">${animeIcon('spark')}<h3>没有搜到结果</h3><p>换个关键词，或看上面每个源的具体原因。</p></div>`);
  }catch(err){
   if(seq!==A.searchSeq)return;
   box.innerHTML=`<div class="anime-empty anime-error">${animeIcon('close')}<h3>搜索失败</h3><p>${esc(err.message)}</p></div>`;
  }finally{
   if(seq===A.searchSeq){busyButton(button,false);box.removeAttribute?.('aria-busy');}
  }
 }

 async function openSeries(index,trigger){openItem(A.searchResults[index],trigger);}
 async function openDiscover(index,trigger){openItem((A.discoverResults||[])[index],trigger);}
 async function openItem(item,trigger){
  if(!item)return;
  if(trigger&&trigger.classList?.contains('is-busy'))return;
  const seq=++A.openSeq;
  busyCard(trigger,true);
  toast('正在解析选集…');
  try{
   const data=await api('/anime/series',json('POST',{ruleId:item.ruleId,title:item.title,cover:item.cover,description:item.description||'',sourceUrl:item.sourceUrl}));
   if(seq!==A.openSeq)return;
   location.hash=`#animeDetail/${data.series.id}`;
  }catch(err){if(seq===A.openSeq)toast(err.message||'打开番剧失败',true);}
  finally{busyCard(trigger,false);}
 }

 async function loadDiscover(){
  const grid=$('#main [data-anime="discover-grid"]');if(!grid)return;
  const sel=$('#main select[name="ruleId"]');const raw=sel?sel.value:'0';
  if(raw===''){grid.innerHTML='';return;}
  const ruleId=Number(raw);
  const button=$('#main [data-anime="discover-refresh"]');
  const seq=++A.discoverSeq;
  const changed=A.discoverRuleId!==raw;
  A.discoverRuleId=raw;
  grid.setAttribute('aria-busy','true');
  if(changed||!grid.querySelector('.anime-card'))grid.innerHTML=skeletonGrid(8)+`<div class="anime-loading"><span class="anime-spinner"></span>正在加载源站更新…</div>`;
  else grid.classList.add('is-refreshing');
  busyButton(button,true,'刷新中…');
  try{
   const data=raw==='0'
     ? await api('/anime/discover-all')
     : {items:await api('/anime/discover?ruleId='+ruleId),sources:null};
   if(seq!==A.discoverSeq)return;
   const items=data.items||[];
   A.discoverResults=items;
   const strip=sourceStrip(data.sources);
   grid.innerHTML=strip+discoverMeta(items.length,data.sources)+(items.length?items.map(discoverCard).join(''):`<div class="anime-empty">${animeIcon('film')}<h3>暂无更新</h3><p>看上面每个源的原因：超时会写超时，选择器不匹配会写没有匹配到卡片。</p></div>`);
  }catch(err){
   if(seq!==A.discoverSeq)return;
   grid.innerHTML=`<div class="anime-empty anime-error">${animeIcon('close')}<h3>加载失败</h3><p>${esc(err.message)}</p><button type="button" class="button" data-anime="discover-refresh">重新尝试</button><a class="button" href="#settings">检查片源设置</a></div>`;
  }finally{
   if(seq===A.discoverSeq){busyButton(button,false);grid.removeAttribute('aria-busy');grid.classList.remove('is-refreshing');}
  }
 }

 function toPortableSource(r){
  const out={
   schema:'metube-anime-source/v1',
   name:r.name||'',
   version:r.version||'1.0',
   mode:(r.searchMode&&r.chapterMode&&r.searchMode===r.chapterMode)?r.searchMode:undefined,
   searchMode:r.searchMode||'auto',
   chapterMode:r.chapterMode||'auto',
   baseUrl:r.baseUrl||'',
   searchUrl:r.searchUrl||'',
   enabled:r.enabled!==false
  };
  if(r.searchList)out.listSelector=r.searchList;
  if(r.searchName)out.titleSelector=r.searchName;
  if(r.searchResult)out.linkSelector=r.searchResult;
  if(r.chapterRoads)out.lineSelector=r.chapterRoads;
  if(r.chapterResult)out.episodeSelector=r.chapterResult;
  if(r.referer)out.referer=r.referer;
  if(r.userAgent)out.userAgent=r.userAgent;
  if(r.searchApiConfig){try{out.searchApiConfig=JSON.parse(r.searchApiConfig);}catch{out.searchApiConfig=r.searchApiConfig;}}
  if(r.chapterApiConfig){try{out.chapterApiConfig=JSON.parse(r.chapterApiConfig);}catch{out.chapterApiConfig=r.chapterApiConfig;}}
  Object.keys(out).forEach(k=>{if(out[k]===undefined)delete out[k];});
  return out;
 }

 function modeHintText(mode){
  if(mode==='auto')return '自适应模式会自动识别常见番剧详情页、海报与播放选集链接，无需手写 CSS 或 XPath。';
  if(mode==='maccms')return '标准 VOD JSON 接口（MacCMS v10 等 /api.php/provide/vod/），直接拉取目录、搜索与播单。';
  if(mode==='css')return 'CSS 选择器模式：填写列表容器、线路容器等 CSS 选择器，字段留空时自动提取标题和链接。';
  if(mode==='api')return '自定义 JSON API 模式：使用下方 searchApiConfig / chapterApiConfig JSONPath 映射。';
  return 'XPath 选择器模式：精准匹配结构固定站点（如 /self:: 分支语法）。';
 }

 function syncModeVisibility(d){
  if(!d)return;
  const mode=(d.querySelector('[data-field="mode"]')?.value)||'auto';
  const selBox=d.querySelector('[data-anime="selector-fields"]');
  const apiBox=d.querySelector('[data-anime="api-fields"]');
  const hint=d.querySelector('[data-anime="mode-hint"]');
  if(selBox)selBox.hidden=(mode!=='css'&&mode!=='xpath');
  if(apiBox)apiBox.hidden=(mode!=='api');
  if(hint)hint.textContent=modeHintText(mode);
 }

 function fillVisualForm(d,obj){
  const set=(f,v)=>{const el=d.querySelector(`[data-field="${f}"]`);if(el)el.value=v??'';};
  const sMode=obj?.searchMode||obj?.mode||'auto';
  set('name',obj?.name||'');
  set('mode',sMode);
  set('baseUrl',obj?.baseUrl||obj?.baseURL||'');
  set('searchUrl',obj?.searchUrl||obj?.searchURL||'');
  set('searchList',obj?.listSelector||obj?.searchList||'');
  set('searchName',obj?.titleSelector||obj?.searchName||'');
  set('searchResult',obj?.linkSelector||obj?.searchResult||'');
  set('chapterRoads',obj?.lineSelector||obj?.chapterRoads||'');
  set('chapterResult',obj?.episodeSelector||obj?.chapterResult||'');
  set('referer',obj?.referer||'');
  set('userAgent',obj?.userAgent||'');
  set('version',obj?.version||'');
  const sApi=obj?.searchApiConfig;
  const cApi=obj?.chapterApiConfig;
  set('searchApiConfig',typeof sApi==='string'?sApi:(sApi?JSON.stringify(sApi,null,2):''));
  set('chapterApiConfig',typeof cApi==='string'?cApi:(cApi?JSON.stringify(cApi,null,2):''));
  syncModeVisibility(d);
 }

 function readVisualPayload(d){
  const get=f=>(d.querySelector(`[data-field="${f}"]`)?.value||'').trim();
  const mode=get('mode')||'auto';
  const payload={
   schema:'metube-anime-source/v1',
   name:get('name'),
   version:get('version')||'1.0',
   mode,
   searchMode:mode,
   chapterMode:d.dataset.ruleChapterMode&&d.dataset.ruleSearchMode===mode?d.dataset.ruleChapterMode:mode,
   baseUrl:get('baseUrl'),
   searchUrl:get('searchUrl')
  };
  if(d.dataset.ruleEnabled!==undefined)payload.enabled=d.dataset.ruleEnabled!=='false';
  const sl=get('searchList'),sn=get('searchName'),sr=get('searchResult'),cr=get('chapterRoads'),ce=get('chapterResult');
  if(sl)payload.listSelector=sl;
  if(sn)payload.titleSelector=sn;
  if(sr)payload.linkSelector=sr;
  if(cr)payload.lineSelector=cr;
  if(ce)payload.episodeSelector=ce;
  const ref=get('referer'),ua=get('userAgent');
  if(ref)payload.referer=ref;
  if(ua)payload.userAgent=ua;
  const sApi=get('searchApiConfig'),cApi=get('chapterApiConfig');
  if(sApi){try{payload.searchApiConfig=JSON.parse(sApi);}catch{throw new Error('searchApiConfig JSON 格式不正确');}}
  if(cApi){try{payload.chapterApiConfig=JSON.parse(cApi);}catch{throw new Error('chapterApiConfig JSON 格式不正确');}}
  return payload;
 }

 function activeDialogTab(d){
  const jp=d?.querySelector('[data-anime="json-pane"]');
  return jp&&!jp.hidden?'json':'visual';
 }

 function switchDialogTab(tab){
  const d=$('#anime-rule-dialog');if(!d)return;
  const errEl=d.querySelector('[data-anime="rule-error"]');if(errEl)errEl.hidden=true;
  const vp=d.querySelector('[data-anime="visual-pane"]');
  const jp=d.querySelector('[data-anime="json-pane"]');
  const tv=d.querySelector('[data-anime="tab-visual"]');
  const tj=d.querySelector('[data-anime="tab-json"]');
  const ta=d.querySelector('[data-anime="rule-json"]');
  if(tab==='json'){
   try{if(ta&&activeDialogTab(d)==='visual'){ta.value=JSON.stringify(readVisualPayload(d),null,2);}}catch{}
   if(vp)vp.hidden=true;if(jp)jp.hidden=false;
   if(tv){tv.classList.remove('active');tv.setAttribute('aria-selected','false');}
   if(tj){tj.classList.add('active');tj.setAttribute('aria-selected','true');}
  }else{
   if(ta&&ta.value.trim()){
    try{const parsed=JSON.parse(ta.value.trim());fillVisualForm(d,parsed);}
    catch{if(errEl){errEl.textContent='JSON 格式有误，请修正后再切换回可视化视图。';errEl.hidden=false;}return;}
   }
   if(vp)vp.hidden=false;if(jp)jp.hidden=true;
   if(tv){tv.classList.add('active');tv.setAttribute('aria-selected','true');}
   if(tj){tj.classList.remove('active');tj.setAttribute('aria-selected','false');}
  }
 }

 function ruleDialogCurrent(d){
  const serial=ruleDialogSerial,scope=scopeNow();
  return ()=>scope!==null&&scope===scopeNow()&&serial===ruleDialogSerial&&d.open&&d.isConnected&&$('#anime-rule-dialog')===d;
 }
 function invalidateRuleDialog(d,restoreFocus){
  ruleDialogSerial++;ruleFileSerial++;
  if(ruleDialogProbe?.dialog===d){const job=ruleDialogProbe;ruleDialogProbe=null;job.controller.abort();busyButton(job.button,false);}
  if(ruleDialogSave?.dialog===d){const job=ruleDialogSave;ruleDialogSave=null;job.release();}
  const trigger=ruleDialogTrigger;ruleDialogTrigger=null;
  if(restoreFocus&&trigger?.isConnected)trigger.focus({preventScroll:true});
 }
 function openRuleDialog(rule,trigger){
  const d=$('#anime-rule-dialog');if(!d||d.open)return;
  invalidateRuleDialog(d,false);
  ruleDialogTrigger=trigger||document.activeElement;
  const file=d.querySelector('#anime-rule-file');if(file)file.value='';
  const t=d.querySelector('[data-anime="rule-dialog-title"]');
  const b=d.querySelector('[data-anime="rule-save-text"]');
  const n=d.querySelector('[data-anime="rule-dialog-note"]');
  const ta=d.querySelector('[data-anime="rule-json"]');
  const errEl=d.querySelector('[data-anime="rule-error"]');
  const resEl=d.querySelector('[data-anime="test-result"]');
  const fnEl=d.querySelector('[data-anime="filename"]');
  if(errEl)errEl.hidden=true;
  if(resEl)resEl.hidden=true;
  if(fnEl)fnEl.textContent='未选择文件';
  if(rule&&rule.id){
   d.dataset.ruleId=String(rule.id);
   d.dataset.ruleEnabled=String(rule.enabled!==false);
   d.dataset.ruleSearchMode=rule.searchMode||'xpath';
   d.dataset.ruleChapterMode=rule.chapterMode||'xpath';
   if(t)t.textContent='编辑片源 · '+rule.name;
   if(b)b.textContent='原位保存';
   if(n)n.textContent='修改后将原位更新该片源，已收藏番剧与观看进度全部保留。';
   const portable=toPortableSource(rule);
   fillVisualForm(d,portable);
   if(ta)ta.value=JSON.stringify(portable,null,2);
  }else{
   delete d.dataset.ruleId;
   delete d.dataset.ruleEnabled;
   delete d.dataset.ruleSearchMode;
   delete d.dataset.ruleChapterMode;
   if(t)t.textContent='新建番剧片源';
   if(b)b.textContent='保存片源';
   if(n)n.textContent='填写站点地址与解析模式，或切换到 JSON 视图导入片源配置。';
   fillVisualForm(d,{mode:'auto'});
   if(ta)ta.value='';
  }
  const adv=d.querySelector('.anime-dialog-advanced');if(adv)adv.open=false;
  switchDialogTab('visual');
  d.showModal();
  d.querySelector('[data-field="name"]')?.focus({preventScroll:true});
 }

 function buildPayloadFromDialog(d){
  if(activeDialogTab(d)==='json'){
   const raw=(d.querySelector('[data-anime="rule-json"]')?.value||'').trim();
   if(!raw)throw new Error('请填写片源 JSON 或切换到可视化配置。');
   try{return JSON.parse(raw);}catch{throw new Error('JSON 格式不正确，请检查后重试。');}
  }
  return readVisualPayload(d);
 }

 async function saveRule(){
  const d=$('#anime-rule-dialog');if(!d?.open||ruleDialogSave)return;
  const current=ruleDialogCurrent(d);
  const errEl=d.querySelector('[data-anime="rule-error"]');if(errEl)errEl.hidden=true;
  let parsed;
  try{parsed=buildPayloadFromDialog(d);}
  catch(err){if(errEl){errEl.textContent=err.message;errEl.hidden=false;}return;}
  const editId=d.dataset.ruleId;
  const button=d.querySelector('[data-anime="rule-save"]');
  if(ruleDialogProbe?.dialog===d){const old=ruleDialogProbe;ruleDialogProbe=null;old.controller.abort();busyButton(old.button,false);}
  const locked=[...d.querySelectorAll('button,input,textarea,select')].filter(el=>el!==button).map(el=>[el,el.disabled]);
  for(const [el] of locked)el.disabled=true;
  d.setAttribute('aria-busy','true');busyButton(button,true,editId?'保存中…':'导入中…');
  const job={dialog:d,release(){for(const [el,disabled] of locked)el.disabled=disabled;d.removeAttribute('aria-busy');busyButton(button,false);}};
  ruleDialogSave=job;
  try{
   await api(editId?`/anime/rules/${Number(editId)}`:'/anime/rules',json(editId?'PUT':'POST',parsed),current);
   if(!current())return;
   toast(editId?'片源已原位保存，追番和进度保留':'片源已添加');
   d.close();render();
  }catch(err){if(current()&&errEl){errEl.textContent=err.message||'保存失败';errEl.hidden=false;}}
  finally{if(ruleDialogSave===job){ruleDialogSave=null;job.release();}}
 }

 async function testDraftRule(button){
  const d=$('#anime-rule-dialog');if(!d?.open||ruleDialogSave||ruleDialogProbe)return;
  const current=ruleDialogCurrent(d);
  const errEl=d.querySelector('[data-anime="rule-error"]');if(errEl)errEl.hidden=true;
  const resEl=d.querySelector('[data-anime="test-result"]');if(resEl)resEl.hidden=true;
  let parsed;
  try{parsed=buildPayloadFromDialog(d);}
  catch(err){if(errEl){errEl.textContent=err.message;errEl.hidden=false;}return;}
  const controller=new AbortController(),job={dialog:d,button,controller};ruleDialogProbe=job;
  busyButton(button,true,'体检中…');
  try{
   const rep=await api('/anime/rules/test',{...json('POST',parsed),signal:controller.signal},current);
   if(!current()||ruleDialogProbe!==job)return;
   if(resEl){
    const dMsg=rep.discover?.ok?`首页发现 ${rep.discover.count} 条 (${rep.discover.elapsedMs}ms)`:`发现未匹配 (${esc(rep.discover?.error||'无')})`;
    const sMsg=rep.search?.ok?`搜索「${esc(rep.keyword)}」${rep.search.count} 条 (${rep.search.elapsedMs}ms)`:`搜索失败 (${esc(rep.search?.error||'无')})`;
    const samples=[...(rep.search?.samples||[]),...(rep.discover?.samples||[])].slice(0,3);
    resEl.className='anime-test-result '+(rep.ok?'ok':'bad');
    resEl.innerHTML=`<strong>${rep.ok?'体检通过':'体检未通过'} · ${rep.elapsedMs}ms</strong><span>${dMsg} · ${sMsg}</span>${samples.length?`<small>样本：${samples.map(esc).join(' / ')}</small>`:''}`;
    resEl.hidden=false;
   }
  }catch(err){if(current()&&ruleDialogProbe===job&&errEl){errEl.textContent=err.message||'体检请求失败';errEl.hidden=false;}}
  finally{if(ruleDialogProbe===job){ruleDialogProbe=null;busyButton(button,false);}}
 }

 async function testExistingRule(button){
  const id=Number(button.dataset.id);
  const badge=$(`#main [data-health-id="${id}"]`);
  busyButton(button,true,'体检中…');
  try{
   const rep=await api(`/anime/rules/${id}/test`,json('POST',{}));
   if(badge){
    badge.className='anime-rule-health '+(rep.ok?'ok':'bad');
    const sCount=rep.search?.count||0,dCount=rep.discover?.count||0;
    badge.textContent=rep.ok?`可用 · 发现${dCount} / 搜索${sCount} · ${rep.elapsedMs}ms`:`异常 · ${rep.search?.error||rep.discover?.error||'不可达'}`;
   }
   toast(rep.ok?`「${rep.name}」可用 (${rep.elapsedMs}ms)`:`「${rep.name}」体检异常`,!rep.ok);
  }catch(err){
   if(badge){badge.className='anime-rule-health bad';badge.textContent=err.message||'体检失败';}
   toast(err.message||'体检失败',true);
  }finally{busyButton(button,false);}
 }

 async function toggleRule(checkbox){
  const id=Number(checkbox.dataset.id);
  const next=!!checkbox.checked;
  const row=checkbox.closest('.anime-rule-item');
  checkbox.disabled=true;
  try{
   await api(`/anime/rules/${id}/enabled`,json('PUT',{enabled:next}));
   const rule=A.rules.find(r=>r.id===id);if(rule)rule.enabled=next;
   if(row)row.classList.toggle('is-disabled',!next);
   const enabledCount=A.rules.filter(r=>r.enabled!==false).length;
   const stamp=$('#main .anime-rules-panel .screening-stamp');
   if(stamp)stamp.textContent=`${enabledCount}/${A.rules.length} 启用`;
   toast(next?'片源已启用':'片源已停用（追番数据已保留）');
  }catch(err){
   checkbox.checked=!next;
   toast(err.message||'状态切换失败',true);
  }finally{checkbox.disabled=false;}
 }

 function exportRule(button){
  const id=Number(button.dataset.id);
  const rule=A.rules.find(r=>r.id===id);if(!rule)return;
  const text=JSON.stringify(toPortableSource(rule),null,2);
  try{
   const blob=new Blob([text],{type:'application/json;charset=utf-8'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;a.download=`${(rule.name||'anime-source').replace(/[\\/:*?"<>|]+/g,'_')}.metube-source.json`;
   document.body.appendChild(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{}
  navigator.clipboard?.writeText(text).catch(()=>{});
  toast(`已导出「${rule.name}」MeTube 片源 JSON`);
 }

 async function restoreDefaultRules(button){
  busyButton(button,true,'恢复中…');
  try{
   const res=await api('/anime/rules/restore-defaults',json('POST',{}));
   const n=(res.restored||[]).length;
   toast(n?`已恢复 ${n} 个内置片源`:'全部内置片源均已在列表中');
   render();
  }catch(err){toast(err.message||'恢复内置片源失败',true);}
  finally{busyButton(button,false);}
 }

 function onFile(e){
  const file=e.target.files&&e.target.files[0];if(!file)return;
  const d=$('#anime-rule-dialog');if(!d?.open||ruleDialogSave)return;
  const current=ruleDialogCurrent(d),fileSerial=++ruleFileSerial;
  const nameEl=d.querySelector('[data-anime="filename"]');if(nameEl)nameEl.textContent=file.name;
  const reader=new FileReader();
  reader.onload=()=>{
   if(!current()||fileSerial!==ruleFileSerial)return;
   const text=String(reader.result||'');
   const ta=d.querySelector('[data-anime="rule-json"]');if(ta)ta.value=text;
   try{fillVisualForm(d,JSON.parse(text));}catch{}
  };
  reader.readAsText(file,'utf-8');
 }

 async function deleteRule(el){
  const id=Number(el.dataset.id);const name=el.dataset.name||'这个片源';
  let impact=null;
  try{impact=await api(`/anime/rules/${id}/impact`);}catch{}
  const owned=impact?impact.series:Number(el.dataset.owned||0);
  const eps=impact?impact.episodes:0;const prog=impact?impact.progress:0;
  const detail=impact?`该片源下的 ${owned} 部番剧、${eps} 个剧集和 ${prog} 条观看进度会一起被删除`
                     :`该片源下的 ${owned} 部番剧及其全部剧集、观看进度会一起被删除`;
  if(!confirm(`删除片源「${name}」？\n\n${detail}，且无法恢复。\n\n只是想暂不使用的话，请点「取消」，改用左侧开关「停用」。`))return;
  try{await api(`/anime/rules/${id}`,{method:'DELETE'});toast('片源已删除');render();}catch(err){toast(err.message,true);}
 }
 async function refreshSeries(id,button){
  if(button&&button.disabled)return;
  busyButton(button,true,'检查中…');
  toast('正在向源站检查新集…');
  try{const data=await api(`/anime/series/${Number(id)}/refresh`,json('POST',{}));toast(data.added?`发现 ${data.added} 个新集`:'已是最新，没有新集');render();}
  catch(err){toast(err.message||'检查更新失败',true);}
  finally{busyButton(button,false);}
 }
 async function deleteSeries(id){
  if(!confirm('从「我的番剧」移除这部番剧？观看进度会一并删除。'))return;
  try{await api(`/anime/series/${Number(id)}`,{method:'DELETE'});toast('已移除');location.hash='#anime';}catch(err){toast(err.message,true);}
 }

 function applyEpisodeFilterAndSort(root,options={}){
  if(!root||typeof root.querySelector!=='function')return;
  const activeRoad=(()=>{
   if(options.road)return options.road;
   const tabs=root.querySelectorAll?.('.anime-road-tab')||[];
   const cur=[...tabs].find(t=>t.classList?.contains('active'));
   return cur?cur.dataset?.road:(tabs[0]&&tabs[0].dataset?.road);
  })();
  const q=normEpQuery(A.epFilterQuery);
  const desc=A.epSortOrder==='desc';
  const grid=root.querySelector('#anime-episode-grid');
  const side=root.querySelector('.anime-side-list');
  const filterContainer=(container,itemSel,respectRoad)=>{
   if(!container)return {visible:0,total:0};
   const items=[...(container.querySelectorAll?.(itemSel)||[])];
   const ordered=items.slice().sort((a,b)=>{
    const oa=Number(a.dataset?.order??0),ob=Number(b.dataset?.order??0);
    return desc?ob-oa:oa-ob;
   });
   // Filtering must not detach hundreds of buttons or steal keyboard focus.
   const changed=ordered.some((el,i)=>el!==items[i]);
   let visible=0,roadTotal=0;
   const frag=changed&&typeof document.createDocumentFragment==='function'?document.createDocumentFragment():null;
   for(const el of ordered){
    const roadOk=!respectRoad||!activeRoad||el.dataset?.road===activeRoad;
    if(roadOk)roadTotal++;
    const hay=normEpQuery(el.dataset?.episodeName||(el.textContent||'')+' '+(el.title||''));
    const show=roadOk&&(!q||hay.includes(q));
    if(el.hidden===show)el.hidden=!show;
    if(show)visible++;
    if(frag)frag.appendChild(el);
   }
   if(frag&&frag.childNodes?.length)container.appendChild(frag);
   return {visible,total:respectRoad?roadTotal:items.length};
  };
  let stats={visible:0,total:0};
  if(grid)stats=filterContainer(grid,'.anime-episode',true);
  else if(side)stats=filterContainer(side,'.anime-side-episode',true);
  const emptyEl=root.querySelector('[data-anime="ep-empty"]');
  if(emptyEl)emptyEl.hidden=!(stats.total>0&&stats.visible===0);
  const countEl=root.querySelector('[data-anime="ep-count"]');
  if(countEl){const label=q?`${stats.visible} / ${stats.total} 集`:`共 ${stats.total} 集`;if(countEl.textContent!==label)countEl.textContent=label;}
  const sortBtn=root.querySelector('[data-anime="ep-sort"]');
  if(sortBtn){
   sortBtn.setAttribute?.('aria-pressed',String(desc));
   const textEl=sortBtn.querySelector?.('[data-anime="ep-sort-text"]');
   if(textEl)textEl.textContent=desc?'倒序':'正序';
   if(sortBtn.firstElementChild&&sortBtn.firstElementChild.tagName==='svg')sortBtn.firstElementChild.outerHTML=animeIcon(desc?'up':'down');
  }
  const hint=root.querySelector('[data-anime="road-hint"]');
  if(hint&&activeRoad){hint.textContent=`当前 ${activeRoad} · ${stats.total} 集；点击任意一集开始播放，进度会自动保存。`;}
  if(options.scrollCurrent&&side){
   const activeEp=side.querySelector?.('.anime-side-episode.active:not([hidden])');
   activeEp?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'smooth'});
  }
 }

 function showOsd(text,iconName='spark'){
  const root=$('#main');
  const osd=root?.querySelector?.('[data-anime="osd"]');
  if(!osd)return;
  const iconEl=osd.querySelector?.('[data-anime="osd-icon"]');
  const textEl=osd.querySelector?.('[data-anime="osd-text"]');
  if(iconEl)iconEl.innerHTML=toolIcon(iconName);
  if(textEl)textEl.textContent=String(text);
  clearTimeout(A.osdTimer);
  osd.hidden=false;
  osd.classList?.remove('is-leaving','is-visible');
  void osd.offsetWidth;
  osd.classList?.add('is-visible');
  A.osdTimer=setTimeout(()=>{
   osd.classList?.add('is-leaving');
   osd.classList?.remove('is-visible');
   A.osdTimer=setTimeout(()=>{osd.hidden=true;osd.classList?.remove('is-leaving');A.osdTimer=null;},220);
  },1600);
 }

 function goRelativeEpisode(dir){
  const curId=currentEpisodeId();
  const list=A.currentEpisodes||[];
  const cur=list.find(e=>e.id===curId);
  const road=cur?(cur.roadName||'播放线路1'):'';
  const roadList=list.filter(e=>!road||(e.roadName||'播放线路1')===road);
  const idx=roadList.findIndex(e=>e.id===curId);
  const target=idx>=0?roadList[idx+dir]:null;
  if(!target){showOsd(dir<0?'已经是第一集':'已经是最后一集','film');return false;}
  const sid=A.currentSeries?A.currentSeries.id:'';
  location.hash=`#animePlay/${target.id}${sid?'?series='+sid:''}`;
  return true;
 }

 function toggleLoop(){
  A.loopSingle=!A.loopSingle;
  if(A.loopSingle)cancelAutoNext();
  writePref('metube-anime-loop',A.loopSingle);
  const v=$('#anime-player');
  if(v)v.loop=A.loopSingle;
  const btn=$('#main [data-anime="loop"]');
  if(btn){
   btn.setAttribute?.('aria-pressed',String(A.loopSingle));
   btn.title=A.loopSingle?'关闭单集循环 (R)':'单集循环 (R)';
  }
  showOsd(A.loopSingle?'单集循环已开启':'单集循环已关闭','repeat');
 }

 function toggleAutoNext(){
  A.autoNextEnabled=!A.autoNextEnabled;
  if(!A.autoNextEnabled)cancelAutoNext();
  writePref('metube-anime-autonext',A.autoNextEnabled);
  const btn=$('#main [data-anime="autonext-toggle"]');
  if(btn){
   btn.setAttribute?.('aria-pressed',String(A.autoNextEnabled));
   btn.title=A.autoNextEnabled?'关闭自动连播':'开启自动连播';
  }
  showOsd(A.autoNextEnabled?'自动连播已开启':'自动连播已关闭','play');
 }

 async function takeSnapshot(){
  const v=A.playerNode,token=A.resolveToken;
  if(A.snapshotJob)return false;
  if(!v||(v.readyState!==undefined&&v.readyState<2)||!v.videoWidth||!v.videoHeight){
   toast('视频画面尚未就绪，请播放后再截帧',true);
   showOsd('画面未就绪','camera');
   return false;
  }
  const canvas=document.createElement('canvas');
  canvas.width=v.videoWidth;canvas.height=v.videoHeight;
  const ctx=canvas.getContext('2d');
  if(!ctx){toast('当前浏览器不支持截图画布',true);return false;}
  const job={};A.snapshotJob=job;
  const active=()=>token===A.resolveToken&&A.playerNode===v;
  try{
   ctx.drawImage(v,0,0,canvas.width,canvas.height);
   const seriesPart=String(A.currentSeries?.title||'MeTube').replace(/[\\/:*?"<>|]+/g,'_').trim().slice(0,40)||'MeTube';
   const epPart=String(A.currentEpisode?.episodeName||'ep').replace(/[\\/:*?"<>|]+/g,'_').trim().slice(0,28)||'ep';
   const sec=Math.max(0,Math.floor(Number(v.currentTime)||0));
   const stamp=`${String(Math.floor(sec/60)).padStart(2,'0')}-${String(sec%60).padStart(2,'0')}`;
   const filename=`${seriesPart}_${epPart}_${stamp}.png`;
   const triggerDownload=url=>{const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();};
   if(typeof canvas.toBlob==='function'){
    await new Promise((resolve,reject)=>{
     canvas.toBlob(blob=>{
      if(!active()){resolve();return;}
      if(!blob){reject(new Error('PNG 编码失败'));return;}
      const url=URL.createObjectURL(blob);
      triggerDownload(url);
      setTimeout(()=>URL.revokeObjectURL(url),1200);
      resolve();
     },'image/png');
    });
   }else{
    triggerDownload(canvas.toDataURL('image/png'));
   }
   if(!active())return false;
   toast(`已保存原画截图 ${filename}`);
   showOsd('已保存原画 PNG 截帧','camera');
   return true;
  }catch{
   if(active())toast('当前视频流暂时无法截帧，请稍后再试',true);
   return false;
  }finally{
   if(A.snapshotJob===job)A.snapshotJob=null;
   canvas.width=0;canvas.height=0;
  }
 }

 async function togglePictureInPicture(){
  const v=A.playerNode,token=A.resolveToken;if(!v||A.pipJob)return;
  const active=()=>token===A.resolveToken&&A.playerNode===v;
  if(!document.pictureInPictureEnabled||typeof v.requestPictureInPicture!=='function'||v.disablePictureInPicture){
   toast('当前浏览器暂不支持画中画',true);return;
  }
  const job={};A.pipJob=job;
  try{
   if(document.pictureInPictureElement===v){
    await document.exitPictureInPicture();
    if(active())showOsd('已退出画中画','pip');
   }else if(!document.pictureInPictureElement){
    await v.requestPictureInPicture();
    if(!active()&&document.pictureInPictureElement===v)await document.exitPictureInPicture();
    else if(active())showOsd('已开启画中画小窗','pip');
   }else if(active())toast('请先关闭其他视频的画中画');
  }catch{if(active())toast('未能开启画中画（请先开始播放）',true);}
  finally{if(A.pipJob===job)A.pipJob=null;}
 }

 function toggleTheater(){
  const wrap=$('#main [data-anime="player-wrap"]');
  const btn=$('#main [data-anime="theater"]');
  if(!wrap)return;
  const on=wrap.classList.toggle('is-theater');
  btn?.setAttribute?.('aria-pressed',String(on));
  document.body?.classList?.toggle('anime-theater',on);
  showOsd(on?'已进入影院宽屏':'已退出影院模式','film');
 }

 async function toggleFullscreen(){
  const wrap=$('#main [data-anime="player-wrap"]');
  const v=$('#anime-player');
  const target=wrap&&typeof wrap.requestFullscreen==='function'?wrap:v;
  if(!target)return;
  try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else await target.requestFullscreen?.();
  }catch{
   toast('未能切换全屏',true);
  }
 }

 function toggleShortcuts(force){
  const root=$('#main');if(!root)return;
  const pop=root.querySelector('[data-anime="shortcuts-pop"]');
  const btn=root.querySelector('[data-anime="shortcuts"]');
  if(!pop)return;
  const next=typeof force==='boolean'?force:!A.shortcutsOpen;
  A.shortcutsOpen=next;
  pop.hidden=!next;
  btn?.setAttribute?.('aria-pressed',String(next));
  btn?.setAttribute?.('aria-expanded',String(next));
 }

 function bindAnimeKeyboard(v){
  if(A.onKeyDown){document.removeEventListener?.('keydown',A.onKeyDown);A.onKeyDown=null;}
  A.onKeyDown=e=>{
   const target=e.target;
   if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||!location.hash.startsWith('#animePlay'))return;
   if(target?.isContentEditable||target?.closest?.('input,textarea,select,[contenteditable],dialog')||document.querySelector?.('dialog[open]'))return;
   if(target?.closest?.('button,a,[role="button"]')&&(e.key===' '||e.key==='Enter'))return;
   const lower=e.key.toLowerCase();
   if(e.repeat&&!['arrowleft','arrowright','j','l'].includes(lower))return;
   const seek=delta=>{if(!Number.isFinite(v.duration))return;v.currentTime=Math.max(0,Math.min(v.duration,(v.currentTime||0)+delta));showOsd(`${delta>0?'+':''}${delta} 秒`,delta<0?'left':'right');};
   const togglePlay=()=>{if(v.paused||v.ended){void v.play?.().catch?.(()=>{});showOsd('播放','play');}else{v.pause?.();showOsd('暂停','pause');}};
   let handled=true;
   if(e.key===' '||lower==='k')togglePlay();
   else if(e.key==='ArrowLeft')seek(-5);
   else if(e.key==='ArrowRight')seek(5);
   else if(lower==='j')seek(-10);
   else if(lower==='l')seek(10);
   else if(e.key==='[')goRelativeEpisode(-1);
   else if(e.key===']')goRelativeEpisode(1);
   else if(lower==='r')toggleLoop();
   else if(lower==='s')void takeSnapshot();
   else if(lower==='p')void togglePictureInPicture();
   else if(lower==='t')toggleTheater();
   else if(lower==='f')void toggleFullscreen();
   else if(lower==='m'){v.muted=!v.muted;showOsd(v.muted?'已静音':'已恢复声音','volume');}
   else if(e.key==='?'||(e.key==='/'&&e.shiftKey))toggleShortcuts();
   else if(e.key==='Escape'&&A.shortcutsOpen)toggleShortcuts(false);
   else handled=false;
   if(handled)e.preventDefault();
  };
  document.addEventListener?.('keydown',A.onKeyDown);
 }

 /* ---------- player lifecycle ---------- */
 function teardownPlayer(){
  A.resolveToken++;
  cancelAutoNext();
  if(A.onVisibility){document.removeEventListener?.('visibilitychange',A.onVisibility);A.onVisibility=null;}
  if(A.onKeyDown){document.removeEventListener?.('keydown',A.onKeyDown);A.onKeyDown=null;}
  if(A.ambientCleanup){try{A.ambientCleanup();}catch{}A.ambientCleanup=null;}
  if(A.glowCleanup){try{A.glowCleanup();}catch{}A.glowCleanup=null;}
  clearTimeout(A.osdTimer);A.osdTimer=null;
  A.shortcutsOpen=false;
  // Save before detaching anything: leaving after two seconds used to lose the
  // position because the pause listener was removed before pause() fired.
  if(A.saveProgress){try{A.saveProgress({keepalive:true});}catch{}}
  A.saveProgress=null;
  if(A.onPageHide){window.removeEventListener?.('pagehide',A.onPageHide);A.onPageHide=null;}
  if(A.hls){try{A.hls.destroy();}catch{}A.hls=null;}
  clearInterval(A.progressTimer);A.progressTimer=null;
  A.danmakuCleanup?.();A.danmakuCleanup=null;A.danmakuResync=null;
  clearInterval(A.danmakuTimer);A.danmakuTimer=null;
  if(A.rateSel&&A.rateHandler){A.rateSel.removeEventListener('change',A.rateHandler);A.rateSel=null;A.rateHandler=null;}
  const v=A.playerNode;A.playerNode=null;
  if(v){
   if(document.pictureInPictureElement===v)void document.exitPictureInPicture?.().catch(()=>{});
   if(A.onPause)v.removeEventListener('pause',A.onPause);
   if(A.onEnded)v.removeEventListener('ended',A.onEnded);
   for(const [type,fn] of A.playerStatusEvents)v.removeEventListener(type,fn);
   A.playerStatusEvents=[];
   v.loop=false;
   try{v.pause();}catch{}v.removeAttribute('src');v.load?.();
  }
  A.onPause=null;A.onEnded=null;A.playerStatusEvents=[];
  document.body?.classList?.remove('anime-theater');
 }

 async function startPlayer(episodeId,params){
  const fresh=episodeId!==A.lastEpisodeId;
  teardownPlayer();
  if(fresh){A.netRetries=0;A.mediaRetries=0;A.reResolves=0;A.lastEpisodeId=episodeId;}
  const token=++A.resolveToken;
  const v=$('#anime-player');const wrap=$('#main [data-anime="player-wrap"]');
  const status=$('#main [data-anime="status"]');const statusText=$('#main [data-anime="status-text"]');
  const errBox=$('#main [data-anime="error"]');const errText=$('#main [data-anime="error-text"]');
  const openPage=$('#main [data-anime="open-page"]');
  if(!v)return;
  A.playerNode=v;
  v.loop=A.loopSingle;
  A.onVisibility=()=>{if(document.hidden)cancelAutoNext();};
  document.addEventListener?.('visibilitychange',A.onVisibility);
  if(wrap){
   try{A.glowCleanup=window.meTubePlayerTools?.bindGeminiGlow?.(v,wrap)||null;}catch{A.glowCleanup=null;}
   try{A.ambientCleanup=window.meTubeAmbient?.bind?.(v,wrap,{poster:A.currentSeries?.cover?cover(A.currentSeries.cover):''})||null;}catch{A.ambientCleanup=null;}
  }
  bindAnimeKeyboard(v);
  const showStatus=text=>{if(status)status.hidden=false;if(statusText)statusText.textContent=text;};
  const hideStatus=()=>{if(status)status.hidden=true;};
  if(errBox)errBox.hidden=true;showStatus('正在解析视频地址…');
  let data;
  try{data=await api(`/anime/episodes/${episodeId}/resolve`,json('POST',{}),()=>token===A.resolveToken&&currentEpisodeId()===episodeId);}
  catch(err){
   if(token!==A.resolveToken)return;
   if(status)status.hidden=true;
   if(errBox){errBox.hidden=false;if(errText)errText.textContent=err.message||'解析失败，可以在浏览器中打开播放页。';}
   const ep=A.currentEpisodes.find(e=>e.id===episodeId);
   if(openPage&&ep)openPage.href=ep.pageUrl;
   return;
  }
  if(token!==A.resolveToken||currentEpisodeId()!==episodeId)return;
  showStatus('正在起播…');
  if(openPage)openPage.href=data.pageUrl||'#';
  const src=data.streamUrl;
  const epMeta=overlayCheckpoint(A.currentEpisodes.find(e=>e.id===episodeId)||data.episode);
  if(epMeta){const index=A.currentEpisodes.findIndex(e=>e.id===episodeId);if(index>=0)A.currentEpisodes[index]=epMeta;A.currentEpisode=epMeta;}
  const resume=finished(epMeta)?0:Math.max(0,Number(epMeta?.progress??data.episode?.progress)||0);
  const rateSel=$('#main [data-anime="rate"]');
  const applyRate=(announce=false)=>{if(rateSel){const r=Number(rateSel.value)||1;v.playbackRate=r;writePref('metube-anime-rate',rateSel.value);if(announce)showOsd(r===1?'正常倍速':`${r}× 倍速`,'spark');}};
  if(rateSel){A.rateSel=rateSel;A.rateHandler=()=>applyRate(true);rateSel.addEventListener('change',A.rateHandler);}
  const bindStatus=(type,fn)=>{v.addEventListener(type,fn);A.playerStatusEvents.push([type,fn]);};
  bindStatus('playing',()=>{cancelAutoNext();hideStatus();});
  bindStatus('emptied',cancelAutoNext);
  bindStatus('waiting',()=>showStatus('正在缓冲…'));
  bindStatus('stalled',()=>showStatus('连接变慢，正在重连…'));
  bindStatus('seeking',()=>{cancelAutoNext();showStatus('正在定位…');});
  bindStatus('seeked',()=>{if(v.paused)showStatus('已就绪，点击播放');else hideStatus();});
  bindStatus('canplay',()=>{if(v.paused&&v.currentTime<0.5)showStatus('已就绪，点击播放');});
  bindStatus('play',()=>{cancelAutoNext();if(!v.ended)showStatus('正在起播…');});

  let ready=false,resumed=false;
  const isCurrent=()=>token===A.resolveToken&&A.playerNode===v&&currentEpisodeId()===episodeId;
  const onReady=()=>{
   if(ready||!isCurrent())return;
   ready=true;
   applyRate(false);
   startProgressSave(episodeId,v);
   startDanmaku(episodeId,v);
   v.play().catch(()=>{if(isCurrent())showStatus('已就绪，点击播放');});
  };
  const seekResume=()=>{
   if(resumed||!isCurrent())return;
   resumed=true;
   if(resume>1&&Number.isFinite(v.duration)&&resume<v.duration-2){v.currentTime=resume;const r=$('#main [data-anime="resume"]');if(r)r.textContent=`已从 ${timeText(resume)} 继续播放`;}
  };
  bindStatus('loadedmetadata',seekResume);

  if(data.kind==='hls'&&!window.Hls){
   if(!A.hlsLoad)A.hlsLoad=new Promise(resolve=>{
    const script=document.createElement('script');
    script.src=`${base}/static/vendor/hls.min.js?v=hls1`;
    script.onload=()=>resolve();
    script.onerror=()=>{script.remove();resolve();};
    document.head.appendChild(script);
   }).finally(()=>{A.hlsLoad=null;});
   await A.hlsLoad;
   if(token!==A.resolveToken)return;
  }
  if(data.kind==='hls'&&window.Hls&&Hls.isSupported()){
   const hls=new Hls({maxBufferLength:30,enableWorker:true,startPosition:resume>1?resume:0});
   A.hls=hls;
   hls.on(Hls.Events.MANIFEST_PARSED,onReady);
   const fail=message=>{if(!isCurrent())return;cancelAutoNext();if(status)status.hidden=true;if(errBox){errBox.hidden=false;if(errText)errText.textContent=message;}};
   hls.on(Hls.Events.ERROR,(evt,d)=>{
    if(!d.fatal||token!==A.resolveToken)return;
    const code=d.response&&d.response.code;
    if(d.type===Hls.ErrorTypes.NETWORK_ERROR){
     // An expired proxy session answers 404/403: re-resolve once instead of
     // hammering startLoad() against a token that will never work again.
     if(code===404||code===403||code===410){
      if(A.reResolves<2){A.reResolves++;if(statusText)statusText.textContent='播放会话已过期，正在重新解析…';if(status)status.hidden=false;startPlayer(episodeId,params);return;}
      fail('播放会话已过期，重新解析也没成功。请点重试，或在浏览器中打开播放页。');return;
     }
     if(A.netRetries<3){A.netRetries++;try{hls.startLoad();}catch{}return;}
     fail('网络重试 3 次仍失败，源站可能暂时不可用。请点重试，或在浏览器中打开播放页。');
    }else if(d.type===Hls.ErrorTypes.MEDIA_ERROR){
     if(A.mediaRetries<2){A.mediaRetries++;try{hls.recoverMediaError();}catch{}return;}
     fail('解码失败，已尝试恢复 2 次。这一集的编码可能不受浏览器支持，可在浏览器中打开播放页。');
    }else{
     fail('播放出错，请重试或在浏览器中打开。');
    }
   });
   hls.loadSource(src);hls.attachMedia(v);
  }else{
   bindStatus('loadedmetadata',onReady);
   bindStatus('error',()=>{if(!isCurrent())return;cancelAutoNext();hideStatus();if(errBox){errBox.hidden=false;if(errText)errText.textContent='视频加载失败，请重试或在浏览器中打开。';}});
   v.src=src;
  }
 }

 function startProgressSave(episodeId,v){
  clearInterval(A.progressTimer);
  const token=A.resolveToken,session=scopeNow(),record=checkpointFor(episodeId);
  const sameSession=()=>session!==null&&session===scopeNow();
  const active=()=>sameSession()&&token===A.resolveToken&&A.playerNode===v&&currentEpisodeId()===episodeId;
  const ep=A.currentEpisodes.find(e=>e.id===episodeId);
  let hadPosition=Number(ep?.progress)>0,observedPlayback=false;
  const showNote=(message)=>{if(active()){const note=$('#main [data-anime="resume"]');if(note&&note.textContent!==message)note.textContent=message;}};
  const save=(options={})=>{
   if(!sameSession()||!v||!Number.isFinite(v.currentTime)||v.currentTime<0)return;
   if(v.readyState!==undefined&&v.readyState<1)return;
   const dur=Number.isFinite(v.duration)&&v.duration>0?v.duration:0;
   const pos=dur?Math.min(v.currentTime,dur):v.currentTime;
   // A player still at its initial zero must not erase the last saved position.
   if(pos<.2&&!options.force&&(!hadPosition||!observedPlayback))return;
   if(pos>=.2){hadPosition=true;observedPlayback=true;}
   if(options.force)observedPlayback=true;
   if(ep){ep.progress=pos;ep.duration=dur;}
   if(active()){
    const row=$('#main .anime-side-episode.is-current');
    const label=row?.querySelector?.('[data-anime="episode-progress"]');
    const progress=progressLabel({progress:pos,duration:dur});
    if(label&&label.textContent!==progress)label.textContent=progress;
    const bar=row?.querySelector?.('progress');
    if(bar)bar.value=pct(pos,dur);
    const restart=$('#main [data-anime="restart"]');if(restart)restart.hidden=pos<=0;
   }
   enqueueCheckpoint(record,{episodeId,position:pos,duration:dur},options,active,showNote);
  };
  A.saveProgress=save;
  A.progressTimer=setInterval(()=>{if(!v.paused)save();},5000);
  if(A.onPause)v.removeEventListener('pause',A.onPause);
  if(A.onEnded)v.removeEventListener('ended',A.onEnded);
  A.onPause=()=>save();
  A.onEnded=()=>{save();autoNext(episodeId);};
  v.addEventListener('pause',A.onPause);
  v.addEventListener('ended',A.onEnded);
  if(A.onPageHide)window.removeEventListener?.('pagehide',A.onPageHide);
  A.onPageHide=()=>{try{save({keepalive:true});}catch{}};
  window.addEventListener?.('pagehide',A.onPageHide);
 }

 function cancelAutoNext(){
  clearTimeout(A.autoNextTimer);A.autoNextTimer=null;A.autoNextTarget=null;
  const panel=$('#main [data-anime="next-card"]');if(panel)panel.hidden=true;
 }
 function continueAutoNext(){
  const target=A.autoNextTarget;
  cancelAutoNext();
  if(!target||target.token!==A.resolveToken||currentEpisodeId()!==target.episodeId||document.hidden||A.loopSingle||!A.autoNextEnabled)return;
  location.hash=`#animePlay/${target.nextId}${target.seriesId?'?series='+target.seriesId:''}`;
 }
 function autoNext(episodeId){
  const v=A.playerNode;
  if(A.loopSingle&&v){v.currentTime=0;void v.play?.().catch?.(()=>{});showOsd('单集循环重播','repeat');return;}
  if(!A.autoNextEnabled||document.hidden){showOsd('本集播放结束','film');return;}
  if(A.autoNextTarget)return;
  const list=A.currentEpisodes;const current=list.find(e=>e.id===episodeId);
  if(!current)return;
  const road=current.roadName||'播放线路1';
  const roadList=list.filter(e=>(e.roadName||'播放线路1')===road);
  const i=roadList.findIndex(e=>e.id===episodeId);
  if(i<0||i>=roadList.length-1){showOsd('当前线路已播放完毕','film');return;}
  const next=roadList[i+1],target={token:A.resolveToken,episodeId,nextId:next.id,seriesId:A.currentSeries?.id,remaining:6};
  A.autoNextTarget=target;
  const panel=$('#main [data-anime="next-card"]'),title=$('#main [data-anime="next-title"]'),count=$('#main [data-anime="next-count"]');
  if(panel)panel.hidden=false;
  if(title)title.textContent=next.episodeName;
  const tick=()=>{
   if(A.autoNextTarget!==target)return;
   if(target.token!==A.resolveToken||document.hidden||A.loopSingle||!A.autoNextEnabled||currentEpisodeId()!==episodeId){cancelAutoNext();return;}
   if(target.remaining===0){continueAutoNext();return;}
   if(count)count.textContent=`${target.remaining} 秒后播放`;
   target.remaining--;
   A.autoNextTimer=setTimeout(tick,1000);
  };
  tick();
 }

 /* ---------- local danmaku (per device, CSP-safe via WAAPI) ---------- */
 function dmKey(episodeId){return `metube-anime-dm:${episodeId}`;}
 function loadDm(episodeId){
  try{const data=JSON.parse(localStorage.getItem(dmKey(episodeId))||'[]');return Array.isArray(data)?data.filter(x=>x&&Number.isFinite(x.t)&&x.t>=0&&typeof x.text==='string'&&x.text.trim()).slice(-300).sort((a,b)=>a.t-b.t):[];}catch{return [];}
 }
 function clearDanmaku(){
  for(const item of A.danmakuAnimations){try{item.animation?.cancel();}catch{}item.span.remove();}
  A.danmakuAnimations.clear();
 }
 function fireDanmaku(layer,text,mine){
  if(!layer||!A.danmakuOn||document.hidden||A.danmakuAnimations.size>=32)return;
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
  const span=document.createElement('span');
  span.className='anime-dm anime-dm-lane-'+Math.floor(Math.random()*8)+(mine?' anime-dm-mine':'');
  span.textContent=String(text).slice(0,60);
  layer.appendChild(span);
  const dur=(7+Math.random()*3)*1000;
  const dist=layer.clientWidth+span.offsetWidth+60;
  if(typeof span.animate!=='function'){span.remove();return;}
  const animation=span.animate([{transform:'translateX(0)'},{transform:'translateX(-'+dist+'px)'}],{duration:dur,easing:'linear'});
  const item={span,animation};A.danmakuAnimations.add(item);
  const finish=()=>{A.danmakuAnimations.delete(item);span.remove();};
  animation.onfinish=finish;animation.oncancel=finish;
 }
 function startDanmaku(episodeId,v){
  A.danmakuCleanup?.();
  const layer=$('#main [data-anime="danmaku-layer"]');if(!layer)return;
  const toggle=$('#main [data-anime="danmaku-toggle"]');
  A.danmakuOn=toggle?.getAttribute?.('aria-pressed')!=='false';
  const items=loadDm(episodeId);
  let idx=0,last=null,disposed=false;
  const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const time=()=>Number.isFinite(v.currentTime)?Math.max(0,v.currentTime):0;
  const lowerBound=t=>{let lo=0,hi=items.length;while(lo<hi){const mid=(lo+hi)>>1;if(items[mid].t<t)lo=mid+1;else hi=mid;}return lo;};
  const stop=()=>{clearInterval(A.danmakuTimer);A.danmakuTimer=null;clearDanmaku();};
  const available=()=>!disposed&&A.danmakuOn&&!document.hidden&&!motion?.matches&&!v.paused&&!v.seeking&&!v.ended;
  const tick=()=>{
   if(!available()){stop();return;}
   const t=time();
   // Do not replay skipped history after a seek, stalled tab or resumed session.
   if(last===null||t<last-.05||t-last>2)idx=lowerBound(Math.max(0,t-.4));
   last=t;let emitted=0;
   while(idx<items.length&&items[idx].t<=t){
    const item=items[idx++];
    if(emitted<6&&item.t>=t-1.5){fireDanmaku(layer,item.text,false);emitted++;}
   }
  };
  const sync=()=>{
   stop();last=time();idx=lowerBound(Math.max(0,last-.4));
   if(available())A.danmakuTimer=setInterval(tick,400);
  };
  const events=['playing','play','pause','seeking','seeked','ended','emptied'];
  for(const event of events)v.addEventListener(event,sync);
  document.addEventListener?.('visibilitychange',sync);
  motion?.addEventListener?.('change',sync);
  A.danmakuResync=sync;
  A.danmakuCleanup=()=>{
   if(disposed)return;disposed=true;stop();
   for(const event of events)v.removeEventListener(event,sync);
   document.removeEventListener?.('visibilitychange',sync);
   motion?.removeEventListener?.('change',sync);
  };
  sync();
 }
 function sendDanmaku(){
  const input=$('#main [data-anime="danmaku-input"]');const v=A.playerNode;if(!input||!v)return;
  const text=input.value.trim().slice(0,60);if(!text)return;
  const episodeId=currentEpisodeId();if(!episodeId)return;
  const items=loadDm(episodeId);
  items.push({t:Number.isFinite(v.currentTime)?v.currentTime:0,text});items.sort((a,b)=>a.t-b.t);
  try{localStorage.setItem(dmKey(episodeId),JSON.stringify(items.slice(-300)));}catch{}
  fireDanmaku($('#main [data-anime="danmaku-layer"]'),text,true);
  input.value='';
 }

 window.meTubeAnime={
  async render(route,id,params){
   const seq=++A.renderSeq;
   const current=()=>seq===A.renderSeq;
   if(route==='anime')return hub(current);
   if(route==='settings')return settings(current);
   if(route==='animeDetail')return detail(id,current);
   if(route==='animePlay')return play(id,params,current);
   return hub(current);
  },
  bind,
  applyEpisodeFilterAndSort,
  showOsd,
  unmount(){A.renderSeq++;A.openSeq++;A.searchSeq++;A.discoverSeq++;if(A.cleanup){A.cleanup();A.cleanup=null;}}
 };
})();
