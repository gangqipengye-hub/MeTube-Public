/* MeTube segment practice controls for the existing local native video. */
(function (global) {
  'use strict';
  if (!global || !global.meTubeSegmentCore || global.meTubeSegmentPlayer) return;
  const core = global.meTubeSegmentCore;
  const messages = { TIME:'请输入有效时间（MM:SS 或 HH:MM:SS.mmm）。', RANGE:'B 点必须比 A 点至少晚 0.5 秒。', OUTSIDE_MEDIA:'区间超出当前视频时长。', MEDIA_NOT_READY:'请等待视频元数据加载。', REPEATS:'重复次数只能为 1–20。', TITLE:'标题不能为空，且不能超过 100 个字符。', LIMIT:'每部视频最多保存 100 个片段。', BYTE_LIMIT:'文件过大。', JSON:'JSON 无效。', FORMAT:'不支持的片段文件格式。', NATIVE_LOOP:'请先关闭原播放器的单集循环。', HIDDEN:'请在前台页面启动。', EMPTY_QUEUE:'没有可播放的片段。', STORAGE:'本地存储不可用，修改未确认保存。', CONFLICT:'其他窗口已修改片段，请重新读取。', DUPLICATE:'片段 ID 重复。' };
  const reasons = { stopped:'已停止片段训练。', completed:'训练队列已完成，视频已暂停。', 'manual-seek':'检测到外部进度跳转，已退出训练。', 'outside-segment':'已退出区间。', 'native-loop':'原生单集循环已启用，区间训练已停止。', hidden:'页面进入后台，区间训练已停止。', 'media-changed':'视频状态变化，区间训练已停止。', 'seek-failed':'无法定位时间，区间训练已停止。', 'native-ended':'视频已到达自然结尾，区间训练停止，由原播放器处理后续行为。' };
  let active = null;
  function unmount() { if (active) { const old = active; active = null; old.dispose(); } }
  function mount({ player, root, userId, videoId, current = () => true, storage }) {
    unmount();
    if (!player || !root || !root.contains(player) || player.id !== 'player' || !current()) return () => {};
    const doc = root.ownerDocument, win = doc.defaultView, anchor = root.querySelector('.resume-note');
    if (!anchor) return () => {};
    let repository;
    try { repository = core.store(storage || win.localStorage, userId, videoId); } catch { return () => {}; }
    let disposed = false, snapshot = null, editing = null, pending = null, fileGeneration = 0;
    const urls = new Map();
    const controllerEvents = new win.AbortController();
    const el = (tag, cls = '', text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    const panel = el('section', 'sp-panel');
    panel.setAttribute('aria-label', '片段循环与训练');
    const live = () => !disposed && current() && panel.isConnected;
    const help = el('p', 'sp-muted', '仅作用于当前本地视频。启动区间或队列会定位到开始点，但不会替你开启播放。自然播放到视频结尾仍由原播放器处理；建议区间终点留出少许余量。');
    const status = el('p', 'sp-status'); status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
    const mode = el('p', 'sp-mode', '未启用区间训练');
    const progress = el('progress', 'sp-progress'); progress.max = 1; progress.value = 0; progress.hidden = true; progress.setAttribute('aria-label', '片段训练进度');
    function report(text, bad = false) { if (live()) { status.textContent = text; status.classList.toggle('sp-error', bad); } }
    const reportError = error => report(messages[error?.code] || '操作未完成，请检查区间或视频状态。', true);
    function button(text, fn, cls = '') {
      const b = el('button', 'sp-button ' + cls, text); b.type = 'button';
      if (fn) b.addEventListener('click', () => { if (live()) { try { fn(); } catch (e) { reportError(e); } } });
      return b;
    }
    function field(name, input) { const label = el('label', 'sp-field'); input.setAttribute('aria-label', name); label.append(el('span', '', name), input); return label; }
    function input(type, length) { const n = el('input', 'sp-input'); n.type = type; if (length) n.maxLength = length; return n; }
    function row(...nodes) { const n = el('div', 'sp-actions'); n.append(...nodes); return n; }
    const disclosure = el('details', 'sp-disclosure'), content = el('div', 'sp-body');
    disclosure.append(el('summary', '', 'A–B 循环与片段训练'), content); panel.append(disclosure);
    const start = input('text', 16), end = input('text', 16), title = input('text', 100), repeat = input('number');
    start.value = '00:00:00.000'; end.value = ''; repeat.min = '1'; repeat.max = '20'; repeat.step = '1'; repeat.value = '1'; title.placeholder = '例如：重点知识、某个镜头';
    const startNow = button('设为当前时间 A', () => { start.value = core.formatTime(core.seconds(player.currentTime)); });
    const endNow = button('设为当前时间 B', () => { end.value = core.formatTime(core.seconds(player.currentTime)); });
    const form = el('form', 'sp-form');
    const fields = el('div', 'sp-grid');
    fields.append(field('A 点', start), field('B 点', end), field('片段标题', title), field('队列内重复次数', repeat));
    const stop = button('停止区间 / 队列', () => engine.stop()); stop.disabled = true;
    const loop = button('启用 A–B 无限循环', () => { const r = readRange(); engine.startLoop(r.start,r.end); }, 'sp-primary');
    const save = button('保存片段', null); save.type = 'submit';
    const clear = button('新建 / 取消编辑', () => { resetForm(); report('已切换至新片段。'); });
    const duration = el('p', 'sp-muted');
    form.append(fields, row(startNow,endNow), duration, row(loop, stop, save, clear));
    const queueTitle = el('h3','','训练队列');
    const queueInfo = el('p','sp-muted','队列顺序与重复次数只影响本地训练，不会修改原播放列表。');
    const list = el('div','sp-list');
    const queueStart = button('从第一段开始训练', () => { if (!snapshot) return; engine.startQueue(snapshot.items); }, 'sp-primary');
    const queueTools = row(queueStart, button('重新读取保存的片段', () => { clearPending(); if (load()) { resetForm(); render(); report('已重新读取。'); } }));
    const backup = el('details','sp-backup'); backup.append(el('summary','','导入与导出片段'));
    const file = input('file'); file.accept = '.json,application/json';
    const importArea = el('div','sp-import'); importArea.hidden = true;
    const importText = el('p','sp-muted'); const confirm = input('checkbox');
    const confirmLabel = field('确认备份来自当前媒体库的同一个视频',confirm);
    importArea.append(importText, confirmLabel, row(button('确认合并', () => {
      if (!pending || !confirm.checked || !snapshot) return report('请先确认文件归属。',true);
      if (pending.revision !== snapshot.revision) return report('导入预览已过期，请重新选择文件。', true);
      if (persist(pending.plan.items,'片段已合并。')) { clearPending(); resetForm(); render(); }
    },'sp-primary'),button('取消导入',clearPending)));
    const exportBtn = button('导出 JSON', () => { if (snapshot) download(core.serialize(snapshot.items)); });
    backup.append(row(exportBtn,field('选择 JSON 文件',file)),importArea);
    const recovery = el('p','sp-muted'); recovery.hidden = true;
    content.append(help,status,mode,progress,form,queueTitle,queueInfo,queueTools,list,backup,recovery);
    anchor.after(panel);
    function syncDuration() { duration.textContent = Number.isFinite(player.duration) && player.duration > 0 ? `视频总时长 ${core.formatTime(Math.min(core.MAX_TIME, Math.floor(player.duration * 1000)))}` : '等待视频元数据…'; }
    function onMode(value) {
      if (!live()) return;
      stop.disabled = value.mode === 'idle';
      progress.hidden = value.mode !== 'queue';
      if (value.mode === 'loop') mode.textContent = `循环：${core.formatTime(value.start)} → ${core.formatTime(value.end)} · 第 ${value.pass} 次`;
      else if (value.mode === 'queue') {
        mode.textContent = `第 ${value.index + 1}/${value.length} 段 · ${value.title} · 第 ${value.pass}/${value.repeats} 次`;
        progress.max = value.length; progress.value = value.index + (value.pass - 1) / value.repeats;
      } else {
        mode.textContent = '未启用区间训练';
        if (reasons[value.reason]) report(reasons[value.reason]);
      }
    }
    const engine = core.controller({ player, document: doc, onChange: onMode, setTimer: win.setTimeout.bind(win), clearTimer: win.clearTimeout.bind(win) });
    function load() {
      try { snapshot = repository.read(); recovery.hidden = true; save.disabled = false; exportBtn.disabled = false; file.disabled = false; return true; }
      catch (error) { snapshot = null; recovery.hidden = false; recovery.textContent = '保存的片段不可读取，原始数据不会被自动清除。临时 A–B 循环仍可使用；请检查本地存储。'; save.disabled = true; exportBtn.disabled = true; file.disabled = true; queueStart.disabled = true; list.replaceChildren(); reportError(error); return false; }
    }
    function persist(items, success) {
      if (!snapshot) return false;
      try { snapshot = repository.commit(snapshot,items); }
      catch (error) { reportError(error); return false; }
      report(success); return true;
    }
    function readRange() { return core.range(core.parseTime(start.value),core.parseTime(end.value),player.duration); }
    function makeId() { const bytes = new Uint8Array(16); win.crypto.getRandomValues(bytes); return Array.from(bytes,b => b.toString(16).padStart(2,'0')).join(''); }
    function resetForm() { editing = null; title.value = ''; repeat.value = '1'; save.textContent = '保存片段'; }
    function edit(item, trigger) {
      editing = { id:item.id, revision:snapshot.revision, trigger }; start.value = core.formatTime(item.start); end.value = core.formatTime(item.end); title.value = item.title; repeat.value = String(item.repeats); save.textContent = '更新片段'; title.focus();
    }
    form.addEventListener('submit', event => {
      event.preventDefault(); if (!live() || !snapshot) return;
      try {
        if (editing && editing.revision !== snapshot.revision) return report(messages.CONFLICT, true);
        const r = readRange(); const item = core.segment({ id:editing?.id || makeId(), title:title.value, ...r, repeats:Number(repeat.value) });
        if (persist(core.saveItem(snapshot.items,item),'已保存片段。')) { resetForm(); render(); }
      } catch (error) { if (editing && editing.revision !== snapshot.revision) report(messages.CONFLICT,true); else reportError(error); }
    });
    function render() {
      list.replaceChildren(); queueStart.disabled = !snapshot?.items.length;
      if (!snapshot || !snapshot.items.length) { list.append(el('p','sp-muted','还没有片段。')); return; }
      for (const [index,item] of snapshot.items.entries()) {
        const card = el('article','sp-row');
        const text = el('div','sp-row-copy'); text.append(el('strong','',item.title),el('p','sp-muted',`${core.formatTime(item.start)} → ${core.formatTime(item.end)} · 重复 ${item.repeats} 次`));
        const play = button('训练本段',() => engine.startQueue([item])); play.setAttribute('aria-label',`训练 ${item.title}`);
        const editBtn = button('编辑',() => edit(item,editBtn)); editBtn.setAttribute('aria-label',`编辑 ${item.title}`);
        const up = button('上移',() => { if (persist(core.move(snapshot.items,item.id,-1),'已更新顺序。')) { resetForm(); render(); } }); up.disabled = index === 0; up.setAttribute('aria-label',`上移 ${item.title}`);
        const down = button('下移',() => { if (persist(core.move(snapshot.items,item.id,1),'已更新顺序。')) { resetForm(); render(); } }); down.disabled = index === snapshot.items.length - 1; down.setAttribute('aria-label',`下移 ${item.title}`);
        const remove = el('details','sp-remove'); remove.append(el('summary','','移除'),el('p','sp-muted','只删除这个本地片段记录，不删除视频。'),button('确认移除',() => {
          if (persist(core.removeItem(snapshot.items,item.id),'已移除片段。')) { resetForm(); render(); }
        },'sp-danger'));
        card.append(text,row(play,editBtn,up,down,remove)); list.append(card);
      }
    }
    function download(raw) {
      const url = win.URL.createObjectURL(new win.Blob([raw],{type:'application/json'}));
      const a = el('a'); a.href=url; a.download='metube-segments.json'; doc.body.append(a); a.click(); a.remove();
      const timer=win.setTimeout(()=>{if(urls.delete(url))win.URL.revokeObjectURL(url);},2000); urls.set(url,timer);
    }
    function clearPending() { fileGeneration++; pending = null; file.value = ''; confirm.checked = false; importArea.hidden = true; }
    file.addEventListener('change',async()=>{
      const chosen=file.files?.[0], token=++fileGeneration; pending=null; importArea.hidden=true;
      if(!chosen || !snapshot)return;
      try {
        if(chosen.size>core.MAX_BYTES)throw Object.assign(Error('BYTE_LIMIT'),{code:'BYTE_LIMIT'});
        const raw=await chosen.text(); if(!live()||token!==fileGeneration||!snapshot)return;
        const parsed=core.parse(raw); for(const item of parsed)core.range(item.start,item.end,player.duration);
        const plan=core.planMerge(snapshot.items,parsed,makeId); pending={revision:snapshot.revision,plan};
        importText.textContent=`新增 ${plan.added} 段，跳过重复 ${plan.duplicate} 段。`; confirm.checked=false; importArea.hidden=false;
      }catch(error){if(live()&&token===fileGeneration){clearPending();reportError(error);}}
    });
    // If R8 is installed, ranges can be copied explicitly from saved notes.
    if(global.meTubeWatchNotesCore){
      const importNotes=button('从观看笔记复制有效区间',()=>{
        if(!snapshot)return;
        const notes=global.meTubeWatchNotesCore.createStore({storage:storage||win.localStorage,owner:userId,media:videoId}).read().notes;
        const valid=notes.filter(note=>note.end!==null&&note.end-note.start>=core.MIN_SPAN&&note.end/1000<=player.duration).map(note=>core.segment({id:makeId(),title:note.title,start:note.start,end:note.end,repeats:1}));
        if(!valid.length)return report('没有适合复制的有效区间。');
        const plan=core.planMerge(snapshot.items,valid,makeId);
        if(persist(plan.items,`已复制 ${plan.added} 个区间，跳过重复 ${plan.duplicate} 个。`)){resetForm();render();}
      }); queueTools.append(importNotes);
    }
    player.addEventListener('loadedmetadata',syncDuration,{signal:controllerEvents.signal}); player.addEventListener('durationchange',syncDuration,{signal:controllerEvents.signal});
    win.addEventListener('storage',event=>{
      if(!live()||(event.key!==null&&event.key!==repository.key))return;
      if(editing||pending)report(messages.CONFLICT,true); else if(load())render();
    },{signal:controllerEvents.signal});
    syncDuration(); if(load())render();
    function dispose(){
      if(disposed)return;disposed=true;fileGeneration++;controllerEvents.abort();engine.dispose();
      for(const[url,timer]of urls){win.clearTimeout(timer);win.URL.revokeObjectURL(url);}urls.clear();pending=null;editing=null;snapshot=null;panel.remove();
    }
    active={dispose,startExternal(owner,media,items){
      if(!live()||core.id(owner)!==core.id(userId)||core.id(media)!==core.id(videoId))throw Error("当前播放器身份已变化");
      const started=engine.startQueue(items);if(started)disclosure.open=true;return started;
    }};return()=>{if(active?.dispose===dispose)unmount();else dispose();};
  }
  global.meTubeSegmentPlayer={mount,unmount,startExternal(owner,media,items){
    if(!active)throw Error("当前片段播放器不可用");return active.startExternal(owner,media,items);
  }};
})(typeof window==='undefined'?null:window);
