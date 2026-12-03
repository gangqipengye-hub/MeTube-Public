/* Server-backed personal playlists, using the existing MeTube music transport. */
(function(global){
 'use strict';
 const C=global.meTubeMusicCollectionCore;
 if(!C)return;
 let mounted=null;
 const make=(d,tag,text,cls)=>{const e=d.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 function button(d,label,fn,cls='button compact'){
  const b=make(d,'button',label,cls);b.type='button';b.addEventListener('click',fn);return b;
 }
 function field(d,label,tag='input'){
  const wrapper=make(d,'label',undefined,'mc-field'),input=make(d,tag);wrapper.append(make(d,'span',label),input);return {wrapper,input};
 }
 function unmount(){mounted?.dispose();mounted=null;}
 function mount({root,request,current,bridge,confirmDelete=()=>false,focusId=null}){
  unmount();
  const host=root?.querySelector('[data-cloud-page]');
  if(!host||typeof request!=='function'||!bridge)return;
  const d=root.ownerDocument,panel=make(d,'section',undefined,'metube-music-collections');
  panel.setAttribute('aria-label','我的音乐歌单');
  const header=make(d,'div',undefined,'mc-header');
  const title=make(d,'div');title.append(make(d,'h2','我的音乐歌单'),make(d,'p','独立保存到当前账号的数据库；不会修改音频文件。','mc-subtitle'));
  const open=button(d,'展开歌单',()=>{body.hidden=!body.hidden;open.setAttribute('aria-expanded',String(!body.hidden));open.textContent=body.hidden?'展开歌单':'收起歌单';if(!body.hidden&&!loaded)void refresh();});
  open.setAttribute('aria-expanded','false');header.append(title,open);
  const body=make(d,'div',undefined,'mc-body');body.hidden=true;
  const status=make(d,'p','','mc-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const action=make(d,'div',undefined,'mc-actions');
  const list=make(d,'div',undefined,'mc-list'),editor=make(d,'div',undefined,'mc-editor');editor.hidden=true;
  const fields=make(d,'div',undefined,'mc-fields'),name=field(d,'歌单名称'),description=field(d,'简介','textarea');
  name.input.maxLength=80;description.input.maxLength=500;description.input.rows=3;fields.append(name.wrapper,description.wrapper);
  const ordered=make(d,'ol',undefined,'mc-ordered'),available=make(d,'div',undefined,'mc-available');
  const search=field(d,'从当前曲库选歌');search.input.type='search';search.input.maxLength=120;
  const pickAll=button(d,'加入当前筛选',()=>{
   if(busy||!live())return;
   try{const matches=filtered().filter(t=>!draft.includes(t.id));draft=C.append(draft,matches.map(t=>t.id));renderDraft();}catch{say('加入失败：歌单最多500首。');}
  });
  const pager=make(d,'div',undefined,'mc-actions');
  const prev=button(d,'上一页',()=>{page--;renderAvailable();}),next=button(d,'下一页',()=>{page++;renderAvailable();});
  const pageStatus=make(d,'span');pager.append(prev,pageStatus,next);
  const editorActions=make(d,'div',undefined,'mc-actions');
  const save=button(d,'保存歌单',()=>void commit(),'button primary'),cancel=button(d,'取消编辑',()=>{if(busy)return;closeEditor();say('已取消，服务器未修改。');});
  const play=button(d,'播放已保存歌单',()=>{
   if(busy||!base||!live())return;
   try{bridge.playCollection(base.tracks);say('已切换到歌单播放队列。');}catch{say('没有可播放的音轨。');}
  });
  const del=button(d,'删除歌单',()=>void remove());
  editorActions.append(save,cancel,play,del);
  editor.append(fields,make(d,'h3','歌单顺序'),ordered,search.wrapper,pickAll,available,pager,editorActions);
  const create=button(d,'新建歌单',()=>{if(busy||!live()||!allowSwitch())return;startEditor(null);});
  const reload=button(d,'刷新歌单',()=>void refresh());
  const clearQueue=button(d,'返回全部曲库队列',()=>{if(!live())return;bridge.clearCollection();say('已恢复全部曲库队列。');});
  action.append(create,reload,clearQueue);body.append(action,status,list,editor);panel.append(header,body);host.append(panel);
  let liveFlag=true,loaded=false,busy=false,generation=0,controller=null,base=null,draft=[],catalog=[],page=0,savedRows=[];
  const live=()=>liveFlag&&current()&&panel.isConnected;
  const say=message=>{if(live())status.textContent=message;};
  function disable(value){busy=value;for(const b of [create,reload,save,cancel,play,del,pickAll,prev,next])b.disabled=value;name.input.disabled=description.input.disabled=search.input.disabled=value;for(const b of list.querySelectorAll('button'))b.disabled=value;for(const b of ordered.querySelectorAll('button'))b.disabled=value;for(const b of available.querySelectorAll('button'))b.disabled=value;if(!value){play.disabled=!base?.tracks.length;del.disabled=!base;if(!editor.hidden)renderDraft();}}
  function abort(){generation++;controller?.abort();controller=null;}
  async function perform(work,onSuccess,{write=false}={}){
   if(busy||!live())return;
   abort();const token=generation,ctrl=new AbortController();controller=ctrl;disable(true);
   const valid=()=>live()&&token===generation&&!ctrl.signal.aborted;
   const send=(url,options={})=>request(url,{...options,signal:ctrl.signal},valid);
   try{const data=await work(send);if(valid())onSuccess(data);}
   catch{if(valid())say(write?'保存结果未确认，可能已提交或歌单已变化。请刷新后核对，不要盲目重试。':'暂时无法读取歌单，请检查数据库迁移或重试。');}
   finally{if(valid()){controller=null;disable(false);}}
  }
  function showList(rows){
   savedRows=rows;list.replaceChildren();
   if(!rows.length){list.append(make(d,'p','还没有歌单，创建一个吧。','mc-subtitle'));return;}
   for(const row of rows){
    const b=button(d,`${row.name} · ${row.count} 首`,()=>void select(row.id),'mc-list-button');
    b.disabled=busy;list.append(b);
   }
  }
  function hasDraft(){return !editor.hidden&&(name.input.value!==(base?.name||'')||description.input.value!==(base?.description||'')||JSON.stringify(draft)!==JSON.stringify(base?.tracks.map(t=>t.id)||[]));}
  function allowSwitch(){if(!hasDraft())return true;say('有未保存修改，请先保存或取消编辑。');return false;}
  function refresh(){
   if(!allowSwitch())return;
   return perform(send=>send('/music-collections'),raw=>{showList(C.summaries(raw));loaded=true;closeEditor();say('歌单已刷新。');});
  }
  function select(id){if(!allowSwitch())return;return perform(send=>send('/music-collections/'+C.id(id)),raw=>{startEditor(C.detail(raw));say('正在编辑已保存歌单。');});}
  function refreshCatalog(){
   // Includes original current library and details from selected collection, even beyond original 500-item list.
   const map=new Map();
   for(const t of [...bridge.library(),...(base?.tracks||[])]){
    try{const row=C.track(t);map.set(row.id,row);}catch{/* malformed records never become selectable */}
   }
   catalog=[...map.values()];
  }
  function startEditor(value){
   base=value;draft=value?value.tracks.map(t=>t.id):[];name.input.value=value?.name||'';description.input.value=value?.description||'';
   search.input.value='';page=0;refreshCatalog();editor.hidden=false;renderDraft();name.input.focus();
  }
  function closeEditor(){base=null;draft=[];editor.hidden=true;name.input.value=description.input.value=search.input.value='';ordered.replaceChildren();available.replaceChildren();}
  function filtered(){return C.match(catalog,search.input.value);}
  function renderDraft(){
   ordered.replaceChildren();
   const byId=new Map(catalog.map(t=>[t.id,t]));
   if(!draft.length)ordered.append(make(d,'li','歌单为空。','mc-subtitle'));
   for(let i=0;i<draft.length;i++){
    const id=draft[i],track=byId.get(id),row=make(d,'li',undefined,'mc-track');
    row.append(make(d,'span',`${i+1}. ${track?.title||'不可用音轨'}${track?.artist?' · '+track.artist:''}`));
    const buttons=make(d,'div',undefined,'mc-actions');
    const up=button(d,'上移',()=>{draft=C.move(draft,id,-1);renderDraft();}),down=button(d,'下移',()=>{draft=C.move(draft,id,1);renderDraft();}),remove=button(d,'移除',()=>{draft=draft.filter(x=>x!==id);renderDraft();});
    up.setAttribute('aria-label',`上移第${i+1}首`);down.setAttribute('aria-label',`下移第${i+1}首`);remove.setAttribute('aria-label',`移除第${i+1}首`);
    up.disabled=busy||i===0;down.disabled=busy||i===draft.length-1;remove.disabled=busy;buttons.append(up,down,remove);row.append(buttons);ordered.append(row);
   }
   play.disabled=busy||!base?.tracks.length;del.disabled=busy||!base;renderAvailable();
  }
  function renderAvailable(){
   if(editor.hidden)return;
   const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/20));page=Math.max(0,Math.min(page,pages-1));available.replaceChildren();
   if(!rows.length)available.append(make(d,'p','没有匹配音轨。','mc-subtitle'));
   for(const t of rows.slice(page*20,page*20+20)){
    const row=make(d,'div',undefined,'mc-track'),add=button(d,draft.includes(t.id)?'已加入':'加入',()=>{
     if(busy||!live())return;try{draft=C.append(draft,[t.id]);renderDraft();}catch{say('歌单最多500首。');}
    });
    add.disabled=busy||draft.includes(t.id);add.setAttribute('aria-label',`加入 ${t.title}`);row.append(make(d,'span',`${t.title}${t.artist?' · '+t.artist:''}`),add);available.append(row);
   }
   prev.disabled=busy||page===0;next.disabled=busy||page>=pages-1;pageStatus.textContent=`${page+1} / ${pages} 页 · ${rows.length} 首`;
  }
  search.input.addEventListener('input',()=>{page=0;renderAvailable();});
  async function commit(){
   let payload;
   try{payload=base?C.editPayload(base,name.input.value,description.input.value,draft):C.input(name.input.value,description.input.value,draft);}catch(e){say(e.message);return;}
   const editing=base?.id;
   await perform(send=>send(editing?'/music-collections/'+editing:'/music-collections',{method:editing?'PUT':'POST',body:JSON.stringify(payload)}),raw=>{
    const value=C.detail(raw);startEditor(value);showList([{id:value.id,name:value.name,description:value.description,revision:value.revision,count:value.tracks.length},...savedRows.filter(x=>x.id!==value.id)]);say('歌单已保存。');
   },{write:true});
  }
  async function remove(){
   if(!base||busy||!live())return;
   const selected=base;
   // Confirmation may outlive the current selection or account.
   let accepted=false;try{accepted=await confirmDelete();}catch{return;}
   if(!accepted||!live()||busy||base!==selected)return;
   await perform(send=>send('/music-collections/'+selected.id,{method:'DELETE',body:JSON.stringify(C.deletePayload(selected))}),()=>{closeEditor();showList(savedRows.filter(x=>x.id!==selected.id));say('歌单已删除，音频文件保持不变。');},{write:true});
  }
  mounted={dispose(){liveFlag=false;abort();panel.remove();},libraryChanged(){if(!live()||editor.hidden)return;refreshCatalog();renderDraft();}};
  // Explicit link from private search: open the matching saved collection, never start playback.
  const requested=Number(focusId);
  if(Number.isSafeInteger(requested)&&requested>0){
   body.hidden=false;open.setAttribute('aria-expanded','true');open.textContent='收起歌单';
   void Promise.resolve(refresh()).then(()=>{
    if(!live()||!loaded)return;
    if(savedRows.some(row=>row.id===requested))void select(requested);
    else say('指定歌单已不存在或当前账号不可访问。');
   });
  }
 }
 global.meTubeMusicCollections={mount,unmount,libraryChanged(){mounted?.libraryChanged();}};
})(window);
