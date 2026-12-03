/* Original local subtitle editor. The existing MeTube playback subtitle track is untouched. */
(function(global){
  'use strict';
  if(!global||!global.meTubeSubtitleWorkbenchCore||global.meTubeSubtitleWorkbench)return;
  const C=global.meTubeSubtitleWorkbenchCore;
  const messages={TIME:'时间格式不正确。',RANGE:'结束时间必须晚于开始时间。',TEXT:'字幕不能为空、过长或包含连续空行。',CUE_LIMIT:'最多支持 10000 条字幕。',BYTE_LIMIT:'字幕或文件超过 2 MB。',ANCHORS:'两组锚点必须按时间递增，且至少间隔 0.5 秒。',TRANSFORM:'时间变换超出支持范围。',SEARCH:'查找词不能为空，且长度不得超过 200。',SELECTION:'请选择字幕。',ADJACENT:'合并需要选择时间顺序相邻的字幕。',EMPTY:'没有可导出的字幕。',NOT_FOUND:'选中的字幕已变化。'};
  const flagNames={overlap:'与前文重叠',short:'短于 250ms',outside:'超出视频',fast:'阅读速度较高'};
  const PAGE=30;
  let active=null;
  function unmount(){if(active){const old=active;active=null;old.dispose();}}
  function mount({player,root,current=()=>true,parser=global.meTubeSubtitles}){
    unmount();if(!player||!root||!root.contains(player)||player.id!=='player'||!current())return()=>{};
    const anchor=root.querySelector('[data-subtitle-controls]')||root.querySelector('.resume-note');if(!anchor)return()=>{};
    const doc=root.ownerDocument,win=doc.defaultView;
    let disposed=false,generation=0,version=0,page=1,editing=null,preview=null,pendingFile=null,sourceName='',dirty=false,index=C.buildIndex([]),lastActive=null;
    let selected=new Set();const engine=C.history(),events=new win.AbortController(),urls=new Map();
    const el=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const panel=el('section','sw-panel');panel.setAttribute('aria-label','字幕工作台');
    const live=()=>!disposed&&current()&&panel.isConnected;
    const status=el('p','sw-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    function report(s,bad=false){if(live()){status.textContent=s;status.classList.toggle('sw-error',bad);}}
    function error(e){report(messages[e?.code]||'操作失败，请检查字幕格式和输入内容。',true);}
    function button(label,fn,cls=''){const b=el('button',`sw-button ${cls}`.trim(),label);b.type='button';if(fn)b.addEventListener('click',()=>{if(live())try{fn();}catch(e){error(e);}});return b;}
    function input(type,max){const n=el('input','sw-input');n.type=type;if(max)n.maxLength=max;return n;}
    function field(label,n){const w=el('label','sw-field');n.setAttribute('aria-label',label);w.append(el('span','',label),n);return w;}
    function check(label){const n=input('checkbox');return{n,field:field(label,n)};}
    function row(...children){const n=el('div','sw-actions');n.append(...children);return n;}
    function form(fn){const f=el('form','sw-form');f.addEventListener('submit',event=>{event.preventDefault();if(live())try{fn();}catch(e){error(e);}});return f;}
    function timeInput(label,initial='00:00:00.000'){const n=input('text',16);n.value=initial;return{n,field:field(label,n)};}
    const disclosure=el('details','sw-disclosure'),body=el('div','sw-body');
    disclosure.append(el('summary','','字幕工作台 · 编辑 / 对轴 / 导出'),body);panel.append(disclosure);
    const info=el('p','sw-muted','在内存中编辑字幕副本，不保存到浏览器或服务器，也不会自动替换正在播放的字幕轨道。离开页面前请导出。支持原字幕模块的 SRT/VTT 及编码；样式和位置不保留，文本按纯文本编辑。');
    const title=el('p','sw-source','新建字幕');
    const file=input('file');file.accept='.srt,.vtt';
    const replaceConfirm=check('确认用导入文件替换当前工作副本');
    const importPreview=el('div','sw-import');importPreview.hidden=true;const importText=el('p','sw-muted');
    const importApply=button('确认载入',()=>{
      if(!pendingFile||!replaceConfirm.n.checked)return report('请确认替换工作副本。',true);
      if(pendingFile.version!==version)return report('预览已过期，请重新选择文件。',true);
      engine.reset(pendingFile.cues);sourceName=pendingFile.name;dirty=false;changed();clearImport();resetEdit();render();report('字幕副本已载入。');
    },'sw-primary');
    importPreview.append(importText,replaceConfirm.field,row(importApply,button('取消载入',clearImport)));
    const undo=button('撤销',()=>{if(engine.undo()){dirty=true;changed();resetEdit();render();report('已撤销。');}}),redo=button('重做',()=>{if(engine.redo()){dirty=true;changed();resetEdit();render();report('已重做。');}});
    const exportSrt=button('导出 SRT',()=>download('srt')),exportVtt=button('导出 VTT',()=>download('vtt'));
    const playback=el('section','sw-preview');playback.append(el('h3','','当前时间字幕预览'));const activeText=el('pre','sw-active','暂无匹配字幕');playback.append(activeText);
    const start=timeInput('开始时间'),end=timeInput('结束时间','00:00:02.000');
    const cueText=el('textarea','sw-input');cueText.rows=3;cueText.maxLength=C.MAX_TEXT;
    const editorHeading=el('h3','','新增字幕');
    const editor=form(()=>{
      if(editing&&editing.version!==version)return report('编辑已过期，请重新选中字幕。',true);
      const item={id:editing?.id||makeId(),start:C.parseTime(start.n.value),end:C.parseTime(end.n.value),text:cueText.value};
      const rows=engine.snapshot();if(commit(editing?C.update(rows,item):C.insert(rows,item),'字幕已保存至工作副本。'))resetEdit();
    });
    const save=button('保存字幕',null,'sw-primary');save.type='submit';
    editor.append(editorHeading,row(start.field,end.field),row(button('设为当前开始时间',()=>setNow(start.n)),button('设为当前结束时间',()=>setNow(end.n))),field('字幕文本',cueText),row(save,button('新建 / 取消编辑',resetEdit)));
    const filter=input('search',200);filter.placeholder='查找字幕文本';const caseSensitive=check('区分大小写');
    const issueOnly=check('只显示诊断提示');const searchForm=form(()=>{page=1;selected.clear();renderRows();});
    const searchBtn=button('筛选',null);searchBtn.type='submit';
    searchForm.append(row(field('查找',filter),caseSensitive.field,issueOnly.field,searchBtn,button('清除筛选',()=>{filter.value='';issueOnly.n.checked=false;page=1;selected.clear();renderRows();})));
    const replacement=input('text',200),replaceSelected=check('仅替换所选字幕');
    const replaceSection=el('details','sw-subsection');replaceSection.append(el('summary','','字面量查找替换'));
    const replaceForm=form(()=>{
      const ids=replaceSelected.n.checked?[...selected]:null;if(ids&&!ids.length)throw Object.assign(Error('SELECTION'),{code:'SELECTION'});
      const result=C.replace(engine.snapshot(),filter.value,replacement.value,{caseSensitive:caseSensitive.n.checked,ids});
      setPreview(result.cues,`将修改 ${result.changed} 条，匹配 ${result.matches} 处。`);
    });const replaceBtn=button('预览替换',null);replaceBtn.type='submit';replaceForm.append(row(field('替换为',replacement),replaceSelected.field,replaceBtn));replaceSection.append(replaceForm);
    const offset=input('number');offset.value='0';offset.step='0.001';
    const sourceA=timeInput('原锚点 A'),targetA=timeInput('新锚点 A'),sourceB=timeInput('原锚点 B','00:00:10.000'),targetB=timeInput('新锚点 B','00:00:10.000');
    const clip=check('允许截断或丢弃越界字幕'),limitDuration=check('按当前视频时长检查'),onlySelected=check('仅调整所选字幕');
    const transformSection=el('details','sw-subsection');transformSection.append(el('summary','','时间偏移与双锚点对轴'));
    function transform(scale,delta){
      const ids=onlySelected.n.checked?[...selected]:null;if(ids&&!ids.length)throw Object.assign(Error('SELECTION'),{code:'SELECTION'});
      const duration=limitDuration.n.checked?mediaDuration():null;if(limitDuration.n.checked&&duration===null)return report('视频时长尚未加载。',true);
      const result=C.transform(engine.snapshot(),scale,delta,{clip:clip.n.checked,duration,ids});
      if(!result.valid)return report(`${result.summary.invalid} 条字幕会越界。原副本未改动；调整参数或明确允许裁剪。`,true);
      setPreview(result.cues,`移动 ${result.summary.moved} 条 · 截断 ${result.summary.clipped} 条 · 丢弃 ${result.summary.dropped} 条。`);
    }
    transformSection.append(el('p','sw-muted','正偏移使字幕延后。双锚点同时修正整体偏移与时间比例；不会改变视频播放速度。'),row(field('整体偏移（秒）',offset),button('预览偏移',()=>{if(!offset.value.trim())throw Object.assign(Error('TIME'),{code:'TIME'});transform(1,Number(offset.value)*1000);})),row(sourceA.field,targetA.field,sourceB.field,targetB.field),row(clip.field,limitDuration.field,onlySelected.field,button('预览双锚点校准',()=>{const result=C.anchorTransform(...[sourceA,targetA,sourceB,targetB].map(v=>C.parseTime(v.n.value)));transform(result.scale,result.offset);})),);
    const operationPreview=el('div','sw-import');operationPreview.hidden=true;const previewText=el('p','sw-muted');
    operationPreview.append(previewText,row(button('应用预览',()=>{if(!preview)return;if(preview.version!==version)return report('预览已过期。',true);const next=preview.cues;clearPreview();commit(next,'已应用编辑预览。');resetEdit();},'sw-primary'),button('取消预览',clearPreview)));
    const stats=el('p','sw-muted');const list=el('div','sw-list'),pagination=el('div','sw-actions'),selection=el('p','sw-muted');
    const deleteConfirm=check('确认删除所选工作副本字幕');
    const splitSection=el('details','sw-subsection');splitSection.append(el('summary','','选中单条字幕后拆分'));
    const splitAt=timeInput('拆分时间');const first=el('textarea','sw-input'),second=el('textarea','sw-input');first.rows=2;second.rows=2;first.maxLength=second.maxLength=C.MAX_TEXT;
    splitSection.append(row(splitAt.field,button('使用视频当前时间',()=>setNow(splitAt.n))),field('前半段文本',first),field('后半段文本',second),button('预览拆分',()=>{if(selected.size!==1)throw Object.assign(Error('SELECTION'),{code:'SELECTION'});setPreview(C.split(engine.snapshot(),[...selected][0],C.parseTime(splitAt.n.value),makeId(),first.value,second.value),'将把一条字幕拆成两条。');}));
    const controls=row(button('选择本页',()=>{for(const cue of visibleRows().slice((page-1)*PAGE,page*PAGE))selected.add(cue.id);renderRows();}),button('清空选择',()=>{selected.clear();renderRows();}),button('预览合并相邻字幕',()=>setPreview(C.join(engine.snapshot(),[...selected],makeId()),`将合并 ${selected.size} 条相邻字幕。`)),deleteConfirm.field,button('删除所选',()=>{if(!deleteConfirm.n.checked)return report('请先确认删除。',true);if(commit(C.remove(engine.snapshot(),[...selected]),'已删除所选字幕。')){selected.clear();deleteConfirm.n.checked=false;resetEdit();renderRows();}},'sw-danger'));
    body.append(info,title,status,row(field('导入 SRT / VTT',file),undo,redo,exportSrt,exportVtt),importPreview,playback,editor,searchForm,replaceSection,transformSection,operationPreview,stats,selection,controls,splitSection,list,pagination);
    anchor.after(panel);
    function makeId(){const bytes=new Uint8Array(12);win.crypto.getRandomValues(bytes);return Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');}
    function mediaDuration(){return Number.isFinite(player.duration)&&player.duration>0?Math.min(C.MAX_TIME,Math.floor(player.duration*1000)):null;}
    function setNow(n){if(!Number.isFinite(player.currentTime))throw Object.assign(Error('TIME'),{code:'TIME'});n.value=C.formatTime(Math.round(player.currentTime*1000));}
    function clearImport(){generation++;pendingFile=null;file.value='';replaceConfirm.n.checked=false;importPreview.hidden=true;}
    function clearPreview(){preview=null;operationPreview.hidden=true;}
    function changed(){version++;index=C.buildIndex(engine.snapshot());lastActive=null;clearPreview();selected.clear();page=1;}
    function commit(rows,label){if(!engine.commit(rows)){report('没有需要修改的内容。');return false;}dirty=true;changed();render();report(label);return true;}
    function setPreview(rows,label){preview={version,cues:rows};previewText.textContent=label;operationPreview.hidden=false;report('预览已生成，工作副本尚未改变。');}
    function resetEdit(){editing=null;editorHeading.textContent='新增字幕';cueText.value='';save.textContent='保存字幕';}
    function edit(cue){editing={id:cue.id,version};editorHeading.textContent='编辑字幕';start.n.value=C.formatTime(cue.start);end.n.value=C.formatTime(cue.end);cueText.value=cue.text;save.textContent='更新字幕';cueText.focus();}
    function download(format){const data=C.serialize(engine.snapshot(),format),blob=new win.Blob([data],{type:format==='vtt'?'text/vtt;charset=utf-8':'application/x-subrip;charset=utf-8'});const url=win.URL.createObjectURL(blob),a=el('a');a.href=url;a.download=`metube-subtitle.${format}`;doc.body.append(a);a.click();a.remove();const t=win.setTimeout(()=>{if(urls.delete(url))win.URL.revokeObjectURL(url);},2000);urls.set(url,t);report('已发起字幕下载。请保留导出的文件。');}
    file.addEventListener('change',async()=>{
      const chosen=file.files?.[0],token=++generation;pendingFile=null;importPreview.hidden=true;if(!chosen)return;
      try{if(!parser?.decode||!parser?.parse)throw Error('Parser unavailable');if(!chosen.size||chosen.size>C.MAX_BYTES)throw Object.assign(Error('BYTE_LIMIT'),{code:'BYTE_LIMIT'});const buffer=await chosen.arrayBuffer();if(!live()||token!==generation)return;
        const cues=C.fromParsed(parser.parse(parser.decode(buffer),chosen.name));pendingFile={cues,name:String(chosen.name).slice(0,120),version};replaceConfirm.n.checked=false;importText.textContent=`${pendingFile.name} · ${cues.length} 条字幕${dirty?' · 当前副本有编辑':''}`;importPreview.hidden=false;
      }catch(e){if(live()&&token===generation){clearImport();error(e);}}
    });
    function visibleRows(){const cues=engine.snapshot(),issues=new Set(C.diagnostics(cues,mediaDuration()).issues.map(r=>r.id));return C.find(cues,filter.value,caseSensitive.n.checked).filter(c=>!issueOnly.n.checked||issues.has(c.id));}
    function renderRows(){
      list.replaceChildren();pagination.replaceChildren();const rows=visibleRows(),all=engine.snapshot(),diag=C.diagnostics(all,mediaDuration());const issueMap=new Map(diag.issues.map(r=>[r.id,r.flags]));const total=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.max(1,Math.min(page,total));const ids=new Set(all.map(c=>c.id));selected=new Set([...selected].filter(id=>ids.has(id)));selection.textContent=`已选择 ${selected.size} 条（跨页）`;
      stats.textContent=`${all.length} 条 · 当前匹配 ${rows.length} · 重叠 ${diag.overlap} · 过短 ${diag.tooShort} · 超时长 ${diag.outside} · 阅读速度提示 ${diag.fast}`;
      for(const cue of rows.slice((page-1)*PAGE,page*PAGE)){const card=el('article','sw-row'),box=input('checkbox');box.checked=selected.has(cue.id);box.setAttribute('aria-label',`选择字幕 ${C.formatTime(cue.start)}`);box.addEventListener('change',()=>{if(box.checked)selected.add(cue.id);else selected.delete(cue.id);selection.textContent=`已选择 ${selected.size} 条（跨页）`;});const copy=el('div','sw-row-copy');copy.append(el('strong','',`${C.formatTime(cue.start)} → ${C.formatTime(cue.end)}`),el('p','sw-cue-text',cue.text));if(issueMap.has(cue.id))copy.append(el('p','sw-muted',issueMap.get(cue.id).map(k=>flagNames[k]).join(' · ')));card.append(box,copy,row(button('定位',()=>{const d=mediaDuration();if(d===null||cue.start>d)return report('字幕时间超出当前视频。',true);player.currentTime=cue.start/1000;}),button('编辑',()=>edit(cue))));list.append(card);}
      if(!rows.length)list.append(el('p','sw-muted','没有符合条件的字幕。'));
      if(total>1){const prev=button('上一页',()=>{page--;renderRows();}),next=button('下一页',()=>{page++;renderRows();});prev.disabled=page===1;next.disabled=page===total;pagination.append(prev,el('span','sw-muted',`第 ${page} / ${total} 页`),next);}
    }
    function render(){title.textContent=`${sourceName||'新建字幕'}${dirty?' · 有编辑':' · 工作副本'}`;undo.disabled=!engine.canUndo();redo.disabled=!engine.canRedo();exportSrt.disabled=exportVtt.disabled=engine.snapshot().length===0;renderRows();syncPreview();}
    function syncPreview(){if(!live()||!disclosure.open||!Number.isFinite(player.currentTime))return;try{const at=Math.max(0,Math.min(C.MAX_TIME,Math.round(player.currentTime*1000)));const active=index.active(at).map(c=>c.text).join('\n');if(active!==lastActive){lastActive=active;activeText.textContent=active||'暂无匹配字幕';}}catch{}}
    disclosure.addEventListener('toggle',syncPreview);player.addEventListener('timeupdate',syncPreview,{signal:events.signal});player.addEventListener('seeked',syncPreview,{signal:events.signal});player.addEventListener('loadedmetadata',()=>{if(live()&&disclosure.open)renderRows();},{signal:events.signal});
    render();
    function dispose(){if(disposed)return;disposed=true;generation++;events.abort();for(const[url,t]of urls){win.clearTimeout(t);win.URL.revokeObjectURL(url);}urls.clear();engine.reset();index=C.buildIndex([]);pendingFile=null;preview=null;selected.clear();panel.remove();}
    active={dispose};return()=>{if(active?.dispose===dispose)unmount();else dispose();};
  }
  global.meTubeSubtitleWorkbench={mount,unmount};
})(typeof window==='undefined'?null:window);
